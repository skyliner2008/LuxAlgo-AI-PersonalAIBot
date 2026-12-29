/**
 * Wave 93 deterministic cross-platform risk-sizing parity checks (Checks 105+).
 * Wired via `runWave91ParityChecks()` (Wave 93, Cycle 526+).
 */
import {
  evaluateBasisDeviationGuard,
  evaluateFundingCarryGuard,
  evaluatePreTradeAdmission,
  evaluateSessionLiquidityGuard,
} from "../../packages/llm-router/src/index.js";
import type { ChaosCheckEntry } from "./replay-checks.js";
import { runWave96ParityChecks } from "./wave96-checks.js";

export async function runWave93ParityChecks(): Promise<ChaosCheckEntry[]> {
  // Check 105: Session-Liquidity & Off-Hours Rollover Guard Parity (TS == Kotlin)
  let sl105Passed = false;
  let sl105Detail = "";
  try {
    const day0 = 1_784_073_600_000; // 2026-07-15T00:00:00Z
    const min = 60_000;
    const cryptoRoll = evaluateSessionLiquidityGuard({ assetClass: "crypto", nowMs: day0 + (22 * 60 + 5) * min, baseRiskMultiplier: 0.8 });
    const fxLiquid = evaluateSessionLiquidityGuard({ assetClass: "fx", nowMs: day0 + 14 * 60 * min, baseRiskMultiplier: 0.8 });
    const fxThin = evaluateSessionLiquidityGuard({ assetClass: "fx", nowMs: day0 + (2 * 60 + 30) * min, baseRiskMultiplier: 0.8 });
    const fxRollBlk = evaluateSessionLiquidityGuard({ assetClass: "metals", nowMs: day0 + 22 * 60 * min, baseRiskMultiplier: 0.8 });
    const capped = evaluateSessionLiquidityGuard({ assetClass: "equity", nowMs: day0 + 23 * 60 * min, taperScale: 1.8 });
    const invTime = evaluateSessionLiquidityGuard({ assetClass: "fx", nowMs: Number.NaN });
    const invAsset = evaluateSessionLiquidityGuard({ assetClass: "   ", nowMs: day0 + 60 * min });
    const reduceEx = evaluateSessionLiquidityGuard({ assetClass: "", nowMs: 0, isReduceOnly: true });
    const stopEx = evaluateSessionLiquidityGuard({ assetClass: "fx", nowMs: day0 + 22 * 60 * min, isStopExit: true });
    if (
      cryptoRoll.allowed && cryptoRoll.band === "CRYPTO_24_7_EXEMPT" && cryptoRoll.minuteOfDayUtc === 1325 && Math.abs(cryptoRoll.riskMultiplier - 0.8) <= 1e-6 &&
      fxLiquid.allowed && fxLiquid.band === "LIQUID_SESSION_CLEAR" && fxLiquid.minuteOfDayUtc === 840 && Math.abs(fxLiquid.riskMultiplier - 0.8) <= 1e-6 &&
      fxThin.allowed && fxThin.band === "THIN_SESSION_TAPER_HALF" && fxThin.reason === "THIN_SESSION_TAPER" && fxThin.minuteOfDayUtc === 150 && Math.abs(fxThin.riskMultiplier - 0.4) <= 1e-6 &&
      !fxRollBlk.allowed && fxRollBlk.band === "ROLLOVER_LIQUIDITY_BLOCKED" && fxRollBlk.reason === "ROLLOVER_LIQUIDITY_BLOCKED" && fxRollBlk.riskMultiplier === 0 &&
      capped.allowed && capped.scaleFactor === 1.0 &&
      !invTime.allowed && invTime.band === "INVALID_SESSION_LIQUIDITY_INPUT" &&
      !invAsset.allowed && invAsset.band === "INVALID_SESSION_LIQUIDITY_INPUT" &&
      reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band === "EXIT_EXEMPT" && reduceEx.riskMultiplier === 1.0 &&
      stopEx.allowed && stopEx.exemptedExit && stopEx.band === "EXIT_EXEMPT" && stopEx.riskMultiplier === 1.0
    ) {
      sl105Passed = true;
      sl105Detail = "crypto=0.8x liq14h=0.8x thin02:30=0.4x roll22h=0x cap1.8->1.0x inv=2xblk exit=1.0x";
    } else {
      sl105Detail = JSON.stringify({ cryptoRoll, fxLiquid, fxThin, fxRollBlk });
    }
  } catch (e) {
    sl105Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 106: SessionLiquidityGuard 33-Stage Admission Pipeline Replay Audit (TS == Kotlin)
  let pipe106Passed = false;
  let pipe106Detail = "";
  try {
    const min = 60_000;
    const hr = 3_600_000;
    const tRollBuf = 1_784_152_320_000; // 2026-07-15T21:52:00Z (liquid clear 1312)
    const tRollThin = 1_784_082_600_000; // 2026-07-15T02:30:00Z (thin 150)
    const tRollBlk = 1_784_152_800_000; // 2026-07-15T22:00:00Z (rollover 1320)
    const sat1200 = 1_784_376_000_000;
    const ev = (offsetMin: number, dir: "bull" | "bear") => ({ timestampMs: tRollBuf + offsetMin * min, direction: dir });
    const evSat = (offsetMin: number, dir: "bull" | "bear") => ({ timestampMs: sat1200 + offsetMin * min, direction: dir });
    const churnEntry = (offsetMin: number, symbol = "BINANCE:BTCUSDT") => ({ symbol, timestampMs: tRollBuf + offsetMin * min });
    const baseInput = {
      symbol: "BINANCE:BTCUSDT", side: "long" as const, timeframe: "15m",
      entryPrice: 50_000, stopLossPrice: 49_500, takeProfitPrice: 52_000,
      proposedNotionalUsd: 20_000, equity: 100_000, dailyStartEquity: 98_000,
      intradayHighWaterMark: 100_000, baseRiskPerTradePct: 2.0,
      sessionStartMs: tRollBuf - 3_600_000, nowMs: tRollBuf, quoteTimestampMs: tRollBuf - 1_000,
      profitTargetPct: null,
    };
    const slFx = { assetClass: "fx" };
    const slInvalid = { assetClass: "   " };
    const expectedSStar = (-170 + Math.sqrt(78_900)) / 200;
    const expectedMult32 = 0.01171875 * expectedSStar * 0.5625 * Math.pow(0.5, 13);
    const full32 = {
      ...baseInput,
      macroEvents: [{ kind: "CPI" as const, timestampMs: tRollBuf + 30 * min }],
      rolloverAuction: { assetClass: "fx" as const },
      spreadVelocity: { liveSpreadBps: 6.0, baselineSpreadsBps: [2, 2, 2] },
      regimeFlip: { events: [ev(-40, "bull"), ev(-30, "bear"), ev(-20, "bull"), ev(-10, "bear")] },
      volTarget: { realizedAnnualVolPct: 30.0, targetAnnualVolPct: 15.0 },
      portfolioVolBudget: {
        existingPositions: [{ symbol: "BTCUSDT", side: "long" as const, notionalUsd: 20_000, annualVolPct: 50.0 }],
        candidate: { symbol: "ETHUSDT", side: "long" as const, notionalUsd: 20_000, annualVolPct: 50.0 },
      },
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
      carryCost: { assetClass: "crypto" as const, side: "long" as const, expectedHoldHours: 24, expectedTpBps: 80, fundingRateBpsPer8h: 5 },
      depthImpact: { tier: "TIER_3" as const, orderNotionalUsd: 20_000, topOfBookDepthUsd: 100_000, autoCapToMaxDepth: true },
    };
    const combo33 = evaluatePreTradeAdmission({ ...full32, sessionLiquidity: slFx });
    const combo32NoSl = evaluatePreTradeAdmission(full32);
    const slOnlyThin = evaluatePreTradeAdmission({ ...baseInput, sessionStartMs: tRollThin - 3_600_000, nowMs: tRollThin, quoteTimestampMs: tRollThin - 1_000, sessionLiquidity: slFx });
    const slBlk = evaluatePreTradeAdmission({ ...baseInput, sessionStartMs: tRollBlk - 3_600_000, nowMs: tRollBlk, quoteTimestampMs: tRollBlk - 1_000, sessionLiquidity: slFx });
    const slInvBlk = evaluatePreTradeAdmission({ ...baseInput, sessionLiquidity: slInvalid });
    const stopEx = evaluatePreTradeAdmission({ ...baseInput, sessionLiquidity: slInvalid, isStopExit: true });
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
      sessionLiquidity: slInvalid,
      carryCost: { assetClass: "fx", side: "long", expectedHoldHours: 24, expectedTpBps: 25, overnightSwapBpsPerNight: 4, isTripleSwapDay: true },
      depthImpact: { tier: "TIER_3", orderNotionalUsd: 20_000, topOfBookDepthUsd: 0 },
      isReduceOnly: true,
    });
    const legacy9 = evaluatePreTradeAdmission(baseInput);
    if (
      combo33.allowed && combo33.evaluatedStages.length === 33 && combo33.sessionLiquidityBand === "LIQUID_SESSION_CLEAR" &&
      Math.abs(combo33.finalOrderNotionalUsd - 20_000 * expectedSStar) <= 1e-6 &&
      Math.abs(combo33.effectiveRiskMultiplier - expectedMult32) <= 1e-6 &&
      combo32NoSl.allowed && combo32NoSl.evaluatedStages.length === 32 && combo32NoSl.sessionLiquidityBand === null &&
      slOnlyThin.allowed && slOnlyThin.evaluatedStages.length === 10 && slOnlyThin.sessionLiquidityBand === "THIN_SESSION_TAPER_HALF" && Math.abs(slOnlyThin.effectiveRiskPerTradePct - 1.0) <= 1e-6 &&
      !slBlk.allowed && slBlk.rejectedStage === "SESSION_LIQUIDITY" && slBlk.reason === "ROLLOVER_LIQUIDITY_BLOCKED" && slBlk.evaluatedStages.length === 2 && slBlk.finalOrderNotionalUsd === 0 &&
      !slInvBlk.allowed && slInvBlk.rejectedStage === "SESSION_LIQUIDITY" && slInvBlk.reason === "INVALID_SESSION_LIQUIDITY_PARAMS" && slInvBlk.evaluatedStages.length === 2 &&
      stopEx.allowed && stopEx.evaluatedStages.length === 10 && stopEx.sessionLiquidityBand === "EXIT_EXEMPT" && stopEx.effectiveRiskMultiplier === 1.0 &&
      reduceEx.allowed && reduceEx.exemptedReduceOnly && reduceEx.sessionLiquidityBand === "EXIT_EXEMPT" && reduceEx.carryBand === null && reduceEx.depthImpactBand === null &&
      reduceEx.effectiveRiskMultiplier === 1.0 && reduceEx.finalOrderNotionalUsd === 20_000 && reduceEx.evaluatedStages.length === 24 &&
      legacy9.allowed && legacy9.evaluatedStages.length === 9 && legacy9.sessionLiquidityBand === null
    ) {
      pipe106Passed = true;
      pipe106Detail = `combo33=${expectedMult32.toFixed(6)}x($${(20_000 * expectedSStar).toFixed(2)}) thin=1.0%@10 blk/inv=blk@2 stopEx=1.0x@10 reduceOnly=1.0x@24 compat=9/32`;
    } else {
      pipe106Detail = JSON.stringify({ combo33: combo33.evaluatedStages.length, slBlk: slBlk.reason, reduce: reduceEx.evaluatedStages.length });
    }
  } catch (e) {
    pipe106Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 107: Basis-Deviation & Mark-vs-Last Dislocation Guard Parity (TS == Kotlin)
  let bd107Passed = false;
  let bd107Detail = "";
  try {
    const clear = evaluateBasisDeviationGuard({ lastPrice: 50_100, markPrice: 50_000, baseRiskMultiplier: 0.8 });
    const exactBoundary = evaluateBasisDeviationGuard({ lastPrice: 50_125, markPrice: 50_000, baseRiskMultiplier: 0.8 });
    const taper = evaluateBasisDeviationGuard({ lastPrice: 49_750, markPrice: 50_000, baseRiskMultiplier: 0.8 });
    const blocked = evaluateBasisDeviationGuard({ lastPrice: 50_450, markPrice: 50_000, baseRiskMultiplier: 0.8 });
    const capped = evaluateBasisDeviationGuard({ lastPrice: 50_250, markPrice: 50_000, taperScale: 1.8 });
    const invPrice = evaluateBasisDeviationGuard({ lastPrice: Number.NaN, markPrice: 50_000 });
    const invMark = evaluateBasisDeviationGuard({ lastPrice: 50_000, markPrice: 0 });
    const invBounds = evaluateBasisDeviationGuard({ lastPrice: 50_000, markPrice: 50_000, taperBps: 80, blockBps: 50 });
    const reduceEx = evaluateBasisDeviationGuard({ lastPrice: 0, markPrice: 0, isReduceOnly: true });
    const stopEx = evaluateBasisDeviationGuard({ lastPrice: 51_000, markPrice: 50_000, isStopExit: true });
    if (
      clear.allowed && clear.band === "BASIS_ALIGNED_CLEAR" && clear.reason === null && Math.abs(clear.basisBps - 20) <= 1e-6 && Math.abs(clear.riskMultiplier - 0.8) <= 1e-6 &&
      exactBoundary.allowed && exactBoundary.band === "BASIS_ALIGNED_CLEAR" && Math.abs(exactBoundary.basisBps - 25) <= 1e-6 &&
      taper.allowed && taper.band === "BASIS_DEVIATION_TAPER_HALF" && taper.reason === "BASIS_DEVIATION_TAPER" && Math.abs(taper.basisBps - 50) <= 1e-6 && Math.abs(taper.riskMultiplier - 0.4) <= 1e-6 &&
      !blocked.allowed && blocked.band === "BASIS_DISLOCATION_BLOCKED" && blocked.reason === "BASIS_DISLOCATION_BLOCKED" && Math.abs(blocked.basisBps - 90) <= 1e-6 && blocked.riskMultiplier === 0 &&
      capped.allowed && capped.scaleFactor === 1.0 &&
      !invPrice.allowed && invPrice.band === "INVALID_BASIS_DEVIATION_INPUT" && invPrice.reason === "INVALID_BASIS_DEVIATION_PARAMS" &&
      !invMark.allowed && invMark.band === "INVALID_BASIS_DEVIATION_INPUT" &&
      !invBounds.allowed && invBounds.band === "INVALID_BASIS_DEVIATION_INPUT" &&
      reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band === "EXIT_EXEMPT" && reduceEx.riskMultiplier === 1.0 &&
      stopEx.allowed && stopEx.exemptedExit && stopEx.band === "EXIT_EXEMPT" && stopEx.riskMultiplier === 1.0
    ) {
      bd107Passed = true;
      bd107Detail = "clear20bp=0.8x bound25bp=ok taper50bp=0.4x blk90bp=0x cap1.8->1.0x inv=3xblk exit=1.0x";
    } else {
      bd107Detail = JSON.stringify({ clear, taper, blocked });
    }
  } catch (e) {
    bd107Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 108: BasisDeviationGuard 34-Stage Admission Pipeline Replay Audit (TS == Kotlin)
  let pipe108Passed = false;
  let pipe108Detail = "";
  try {
    const min = 60_000;
    const hr = 3_600_000;
    const tRollBuf = 1_784_152_320_000; // 2026-07-15T21:52:00Z
    const sat1200 = 1_784_376_000_000;
    const ev = (offsetMin: number, dir: "bull" | "bear") => ({ timestampMs: tRollBuf + offsetMin * min, direction: dir });
    const evSat = (offsetMin: number, dir: "bull" | "bear") => ({ timestampMs: sat1200 + offsetMin * min, direction: dir });
    const churnEntry = (offsetMin: number, symbol = "BINANCE:BTCUSDT") => ({ symbol, timestampMs: tRollBuf + offsetMin * min });
    const baseInput = {
      symbol: "BINANCE:BTCUSDT", side: "long" as const, timeframe: "15m",
      entryPrice: 50_000, stopLossPrice: 49_500, takeProfitPrice: 52_000,
      proposedNotionalUsd: 20_000, equity: 100_000, dailyStartEquity: 98_000,
      intradayHighWaterMark: 100_000, baseRiskPerTradePct: 2.0,
      sessionStartMs: tRollBuf - 3_600_000, nowMs: tRollBuf, quoteTimestampMs: tRollBuf - 1_000,
      profitTargetPct: null,
    };
    const bdClear = { lastPrice: 50_100, markPrice: 50_000 };
    const bdTaper = { lastPrice: 49_750, markPrice: 50_000 };
    const bdBlocked = { lastPrice: 50_450, markPrice: 50_000 };
    const bdInvalid = { lastPrice: Number.NaN, markPrice: 50_000 };
    const expectedSStar = (-170 + Math.sqrt(78_900)) / 200;
    const expectedMult33 = 0.01171875 * expectedSStar * 0.5625 * Math.pow(0.5, 13);
    const full33 = {
      ...baseInput,
      macroEvents: [{ kind: "CPI" as const, timestampMs: tRollBuf + 30 * min }],
      rolloverAuction: { assetClass: "fx" as const },
      spreadVelocity: { liveSpreadBps: 6.0, baselineSpreadsBps: [2, 2, 2] },
      regimeFlip: { events: [ev(-40, "bull"), ev(-30, "bear"), ev(-20, "bull"), ev(-10, "bear")] },
      volTarget: { realizedAnnualVolPct: 30.0, targetAnnualVolPct: 15.0 },
      portfolioVolBudget: {
        existingPositions: [{ symbol: "BTCUSDT", side: "long" as const, notionalUsd: 20_000, annualVolPct: 50.0 }],
        candidate: { symbol: "ETHUSDT", side: "long" as const, notionalUsd: 20_000, annualVolPct: 50.0 },
      },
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
      carryCost: { assetClass: "crypto" as const, side: "long" as const, expectedHoldHours: 24, expectedTpBps: 80, fundingRateBpsPer8h: 5 },
      depthImpact: { tier: "TIER_3" as const, orderNotionalUsd: 20_000, topOfBookDepthUsd: 100_000, autoCapToMaxDepth: true },
    };
    const combo34 = evaluatePreTradeAdmission({ ...full33, basisDeviation: bdClear });
    const combo33NoBd = evaluatePreTradeAdmission(full33);
    const bdOnlyTaper = evaluatePreTradeAdmission({ ...baseInput, basisDeviation: bdTaper });
    const bdBlk = evaluatePreTradeAdmission({ ...baseInput, basisDeviation: bdBlocked });
    const bdInvBlk = evaluatePreTradeAdmission({ ...baseInput, basisDeviation: bdInvalid });
    const stopEx = evaluatePreTradeAdmission({ ...baseInput, basisDeviation: bdInvalid, isStopExit: true });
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
      sessionLiquidity: { assetClass: "   " }, basisDeviation: bdInvalid,
      carryCost: { assetClass: "fx", side: "long", expectedHoldHours: 24, expectedTpBps: 25, overnightSwapBpsPerNight: 4, isTripleSwapDay: true },
      depthImpact: { tier: "TIER_3", orderNotionalUsd: 20_000, topOfBookDepthUsd: 0 },
      isReduceOnly: true,
    });
    const legacy9 = evaluatePreTradeAdmission(baseInput);
    if (
      combo34.allowed && combo34.evaluatedStages.length === 34 && combo34.basisDeviationBand === "BASIS_ALIGNED_CLEAR" &&
      Math.abs(combo34.finalOrderNotionalUsd - 20_000 * expectedSStar) <= 1e-6 &&
      Math.abs(combo34.effectiveRiskMultiplier - expectedMult33) <= 1e-6 &&
      combo33NoBd.allowed && combo33NoBd.evaluatedStages.length === 33 && combo33NoBd.basisDeviationBand === null &&
      bdOnlyTaper.allowed && bdOnlyTaper.evaluatedStages.length === 10 && bdOnlyTaper.basisDeviationBand === "BASIS_DEVIATION_TAPER_HALF" && Math.abs(bdOnlyTaper.effectiveRiskPerTradePct - 1.0) <= 1e-6 &&
      !bdBlk.allowed && bdBlk.rejectedStage === "BASIS_DEVIATION" && bdBlk.reason === "BASIS_DISLOCATION_BLOCKED" && bdBlk.evaluatedStages.length === 2 && bdBlk.finalOrderNotionalUsd === 0 &&
      !bdInvBlk.allowed && bdInvBlk.rejectedStage === "BASIS_DEVIATION" && bdInvBlk.reason === "INVALID_BASIS_DEVIATION_PARAMS" && bdInvBlk.evaluatedStages.length === 2 &&
      stopEx.allowed && stopEx.evaluatedStages.length === 10 && stopEx.basisDeviationBand === "EXIT_EXEMPT" && stopEx.effectiveRiskMultiplier === 1.0 &&
      reduceEx.allowed && reduceEx.exemptedReduceOnly && reduceEx.basisDeviationBand === "EXIT_EXEMPT" && reduceEx.carryBand === null && reduceEx.depthImpactBand === null &&
      reduceEx.effectiveRiskMultiplier === 1.0 && reduceEx.finalOrderNotionalUsd === 20_000 && reduceEx.evaluatedStages.length === 25 &&
      legacy9.allowed && legacy9.evaluatedStages.length === 9 && legacy9.basisDeviationBand === null
    ) {
      pipe108Passed = true;
      pipe108Detail = `combo34=${expectedMult33.toFixed(6)}x($${(20_000 * expectedSStar).toFixed(2)}) taper=1.0%@10 blk/inv=blk@2 stopEx=1.0x@10 reduceOnly=1.0x@25 compat=9/33`;
    } else {
      pipe108Detail = JSON.stringify({ combo34: combo34.evaluatedStages.length, bdBlk: bdBlk.reason, reduce: reduceEx.evaluatedStages.length });
    }
  } catch (e) {
    pipe108Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 109: Funding-Rate Carry & Borrow-Cost Guard Parity (TS == Kotlin)
  let fc109Passed = false;
  let fc109Detail = "";
  try {
    const longClear = evaluateFundingCarryGuard({ side: "long", signedRateBpsPer8h: 5, baseRiskMultiplier: 0.8 });
    const shortEarned = evaluateFundingCarryGuard({ side: "short", signedRateBpsPer8h: 25, baseRiskMultiplier: 0.8 });
    const longTaper = evaluateFundingCarryGuard({ side: "long", signedRateBpsPer8h: 15, baseRiskMultiplier: 0.8 });
    const shortBlocked = evaluateFundingCarryGuard({ side: "short", signedRateBpsPer8h: -35, baseRiskMultiplier: 0.8 });
    const capped = evaluateFundingCarryGuard({ side: "long", signedRateBpsPer8h: 20, taperScale: 1.8 });
    const invSide = evaluateFundingCarryGuard({ side: "flat" as "long", signedRateBpsPer8h: 5 });
    const invRate = evaluateFundingCarryGuard({ side: "long", signedRateBpsPer8h: Number.NaN });
    const invBounds = evaluateFundingCarryGuard({ side: "long", signedRateBpsPer8h: 5, taperBps: 40, blockBps: 20 });
    const reduceEx = evaluateFundingCarryGuard({ side: "" as "long", signedRateBpsPer8h: Number.NaN, isReduceOnly: true });
    const stopEx = evaluateFundingCarryGuard({ side: "long", signedRateBpsPer8h: 50, isStopExit: true });
    if (
      longClear.allowed && longClear.band === "CARRY_CLEAR" && longClear.reason === null && Math.abs(longClear.riskMultiplier - 0.8) <= 1e-6 &&
      shortEarned.allowed && shortEarned.band === "CARRY_CLEAR" && Math.abs(shortEarned.adverseCarryBps - (-25)) <= 1e-6 && Math.abs(shortEarned.riskMultiplier - 0.8) <= 1e-6 &&
      longTaper.allowed && longTaper.band === "ADVERSE_CARRY_TAPER_HALF" && longTaper.reason === "ADVERSE_CARRY_TAPER" && Math.abs(longTaper.riskMultiplier - 0.4) <= 1e-6 &&
      !shortBlocked.allowed && shortBlocked.band === "EXTREME_CARRY_BLOCKED" && shortBlocked.reason === "EXTREME_CARRY_BLOCKED" && shortBlocked.riskMultiplier === 0 &&
      capped.allowed && capped.scaleFactor === 1.0 &&
      !invSide.allowed && invSide.band === "INVALID_FUNDING_CARRY_INPUT" && invSide.reason === "INVALID_FUNDING_CARRY_PARAMS" &&
      !invRate.allowed && invRate.band === "INVALID_FUNDING_CARRY_INPUT" &&
      !invBounds.allowed && invBounds.band === "INVALID_FUNDING_CARRY_INPUT" &&
      reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band === "EXIT_EXEMPT" && reduceEx.riskMultiplier === 1.0 &&
      stopEx.allowed && stopEx.exemptedExit && stopEx.band === "EXIT_EXEMPT" && stopEx.riskMultiplier === 1.0
    ) {
      fc109Passed = true;
      fc109Detail = "L5=0.8x S+25=0.8x(earn) L15=0.4x S-35=0x cap1.8->1.0x inv=3xblk exit=1.0x";
    } else {
      fc109Detail = JSON.stringify({ longClear, shortEarned, longTaper, shortBlocked });
    }
  } catch (e) {
    fc109Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 110: FundingCarryGuard 35-Stage Admission Pipeline Replay Audit (TS == Kotlin)
  let pipe110Passed = false;
  let pipe110Detail = "";
  try {
    const min = 60_000;
    const hr = 3_600_000;
    const tRollBuf = 1_784_152_320_000; // 2026-07-15T21:52:00Z
    const sat1200 = 1_784_376_000_000;
    const ev = (offsetMin: number, dir: "bull" | "bear") => ({ timestampMs: tRollBuf + offsetMin * min, direction: dir });
    const evSat = (offsetMin: number, dir: "bull" | "bear") => ({ timestampMs: sat1200 + offsetMin * min, direction: dir });
    const churnEntry = (offsetMin: number, symbol = "BINANCE:BTCUSDT") => ({ symbol, timestampMs: tRollBuf + offsetMin * min });
    const baseInput = {
      symbol: "BINANCE:BTCUSDT", side: "long" as const, timeframe: "15m",
      entryPrice: 50_000, stopLossPrice: 49_500, takeProfitPrice: 52_000,
      proposedNotionalUsd: 20_000, equity: 100_000, dailyStartEquity: 98_000,
      intradayHighWaterMark: 100_000, baseRiskPerTradePct: 2.0,
      sessionStartMs: tRollBuf - 3_600_000, nowMs: tRollBuf, quoteTimestampMs: tRollBuf - 1_000,
      profitTargetPct: null,
    };
    const fcClear = { signedRateBpsPer8h: 5 };
    const fcTaper = { signedRateBpsPer8h: 15 };
    const fcBlocked = { signedRateBpsPer8h: 35 };
    const fcInvalid = { signedRateBpsPer8h: Number.NaN };
    const expectedSStar = (-170 + Math.sqrt(78_900)) / 200;
    const expectedMult34 = 0.01171875 * expectedSStar * 0.5625 * Math.pow(0.5, 13);
    const full34 = {
      ...baseInput,
      macroEvents: [{ kind: "CPI" as const, timestampMs: tRollBuf + 30 * min }],
      rolloverAuction: { assetClass: "fx" as const },
      spreadVelocity: { liveSpreadBps: 6.0, baselineSpreadsBps: [2, 2, 2] },
      regimeFlip: { events: [ev(-40, "bull"), ev(-30, "bear"), ev(-20, "bull"), ev(-10, "bear")] },
      volTarget: { realizedAnnualVolPct: 30.0, targetAnnualVolPct: 15.0 },
      portfolioVolBudget: {
        existingPositions: [{ symbol: "BTCUSDT", side: "long" as const, notionalUsd: 20_000, annualVolPct: 50.0 }],
        candidate: { symbol: "ETHUSDT", side: "long" as const, notionalUsd: 20_000, annualVolPct: 50.0 },
      },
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
      carryCost: { assetClass: "crypto" as const, side: "long" as const, expectedHoldHours: 24, expectedTpBps: 80, fundingRateBpsPer8h: 5 },
      depthImpact: { tier: "TIER_3" as const, orderNotionalUsd: 20_000, topOfBookDepthUsd: 100_000, autoCapToMaxDepth: true },
    };
    const combo35 = evaluatePreTradeAdmission({ ...full34, fundingCarry: fcClear });
    const combo34NoFc = evaluatePreTradeAdmission(full34);
    const fcOnlyTaper = evaluatePreTradeAdmission({ ...baseInput, fundingCarry: fcTaper });
    const fcBlk = evaluatePreTradeAdmission({ ...baseInput, fundingCarry: fcBlocked });
    const fcInvBlk = evaluatePreTradeAdmission({ ...baseInput, fundingCarry: fcInvalid });
    const stopEx = evaluatePreTradeAdmission({ ...baseInput, fundingCarry: fcInvalid, isStopExit: true });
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
      fundingCarry: fcInvalid,
      carryCost: { assetClass: "fx", side: "long", expectedHoldHours: 24, expectedTpBps: 25, overnightSwapBpsPerNight: 4, isTripleSwapDay: true },
      depthImpact: { tier: "TIER_3", orderNotionalUsd: 20_000, topOfBookDepthUsd: 0 },
      isReduceOnly: true,
    });
    const legacy9 = evaluatePreTradeAdmission(baseInput);
    if (
      combo35.allowed && combo35.evaluatedStages.length === 35 && combo35.fundingCarryBand === "CARRY_CLEAR" &&
      Math.abs(combo35.finalOrderNotionalUsd - 20_000 * expectedSStar) <= 1e-6 &&
      Math.abs(combo35.effectiveRiskMultiplier - expectedMult34) <= 1e-6 &&
      combo34NoFc.allowed && combo34NoFc.evaluatedStages.length === 34 && combo34NoFc.fundingCarryBand === null &&
      fcOnlyTaper.allowed && fcOnlyTaper.evaluatedStages.length === 10 && fcOnlyTaper.fundingCarryBand === "ADVERSE_CARRY_TAPER_HALF" && Math.abs(fcOnlyTaper.effectiveRiskPerTradePct - 1.0) <= 1e-6 &&
      !fcBlk.allowed && fcBlk.rejectedStage === "FUNDING_CARRY" && fcBlk.reason === "EXTREME_CARRY_BLOCKED" && fcBlk.evaluatedStages.length === 2 && fcBlk.finalOrderNotionalUsd === 0 &&
      !fcInvBlk.allowed && fcInvBlk.rejectedStage === "FUNDING_CARRY" && fcInvBlk.reason === "INVALID_FUNDING_CARRY_PARAMS" && fcInvBlk.evaluatedStages.length === 2 &&
      stopEx.allowed && stopEx.evaluatedStages.length === 10 && stopEx.fundingCarryBand === "EXIT_EXEMPT" && stopEx.effectiveRiskMultiplier === 1.0 &&
      reduceEx.allowed && reduceEx.exemptedReduceOnly && reduceEx.fundingCarryBand === "EXIT_EXEMPT" && reduceEx.carryBand === null && reduceEx.depthImpactBand === null &&
      reduceEx.effectiveRiskMultiplier === 1.0 && reduceEx.finalOrderNotionalUsd === 20_000 && reduceEx.evaluatedStages.length === 26 &&
      legacy9.allowed && legacy9.evaluatedStages.length === 9 && legacy9.fundingCarryBand === null
    ) {
      pipe110Passed = true;
      pipe110Detail = `combo35=${expectedMult34.toFixed(6)}x($${(20_000 * expectedSStar).toFixed(2)}) taper=1.0%@10 blk/inv=blk@2 stopEx=1.0x@10 reduceOnly=1.0x@26 compat=9/34`;
    } else {
      pipe110Detail = JSON.stringify({ combo35: combo35.evaluatedStages.length, fcBlk: fcBlk.reason, reduce: reduceEx.evaluatedStages.length });
    }
  } catch (e) {
    pipe110Detail = e instanceof Error ? e.message : String(e);
  }

  return [
    {
      id: "session-liquidity-guard-parity",
      name: "Session-Liquidity & Off-Hours Rollover Guard Parity (TS == Kotlin)",
      passed: sl105Passed,
      durationMs: 0,
      detail: sl105Detail,
    },
    {
      id: "session-liquidity-33-stage-admission-replay",
      name: "SessionLiquidityGuard 33-Stage Admission Pipeline Replay Audit (TS == Kotlin)",
      passed: pipe106Passed,
      durationMs: 0,
      detail: pipe106Detail,
    },
    {
      id: "basis-deviation-guard-parity",
      name: "Basis-Deviation & Mark-vs-Last Dislocation Guard Parity (TS == Kotlin)",
      passed: bd107Passed,
      durationMs: 0,
      detail: bd107Detail,
    },
    {
      id: "basis-deviation-34-stage-admission-replay",
      name: "BasisDeviationGuard 34-Stage Admission Pipeline Replay Audit (TS == Kotlin)",
      passed: pipe108Passed,
      durationMs: 0,
      detail: pipe108Detail,
    },
    {
      id: "funding-carry-guard-parity",
      name: "Funding-Rate Carry & Borrow-Cost Guard Parity (TS == Kotlin)",
      passed: fc109Passed,
      durationMs: 0,
      detail: fc109Detail,
    },
    {
      id: "funding-carry-35-stage-admission-replay",
      name: "FundingCarryGuard 35-Stage Admission Pipeline Replay Audit (TS == Kotlin)",
      passed: pipe110Passed,
      durationMs: 0,
      detail: pipe110Detail,
    },
    ...(await runWave96ParityChecks()),
  ];
}
