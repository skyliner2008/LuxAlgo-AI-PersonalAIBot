/**
 * Wave 73 deterministic cross-platform guard parity checks (Checks 66+)
 * keeping `wave67-checks.ts` and `wave70-checks.ts` comfortably `< 520` lines.
 */
import { evaluateRegimeFlipGuard, evaluateSpreadVelocityGuard } from "../../packages/llm-router/src/index.js";
import type { ChaosCheckEntry } from "./replay-checks.js";

export async function runWave73ParityChecks(): Promise<ChaosCheckEntry[]> {
  // Check 66: Spread-Expansion Velocity Spike Guard Parity (TS == Kotlin <= 1e-6)
  let sv66Passed = false;
  let sv66Detail = "";
  try {
    const clear = evaluateSpreadVelocityGuard({ liveSpreadBps: 4.0, baselineSpreadsBps: [2, 2, 2, 2.5, 3] });
    const exactTaperBnd = evaluateSpreadVelocityGuard({ liveSpreadBps: 5.0, baselineSpreadsBps: [2, 2, 2] });
    const taper = evaluateSpreadVelocityGuard({ liveSpreadBps: 6.0, baselineSpreadsBps: [1.8, 2.0, 2.2, 2.0], baseRiskMultiplier: 0.8 });
    const exactBlockBnd = evaluateSpreadVelocityGuard({ liveSpreadBps: 9.0, baselineSpreadsBps: [2, 2, 2] });
    const block = evaluateSpreadVelocityGuard({ liveSpreadBps: 10.0, baselineSpreadsBps: [1.5, 2.0, 2.5, 2.0, 2.0] });
    const evenMed = evaluateSpreadVelocityGuard({ liveSpreadBps: 7.0, baselineSpreadsBps: [1.0, 2.0, 3.0, 4.0, Number.NaN, -1, 0] });
    const warmup = evaluateSpreadVelocityGuard({ liveSpreadBps: 20.0, baselineSpreadsBps: [2.0, 2.0] });
    const invalidLive = evaluateSpreadVelocityGuard({ liveSpreadBps: -1.0, baselineSpreadsBps: [2.0, 2.0, 2.0] });
    const reduceEx = evaluateSpreadVelocityGuard({ liveSpreadBps: 20.0, baselineSpreadsBps: [2, 2, 2], baseRiskMultiplier: 0, isReduceOnly: true });
    const stopEx = evaluateSpreadVelocityGuard({ liveSpreadBps: 20.0, baselineSpreadsBps: [2, 2, 2], isStopExit: true });

    if (
      clear.allowed && clear.band === "CLEAR" && Math.abs(clear.medianSpreadBps - 2.0) <= 1e-6 && Math.abs(clear.expansionRatio - 2.0) <= 1e-6 && clear.riskMultiplier === 1 &&
      exactTaperBnd.allowed && exactTaperBnd.band === "CLEAR" && exactTaperBnd.riskMultiplier === 1 &&
      taper.allowed && taper.band === "VELOCITY_SPIKE_TAPER" && taper.taperApplied && taper.reason === "SPREAD_VELOCITY_SPIKE_TAPER" && Math.abs(taper.riskMultiplier - 0.4) <= 1e-6 &&
      exactBlockBnd.allowed && exactBlockBnd.band === "VELOCITY_SPIKE_TAPER" && Math.abs(exactBlockBnd.riskMultiplier - 0.5) <= 1e-6 &&
      !block.allowed && block.band === "VELOCITY_SPIKE_BLOCK" && block.reason === "SPREAD_VELOCITY_SPIKE_BLOCK" && Math.abs(block.expansionRatio - 5.0) <= 1e-6 && block.riskMultiplier === 0 &&
      evenMed.allowed && evenMed.band === "VELOCITY_SPIKE_TAPER" && evenMed.baselineSamplesUsed === 4 && Math.abs(evenMed.medianSpreadBps - 2.5) <= 1e-6 && Math.abs(evenMed.expansionRatio - 2.8) <= 1e-6 &&
      warmup.allowed && warmup.band === "BASELINE_WARMUP" && warmup.baselineSamplesUsed === 2 && warmup.riskMultiplier === 1 &&
      !invalidLive.allowed && invalidLive.band === "INVALID_SPREAD_BLOCK" && invalidLive.reason === "INVALID_LIVE_SPREAD" &&
      reduceEx.allowed && reduceEx.exemptedExit && reduceEx.inSpikeBlock && reduceEx.band === "EXIT_EXEMPT" && reduceEx.riskMultiplier === 1 &&
      stopEx.allowed && stopEx.exemptedExit && stopEx.inSpikeBlock && stopEx.band === "EXIT_EXEMPT" && stopEx.riskMultiplier === 1
    ) {
      sv66Passed = true;
      sv66Detail = `clr=2.0x bnd=2.5x/4.5x tap=3.0x(0.4x) blk=5.0x even=2.5bp/2.8x warm=ok inv=blk exit=1.0x`;
    } else {
      sv66Detail = JSON.stringify({
        clear: [clear.band, clear.expansionRatio],
        taper: [taper.band, taper.riskMultiplier],
        block: [block.band, block.expansionRatio],
        evenMed: [evenMed.baselineSamplesUsed, evenMed.medianSpreadBps, evenMed.expansionRatio],
        warmup: warmup.band,
        invalidLive: invalidLive.band,
      });
    }
  } catch (e) {
    sv66Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 67: Intraday Regime-Flip Whipsaw Cooldown Guard Parity (TS == Kotlin <= 1e-6)
  let rf67Passed = false;
  let rf67Detail = "";
  try {
    const t0 = 1_784_160_000_000;
    const min = 60_000;
    const ev = (offsetMin: number, direction: string) => ({ timestampMs: t0 + offsetMin * min, direction });
    const clear = evaluateRegimeFlipGuard({ events: [ev(-30, "bull"), ev(-20, "bear"), ev(-10, "bull")], nowMs: t0 });
    const neutralSkip = evaluateRegimeFlipGuard({
      events: [ev(-40, "bull"), ev(-30, "neutral"), ev(-20, "bull"), ev(-15, "chop"), ev(-5, "bear")],
      nowMs: t0,
    });
    const taper3 = evaluateRegimeFlipGuard({
      events: [ev(-40, "bull"), ev(-30, "bear"), ev(-20, "bull"), ev(-10, "short")],
      nowMs: t0,
      baseRiskMultiplier: 0.8,
    });
    const block5Events = [ev(-40, "bull"), ev(-35, "bear"), ev(-25, "bull"), ev(-18, "bear"), ev(-12, "bull"), ev(-5, "bear")];
    const block5 = evaluateRegimeFlipGuard({ events: block5Events, nowMs: t0 });
    const expiredBlock = evaluateRegimeFlipGuard({
      events: [ev(-55, "bull"), ev(-50, "bear"), ev(-46, "bull"), ev(-42, "bear"), ev(-38, "bull"), ev(-35, "bear")],
      nowMs: t0,
    });
    const pruned = evaluateRegimeFlipGuard({
      events: [ev(-95, "bull"), ev(-90, "bear"), ev(-85, "bull"), ev(-80, "bear"), ev(-20, "bull"), ev(-5, "bear")],
      nowMs: t0,
    });
    const unsorted = evaluateRegimeFlipGuard({
      events: [ev(-10, "bear"), ev(-40, "bull"), ev(-20, "bull"), ev(-30, "bear")],
      nowMs: t0,
    });
    const reduceEx = evaluateRegimeFlipGuard({ events: block5Events, nowMs: t0, baseRiskMultiplier: 0, isReduceOnly: true });
    const stopEx = evaluateRegimeFlipGuard({ events: block5Events, nowMs: t0, isStopExit: true });

    if (
      clear.allowed && clear.band === "CLEAR" && clear.flipCount === 2 && clear.riskMultiplier === 1 &&
      neutralSkip.allowed && neutralSkip.band === "CLEAR" && neutralSkip.flipCount === 1 && neutralSkip.samplesInWindow === 3 && neutralSkip.lastDirection === "bear" &&
      taper3.allowed && taper3.band === "WHIPSAW_TAPER" && taper3.taperApplied && taper3.reason === "REGIME_FLIP_WHIPSAW_TAPER" && taper3.flipCount === 3 && Math.abs(taper3.riskMultiplier - 0.4) <= 1e-6 &&
      !block5.allowed && block5.band === "WHIPSAW_COOLDOWN_BLOCK" && block5.reason === "REGIME_FLIP_COOLDOWN_BLOCK" && block5.flipCount === 5 && block5.cooldownRemainingMs === 25 * min && block5.riskMultiplier === 0 &&
      expiredBlock.allowed && expiredBlock.band === "WHIPSAW_TAPER" && expiredBlock.taperApplied && expiredBlock.cooldownRemainingMs === 0 && Math.abs(expiredBlock.riskMultiplier - 0.5) <= 1e-6 &&
      pruned.allowed && pruned.band === "CLEAR" && pruned.flipCount === 1 && pruned.samplesInWindow === 2 &&
      unsorted.allowed && unsorted.band === "WHIPSAW_TAPER" && unsorted.flipCount === 3 &&
      reduceEx.allowed && reduceEx.exemptedExit && reduceEx.inCooldownBlock && reduceEx.band === "EXIT_EXEMPT" && reduceEx.riskMultiplier === 1 &&
      stopEx.allowed && stopEx.exemptedExit && stopEx.inCooldownBlock && stopEx.band === "EXIT_EXEMPT"
    ) {
      rf67Passed = true;
      rf67Detail = `clr=2 skip=1 tap=3(0.4x) blk=5(25m) exp=0.5x prune=1 unsort=3 exit=1.0x`;
    } else {
      rf67Detail = JSON.stringify({
        clear: clear.flipCount,
        neutralSkip: neutralSkip.flipCount,
        taper3: [taper3.band, taper3.riskMultiplier],
        block5: [block5.band, block5.cooldownRemainingMs],
        expiredBlock: expiredBlock.band,
      });
    }
  } catch (e) {
    rf67Detail = e instanceof Error ? e.message : String(e);
  }

  return [
    {
      id: "spread-velocity-guard-parity",
      name: "Spread-Expansion Velocity Spike Guard Parity (TS == Kotlin)",
      passed: sv66Passed,
      durationMs: 0,
      detail: sv66Detail,
    },
    {
      id: "regime-flip-guard-parity",
      name: "Intraday Regime-Flip Whipsaw Cooldown Guard Parity (TS == Kotlin)",
      passed: rf67Passed,
      durationMs: 0,
      detail: rf67Detail,
    },
  ];
}
