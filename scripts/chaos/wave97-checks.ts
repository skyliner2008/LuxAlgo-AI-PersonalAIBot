/**
 * Wave 97 deterministic cross-platform risk-sizing parity checks (Checks 113-114+).
 * Wired via `runWave96ParityChecks()` (Wave 97, Cycle 548+).
 */
import {
  evaluateGapShockGuard,
  evaluatePreTradeAdmission,
} from "../../packages/llm-router/src/index.js";
import type { ChaosCheckEntry } from "./replay-checks.js";
import { runWave98ParityChecks } from "./wave98-checks.js";

export async function runWave97ParityChecks(): Promise<ChaosCheckEntry[]> {
  // Check 113: Liquidity-Gap & Price-Jump Shock Guard Parity (TS == Kotlin)
  let gs113Passed = false;
  let gs113Detail = "";
  try {
    const clear = evaluateGapShockGuard({ openPrice: 101.0, prevClose: 100.0, atr: 1.0, baseRiskMultiplier: 0.8 });
    const boundary = evaluateGapShockGuard({ openPrice: 101.5, prevClose: 100.0, atr: 1.0, baseRiskMultiplier: 0.8 });
    const taper = evaluateGapShockGuard({ openPrice: 98.0, prevClose: 100.0, atr: 1.0, baseRiskMultiplier: 0.8 });
    const blocked = evaluateGapShockGuard({ openPrice: 103.0, prevClose: 100.0, atr: 1.0, baseRiskMultiplier: 0.8 });
    const capped = evaluateGapShockGuard({ openPrice: 102.0, prevClose: 100.0, atr: 1.0, taperScale: 1.8 });
    const invPrice = evaluateGapShockGuard({ openPrice: 0, prevClose: 100.0, atr: 1.0 });
    const invAtr = evaluateGapShockGuard({ openPrice: 101.0, prevClose: 100.0, atr: -1.0 });
    const invBounds = evaluateGapShockGuard({ openPrice: 101.0, prevClose: 100.0, atr: 1.0, taperMultiple: 3.0, blockMultiple: 2.0 });
    const reduceEx = evaluateGapShockGuard({ openPrice: 0, prevClose: 0, atr: 0, isReduceOnly: true });
    const stopEx = evaluateGapShockGuard({ openPrice: 200.0, prevClose: 100.0, atr: 1.0, isStopExit: true });
    if (
      clear.allowed && clear.band === "GAP_CLEAR" && clear.reason === null && Math.abs(clear.gapAtrMultiple - 1.0) <= 1e-6 && Math.abs(clear.riskMultiplier - 0.8) <= 1e-6 &&
      boundary.allowed && boundary.band === "GAP_CLEAR" && Math.abs(boundary.gapAtrMultiple - 1.5) <= 1e-6 &&
      taper.allowed && taper.band === "GAP_SHOCK_TAPER_HALF" && taper.reason === "GAP_SHOCK_TAPER" && Math.abs(taper.gapAtrMultiple - 2.0) <= 1e-6 && Math.abs(taper.riskMultiplier - 0.4) <= 1e-6 &&
      !blocked.allowed && blocked.band === "GAP_SHOCK_BLOCKED" && blocked.reason === "GAP_SHOCK_BLOCKED" && Math.abs(blocked.gapAtrMultiple - 3.0) <= 1e-6 && blocked.riskMultiplier === 0 &&
      capped.allowed && capped.scaleFactor === 1.0 &&
      !invPrice.allowed && invPrice.band === "INVALID_GAP_SHOCK_INPUT" && invPrice.reason === "INVALID_GAP_SHOCK_PARAMS" &&
      !invAtr.allowed && invAtr.band === "INVALID_GAP_SHOCK_INPUT" &&
      !invBounds.allowed && invBounds.band === "INVALID_GAP_SHOCK_INPUT" &&
      reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band === "EXIT_EXEMPT" && reduceEx.riskMultiplier === 1.0 &&
      stopEx.allowed && stopEx.exemptedExit && stopEx.band === "EXIT_EXEMPT" && stopEx.riskMultiplier === 1.0
    ) {
      gs113Passed = true;
      gs113Detail = "1.0x=0.8x bound1.5x=ok taper2.0x=0.4x blk3.0x=0x cap1.8->1.0x inv=3xblk exit=1.0x";
    } else {
      gs113Detail = JSON.stringify({ clear, boundary, taper, blocked });
    }
  } catch (e) {
    gs113Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 114: GapShockGuard 37-Stage Admission Pipeline Replay Audit (TS == Kotlin)
  let pipe114Passed = false;
  let pipe114Detail = "";
  try {
    const min = 60_000;
    const hr = 3_600_000;
    const tRollBuf = 1_784_152_320_000;
    const sat1200 = 1_784_376_000_000;
    const ev = (offsetMin: number, dir: "bull" | "bear") => ({ timestampMs: tRollBuf + offsetMin * min, direction: dir });
    const evSat = (offsetMin: number, dir: "bull" | "bear") => ({ timestampMs: sat1200 + offsetMin * min, direction: dir });
    const churnEntry = (offsetMin: number, symbol = "BINANCE:BTCUSDT") => ({ symbol, timestampMs: tRollBuf + offsetMin * min });
    const baseInput = {
      symbol: "BINANCE:BTCUSDT", side: "long" as const, timeframe: "15m",
      entryPrice: 50_000, stopLossPrice: 49_500, takeProfitPrice: 52_000,
      proposedNotionalUsd: 20_000, equity: 100_000, dailyStartEquity: 98_000, intradayHighWaterMark: 100_000,
      baseRiskPerTradePct: 2.0, sessionStartMs: tRollBuf - 3_600_000, nowMs: tRollBuf, quoteTimestampMs: tRollBuf - 1_000,
      profitTargetPct: null,
    };
    const gsClear = { openPrice: 101.0, prevClose: 100.0, atr: 1.0 };
    const gsTaper = { openPrice: 98.0, prevClose: 100.0, atr: 1.0 };
    const gsBlocked = { openPrice: 103.0, prevClose: 100.0, atr: 1.0 };
    const gsInvalid = { openPrice: 0, prevClose: 100.0, atr: 1.0 };
    const expectedSStar = (-170 + Math.sqrt(78_900)) / 200;
    const expectedMult36 = 0.01171875 * expectedSStar * 0.5625 * Math.pow(0.5, 13);
    const full36 = {
      ...baseInput,
      macroEvents: [{ kind: "CPI", timestampMs: tRollBuf + 30 * min }],
      rolloverAuction: { assetClass: "fx" },
      spreadVelocity: { liveSpreadBps: 6.0, baselineSpreadsBps: [2, 2, 2] },
      regimeFlip: { events: [ev(-40, "bull"), ev(-30, "bear"), ev(-20, "bull"), ev(-10, "bear")] },
      volTarget: { realizedAnnualVolPct: 30, targetAnnualVolPct: 15 },
      portfolioVolBudget: { existingPositions: [{ symbol: "BTCUSDT", side: "long" as const, notionalUsd: 20_000, annualVolPct: 50 }], candidate: { symbol: "ETHUSDT", side: "long" as const, notionalUsd: 20_000, annualVolPct: 50 } },
      adaptiveKelly: { winRate: 0.55, payoffRatio: 1.8, closedTrades: 20, drawdownPct: 5.0 },
      lossStreak: { closedTradePnls: [50, -10, 0, -20, -5] },
      weekendGap: {},
      slippageBudget: { entrySlippageBps: 15, exitSlippageBps: 15, expectedTpEdgeBps: 100, roundTripFeeBps: 4 },
      marginBuffer: { postOrderMarginUsedUsd: 65_000, liquidationPrice: 48_000 },
      signalFreshness: { signalTimestampMs: tRollBuf - 180_000 },
      profitLock: { intradayPeakEquity: 100_500 },
      orderChurn: { recentEntries: [churnEntry(-50), churnEntry(-40), churnEntry(-20), churnEntry(-10)] },
      positionHold: { openPositions: [{ symbol: "BINANCE:BTCUSDT", side: "long" as const, openedAtMs: tRollBuf - 60 * hr }] },
      atrShock: { currentAtr: 275, baselineAtrs: [120, 90, 140, 100] },
      directionalBeta: { existingPositions: [{ notionalUsd: 100_000, side: "long" as const, beta: 1.0 }], candidateNotionalUsd: 25_000, candidateSide: "long" as const, candidateBeta: 2.0 },
      volumeParticipation: { rollingBarDollarVolumeUsd: 600_000 },
      sectorCluster: { activeCluster: "CRYPTO_MAJOR", existingPositions: [{ cluster: "CRYPTO_MAJOR", notionalUsd: 30_000 }] },
      tailCvar: { returnsPct: [1.0, -4.0, 0.5, 1.2, -1.0] },
      drawdownVelocity: { peakEquity: 100_000, currentEquity: 96_000, elapsedHours: 2.0 },
      sessionLiquidity: { assetClass: "fx" },
      basisDeviation: { lastPrice: 50_100, markPrice: 50_000 },
      fundingCarry: { signedRateBpsPer8h: 5.0 },
      orderBookImbalance: { bidDepthUsd: 50_000, askDepthUsd: 50_000 },
      carryCost: { assetClass: "crypto" as const, side: "long" as const, expectedHoldHours: 24, expectedTpBps: 80, fundingRateBpsPer8h: 5 },
      depthImpact: { tier: "TIER_3" as const, orderNotionalUsd: 20_000, topOfBookDepthUsd: 100_000, autoCapToMaxDepth: true },
    };
    const combo37 = evaluatePreTradeAdmission({ ...full36, gapShock: gsClear });
    const combo36NoGs = evaluatePreTradeAdmission(full36);
    const gsOnlyTaper = evaluatePreTradeAdmission({ ...baseInput, gapShock: gsTaper });
    const gsBlk = evaluatePreTradeAdmission({ ...baseInput, gapShock: gsBlocked });
    const gsInvBlk = evaluatePreTradeAdmission({ ...baseInput, gapShock: gsInvalid });
    const stopEx = evaluatePreTradeAdmission({ ...baseInput, gapShock: gsInvalid, isStopExit: true });
    const reduceEx = evaluatePreTradeAdmission({
      ...baseInput, symbol: "OANDA:EURUSD", sessionStartMs: sat1200 - 3_600_000, nowMs: sat1200, quoteTimestampMs: sat1200 - 1_000,
      macroEvents: [{ kind: "FOMC", timestampMs: sat1200 }], rolloverAuction: { assetClass: "fx" },
      spreadVelocity: { liveSpreadBps: 10.0, baselineSpreadsBps: [2, 2, 2] },
      regimeFlip: { events: [evSat(-40, "bull"), evSat(-35, "bear"), evSat(-25, "bull"), evSat(-18, "bear"), evSat(-12, "bull"), evSat(-5, "bear")] },
      volTarget: { realizedAnnualVolPct: -5.0 },
      portfolioVolBudget: { existingPositions: [], candidate: { symbol: "ETHUSDT", side: "long", notionalUsd: 10_000, annualVolPct: -5.0 } },
      adaptiveKelly: { winRate: 1.2, payoffRatio: 2.0, closedTrades: 15, drawdownPct: 0.0 },
      lossStreak: { closedTradePnls: [10, Number.NaN] }, weekendGap: {},
      slippageBudget: { entrySlippageBps: Number.NaN, exitSlippageBps: 5, expectedTpEdgeBps: 100 },
      marginBuffer: { postOrderMarginUsedUsd: Number.NaN, liquidationPrice: 48_000 },
      signalFreshness: { signalTimestampMs: Number.NaN }, profitLock: { intradayPeakEquity: Number.NaN },
      orderChurn: { recentEntries: [{ symbol: "BINANCE:BTCUSDT", timestampMs: Number.NaN }] },
      positionHold: { openPositions: [{ symbol: "BINANCE:BTCUSDT", side: "long", openedAtMs: Number.NaN }] },
      atrShock: { currentAtr: Number.NaN, baselineAtrs: [100, 100, 100] },
      directionalBeta: { existingPositions: [{ notionalUsd: 10_000, side: "long", beta: Number.NaN }], candidateNotionalUsd: 10_000, candidateSide: "long" },
      volumeParticipation: { rollingBarDollarVolumeUsd: 0 }, sectorCluster: { activeCluster: "   ", existingPositions: [] },
      tailCvar: { returnsPct: [Number.NaN] }, drawdownVelocity: { peakEquity: 0, currentEquity: 90_000, elapsedHours: 1.0 },
      sessionLiquidity: { assetClass: "   " }, basisDeviation: { lastPrice: Number.NaN, markPrice: 50_000 },
      fundingCarry: { signedRateBpsPer8h: Number.NaN }, orderBookImbalance: { bidDepthUsd: 0, askDepthUsd: 0 },
      gapShock: gsInvalid,
      carryCost: { assetClass: "fx", side: "long", expectedHoldHours: 24, expectedTpBps: 25, overnightSwapBpsPerNight: 4, isTripleSwapDay: true },
      depthImpact: { tier: "TIER_3", orderNotionalUsd: 20_000, topOfBookDepthUsd: 0 },
      isReduceOnly: true,
    });
    const legacy9 = evaluatePreTradeAdmission(baseInput);
    if (
      combo37.allowed && combo37.evaluatedStages.length === 37 && combo37.gapShockBand === "GAP_CLEAR" &&
      Math.abs(combo37.finalOrderNotionalUsd - 20_000 * expectedSStar) <= 1e-6 &&
      Math.abs(combo37.effectiveRiskMultiplier - expectedMult36) <= 1e-6 &&
      combo36NoGs.allowed && combo36NoGs.evaluatedStages.length === 36 && combo36NoGs.gapShockBand === null &&
      gsOnlyTaper.allowed && gsOnlyTaper.evaluatedStages.length === 10 && gsOnlyTaper.gapShockBand === "GAP_SHOCK_TAPER_HALF" && Math.abs(gsOnlyTaper.effectiveRiskPerTradePct - 1.0) <= 1e-6 &&
      !gsBlk.allowed && gsBlk.rejectedStage === "GAP_SHOCK" && gsBlk.reason === "GAP_SHOCK_BLOCKED" && gsBlk.evaluatedStages.length === 2 && gsBlk.finalOrderNotionalUsd === 0 &&
      !gsInvBlk.allowed && gsInvBlk.rejectedStage === "GAP_SHOCK" && gsInvBlk.reason === "INVALID_GAP_SHOCK_PARAMS" && gsInvBlk.evaluatedStages.length === 2 &&
      stopEx.allowed && stopEx.evaluatedStages.length === 10 && stopEx.gapShockBand === "EXIT_EXEMPT" && stopEx.effectiveRiskMultiplier === 1.0 &&
      reduceEx.allowed && reduceEx.exemptedReduceOnly && reduceEx.gapShockBand === "EXIT_EXEMPT" && reduceEx.carryBand === null && reduceEx.depthImpactBand === null &&
      reduceEx.effectiveRiskMultiplier === 1.0 && reduceEx.finalOrderNotionalUsd === 20_000 && reduceEx.evaluatedStages.length === 28 &&
      legacy9.allowed && legacy9.evaluatedStages.length === 9 && legacy9.gapShockBand === null
    ) {
      pipe114Passed = true;
      pipe114Detail = `combo37=${expectedMult36.toFixed(6)}x($${(20_000 * expectedSStar).toFixed(2)}) taper=1.0%@10 blk/inv=blk@2 stopEx=1.0x@10 reduceOnly=1.0x@28 compat=9/36`;
    } else {
      pipe114Detail = JSON.stringify({ combo37: combo37.evaluatedStages.length, gsBlk: gsBlk.reason, reduce: reduceEx.evaluatedStages.length });
    }
  } catch (e) {
    pipe114Detail = e instanceof Error ? e.message : String(e);
  }

  return [
    {
      id: "gap-shock-guard-parity",
      name: "Liquidity-Gap & Price-Jump Shock Guard Parity (TS == Kotlin)",
      passed: gs113Passed,
      durationMs: 0,
      detail: gs113Detail,
    },
    {
      id: "gap-shock-37-stage-admission-replay",
      name: "GapShockGuard 37-Stage Admission Pipeline Replay Audit (TS == Kotlin)",
      passed: pipe114Passed,
      durationMs: 0,
      detail: pipe114Detail,
    },
    ...(await runWave98ParityChecks()),
  ];
}
