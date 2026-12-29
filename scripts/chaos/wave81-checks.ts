/**
 * Wave 81–83 deterministic cross-platform risk-sizing parity checks (Checks 83–86)
 * wired via `scripts/chaos/wave67-checks.ts`.
 */
import {
  evaluateMarginBufferGuard,
  evaluatePreTradeAdmission,
  evaluateProfitLockGuard,
  evaluateSignalFreshnessGuard,
} from "../../packages/llm-router/src/index.js";
import type { ChaosCheckEntry } from "./replay-checks.js";

export async function runWave81ParityChecks(): Promise<ChaosCheckEntry[]> {
  // Check 83: Margin-Utilization & Liquidation-Buffer Guard Parity (TS == Kotlin <= 1e-6)
  let mb83Passed = false;
  let mb83Detail = "";
  try {
    const clrExact = evaluateMarginBufferGuard({
      postOrderMarginUsedUsd: 60_000, equityUsd: 100_000,
      entryPrice: 50_000, stopLossPrice: 49_000, liquidationPrice: 48_000, baseRiskMultiplier: 0.8,
    });
    const tapUtil = evaluateMarginBufferGuard({
      postOrderMarginUsedUsd: 61_000, equityUsd: 100_000,
      entryPrice: 50_000, stopLossPrice: 49_000, liquidationPrice: 47_500, baseRiskMultiplier: 0.8,
    });
    const tapLiq = evaluateMarginBufferGuard({
      postOrderMarginUsedUsd: 40_000, equityUsd: 100_000,
      entryPrice: 50_000, stopLossPrice: 49_000, liquidationPrice: 48_500, side: "long", baseRiskMultiplier: 0.8,
    });
    const tapShort = evaluateMarginBufferGuard({
      postOrderMarginUsedUsd: 40_000, equityUsd: 100_000,
      entryPrice: 50_000, stopLossPrice: 51_000, liquidationPrice: 51_500, side: "short",
    });
    const blkUtil = evaluateMarginBufferGuard({
      postOrderMarginUsedUsd: 81_000, equityUsd: 100_000,
      entryPrice: 50_000, stopLossPrice: 49_000, liquidationPrice: 47_000,
    });
    const blkLiq = evaluateMarginBufferGuard({
      postOrderMarginUsedUsd: 40_000, equityUsd: 100_000,
      entryPrice: 50_000, stopLossPrice: 49_000, liquidationPrice: 48_800,
    });
    const blkWrongSide = evaluateMarginBufferGuard({
      postOrderMarginUsedUsd: 20_000, equityUsd: 100_000,
      entryPrice: 50_000, stopLossPrice: 49_000, liquidationPrice: 50_500, side: "long",
    });
    const capNoUp = evaluateMarginBufferGuard({
      postOrderMarginUsedUsd: 65_000, equityUsd: 100_000,
      entryPrice: 50_000, stopLossPrice: 49_000, liquidationPrice: 47_000, taperScale: 1.8,
    });
    const invNan = evaluateMarginBufferGuard({
      postOrderMarginUsedUsd: Number.NaN, equityUsd: 100_000,
      entryPrice: 50_000, stopLossPrice: 49_000, liquidationPrice: 47_000,
    });
    const invEqZero = evaluateMarginBufferGuard({
      postOrderMarginUsedUsd: 10_000, equityUsd: 0,
      entryPrice: 50_000, stopLossPrice: 49_000, liquidationPrice: 47_000,
    });
    const invStopEq = evaluateMarginBufferGuard({
      postOrderMarginUsedUsd: 10_000, equityUsd: 100_000,
      entryPrice: 50_000, stopLossPrice: 50_000, liquidationPrice: 47_000,
    });
    const reduceEx = evaluateMarginBufferGuard({
      postOrderMarginUsedUsd: Number.NaN, equityUsd: 0,
      entryPrice: 50_000, stopLossPrice: 50_000, liquidationPrice: 50_500, isReduceOnly: true,
    });
    const stopEx = evaluateMarginBufferGuard({
      postOrderMarginUsedUsd: 95_000, equityUsd: 100_000,
      entryPrice: 50_000, stopLossPrice: 49_000, liquidationPrice: 49_500, isStopExit: true,
    });

    if (
      clrExact.allowed && clrExact.band === "CLEAR_FULL" && clrExact.reason === null &&
      Math.abs(clrExact.utilizationPct - 60) <= 1e-6 && Math.abs(clrExact.liqBufferMultiple - 2.0) <= 1e-6 &&
      Math.abs(clrExact.riskMultiplier - 0.8) <= 1e-6 &&
      tapUtil.allowed && tapUtil.band === "MARGIN_BUFFER_TAPER_HALF" && tapUtil.reason === "MARGIN_UTILIZATION_TAPER" &&
      Math.abs(tapUtil.utilizationPct - 61) <= 1e-6 && Math.abs(tapUtil.riskMultiplier - 0.4) <= 1e-6 &&
      tapLiq.allowed && tapLiq.band === "MARGIN_BUFFER_TAPER_HALF" && tapLiq.reason === "LIQUIDATION_BUFFER_TAPER" &&
      Math.abs(tapLiq.liqBufferMultiple - 1.5) <= 1e-6 && Math.abs(tapLiq.riskMultiplier - 0.4) <= 1e-6 &&
      tapShort.allowed && tapShort.band === "MARGIN_BUFFER_TAPER_HALF" &&
      Math.abs(tapShort.liqBufferMultiple - 1.5) <= 1e-6 && Math.abs(tapShort.scaleFactor - 0.5) <= 1e-6 &&
      !blkUtil.allowed && blkUtil.band === "MARGIN_BUFFER_BLOCKED" && blkUtil.reason === "MARGIN_UTILIZATION_EXCEEDED" &&
      blkUtil.riskMultiplier === 0 &&
      !blkLiq.allowed && blkLiq.band === "MARGIN_BUFFER_BLOCKED" && blkLiq.reason === "LIQUIDATION_BUFFER_TOO_TIGHT" &&
      Math.abs(blkLiq.liqBufferMultiple - 1.2) <= 1e-6 &&
      !blkWrongSide.allowed && blkWrongSide.band === "MARGIN_BUFFER_BLOCKED" && blkWrongSide.reason === "LIQUIDATION_BUFFER_TOO_TIGHT" &&
      blkWrongSide.liqBufferMultiple === 0 &&
      capNoUp.allowed && capNoUp.scaleFactor === 1.0 &&
      !invNan.allowed && invNan.band === "INVALID_MARGIN_INPUT" && invNan.reason === "INVALID_MARGIN_PARAMS" &&
      !invEqZero.allowed && invEqZero.band === "INVALID_MARGIN_INPUT" &&
      !invStopEq.allowed && invStopEq.band === "INVALID_MARGIN_INPUT" &&
      reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band === "EXIT_EXEMPT" && reduceEx.riskMultiplier === 1.0 &&
      stopEx.allowed && stopEx.exemptedExit && stopEx.band === "EXIT_EXEMPT" && stopEx.riskMultiplier === 1.0
    ) {
      mb83Passed = true;
      mb83Detail = `u60/2.0x=0.8x u61/l1.5=0.4x short1.5=0.5x u81/l1.2/wrongSide=blk cap1.8->1.0x inv=3xblk exit=1.0x`;
    } else {
      mb83Detail = JSON.stringify({
        clrExact: [clrExact.band, clrExact.utilizationPct, clrExact.liqBufferMultiple],
        tapUtil: [tapUtil.band, tapUtil.reason],
        blkLiq: [blkLiq.band, blkLiq.reason, blkLiq.liqBufferMultiple],
      });
    }
  } catch (e) {
    mb83Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 84: MarginBufferGuard 22-Stage Admission Pipeline Replay Audit (TS == Kotlin)
  let pipe84Passed = false;
  let pipe84Detail = "";
  try {
    const min = 60_000;
    const tRollBuf = 1_784_152_320_000; // 2026-07-15T21:52:00Z (Wed)
    const sat1200 = 1_784_376_000_000; // 2026-07-18T12:00:00Z (Sat closed)
    const ev = (offsetMin: number, dir: "bull" | "bear") => ({ timestampMs: tRollBuf + offsetMin * min, direction: dir });
    const evSat = (offsetMin: number, dir: "bull" | "bear") => ({ timestampMs: sat1200 + offsetMin * min, direction: dir });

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
    const block5SatEvents = [evSat(-40, "bull"), evSat(-35, "bear"), evSat(-25, "bull"), evSat(-18, "bear"), evSat(-12, "bull"), evSat(-5, "bear")];
    const spreadTaper = { liveSpreadBps: 6.0, baselineSpreadsBps: [2, 2, 2] };
    const spreadBlock = { liveSpreadBps: 10.0, baselineSpreadsBps: [2, 2, 2] };
    const perpTaper = { assetClass: "crypto" as const, side: "long" as const, expectedHoldHours: 24, expectedTpBps: 80, fundingRateBpsPer8h: 5 };
    const depthCap = { tier: "TIER_3" as const, orderNotionalUsd: 20_000, topOfBookDepthUsd: 100_000, autoCapToMaxDepth: true };
    const vtScaleHalf = { realizedAnnualVolPct: 30.0, targetAnnualVolPct: 15.0 };
    const pvbTaper = {
      existingPositions: [{ symbol: "BTCUSDT", side: "long" as const, notionalUsd: 20_000, annualVolPct: 50.0 }],
      candidate: { symbol: "ETHUSDT", side: "long" as const, notionalUsd: 20_000, annualVolPct: 50.0 },
    };
    const akCombo = { winRate: 0.55, payoffRatio: 1.8, closedTrades: 20, drawdownPct: 5.0 };
    const akInvalid = { winRate: 1.2, payoffRatio: 2.0, closedTrades: 15, drawdownPct: 0.0 };
    const lsTaper3 = { closedTradePnls: [50, -10, 0, -20, -5] };
    const lsInvalid = { closedTradePnls: [10, Number.NaN] };
    const sbTaper = { entrySlippageBps: 15, exitSlippageBps: 15, expectedTpEdgeBps: 100, roundTripFeeBps: 4 };
    const sbInvalid = { entrySlippageBps: Number.NaN, exitSlippageBps: 5, expectedTpEdgeBps: 100 };
    const mbTaper = { postOrderMarginUsedUsd: 65_000, liquidationPrice: 48_000 };
    const mbBlkUtil = { postOrderMarginUsedUsd: 85_000, liquidationPrice: 48_000 };
    const mbBlkLiq = { postOrderMarginUsedUsd: 40_000, liquidationPrice: 49_400 };
    const mbInvalid = { postOrderMarginUsedUsd: Number.NaN, liquidationPrice: 48_000 };
    const expectedSStar = (-170 + Math.sqrt(78_900)) / 200;
    const expectedMult21 = 0.01171875 * expectedSStar * 0.5625 * 0.5 * 0.5;
    const expectedMult22 = expectedMult21 * 0.5;

    const combo22 = evaluatePreTradeAdmission({
      ...baseInput,
      macroEvents: [{ kind: "CPI", timestampMs: tRollBuf + 30 * min }],
      rolloverAuction: { assetClass: "fx" },
      spreadVelocity: spreadTaper,
      regimeFlip: { events: taper3Events },
      volTarget: vtScaleHalf,
      portfolioVolBudget: pvbTaper,
      adaptiveKelly: akCombo,
      lossStreak: lsTaper3,
      weekendGap: {},
      slippageBudget: sbTaper,
      marginBuffer: mbTaper,
      carryCost: perpTaper,
      depthImpact: depthCap,
    });
    const combo21NoMb = evaluatePreTradeAdmission({
      ...baseInput,
      macroEvents: [{ kind: "CPI", timestampMs: tRollBuf + 30 * min }],
      rolloverAuction: { assetClass: "fx" },
      spreadVelocity: spreadTaper,
      regimeFlip: { events: taper3Events },
      volTarget: vtScaleHalf,
      portfolioVolBudget: pvbTaper,
      adaptiveKelly: akCombo,
      lossStreak: lsTaper3,
      weekendGap: {},
      slippageBudget: sbTaper,
      carryCost: perpTaper,
      depthImpact: depthCap,
    });
    const mbOnly = evaluatePreTradeAdmission({ ...baseInput, marginBuffer: mbTaper });
    const mbUtilBlk = evaluatePreTradeAdmission({ ...baseInput, marginBuffer: mbBlkUtil });
    const mbLiqBlk = evaluatePreTradeAdmission({ ...baseInput, marginBuffer: mbBlkLiq });
    const mbInvBlk = evaluatePreTradeAdmission({ ...baseInput, marginBuffer: mbInvalid });
    const stopEx = evaluatePreTradeAdmission({ ...baseInput, marginBuffer: mbInvalid, isStopExit: true });
    const reduceEx = evaluatePreTradeAdmission({
      ...baseInput,
      symbol: "OANDA:EURUSD",
      sessionStartMs: sat1200 - 3_600_000,
      nowMs: sat1200,
      quoteTimestampMs: sat1200 - 1_000,
      macroEvents: [{ kind: "FOMC", timestampMs: sat1200 }],
      rolloverAuction: { assetClass: "fx" },
      spreadVelocity: spreadBlock,
      regimeFlip: { events: block5SatEvents },
      volTarget: { realizedAnnualVolPct: -5.0 },
      portfolioVolBudget: { existingPositions: [], candidate: { symbol: "ETHUSDT", side: "long", notionalUsd: 10_000, annualVolPct: -5.0 } },
      adaptiveKelly: akInvalid,
      lossStreak: lsInvalid,
      weekendGap: {},
      slippageBudget: sbInvalid,
      marginBuffer: mbInvalid,
      carryCost: { assetClass: "fx", side: "long", expectedHoldHours: 24, expectedTpBps: 25, overnightSwapBpsPerNight: 4, isTripleSwapDay: true },
      depthImpact: { tier: "TIER_3", orderNotionalUsd: 20_000, topOfBookDepthUsd: 0 },
      isReduceOnly: true,
    });
    const legacy9 = evaluatePreTradeAdmission(baseInput);
    const expectedReduceStages =
      "SESSION_BLACKOUT,MACRO_EVENT_BLACKOUT,ROLLOVER_AUCTION,SPREAD_VELOCITY,REGIME_FLIP,VOL_TARGET,PORTFOLIO_VOL_BUDGET,ADAPTIVE_KELLY,LOSS_STREAK,WEEKEND_GAP,SLIPPAGE_BUDGET,MARGIN_BUFFER,DAILY_ACTIVITY_LOCK";

    if (
      combo22.allowed && combo22.evaluatedStages.length === 22 &&
      combo22.marginBufferBand === "MARGIN_BUFFER_TAPER_HALF" &&
      Math.abs(combo22.finalOrderNotionalUsd - 20_000 * expectedSStar) <= 1e-6 &&
      Math.abs(combo22.effectiveRiskMultiplier - expectedMult22) <= 1e-6 &&
      Math.abs(combo22.effectiveRiskPerTradePct - 2.0 * expectedMult22) <= 1e-6 &&
      combo21NoMb.allowed && combo21NoMb.evaluatedStages.length === 21 && combo21NoMb.marginBufferBand === null &&
      Math.abs(combo21NoMb.effectiveRiskMultiplier - expectedMult21) <= 1e-6 &&
      mbOnly.allowed && mbOnly.evaluatedStages.length === 10 && mbOnly.marginBufferBand === "MARGIN_BUFFER_TAPER_HALF" &&
      Math.abs(mbOnly.effectiveRiskPerTradePct - 1.0) <= 1e-6 &&
      !mbUtilBlk.allowed && mbUtilBlk.rejectedStage === "MARGIN_BUFFER" && mbUtilBlk.reason === "MARGIN_UTILIZATION_EXCEEDED" &&
      mbUtilBlk.marginBufferBand === "MARGIN_BUFFER_BLOCKED" && mbUtilBlk.evaluatedStages.length === 2 && mbUtilBlk.finalOrderNotionalUsd === 0 &&
      !mbLiqBlk.allowed && mbLiqBlk.rejectedStage === "MARGIN_BUFFER" && mbLiqBlk.reason === "LIQUIDATION_BUFFER_TOO_TIGHT" &&
      mbLiqBlk.evaluatedStages.length === 2 &&
      !mbInvBlk.allowed && mbInvBlk.rejectedStage === "MARGIN_BUFFER" && mbInvBlk.reason === "INVALID_MARGIN_PARAMS" &&
      mbInvBlk.marginBufferBand === "INVALID_MARGIN_INPUT" && mbInvBlk.evaluatedStages.length === 2 &&
      stopEx.allowed && stopEx.evaluatedStages.length === 10 && stopEx.marginBufferBand === "EXIT_EXEMPT" && stopEx.effectiveRiskMultiplier === 1.0 &&
      reduceEx.allowed && reduceEx.exemptedReduceOnly && reduceEx.marginBufferBand === "EXIT_EXEMPT" &&
      reduceEx.carryBand === null && reduceEx.depthImpactBand === null &&
      reduceEx.effectiveRiskMultiplier === 1.0 && reduceEx.finalOrderNotionalUsd === 20_000 &&
      reduceEx.evaluatedStages.join(",") === expectedReduceStages &&
      legacy9.allowed && legacy9.evaluatedStages.length === 9 && legacy9.marginBufferBand === null
    ) {
      pipe84Passed = true;
      pipe84Detail = `combo22=${expectedMult22.toFixed(6)}x($${(20_000 * expectedSStar).toFixed(2)}) mbOnly=1.0%@10 util/liq/inv=blk@2 stopEx=1.0x@10 reduceOnly=1.0x@13 compat=9/21`;
    } else {
      pipe84Detail = JSON.stringify({
        combo22: [combo22.allowed, combo22.evaluatedStages.length, combo22.marginBufferBand, combo22.effectiveRiskMultiplier],
        mbUtilBlk: [mbUtilBlk.rejectedStage, mbUtilBlk.reason, mbUtilBlk.evaluatedStages.length],
        reduce: [reduceEx.allowed, reduceEx.evaluatedStages.length, reduceEx.marginBufferBand],
      });
    }
  } catch (e) {
    pipe84Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 85: Signal-Freshness & Stale-TTL Decay Guard Parity (TS == Kotlin <= 1e-6)
  let sf85Passed = false;
  let sf85Detail = "";
  try {
    const tNow = 1_784_152_320_000;
    const freshExact = evaluateSignalFreshnessGuard({
      signalTimestampMs: tNow - 120_000, nowMs: tNow, baseRiskMultiplier: 0.8,
    });
    const skewMild = evaluateSignalFreshnessGuard({
      signalTimestampMs: tNow + 5_000, nowMs: tNow, baseRiskMultiplier: 0.8,
    });
    const skewBlk = evaluateSignalFreshnessGuard({
      signalTimestampMs: tNow + 5_001, nowMs: tNow,
    });
    const agingTap = evaluateSignalFreshnessGuard({
      signalTimestampMs: tNow - 120_001, nowMs: tNow, baseRiskMultiplier: 0.8,
    });
    const ttlExact = evaluateSignalFreshnessGuard({
      signalTimestampMs: tNow - 300_000, nowMs: tNow,
    });
    const ttlBlk = evaluateSignalFreshnessGuard({
      signalTimestampMs: tNow - 300_001, nowMs: tNow,
    });
    const capNoUp = evaluateSignalFreshnessGuard({
      signalTimestampMs: tNow - 180_000, nowMs: tNow, taperScale: 1.8,
    });
    const invNan = evaluateSignalFreshnessGuard({ signalTimestampMs: Number.NaN, nowMs: tNow });
    const invNeg = evaluateSignalFreshnessGuard({ signalTimestampMs: -1, nowMs: tNow });
    const invBounds = evaluateSignalFreshnessGuard({
      signalTimestampMs: tNow - 10_000, nowMs: tNow, taperAfterMs: 400_000, maxTtlMs: 300_000,
    });
    const reduceEx = evaluateSignalFreshnessGuard({
      signalTimestampMs: Number.NaN, nowMs: -1, isReduceOnly: true,
    });
    const stopEx = evaluateSignalFreshnessGuard({
      signalTimestampMs: tNow - 900_000, nowMs: tNow, isStopExit: true,
    });

    if (
      freshExact.allowed && freshExact.band === "CLEAR_FRESH" && freshExact.reason === null &&
      freshExact.ageMs === 120_000 && freshExact.remainingTtlMs === 180_000 &&
      Math.abs(freshExact.riskMultiplier - 0.8) <= 1e-6 &&
      skewMild.allowed && skewMild.band === "CLEAR_FRESH" && skewMild.ageMs === 0 && skewMild.remainingTtlMs === 300_000 &&
      !skewBlk.allowed && skewBlk.band === "SIGNAL_FRESHNESS_BLOCKED" && skewBlk.reason === "FUTURE_SIGNAL_TIMESTAMP" &&
      skewBlk.ageMs === -5_001 && skewBlk.riskMultiplier === 0 &&
      agingTap.allowed && agingTap.band === "SIGNAL_AGING_TAPER_HALF" && agingTap.reason === "SIGNAL_STALE_TAPER" &&
      agingTap.remainingTtlMs === 179_999 && Math.abs(agingTap.riskMultiplier - 0.4) <= 1e-6 &&
      ttlExact.allowed && ttlExact.band === "SIGNAL_AGING_TAPER_HALF" && ttlExact.remainingTtlMs === 0 &&
      !ttlBlk.allowed && ttlBlk.band === "SIGNAL_EXPIRED_BLOCKED" && ttlBlk.reason === "SIGNAL_TTL_EXCEEDED" &&
      ttlBlk.remainingTtlMs === 0 && ttlBlk.riskMultiplier === 0 &&
      capNoUp.allowed && capNoUp.scaleFactor === 1.0 &&
      !invNan.allowed && invNan.band === "INVALID_SIGNAL_INPUT" && invNan.reason === "INVALID_SIGNAL_PARAMS" &&
      !invNeg.allowed && invNeg.band === "INVALID_SIGNAL_INPUT" &&
      !invBounds.allowed && invBounds.band === "INVALID_SIGNAL_INPUT" &&
      reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band === "EXIT_EXEMPT" && reduceEx.riskMultiplier === 1.0 &&
      stopEx.allowed && stopEx.exemptedExit && stopEx.band === "EXIT_EXEMPT" && stopEx.riskMultiplier === 1.0
    ) {
      sf85Passed = true;
      sf85Detail = `age120s=0.8x skew+5s=0ms skew+5.001s=blk age120.001s=0.4x ttl300s=0.5x ttl300.001s=blk cap1.8->1.0x inv=3xblk exit=1.0x`;
    } else {
      sf85Detail = JSON.stringify({
        freshExact: [freshExact.band, freshExact.ageMs, freshExact.remainingTtlMs],
        agingTap: [agingTap.band, agingTap.reason, agingTap.riskMultiplier],
        ttlBlk: [ttlBlk.band, ttlBlk.reason],
      });
    }
  } catch (e) {
    sf85Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 86: SignalFreshnessGuard 23-Stage Admission Pipeline Replay Audit (TS == Kotlin)
  let pipe86Passed = false;
  let pipe86Detail = "";
  try {
    const min = 60_000;
    const tRollBuf = 1_784_152_320_000; // 2026-07-15T21:52:00Z (Wed)
    const sat1200 = 1_784_376_000_000; // 2026-07-18T12:00:00Z (Sat closed)
    const ev = (offsetMin: number, dir: "bull" | "bear") => ({ timestampMs: tRollBuf + offsetMin * min, direction: dir });
    const evSat = (offsetMin: number, dir: "bull" | "bear") => ({ timestampMs: sat1200 + offsetMin * min, direction: dir });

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
    const block5SatEvents = [evSat(-40, "bull"), evSat(-35, "bear"), evSat(-25, "bull"), evSat(-18, "bear"), evSat(-12, "bull"), evSat(-5, "bear")];
    const spreadTaper = { liveSpreadBps: 6.0, baselineSpreadsBps: [2, 2, 2] };
    const spreadBlock = { liveSpreadBps: 10.0, baselineSpreadsBps: [2, 2, 2] };
    const perpTaper = { assetClass: "crypto" as const, side: "long" as const, expectedHoldHours: 24, expectedTpBps: 80, fundingRateBpsPer8h: 5 };
    const depthCap = { tier: "TIER_3" as const, orderNotionalUsd: 20_000, topOfBookDepthUsd: 100_000, autoCapToMaxDepth: true };
    const vtScaleHalf = { realizedAnnualVolPct: 30.0, targetAnnualVolPct: 15.0 };
    const pvbTaper = {
      existingPositions: [{ symbol: "BTCUSDT", side: "long" as const, notionalUsd: 20_000, annualVolPct: 50.0 }],
      candidate: { symbol: "ETHUSDT", side: "long" as const, notionalUsd: 20_000, annualVolPct: 50.0 },
    };
    const akCombo = { winRate: 0.55, payoffRatio: 1.8, closedTrades: 20, drawdownPct: 5.0 };
    const akInvalid = { winRate: 1.2, payoffRatio: 2.0, closedTrades: 15, drawdownPct: 0.0 };
    const lsTaper3 = { closedTradePnls: [50, -10, 0, -20, -5] };
    const lsInvalid = { closedTradePnls: [10, Number.NaN] };
    const sbTaper = { entrySlippageBps: 15, exitSlippageBps: 15, expectedTpEdgeBps: 100, roundTripFeeBps: 4 };
    const sbInvalid = { entrySlippageBps: Number.NaN, exitSlippageBps: 5, expectedTpEdgeBps: 100 };
    const mbTaper = { postOrderMarginUsedUsd: 65_000, liquidationPrice: 48_000 };
    const mbInvalid = { postOrderMarginUsedUsd: Number.NaN, liquidationPrice: 48_000 };
    const sfTaper = { signalTimestampMs: tRollBuf - 180_000 };
    const sfBlkExp = { signalTimestampMs: tRollBuf - 301_000 };
    const sfBlkFut = { signalTimestampMs: tRollBuf + 10_000 };
    const sfInvalid = { signalTimestampMs: Number.NaN };
    const expectedSStar = (-170 + Math.sqrt(78_900)) / 200;
    const expectedMult22 = 0.01171875 * expectedSStar * 0.5625 * 0.5 * 0.5 * 0.5;
    const expectedMult23 = expectedMult22 * 0.5;

    const combo23 = evaluatePreTradeAdmission({
      ...baseInput,
      macroEvents: [{ kind: "CPI", timestampMs: tRollBuf + 30 * min }],
      rolloverAuction: { assetClass: "fx" },
      spreadVelocity: spreadTaper,
      regimeFlip: { events: taper3Events },
      volTarget: vtScaleHalf,
      portfolioVolBudget: pvbTaper,
      adaptiveKelly: akCombo,
      lossStreak: lsTaper3,
      weekendGap: {},
      slippageBudget: sbTaper,
      marginBuffer: mbTaper,
      signalFreshness: sfTaper,
      carryCost: perpTaper,
      depthImpact: depthCap,
    });
    const combo22NoSf = evaluatePreTradeAdmission({
      ...baseInput,
      macroEvents: [{ kind: "CPI", timestampMs: tRollBuf + 30 * min }],
      rolloverAuction: { assetClass: "fx" },
      spreadVelocity: spreadTaper,
      regimeFlip: { events: taper3Events },
      volTarget: vtScaleHalf,
      portfolioVolBudget: pvbTaper,
      adaptiveKelly: akCombo,
      lossStreak: lsTaper3,
      weekendGap: {},
      slippageBudget: sbTaper,
      marginBuffer: mbTaper,
      carryCost: perpTaper,
      depthImpact: depthCap,
    });
    const sfOnly = evaluatePreTradeAdmission({ ...baseInput, signalFreshness: sfTaper });
    const sfExpBlk = evaluatePreTradeAdmission({ ...baseInput, signalFreshness: sfBlkExp });
    const sfFutBlk = evaluatePreTradeAdmission({ ...baseInput, signalFreshness: sfBlkFut });
    const sfInvBlk = evaluatePreTradeAdmission({ ...baseInput, signalFreshness: sfInvalid });
    const stopEx = evaluatePreTradeAdmission({ ...baseInput, signalFreshness: sfInvalid, isStopExit: true });
    const reduceEx = evaluatePreTradeAdmission({
      ...baseInput,
      symbol: "OANDA:EURUSD",
      sessionStartMs: sat1200 - 3_600_000,
      nowMs: sat1200,
      quoteTimestampMs: sat1200 - 1_000,
      macroEvents: [{ kind: "FOMC", timestampMs: sat1200 }],
      rolloverAuction: { assetClass: "fx" },
      spreadVelocity: spreadBlock,
      regimeFlip: { events: block5SatEvents },
      volTarget: { realizedAnnualVolPct: -5.0 },
      portfolioVolBudget: { existingPositions: [], candidate: { symbol: "ETHUSDT", side: "long", notionalUsd: 10_000, annualVolPct: -5.0 } },
      adaptiveKelly: akInvalid,
      lossStreak: lsInvalid,
      weekendGap: {},
      slippageBudget: sbInvalid,
      marginBuffer: mbInvalid,
      signalFreshness: sfInvalid,
      carryCost: { assetClass: "fx", side: "long", expectedHoldHours: 24, expectedTpBps: 25, overnightSwapBpsPerNight: 4, isTripleSwapDay: true },
      depthImpact: { tier: "TIER_3", orderNotionalUsd: 20_000, topOfBookDepthUsd: 0 },
      isReduceOnly: true,
    });
    const legacy9 = evaluatePreTradeAdmission(baseInput);
    const expectedReduceStages =
      "SESSION_BLACKOUT,MACRO_EVENT_BLACKOUT,ROLLOVER_AUCTION,SPREAD_VELOCITY,REGIME_FLIP,VOL_TARGET,PORTFOLIO_VOL_BUDGET,ADAPTIVE_KELLY,LOSS_STREAK,WEEKEND_GAP,SLIPPAGE_BUDGET,MARGIN_BUFFER,SIGNAL_FRESHNESS,DAILY_ACTIVITY_LOCK";

    if (
      combo23.allowed && combo23.evaluatedStages.length === 23 &&
      combo23.signalFreshnessBand === "SIGNAL_AGING_TAPER_HALF" &&
      Math.abs(combo23.finalOrderNotionalUsd - 20_000 * expectedSStar) <= 1e-6 &&
      Math.abs(combo23.effectiveRiskMultiplier - expectedMult23) <= 1e-6 &&
      Math.abs(combo23.effectiveRiskPerTradePct - 2.0 * expectedMult23) <= 1e-6 &&
      combo22NoSf.allowed && combo22NoSf.evaluatedStages.length === 22 && combo22NoSf.signalFreshnessBand === null &&
      Math.abs(combo22NoSf.effectiveRiskMultiplier - expectedMult22) <= 1e-6 &&
      sfOnly.allowed && sfOnly.evaluatedStages.length === 10 && sfOnly.signalFreshnessBand === "SIGNAL_AGING_TAPER_HALF" &&
      Math.abs(sfOnly.effectiveRiskPerTradePct - 1.0) <= 1e-6 &&
      !sfExpBlk.allowed && sfExpBlk.rejectedStage === "SIGNAL_FRESHNESS" && sfExpBlk.reason === "SIGNAL_TTL_EXCEEDED" &&
      sfExpBlk.signalFreshnessBand === "SIGNAL_EXPIRED_BLOCKED" && sfExpBlk.evaluatedStages.length === 2 && sfExpBlk.finalOrderNotionalUsd === 0 &&
      !sfFutBlk.allowed && sfFutBlk.rejectedStage === "SIGNAL_FRESHNESS" && sfFutBlk.reason === "FUTURE_SIGNAL_TIMESTAMP" &&
      sfFutBlk.evaluatedStages.length === 2 &&
      !sfInvBlk.allowed && sfInvBlk.rejectedStage === "SIGNAL_FRESHNESS" && sfInvBlk.reason === "INVALID_SIGNAL_PARAMS" &&
      sfInvBlk.signalFreshnessBand === "INVALID_SIGNAL_INPUT" && sfInvBlk.evaluatedStages.length === 2 &&
      stopEx.allowed && stopEx.evaluatedStages.length === 10 && stopEx.signalFreshnessBand === "EXIT_EXEMPT" && stopEx.effectiveRiskMultiplier === 1.0 &&
      reduceEx.allowed && reduceEx.exemptedReduceOnly && reduceEx.signalFreshnessBand === "EXIT_EXEMPT" &&
      reduceEx.carryBand === null && reduceEx.depthImpactBand === null &&
      reduceEx.effectiveRiskMultiplier === 1.0 && reduceEx.finalOrderNotionalUsd === 20_000 &&
      reduceEx.evaluatedStages.join(",") === expectedReduceStages &&
      legacy9.allowed && legacy9.evaluatedStages.length === 9 && legacy9.signalFreshnessBand === null
    ) {
      pipe86Passed = true;
      pipe86Detail = `combo23=${expectedMult23.toFixed(6)}x($${(20_000 * expectedSStar).toFixed(2)}) sfOnly=1.0%@10 exp/fut/inv=blk@2 stopEx=1.0x@10 reduceOnly=1.0x@14 compat=9/22`;
    } else {
      pipe86Detail = JSON.stringify({
        combo23: [combo23.allowed, combo23.evaluatedStages.length, combo23.signalFreshnessBand, combo23.effectiveRiskMultiplier],
        sfExpBlk: [sfExpBlk.rejectedStage, sfExpBlk.reason, sfExpBlk.evaluatedStages.length],
        reduce: [reduceEx.allowed, reduceEx.evaluatedStages.length, reduceEx.signalFreshnessBand],
      });
    }
  } catch (e) {
    pipe86Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 87: Intraday Profit-Lock & Daily-Target Ratchet Guard Parity (TS == Kotlin <= 1e-6)
  let pl87Passed = false;
  let pl87Detail = "";
  try {
    const belowTarget = evaluateProfitLockGuard({
      dailyStartEquity: 100_000, currentEquity: 101_500, intradayPeakEquity: 101_999, baseRiskMultiplier: 0.8,
    });
    const targetExact = evaluateProfitLockGuard({
      dailyStartEquity: 100_000, currentEquity: 101_200, intradayPeakEquity: 102_000, baseRiskMultiplier: 0.8,
    });
    const givebackLocked = evaluateProfitLockGuard({
      dailyStartEquity: 100_000, currentEquity: 101_199, intradayPeakEquity: 102_000, baseRiskMultiplier: 0.8,
    });
    const losingDay = evaluateProfitLockGuard({
      dailyStartEquity: 100_000, currentEquity: 98_500, intradayPeakEquity: 99_500,
    });
    const capNoUp = evaluateProfitLockGuard({
      dailyStartEquity: 100_000, currentEquity: 103_000, intradayPeakEquity: 103_000, taperScale: 1.8,
    });
    const invNan = evaluateProfitLockGuard({
      dailyStartEquity: Number.NaN, currentEquity: 100_000, intradayPeakEquity: 100_000,
    });
    const invZero = evaluateProfitLockGuard({
      dailyStartEquity: 0, currentEquity: 100_000, intradayPeakEquity: 100_000,
    });
    const invPeak = evaluateProfitLockGuard({
      dailyStartEquity: 100_000, currentEquity: 102_000, intradayPeakEquity: 101_000,
    });
    const reduceEx = evaluateProfitLockGuard({
      dailyStartEquity: Number.NaN, currentEquity: -1, intradayPeakEquity: -1, isReduceOnly: true,
    });
    const stopEx = evaluateProfitLockGuard({
      dailyStartEquity: 100_000, currentEquity: 99_000, intradayPeakEquity: 104_000, isStopExit: true,
    });

    if (
      belowTarget.allowed && belowTarget.band === "CLEAR_BELOW_TARGET" && belowTarget.reason === null &&
      Math.abs(belowTarget.peakProfitPct - 1.999) <= 1e-6 && Math.abs(belowTarget.riskMultiplier - 0.8) <= 1e-6 &&
      targetExact.allowed && targetExact.band === "PROFIT_TARGET_TAPER_HALF" &&
      targetExact.reason === "PROFIT_TARGET_REACHED_TAPER" &&
      Math.abs(targetExact.peakProfitPct - 2.0) <= 1e-6 && Math.abs(targetExact.currentProfitPct - 1.2) <= 1e-6 &&
      Math.abs(targetExact.givebackFraction - 0.40) <= 1e-6 && Math.abs(targetExact.riskMultiplier - 0.4) <= 1e-6 &&
      !givebackLocked.allowed && givebackLocked.band === "PROFIT_GIVEBACK_LOCKED" &&
      givebackLocked.reason === "PROFIT_GIVEBACK_LOCKED" &&
      Math.abs(givebackLocked.givebackFraction - 0.4005) <= 1e-6 && givebackLocked.riskMultiplier === 0 &&
      losingDay.allowed && losingDay.band === "CLEAR_BELOW_TARGET" && losingDay.peakProfitPct === 0 &&
      capNoUp.allowed && capNoUp.scaleFactor === 1.0 &&
      !invNan.allowed && invNan.band === "INVALID_PROFIT_LOCK_INPUT" && invNan.reason === "INVALID_PROFIT_LOCK_PARAMS" &&
      !invZero.allowed && invZero.band === "INVALID_PROFIT_LOCK_INPUT" &&
      !invPeak.allowed && invPeak.band === "INVALID_PROFIT_LOCK_INPUT" &&
      reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band === "EXIT_EXEMPT" && reduceEx.riskMultiplier === 1.0 &&
      stopEx.allowed && stopEx.exemptedExit && stopEx.band === "EXIT_EXEMPT" && stopEx.riskMultiplier === 1.0
    ) {
      pl87Passed = true;
      pl87Detail = `below1.999%=0.8x tgt2.0%@gb40%=0.4x gb40.05%=blk lossDay=clear cap1.8->1.0x inv=3xblk exit=1.0x`;
    } else {
      pl87Detail = JSON.stringify({
        belowTarget: [belowTarget.band, belowTarget.peakProfitPct],
        targetExact: [targetExact.band, targetExact.givebackFraction, targetExact.riskMultiplier],
        givebackLocked: [givebackLocked.band, givebackLocked.givebackFraction],
      });
    }
  } catch (e) {
    pl87Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 88: ProfitLockGuard 24-Stage Admission Pipeline Replay Audit (TS == Kotlin)
  let pipe88Passed = false;
  let pipe88Detail = "";
  try {
    const min = 60_000;
    const tRollBuf = 1_784_152_320_000; // 2026-07-15T21:52:00Z (Wed)
    const sat1200 = 1_784_376_000_000; // 2026-07-18T12:00:00Z (Sat closed)
    const ev = (offsetMin: number, dir: "bull" | "bear") => ({ timestampMs: tRollBuf + offsetMin * min, direction: dir });
    const evSat = (offsetMin: number, dir: "bull" | "bear") => ({ timestampMs: sat1200 + offsetMin * min, direction: dir });

    const baseInput = {
      symbol: "BINANCE:BTCUSDT",
      side: "long" as const,
      timeframe: "15m",
      entryPrice: 50_000,
      stopLossPrice: 49_500,
      takeProfitPrice: 52_000,
      proposedNotionalUsd: 20_000,
      equity: 100_000,
      dailyStartEquity: 98_000,
      intradayHighWaterMark: 100_000,
      baseRiskPerTradePct: 2.0,
      sessionStartMs: tRollBuf - 3_600_000,
      nowMs: tRollBuf,
      quoteTimestampMs: tRollBuf - 1_000,
      profitTargetPct: null,
    };
    const taper3Events = [ev(-40, "bull"), ev(-30, "bear"), ev(-20, "bull"), ev(-10, "bear")];
    const block5SatEvents = [evSat(-40, "bull"), evSat(-35, "bear"), evSat(-25, "bull"), evSat(-18, "bear"), evSat(-12, "bull"), evSat(-5, "bear")];
    const spreadTaper = { liveSpreadBps: 6.0, baselineSpreadsBps: [2, 2, 2] };
    const spreadBlock = { liveSpreadBps: 10.0, baselineSpreadsBps: [2, 2, 2] };
    const perpTaper = { assetClass: "crypto" as const, side: "long" as const, expectedHoldHours: 24, expectedTpBps: 80, fundingRateBpsPer8h: 5 };
    const depthCap = { tier: "TIER_3" as const, orderNotionalUsd: 20_000, topOfBookDepthUsd: 100_000, autoCapToMaxDepth: true };
    const vtScaleHalf = { realizedAnnualVolPct: 30.0, targetAnnualVolPct: 15.0 };
    const pvbTaper = {
      existingPositions: [{ symbol: "BTCUSDT", side: "long" as const, notionalUsd: 20_000, annualVolPct: 50.0 }],
      candidate: { symbol: "ETHUSDT", side: "long" as const, notionalUsd: 20_000, annualVolPct: 50.0 },
    };
    const akCombo = { winRate: 0.55, payoffRatio: 1.8, closedTrades: 20, drawdownPct: 5.0 };
    const akInvalid = { winRate: 1.2, payoffRatio: 2.0, closedTrades: 15, drawdownPct: 0.0 };
    const lsTaper3 = { closedTradePnls: [50, -10, 0, -20, -5] };
    const lsInvalid = { closedTradePnls: [10, Number.NaN] };
    const sbTaper = { entrySlippageBps: 15, exitSlippageBps: 15, expectedTpEdgeBps: 100, roundTripFeeBps: 4 };
    const sbInvalid = { entrySlippageBps: Number.NaN, exitSlippageBps: 5, expectedTpEdgeBps: 100 };
    const mbTaper = { postOrderMarginUsedUsd: 65_000, liquidationPrice: 48_000 };
    const mbInvalid = { postOrderMarginUsedUsd: Number.NaN, liquidationPrice: 48_000 };
    const sfTaper = { signalTimestampMs: tRollBuf - 180_000 };
    const sfInvalid = { signalTimestampMs: Number.NaN };
    const plTaper = { intradayPeakEquity: 100_500 };
    const plLocked = { intradayPeakEquity: 102_000 };
    const plInvalid = { intradayPeakEquity: Number.NaN };
    const expectedSStar = (-170 + Math.sqrt(78_900)) / 200;
    const expectedMult23 = 0.01171875 * expectedSStar * 0.5625 * 0.5 * 0.5 * 0.5 * 0.5;
    const expectedMult24 = expectedMult23 * 0.5;

    const combo24 = evaluatePreTradeAdmission({
      ...baseInput,
      macroEvents: [{ kind: "CPI", timestampMs: tRollBuf + 30 * min }],
      rolloverAuction: { assetClass: "fx" },
      spreadVelocity: spreadTaper,
      regimeFlip: { events: taper3Events },
      volTarget: vtScaleHalf,
      portfolioVolBudget: pvbTaper,
      adaptiveKelly: akCombo,
      lossStreak: lsTaper3,
      weekendGap: {},
      slippageBudget: sbTaper,
      marginBuffer: mbTaper,
      signalFreshness: sfTaper,
      profitLock: plTaper,
      carryCost: perpTaper,
      depthImpact: depthCap,
    });
    const combo23NoPl = evaluatePreTradeAdmission({
      ...baseInput,
      macroEvents: [{ kind: "CPI", timestampMs: tRollBuf + 30 * min }],
      rolloverAuction: { assetClass: "fx" },
      spreadVelocity: spreadTaper,
      regimeFlip: { events: taper3Events },
      volTarget: vtScaleHalf,
      portfolioVolBudget: pvbTaper,
      adaptiveKelly: akCombo,
      lossStreak: lsTaper3,
      weekendGap: {},
      slippageBudget: sbTaper,
      marginBuffer: mbTaper,
      signalFreshness: sfTaper,
      carryCost: perpTaper,
      depthImpact: depthCap,
    });
    const plOnly = evaluatePreTradeAdmission({ ...baseInput, profitLock: plTaper });
    const plLockBlk = evaluatePreTradeAdmission({ ...baseInput, profitLock: plLocked });
    const plInvBlk = evaluatePreTradeAdmission({ ...baseInput, profitLock: plInvalid });
    const stopEx = evaluatePreTradeAdmission({ ...baseInput, profitLock: plInvalid, isStopExit: true });
    const reduceEx = evaluatePreTradeAdmission({
      ...baseInput,
      symbol: "OANDA:EURUSD",
      sessionStartMs: sat1200 - 3_600_000,
      nowMs: sat1200,
      quoteTimestampMs: sat1200 - 1_000,
      macroEvents: [{ kind: "FOMC", timestampMs: sat1200 }],
      rolloverAuction: { assetClass: "fx" },
      spreadVelocity: spreadBlock,
      regimeFlip: { events: block5SatEvents },
      volTarget: { realizedAnnualVolPct: -5.0 },
      portfolioVolBudget: { existingPositions: [], candidate: { symbol: "ETHUSDT", side: "long", notionalUsd: 10_000, annualVolPct: -5.0 } },
      adaptiveKelly: akInvalid,
      lossStreak: lsInvalid,
      weekendGap: {},
      slippageBudget: sbInvalid,
      marginBuffer: mbInvalid,
      signalFreshness: sfInvalid,
      profitLock: plInvalid,
      carryCost: { assetClass: "fx", side: "long", expectedHoldHours: 24, expectedTpBps: 25, overnightSwapBpsPerNight: 4, isTripleSwapDay: true },
      depthImpact: { tier: "TIER_3", orderNotionalUsd: 20_000, topOfBookDepthUsd: 0 },
      isReduceOnly: true,
    });
    const legacy9 = evaluatePreTradeAdmission(baseInput);

    if (
      combo24.allowed && combo24.evaluatedStages.length === 24 &&
      combo24.profitLockBand === "PROFIT_TARGET_TAPER_HALF" &&
      Math.abs(combo24.finalOrderNotionalUsd - 20_000 * expectedSStar) <= 1e-6 &&
      Math.abs(combo24.effectiveRiskMultiplier - expectedMult24) <= 1e-6 &&
      Math.abs(combo24.effectiveRiskPerTradePct - 2.0 * expectedMult24) <= 1e-6 &&
      combo23NoPl.allowed && combo23NoPl.evaluatedStages.length === 23 && combo23NoPl.profitLockBand === null &&
      Math.abs(combo23NoPl.effectiveRiskMultiplier - expectedMult23) <= 1e-6 &&
      plOnly.allowed && plOnly.evaluatedStages.length === 10 && plOnly.profitLockBand === "PROFIT_TARGET_TAPER_HALF" &&
      Math.abs(plOnly.effectiveRiskPerTradePct - 1.0) <= 1e-6 &&
      !plLockBlk.allowed && plLockBlk.rejectedStage === "PROFIT_LOCK" && plLockBlk.reason === "PROFIT_GIVEBACK_LOCKED" &&
      plLockBlk.profitLockBand === "PROFIT_GIVEBACK_LOCKED" && plLockBlk.evaluatedStages.length === 2 && plLockBlk.finalOrderNotionalUsd === 0 &&
      !plInvBlk.allowed && plInvBlk.rejectedStage === "PROFIT_LOCK" && plInvBlk.reason === "INVALID_PROFIT_LOCK_PARAMS" &&
      plInvBlk.profitLockBand === "INVALID_PROFIT_LOCK_INPUT" && plInvBlk.evaluatedStages.length === 2 &&
      stopEx.allowed && stopEx.evaluatedStages.length === 10 && stopEx.profitLockBand === "EXIT_EXEMPT" && stopEx.effectiveRiskMultiplier === 1.0 &&
      reduceEx.allowed && reduceEx.exemptedReduceOnly && reduceEx.profitLockBand === "EXIT_EXEMPT" &&
      reduceEx.carryBand === null && reduceEx.depthImpactBand === null &&
      reduceEx.effectiveRiskMultiplier === 1.0 && reduceEx.finalOrderNotionalUsd === 20_000 &&
      reduceEx.evaluatedStages.length === 15 &&
      legacy9.allowed && legacy9.evaluatedStages.length === 9 && legacy9.profitLockBand === null
    ) {
      pipe88Passed = true;
      pipe88Detail = `combo24=${expectedMult24.toFixed(6)}x($${(20_000 * expectedSStar).toFixed(2)}) plOnly=1.0%@10 lock/inv=blk@2 stopEx=1.0x@10 reduceOnly=1.0x@15 compat=9/23`;
    } else {
      pipe88Detail = JSON.stringify({
        combo24: [combo24.allowed, combo24.evaluatedStages.length, combo24.profitLockBand, combo24.effectiveRiskMultiplier],
        plLockBlk: [plLockBlk.rejectedStage, plLockBlk.reason, plLockBlk.evaluatedStages.length],
        reduce: [reduceEx.allowed, reduceEx.evaluatedStages.length, reduceEx.profitLockBand],
      });
    }
  } catch (e) {
    pipe88Detail = e instanceof Error ? e.message : String(e);
  }

  return [
    {
      id: "margin-buffer-liquidation-guard-parity",
      name: "Margin-Utilization & Liquidation-Buffer Guard Parity (TS == Kotlin)",
      passed: mb83Passed,
      durationMs: 0,
      detail: mb83Detail,
    },
    {
      id: "margin-buffer-22-stage-admission-replay",
      name: "MarginBufferGuard 22-Stage Admission Pipeline Replay Audit (TS == Kotlin)",
      passed: pipe84Passed,
      durationMs: 0,
      detail: pipe84Detail,
    },
    {
      id: "signal-freshness-ttl-guard-parity",
      name: "Signal-Freshness & Stale-TTL Decay Guard Parity (TS == Kotlin)",
      passed: sf85Passed,
      durationMs: 0,
      detail: sf85Detail,
    },
    {
      id: "signal-freshness-23-stage-admission-replay",
      name: "SignalFreshnessGuard 23-Stage Admission Pipeline Replay Audit (TS == Kotlin)",
      passed: pipe86Passed,
      durationMs: 0,
      detail: pipe86Detail,
    },
    {
      id: "profit-lock-giveback-ratchet-guard-parity",
      name: "Intraday Profit-Lock & Daily-Target Ratchet Guard Parity (TS == Kotlin)",
      passed: pl87Passed,
      durationMs: 0,
      detail: pl87Detail,
    },
    {
      id: "profit-lock-24-stage-admission-replay",
      name: "ProfitLockGuard 24-Stage Admission Pipeline Replay Audit (TS == Kotlin)",
      passed: pipe88Passed,
      durationMs: 0,
      detail: pipe88Detail,
    },
  ];
}
