/**
 * Wave 73 deterministic cross-platform guard parity checks (Checks 66+)
 * keeping `wave67-checks.ts` and `wave70-checks.ts` comfortably `< 520` lines.
 */
import {
  evaluatePreTradeAdmission,
  evaluateRegimeFlipGuard,
  evaluateSpreadVelocityGuard,
} from "../../packages/llm-router/src/index.js";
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

  // Check 68: 15-Stage Pre-Trade Admission Pipeline Replay (SpreadVelocity + RegimeFlip + Rollover + Depth + Carry + Event)
  let pipe68Passed = false;
  let pipe68Detail = "";
  try {
    const min = 60_000;
    const tRollBuf = 1_784_152_320_000; // 2026-07-15T21:52:00Z
    const tRollTail = 1_784_153_400_000; // 2026-07-15T22:10:00Z
    const ev = (offsetMin: number, direction: string) => ({ timestampMs: tRollBuf + offsetMin * min, direction });
    const evTail = (offsetMin: number, direction: string) => ({ timestampMs: tRollTail + offsetMin * min, direction });
    const baseInput = {
      symbol: "BINANCE:BTCUSDT",
      side: "long" as const,
      timeframe: "15m",
      entryPrice: 50_000,
      stopLossPrice: 49_500,
      takeProfitPrice: 52_000,
      proposedNotionalUsd: 20_000,
      equity: 100_000,
      dailyStartEquity: 100_000,
      intradayHighWaterMark: 100_000,
      baseRiskPerTradePct: 2.0,
      sessionStartMs: tRollBuf - 3_600_000,
      nowMs: tRollBuf,
      quoteTimestampMs: tRollBuf - 1_000,
    };
    const taper3Events = [ev(-40, "bull"), ev(-30, "bear"), ev(-20, "bull"), ev(-10, "bear")];
    const block5Events = [ev(-40, "bull"), ev(-35, "bear"), ev(-25, "bull"), ev(-18, "bear"), ev(-12, "bull"), ev(-5, "bear")];
    const block5TailEvents = [evTail(-40, "bull"), evTail(-35, "bear"), evTail(-25, "bull"), evTail(-18, "bear"), evTail(-12, "bull"), evTail(-5, "bear")];
    const spreadTaper = { liveSpreadBps: 6.0, baselineSpreadsBps: [2, 2, 2] };
    const spreadBlock = { liveSpreadBps: 10.0, baselineSpreadsBps: [2, 2, 2] };
    const perpTaper = { assetClass: "crypto" as const, side: "long" as const, expectedHoldHours: 24, expectedTpBps: 80, fundingRateBpsPer8h: 5 };
    const depthCap = { tier: "TIER_3" as const, orderNotionalUsd: 20_000, topOfBookDepthUsd: 100_000, autoCapToMaxDepth: true };

    const combo15 = evaluatePreTradeAdmission({
      ...baseInput,
      macroEvents: [{ kind: "CPI", timestampMs: tRollBuf + 30 * min }],
      rolloverAuction: { assetClass: "fx" },
      spreadVelocity: spreadTaper,
      regimeFlip: { events: taper3Events },
      carryCost: perpTaper,
      depthImpact: depthCap,
    });
    const svOnly = evaluatePreTradeAdmission({ ...baseInput, spreadVelocity: spreadTaper });
    const rfOnly = evaluatePreTradeAdmission({ ...baseInput, regimeFlip: { events: taper3Events } });
    const svBlk = evaluatePreTradeAdmission({ ...baseInput, spreadVelocity: spreadBlock });
    const svInvBlk = evaluatePreTradeAdmission({ ...baseInput, spreadVelocity: { liveSpreadBps: -1, baselineSpreadsBps: [2, 2, 2] } });
    const rfBlk = evaluatePreTradeAdmission({ ...baseInput, regimeFlip: { events: block5Events } });
    const stopEx = evaluatePreTradeAdmission({
      ...baseInput,
      spreadVelocity: spreadBlock,
      regimeFlip: { events: block5Events },
      isStopExit: true,
    });
    const reduceEx = evaluatePreTradeAdmission({
      ...baseInput,
      symbol: "OANDA:EURUSD",
      sessionStartMs: tRollTail - 3_600_000,
      nowMs: tRollTail,
      quoteTimestampMs: tRollTail - 1_000,
      macroEvents: [{ kind: "FOMC", timestampMs: tRollTail }],
      rolloverAuction: { assetClass: "fx" },
      spreadVelocity: spreadBlock,
      regimeFlip: { events: block5TailEvents },
      carryCost: { assetClass: "fx", side: "long", expectedHoldHours: 24, expectedTpBps: 25, overnightSwapBpsPerNight: 4, isTripleSwapDay: true },
      depthImpact: { tier: "TIER_3", orderNotionalUsd: 20_000, topOfBookDepthUsd: 0 },
      isReduceOnly: true,
    });
    const legacy9 = evaluatePreTradeAdmission(baseInput);

    const expectedReduceStages = "SESSION_BLACKOUT,MACRO_EVENT_BLACKOUT,ROLLOVER_AUCTION,SPREAD_VELOCITY,REGIME_FLIP,DAILY_ACTIVITY_LOCK";
    if (
      combo15.allowed && combo15.evaluatedStages.length === 15 &&
      combo15.eventBlackoutBand === "BUFFER_TAPER" && combo15.rolloverAuctionBand === "BUFFER_TAPER" &&
      combo15.spreadVelocityBand === "VELOCITY_SPIKE_TAPER" && combo15.regimeFlipBand === "WHIPSAW_TAPER" &&
      combo15.carryBand === "CARRY_EDGE_TAPER" && combo15.depthImpactBand === "DEPTH_CAPPED" &&
      Math.abs(combo15.finalOrderNotionalUsd - 15_000) <= 1e-6 &&
      Math.abs(combo15.effectiveRiskMultiplier - 0.0234375) <= 1e-6 &&
      Math.abs(combo15.effectiveRiskPerTradePct - 0.046875) <= 1e-6 &&
      svOnly.allowed && svOnly.evaluatedStages.length === 10 && svOnly.spreadVelocityBand === "VELOCITY_SPIKE_TAPER" && svOnly.regimeFlipBand === null &&
      Math.abs(svOnly.effectiveRiskPerTradePct - 1.0) <= 1e-6 &&
      rfOnly.allowed && rfOnly.evaluatedStages.length === 10 && rfOnly.regimeFlipBand === "WHIPSAW_TAPER" && rfOnly.spreadVelocityBand === null &&
      Math.abs(rfOnly.effectiveRiskPerTradePct - 1.0) <= 1e-6 &&
      !svBlk.allowed && svBlk.rejectedStage === "SPREAD_VELOCITY" && svBlk.reason === "SPREAD_VELOCITY_SPIKE_BLOCK" &&
      svBlk.spreadVelocityBand === "VELOCITY_SPIKE_BLOCK" && svBlk.evaluatedStages.length === 2 && svBlk.finalOrderNotionalUsd === 0 &&
      !svInvBlk.allowed && svInvBlk.rejectedStage === "SPREAD_VELOCITY" && svInvBlk.reason === "INVALID_LIVE_SPREAD" &&
      svInvBlk.spreadVelocityBand === "INVALID_SPREAD_BLOCK" && svInvBlk.evaluatedStages.length === 2 &&
      !rfBlk.allowed && rfBlk.rejectedStage === "REGIME_FLIP" && rfBlk.reason === "REGIME_FLIP_COOLDOWN_BLOCK" &&
      rfBlk.regimeFlipBand === "WHIPSAW_COOLDOWN_BLOCK" && rfBlk.evaluatedStages.length === 2 && rfBlk.finalOrderNotionalUsd === 0 &&
      stopEx.allowed && stopEx.evaluatedStages.length === 11 && stopEx.spreadVelocityBand === "EXIT_EXEMPT" && stopEx.regimeFlipBand === "EXIT_EXEMPT" &&
      stopEx.effectiveRiskMultiplier === 1 &&
      reduceEx.allowed && reduceEx.exemptedReduceOnly &&
      reduceEx.eventBlackoutBand === "EXIT_EXEMPT" && reduceEx.rolloverAuctionBand === "EXIT_EXEMPT" &&
      reduceEx.spreadVelocityBand === "EXIT_EXEMPT" && reduceEx.regimeFlipBand === "EXIT_EXEMPT" &&
      reduceEx.carryBand === null && reduceEx.depthImpactBand === null &&
      reduceEx.effectiveRiskMultiplier === 1 && reduceEx.finalOrderNotionalUsd === 20_000 &&
      reduceEx.evaluatedStages.join(",") === expectedReduceStages &&
      legacy9.allowed && legacy9.evaluatedStages.length === 9 && legacy9.spreadVelocityBand === null && legacy9.regimeFlipBand === null &&
      legacy9.finalOrderNotionalUsd === 20_000
    ) {
      pipe68Passed = true;
      pipe68Detail = `combo15=0.0234375x($15K/0.046875%) svBlk@2 rfBlk@2 svInv=blk stopEx=1.0x@11 reduceOnly=1.0x@6 legacy=9`;
    } else {
      pipe68Detail = JSON.stringify({
        combo15: [combo15.allowed, combo15.evaluatedStages.length, combo15.effectiveRiskMultiplier, combo15.spreadVelocityBand, combo15.regimeFlipBand],
        svBlk: [svBlk.rejectedStage, svBlk.reason, svBlk.evaluatedStages.length],
        rfBlk: [rfBlk.rejectedStage, rfBlk.reason, rfBlk.evaluatedStages.length],
        stopEx: [stopEx.allowed, stopEx.evaluatedStages.length, stopEx.spreadVelocityBand, stopEx.regimeFlipBand],
        reduce: [reduceEx.allowed, reduceEx.evaluatedStages.length, reduceEx.spreadVelocityBand, reduceEx.regimeFlipBand],
      });
    }
  } catch (e) {
    pipe68Detail = e instanceof Error ? e.message : String(e);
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
    {
      id: "spread-regime-15-stage-admission-replay",
      name: "SpreadVelocity + RegimeFlip 15-Stage Admission Pipeline Replay (TS == Kotlin)",
      passed: pipe68Passed,
      durationMs: 0,
      detail: pipe68Detail,
    },
  ];
}
