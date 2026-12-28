/**
 * Wave 73 deterministic cross-platform guard parity checks (Checks 66+)
 * keeping `wave67-checks.ts` and `wave70-checks.ts` comfortably `< 520` lines.
 */
import { evaluateSpreadVelocityGuard } from "../../packages/llm-router/src/index.js";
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

  return [
    {
      id: "spread-velocity-guard-parity",
      name: "Spread-Expansion Velocity Spike Guard Parity (TS == Kotlin)",
      passed: sv66Passed,
      durationMs: 0,
      detail: sv66Detail,
    },
  ];
}
