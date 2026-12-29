/**
 * Wave 83–84 deterministic cross-platform admission replay checks (Checks 86–88)
 * split from `wave81-checks.ts` — wired via `runWave81ParityChecks()`.
 */
import {
  evaluatePreTradeAdmission,
  evaluateProfitLockGuard,
} from "../../packages/llm-router/src/index.js";
import type { ChaosCheckEntry } from "./replay-checks.js";

export async function runWave84ParityChecks(): Promise<ChaosCheckEntry[]> {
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
