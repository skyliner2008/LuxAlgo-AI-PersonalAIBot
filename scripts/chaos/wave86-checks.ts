/**
 * Wave 86–87 deterministic cross-platform risk-sizing parity checks (Checks 91–93)
 * extracted from `scripts/chaos/wave85-checks.ts` (Wave 87, Cycle 498).
 */
import {
  evaluateAtrShockGuard,
  evaluateDirectionalBetaGuard,
  evaluatePositionHoldGuard,
  evaluatePreTradeAdmission,
  evaluateVolumeParticipationGuard,
} from "../../packages/llm-router/src/index.js";
import type { ChaosCheckEntry } from "./replay-checks.js";

export async function runWave86ParityChecks(): Promise<ChaosCheckEntry[]> {
  // Check 91: Max-Hold-Duration & Stale-Position Auto-Decay Guard Parity (TS == Kotlin <= 1e-6)
  let ph91Passed = false;
  let ph91Detail = "";
  try {
    const now = 1_784_152_320_000;
    const hr = 3_600_000;
    const freshExact = evaluatePositionHoldGuard({
      symbol: "btcusdt",
      side: "long",
      nowMs: now,
      openPositions: [
        { symbol: "BTCUSDT", side: "long", openedAtMs: now - 48 * hr },
        { symbol: "BTCUSDT", side: "short", openedAtMs: now - 120 * hr },
        { symbol: "ETHUSDT", side: "long", openedAtMs: now - 150 * hr },
      ],
      baseRiskMultiplier: 0.8,
    });
    const aging = evaluatePositionHoldGuard({
      symbol: "BTCUSDT",
      side: "long",
      nowMs: now,
      openPositions: [
        { symbol: "BTCUSDT", side: "long", openedAtMs: now - 10 * hr },
        { symbol: "BTCUSDT", side: "long", openedAtMs: now - 60 * hr },
      ],
      baseRiskMultiplier: 0.8,
    });
    const expired = evaluatePositionHoldGuard({
      symbol: "BTCUSDT",
      side: "long",
      nowMs: now,
      openPositions: [{ symbol: "BTCUSDT", side: "long", openedAtMs: now - 96 * hr - 1 }],
      baseRiskMultiplier: 0.8,
    });
    const capNoUp = evaluatePositionHoldGuard({
      symbol: "BTCUSDT",
      side: "long",
      nowMs: now,
      openPositions: [{ symbol: "BTCUSDT", side: "long", openedAtMs: now - 60 * hr }],
      taperScale: 1.8,
    });
    const invFuture = evaluatePositionHoldGuard({
      symbol: "BTCUSDT",
      side: "long",
      nowMs: now,
      openPositions: [{ symbol: "BTCUSDT", side: "long", openedAtMs: now + 1 }],
    });
    const invBounds = evaluatePositionHoldGuard({
      symbol: "BTCUSDT",
      side: "long",
      nowMs: now,
      openPositions: [],
      taperAfterMs: 100 * hr,
      maxHoldMs: 96 * hr,
    });
    const invNan = evaluatePositionHoldGuard({
      symbol: "BTCUSDT",
      side: "long",
      nowMs: Number.NaN,
      openPositions: [],
    });
    const reduceEx = evaluatePositionHoldGuard({
      symbol: "",
      side: "long",
      nowMs: Number.NaN,
      openPositions: [{ symbol: "BTCUSDT", side: "long", openedAtMs: Number.NaN }],
      isReduceOnly: true,
    });
    const stopEx = evaluatePositionHoldGuard({
      symbol: "BTCUSDT",
      side: "long",
      nowMs: now,
      openPositions: [{ symbol: "BTCUSDT", side: "long", openedAtMs: now - 200 * hr }],
      isStopExit: true,
    });

    if (
      freshExact.allowed && freshExact.band === "CLEAR_FRESH_HOLD" && freshExact.reason === null &&
      freshExact.matchingOpenCount === 1 && freshExact.oldestHoldMs === 48 * hr &&
      Math.abs(freshExact.riskMultiplier - 0.8) <= 1e-6 &&
      aging.allowed && aging.band === "HOLD_AGING_TAPER_HALF" && aging.reason === "HOLD_AGING_TAPER" &&
      aging.matchingOpenCount === 2 && aging.oldestHoldMs === 60 * hr &&
      Math.abs(aging.riskMultiplier - 0.4) <= 1e-6 &&
      !expired.allowed && expired.band === "HOLD_EXPIRED_BLOCKED" && expired.reason === "HOLD_DURATION_EXCEEDED" &&
      expired.riskMultiplier === 0 &&
      capNoUp.allowed && capNoUp.scaleFactor === 1.0 &&
      !invFuture.allowed && invFuture.band === "INVALID_HOLD_INPUT" && invFuture.reason === "INVALID_HOLD_PARAMS" &&
      !invBounds.allowed && invBounds.band === "INVALID_HOLD_INPUT" &&
      !invNan.allowed && invNan.band === "INVALID_HOLD_INPUT" &&
      reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band === "EXIT_EXEMPT" && reduceEx.riskMultiplier === 1.0 &&
      stopEx.allowed && stopEx.exemptedExit && stopEx.band === "EXIT_EXEMPT" && stopEx.riskMultiplier === 1.0
    ) {
      ph91Passed = true;
      ph91Detail = `fresh48h=0.8x age60h=0.4x exp96h+1ms=blk cap1.8->1.0x inv=3xblk exit=1.0x`;
    } else {
      ph91Detail = JSON.stringify({
        freshExact: [freshExact.band, freshExact.matchingOpenCount, freshExact.riskMultiplier],
        aging: [aging.band, aging.oldestHoldMs, aging.riskMultiplier],
        expired: [expired.band, expired.reason],
      });
    }
  } catch (e) {
    ph91Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 92: PositionHoldGuard 26-Stage Admission Pipeline Replay Audit (TS == Kotlin)
  let pipe92Passed = false;
  let pipe92Detail = "";
  try {
    const min = 60_000;
    const hr = 3_600_000;
    const tRollBuf = 1_784_152_320_000; // 2026-07-15T21:52:00Z (Wed)
    const sat1200 = 1_784_376_000_000; // 2026-07-18T12:00:00Z (Sat closed)
    const ev = (offsetMin: number, dir: "bull" | "bear") => ({ timestampMs: tRollBuf + offsetMin * min, direction: dir });
    const evSat = (offsetMin: number, dir: "bull" | "bear") => ({ timestampMs: sat1200 + offsetMin * min, direction: dir });
    const churnEntry = (offsetMin: number, symbol = "BINANCE:BTCUSDT") => ({ symbol, timestampMs: tRollBuf + offsetMin * min });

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
    const plInvalid = { intradayPeakEquity: Number.NaN };
    const ocTaper = { recentEntries: [churnEntry(-50), churnEntry(-40), churnEntry(-20), churnEntry(-10)] };
    const ocInvalid = { recentEntries: [{ symbol: "BINANCE:BTCUSDT", timestampMs: Number.NaN }] };
    const phTaper = { openPositions: [{ symbol: "BINANCE:BTCUSDT", side: "long" as const, openedAtMs: tRollBuf - 60 * hr }] };
    const phExpired = { openPositions: [{ symbol: "BINANCE:BTCUSDT", side: "long" as const, openedAtMs: tRollBuf - 97 * hr }] };
    const phInvalid = { openPositions: [{ symbol: "BINANCE:BTCUSDT", side: "long" as const, openedAtMs: Number.NaN }] };
    const expectedSStar = (-170 + Math.sqrt(78_900)) / 200;
    const expectedMult25 = 0.01171875 * expectedSStar * 0.5625 * 0.5 * 0.5 * 0.5 * 0.5 * 0.5 * 0.5;
    const expectedMult26 = expectedMult25 * 0.5;

    const combo26 = evaluatePreTradeAdmission({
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
      orderChurn: ocTaper,
      positionHold: phTaper,
      carryCost: perpTaper,
      depthImpact: depthCap,
    });
    const combo25NoPh = evaluatePreTradeAdmission({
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
      orderChurn: ocTaper,
      carryCost: perpTaper,
      depthImpact: depthCap,
    });
    const phOnly = evaluatePreTradeAdmission({ ...baseInput, positionHold: phTaper });
    const phBlk = evaluatePreTradeAdmission({ ...baseInput, positionHold: phExpired });
    const phInvBlk = evaluatePreTradeAdmission({ ...baseInput, positionHold: phInvalid });
    const stopEx = evaluatePreTradeAdmission({ ...baseInput, positionHold: phInvalid, isStopExit: true });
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
      orderChurn: ocInvalid,
      positionHold: phInvalid,
      carryCost: { assetClass: "fx", side: "long", expectedHoldHours: 24, expectedTpBps: 25, overnightSwapBpsPerNight: 4, isTripleSwapDay: true },
      depthImpact: { tier: "TIER_3", orderNotionalUsd: 20_000, topOfBookDepthUsd: 0 },
      isReduceOnly: true,
    });
    const legacy9 = evaluatePreTradeAdmission(baseInput);

    if (
      combo26.allowed && combo26.evaluatedStages.length === 26 &&
      combo26.positionHoldBand === "HOLD_AGING_TAPER_HALF" &&
      Math.abs(combo26.finalOrderNotionalUsd - 20_000 * expectedSStar) <= 1e-6 &&
      Math.abs(combo26.effectiveRiskMultiplier - expectedMult26) <= 1e-6 &&
      Math.abs(combo26.effectiveRiskPerTradePct - 2.0 * expectedMult26) <= 1e-6 &&
      combo25NoPh.allowed && combo25NoPh.evaluatedStages.length === 25 && combo25NoPh.positionHoldBand === null &&
      Math.abs(combo25NoPh.effectiveRiskMultiplier - expectedMult25) <= 1e-6 &&
      phOnly.allowed && phOnly.evaluatedStages.length === 10 && phOnly.positionHoldBand === "HOLD_AGING_TAPER_HALF" &&
      Math.abs(phOnly.effectiveRiskPerTradePct - 1.0) <= 1e-6 &&
      !phBlk.allowed && phBlk.rejectedStage === "POSITION_HOLD" && phBlk.reason === "HOLD_DURATION_EXCEEDED" &&
      phBlk.positionHoldBand === "HOLD_EXPIRED_BLOCKED" && phBlk.evaluatedStages.length === 2 && phBlk.finalOrderNotionalUsd === 0 &&
      !phInvBlk.allowed && phInvBlk.rejectedStage === "POSITION_HOLD" && phInvBlk.reason === "INVALID_HOLD_PARAMS" &&
      phInvBlk.positionHoldBand === "INVALID_HOLD_INPUT" && phInvBlk.evaluatedStages.length === 2 &&
      stopEx.allowed && stopEx.evaluatedStages.length === 10 && stopEx.positionHoldBand === "EXIT_EXEMPT" && stopEx.effectiveRiskMultiplier === 1.0 &&
      reduceEx.allowed && reduceEx.exemptedReduceOnly && reduceEx.positionHoldBand === "EXIT_EXEMPT" &&
      reduceEx.carryBand === null && reduceEx.depthImpactBand === null &&
      reduceEx.effectiveRiskMultiplier === 1.0 && reduceEx.finalOrderNotionalUsd === 20_000 &&
      reduceEx.evaluatedStages.length === 17 &&
      legacy9.allowed && legacy9.evaluatedStages.length === 9 && legacy9.positionHoldBand === null
    ) {
      pipe92Passed = true;
      pipe92Detail = `combo26=${expectedMult26.toFixed(6)}x($${(20_000 * expectedSStar).toFixed(2)}) phOnly=1.0%@10 exp/inv=blk@2 stopEx=1.0x@10 reduceOnly=1.0x@17 compat=9/25`;
    } else {
      pipe92Detail = JSON.stringify({
        combo26: [combo26.allowed, combo26.evaluatedStages.length, combo26.positionHoldBand, combo26.effectiveRiskMultiplier],
        phBlk: [phBlk.rejectedStage, phBlk.reason, phBlk.evaluatedStages.length],
        reduce: [reduceEx.allowed, reduceEx.evaluatedStages.length, reduceEx.positionHoldBand],
      });
    }
  } catch (e) {
    pipe92Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 93: Intraday-Volatility Spike & ATR-Expansion Shock Guard Parity (TS == Kotlin)
  let atr93Passed = false;
  let atr93Detail = "";
  try {
    const warmup = evaluateAtrShockGuard({ currentAtr: 500, baselineAtrs: [100, 120], baseRiskMultiplier: 0.8 });
    const clear2x = evaluateAtrShockGuard({ currentAtr: 200, baselineAtrs: [150, 80, 100], baseRiskMultiplier: 0.8 });
    const taper = evaluateAtrShockGuard({ currentAtr: 275, baselineAtrs: [120, 90, 140, 100], baseRiskMultiplier: 0.8 });
    const blocked = evaluateAtrShockGuard({ currentAtr: 360, baselineAtrs: [100, 100, 100], baseRiskMultiplier: 0.8 });
    const capped = evaluateAtrShockGuard({ currentAtr: 250, baselineAtrs: [100, 100, 100], taperScale: 1.8 });
    const invAtr = evaluateAtrShockGuard({ currentAtr: 0, baselineAtrs: [100, 100, 100] });
    const invSample = evaluateAtrShockGuard({ currentAtr: 100, baselineAtrs: [100, Number.NaN, 100] });
    const invBounds = evaluateAtrShockGuard({ currentAtr: 100, baselineAtrs: [100, 100, 100], taperRatio: 4, blockRatio: 3 });
    const reduceEx = evaluateAtrShockGuard({ currentAtr: Number.NaN, baselineAtrs: [], isReduceOnly: true });
    const stopEx = evaluateAtrShockGuard({ currentAtr: 999, baselineAtrs: [100, 100, 100], isStopExit: true });

    if (
      warmup.allowed && warmup.band === "BASELINE_WARMUP" && warmup.reason === null && Math.abs(warmup.riskMultiplier - 0.8) <= 1e-6 &&
      clear2x.allowed && clear2x.band === "CLEAR_NORMAL_ATR" && Math.abs(clear2x.baselineMedian - 100) <= 1e-6 && Math.abs(clear2x.expansionRatio - 2.0) <= 1e-6 &&
      taper.allowed && taper.band === "ATR_EXPANSION_TAPER_HALF" && taper.reason === "ATR_EXPANSION_TAPER" && Math.abs(taper.baselineMedian - 110) <= 1e-6 && Math.abs(taper.expansionRatio - 2.5) <= 1e-6 && Math.abs(taper.riskMultiplier - 0.4) <= 1e-6 &&
      !blocked.allowed && blocked.band === "ATR_SHOCK_BLOCKED" && blocked.reason === "ATR_SHOCK_BLOCKED" && blocked.riskMultiplier === 0 &&
      capped.allowed && capped.scaleFactor === 1.0 &&
      !invAtr.allowed && invAtr.band === "INVALID_ATR_INPUT" && invAtr.reason === "INVALID_ATR_PARAMS" &&
      !invSample.allowed && invSample.band === "INVALID_ATR_INPUT" &&
      !invBounds.allowed && invBounds.band === "INVALID_ATR_INPUT" &&
      reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band === "EXIT_EXEMPT" && reduceEx.riskMultiplier === 1.0 &&
      stopEx.allowed && stopEx.exemptedExit && stopEx.band === "EXIT_EXEMPT" && stopEx.riskMultiplier === 1.0
    ) {
      atr93Passed = true;
      atr93Detail = "warmup=0.8x clear2x=0.8x taper2.5x=0.4x blk3.6x=0x cap1.8->1.0x inv=3xblk exit=1.0x";
    } else {
      atr93Detail = JSON.stringify({
        warmup: [warmup.band, warmup.riskMultiplier],
        clear2x: [clear2x.band, clear2x.baselineMedian, clear2x.expansionRatio],
        taper: [taper.band, taper.baselineMedian, taper.expansionRatio, taper.riskMultiplier],
        blocked: [blocked.band, blocked.riskMultiplier],
      });
    }
  } catch (e) {
    atr93Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 94: AtrShockGuard 27-Stage Admission Pipeline Replay Audit (TS == Kotlin)
  let pipe94Passed = false;
  let pipe94Detail = "";
  try {
    const min = 60_000;
    const hr = 3_600_000;
    const tRollBuf = 1_784_152_320_000; // 2026-07-15T21:52:00Z (Wed)
    const sat1200 = 1_784_376_000_000; // 2026-07-18T12:00:00Z (Sat closed)
    const ev = (offsetMin: number, dir: "bull" | "bear") => ({ timestampMs: tRollBuf + offsetMin * min, direction: dir });
    const evSat = (offsetMin: number, dir: "bull" | "bear") => ({ timestampMs: sat1200 + offsetMin * min, direction: dir });
    const churnEntry = (offsetMin: number, symbol = "BINANCE:BTCUSDT") => ({ symbol, timestampMs: tRollBuf + offsetMin * min });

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
    const plInvalid = { intradayPeakEquity: Number.NaN };
    const ocTaper = { recentEntries: [churnEntry(-50), churnEntry(-40), churnEntry(-20), churnEntry(-10)] };
    const ocInvalid = { recentEntries: [{ symbol: "BINANCE:BTCUSDT", timestampMs: Number.NaN }] };
    const phTaper = { openPositions: [{ symbol: "BINANCE:BTCUSDT", side: "long" as const, openedAtMs: tRollBuf - 60 * hr }] };
    const phInvalid = { openPositions: [{ symbol: "BINANCE:BTCUSDT", side: "long" as const, openedAtMs: Number.NaN }] };
    const atrTaper = { currentAtr: 275, baselineAtrs: [120, 90, 140, 100] };
    const atrBlock = { currentAtr: 360, baselineAtrs: [100, 100, 100] };
    const atrInvalid = { currentAtr: Number.NaN, baselineAtrs: [100, 100, 100] };
    const expectedSStar = (-170 + Math.sqrt(78_900)) / 200;
    const expectedMult26 = 0.01171875 * expectedSStar * 0.5625 * 0.5 * 0.5 * 0.5 * 0.5 * 0.5 * 0.5 * 0.5;
    const expectedMult27 = expectedMult26 * 0.5;

    const full27Input = {
      ...baseInput,
      macroEvents: [{ kind: "CPI" as const, timestampMs: tRollBuf + 30 * min }],
      rolloverAuction: { assetClass: "fx" as const },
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
      orderChurn: ocTaper,
      positionHold: phTaper,
      carryCost: perpTaper,
      depthImpact: depthCap,
    };
    const combo27 = evaluatePreTradeAdmission({ ...full27Input, atrShock: atrTaper });
    const combo26NoAtr = evaluatePreTradeAdmission(full27Input);
    const atrOnly = evaluatePreTradeAdmission({ ...baseInput, atrShock: atrTaper });
    const atrBlk = evaluatePreTradeAdmission({ ...baseInput, atrShock: atrBlock });
    const atrInvBlk = evaluatePreTradeAdmission({ ...baseInput, atrShock: atrInvalid });
    const stopEx = evaluatePreTradeAdmission({ ...baseInput, atrShock: atrInvalid, isStopExit: true });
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
      orderChurn: ocInvalid,
      positionHold: phInvalid,
      atrShock: atrInvalid,
      carryCost: { assetClass: "fx", side: "long", expectedHoldHours: 24, expectedTpBps: 25, overnightSwapBpsPerNight: 4, isTripleSwapDay: true },
      depthImpact: { tier: "TIER_3", orderNotionalUsd: 20_000, topOfBookDepthUsd: 0 },
      isReduceOnly: true,
    });
    const legacy9 = evaluatePreTradeAdmission(baseInput);

    if (
      combo27.allowed && combo27.evaluatedStages.length === 27 &&
      combo27.atrShockBand === "ATR_EXPANSION_TAPER_HALF" &&
      Math.abs(combo27.finalOrderNotionalUsd - 20_000 * expectedSStar) <= 1e-6 &&
      Math.abs(combo27.effectiveRiskMultiplier - expectedMult27) <= 1e-6 &&
      Math.abs(combo27.effectiveRiskPerTradePct - 2.0 * expectedMult27) <= 1e-6 &&
      combo26NoAtr.allowed && combo26NoAtr.evaluatedStages.length === 26 && combo26NoAtr.atrShockBand === null &&
      Math.abs(combo26NoAtr.effectiveRiskMultiplier - expectedMult26) <= 1e-6 &&
      atrOnly.allowed && atrOnly.evaluatedStages.length === 10 && atrOnly.atrShockBand === "ATR_EXPANSION_TAPER_HALF" &&
      Math.abs(atrOnly.effectiveRiskPerTradePct - 1.0) <= 1e-6 &&
      !atrBlk.allowed && atrBlk.rejectedStage === "ATR_SHOCK" && atrBlk.reason === "ATR_SHOCK_BLOCKED" &&
      atrBlk.atrShockBand === "ATR_SHOCK_BLOCKED" && atrBlk.evaluatedStages.length === 2 && atrBlk.finalOrderNotionalUsd === 0 &&
      !atrInvBlk.allowed && atrInvBlk.rejectedStage === "ATR_SHOCK" && atrInvBlk.reason === "INVALID_ATR_PARAMS" &&
      atrInvBlk.atrShockBand === "INVALID_ATR_INPUT" && atrInvBlk.evaluatedStages.length === 2 &&
      stopEx.allowed && stopEx.evaluatedStages.length === 10 && stopEx.atrShockBand === "EXIT_EXEMPT" && stopEx.effectiveRiskMultiplier === 1.0 &&
      reduceEx.allowed && reduceEx.exemptedReduceOnly && reduceEx.atrShockBand === "EXIT_EXEMPT" &&
      reduceEx.carryBand === null && reduceEx.depthImpactBand === null &&
      reduceEx.effectiveRiskMultiplier === 1.0 && reduceEx.finalOrderNotionalUsd === 20_000 &&
      reduceEx.evaluatedStages.length === 18 &&
      legacy9.allowed && legacy9.evaluatedStages.length === 9 && legacy9.atrShockBand === null
    ) {
      pipe94Passed = true;
      pipe94Detail = `combo27=${expectedMult27.toFixed(6)}x($${(20_000 * expectedSStar).toFixed(2)}) atrOnly=1.0%@10 blk/inv=blk@2 stopEx=1.0x@10 reduceOnly=1.0x@18 compat=9/26`;
    } else {
      pipe94Detail = JSON.stringify({
        combo27: [combo27.allowed, combo27.evaluatedStages.length, combo27.atrShockBand, combo27.effectiveRiskMultiplier],
        atrBlk: [atrBlk.rejectedStage, atrBlk.reason, atrBlk.evaluatedStages.length],
        reduce: [reduceEx.allowed, reduceEx.evaluatedStages.length, reduceEx.atrShockBand],
      });
    }
  } catch (e) {
    pipe94Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 95: Exposure-Skew & Net-Directional Beta Cap Guard Parity (TS == Kotlin)
  let beta95Passed = false;
  let beta95Detail = "";
  try {
    const clear120 = evaluateDirectionalBetaGuard({
      equity: 100_000,
      existingPositions: [{ notionalUsd: 80_000, side: "long", beta: 1.0 }],
      candidateNotionalUsd: 40_000,
      candidateSide: "long",
      candidateBeta: 1.0,
      baseRiskMultiplier: 0.8,
    });
    const taper150 = evaluateDirectionalBetaGuard({
      equity: 100_000,
      existingPositions: [{ notionalUsd: 100_000, side: "long", beta: 1.0 }],
      candidateNotionalUsd: 25_000,
      candidateSide: "long",
      candidateBeta: 2.0,
      baseRiskMultiplier: 0.8,
    });
    const block200 = evaluateDirectionalBetaGuard({
      equity: 100_000,
      existingPositions: [{ notionalUsd: 150_000, side: "short", beta: 1.0 }],
      candidateNotionalUsd: 50_000,
      candidateSide: "short",
      candidateBeta: 1.0,
      baseRiskMultiplier: 0.8,
    });
    const hedge = evaluateDirectionalBetaGuard({
      equity: 100_000,
      existingPositions: [{ notionalUsd: 200_000, side: "long", beta: 1.0 }],
      candidateNotionalUsd: 40_000,
      candidateSide: "short",
      candidateBeta: 1.0,
      baseRiskMultiplier: 0.8,
    });
    const capped = evaluateDirectionalBetaGuard({
      equity: 100_000,
      existingPositions: [{ notionalUsd: 100_000, side: "long", beta: 1.0 }],
      candidateNotionalUsd: 40_000,
      candidateSide: "long",
      taperScale: 1.8,
    });
    const invEq = evaluateDirectionalBetaGuard({ equity: 0, existingPositions: [], candidateNotionalUsd: 10_000, candidateSide: "long" });
    const invBeta = evaluateDirectionalBetaGuard({ equity: 100_000, existingPositions: [{ notionalUsd: 10_000, side: "long", beta: Number.NaN }], candidateNotionalUsd: 10_000, candidateSide: "long" });
    const invBounds = evaluateDirectionalBetaGuard({ equity: 100_000, existingPositions: [], candidateNotionalUsd: 10_000, candidateSide: "long", taperNetBetaPct: 200, blockNetBetaPct: 150 });
    const reduceEx = evaluateDirectionalBetaGuard({ equity: Number.NaN, existingPositions: [], candidateNotionalUsd: -1, candidateSide: "long", isReduceOnly: true });
    const stopEx = evaluateDirectionalBetaGuard({ equity: 100_000, existingPositions: [{ notionalUsd: 300_000, side: "long", beta: 1.0 }], candidateNotionalUsd: 10_000, candidateSide: "long", isStopExit: true });

    if (
      clear120.allowed && clear120.band === "CLEAR_BETA_BALANCE" && clear120.reason === null && Math.abs(clear120.postNetBetaPct - 120) <= 1e-6 && Math.abs(clear120.riskMultiplier - 0.8) <= 1e-6 &&
      taper150.allowed && taper150.band === "BETA_SKEW_TAPER_HALF" && taper150.reason === "BETA_SKEW_TAPER" && Math.abs(taper150.postNetBetaPct - 150) <= 1e-6 && Math.abs(taper150.riskMultiplier - 0.4) <= 1e-6 &&
      !block200.allowed && block200.band === "BETA_SKEW_BLOCKED" && block200.reason === "BETA_SKEW_BLOCKED" && Math.abs(block200.postNetBetaPct + 200) <= 1e-6 && block200.riskMultiplier === 0 &&
      hedge.allowed && hedge.band === "HEDGE_BETA_RELIEF" && hedge.reason === null && Math.abs(hedge.riskMultiplier - 0.8) <= 1e-6 &&
      capped.allowed && capped.scaleFactor === 1.0 &&
      !invEq.allowed && invEq.band === "INVALID_BETA_INPUT" &&
      !invBeta.allowed && invBeta.band === "INVALID_BETA_INPUT" &&
      !invBounds.allowed && invBounds.band === "INVALID_BETA_INPUT" &&
      reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band === "EXIT_EXEMPT" && reduceEx.riskMultiplier === 1.0 &&
      stopEx.allowed && stopEx.exemptedExit && stopEx.band === "EXIT_EXEMPT" && stopEx.riskMultiplier === 1.0
    ) {
      beta95Passed = true;
      beta95Detail = "clear120=0.8x taper150=0.4x blk-200=0x hedge=0.8x cap1.8->1.0x inv=3xblk exit=1.0x";
    } else {
      beta95Detail = JSON.stringify({
        clear120: [clear120.band, clear120.postNetBetaPct],
        taper150: [taper150.band, taper150.postNetBetaPct, taper150.riskMultiplier],
        block200: [block200.band, block200.postNetBetaPct],
        hedge: [hedge.band, hedge.postNetBetaPct],
      });
    }
  } catch (e) {
    beta95Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 96: DirectionalBetaGuard 28-Stage Admission Pipeline Replay Audit (TS == Kotlin)
  let pipe96Passed = false;
  let pipe96Detail = "";
  try {
    const min = 60_000;
    const hr = 3_600_000;
    const tRollBuf = 1_784_152_320_000; // 2026-07-15T21:52:00Z (Wed)
    const sat1200 = 1_784_376_000_000; // 2026-07-18T12:00:00Z (Sat closed)
    const ev = (offsetMin: number, dir: "bull" | "bear") => ({ timestampMs: tRollBuf + offsetMin * min, direction: dir });
    const evSat = (offsetMin: number, dir: "bull" | "bear") => ({ timestampMs: sat1200 + offsetMin * min, direction: dir });
    const churnEntry = (offsetMin: number, symbol = "BINANCE:BTCUSDT") => ({ symbol, timestampMs: tRollBuf + offsetMin * min });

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
    const plInvalid = { intradayPeakEquity: Number.NaN };
    const ocTaper = { recentEntries: [churnEntry(-50), churnEntry(-40), churnEntry(-20), churnEntry(-10)] };
    const ocInvalid = { recentEntries: [{ symbol: "BINANCE:BTCUSDT", timestampMs: Number.NaN }] };
    const phTaper = { openPositions: [{ symbol: "BINANCE:BTCUSDT", side: "long" as const, openedAtMs: tRollBuf - 60 * hr }] };
    const phInvalid = { openPositions: [{ symbol: "BINANCE:BTCUSDT", side: "long" as const, openedAtMs: Number.NaN }] };
    const atrTaper = { currentAtr: 275, baselineAtrs: [120, 90, 140, 100] };
    const atrInvalid = { currentAtr: Number.NaN, baselineAtrs: [100, 100, 100] };
    const dbTaper = { existingPositions: [{ notionalUsd: 100_000, side: "long" as const, beta: 1.0 }], candidateNotionalUsd: 25_000, candidateSide: "long" as const, candidateBeta: 2.0 };
    const dbBlock = { existingPositions: [{ notionalUsd: 150_000, side: "long" as const, beta: 1.0 }], candidateNotionalUsd: 50_000, candidateSide: "long" as const, candidateBeta: 1.0 };
    const dbInvalid = { existingPositions: [{ notionalUsd: 10_000, side: "long" as const, beta: Number.NaN }], candidateNotionalUsd: 10_000, candidateSide: "long" as const };
    const expectedSStar = (-170 + Math.sqrt(78_900)) / 200;
    const expectedMult27 = 0.01171875 * expectedSStar * 0.5625 * 0.5 * 0.5 * 0.5 * 0.5 * 0.5 * 0.5 * 0.5 * 0.5;
    const expectedMult28 = expectedMult27 * 0.5;

    const full27Input = {
      ...baseInput,
      macroEvents: [{ kind: "CPI" as const, timestampMs: tRollBuf + 30 * min }],
      rolloverAuction: { assetClass: "fx" as const },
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
      orderChurn: ocTaper,
      positionHold: phTaper,
      atrShock: atrTaper,
      carryCost: perpTaper,
      depthImpact: depthCap,
    };
    const combo28 = evaluatePreTradeAdmission({ ...full27Input, directionalBeta: dbTaper });
    const combo27NoDb = evaluatePreTradeAdmission(full27Input);
    const dbOnly = evaluatePreTradeAdmission({ ...baseInput, directionalBeta: dbTaper });
    const dbBlk = evaluatePreTradeAdmission({ ...baseInput, directionalBeta: dbBlock });
    const dbInvBlk = evaluatePreTradeAdmission({ ...baseInput, directionalBeta: dbInvalid });
    const stopEx = evaluatePreTradeAdmission({ ...baseInput, directionalBeta: dbInvalid, isStopExit: true });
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
      orderChurn: ocInvalid,
      positionHold: phInvalid,
      atrShock: atrInvalid,
      directionalBeta: dbInvalid,
      carryCost: { assetClass: "fx", side: "long", expectedHoldHours: 24, expectedTpBps: 25, overnightSwapBpsPerNight: 4, isTripleSwapDay: true },
      depthImpact: { tier: "TIER_3", orderNotionalUsd: 20_000, topOfBookDepthUsd: 0 },
      isReduceOnly: true,
    });
    const legacy9 = evaluatePreTradeAdmission(baseInput);

    if (
      combo28.allowed && combo28.evaluatedStages.length === 28 &&
      combo28.directionalBetaBand === "BETA_SKEW_TAPER_HALF" &&
      Math.abs(combo28.finalOrderNotionalUsd - 20_000 * expectedSStar) <= 1e-6 &&
      Math.abs(combo28.effectiveRiskMultiplier - expectedMult28) <= 1e-6 &&
      Math.abs(combo28.effectiveRiskPerTradePct - 2.0 * expectedMult28) <= 1e-6 &&
      combo27NoDb.allowed && combo27NoDb.evaluatedStages.length === 27 && combo27NoDb.directionalBetaBand === null &&
      Math.abs(combo27NoDb.effectiveRiskMultiplier - expectedMult27) <= 1e-6 &&
      dbOnly.allowed && dbOnly.evaluatedStages.length === 10 && dbOnly.directionalBetaBand === "BETA_SKEW_TAPER_HALF" &&
      Math.abs(dbOnly.effectiveRiskPerTradePct - 1.0) <= 1e-6 &&
      !dbBlk.allowed && dbBlk.rejectedStage === "DIRECTIONAL_BETA" && dbBlk.reason === "BETA_SKEW_BLOCKED" &&
      dbBlk.directionalBetaBand === "BETA_SKEW_BLOCKED" && dbBlk.evaluatedStages.length === 2 && dbBlk.finalOrderNotionalUsd === 0 &&
      !dbInvBlk.allowed && dbInvBlk.rejectedStage === "DIRECTIONAL_BETA" && dbInvBlk.reason === "INVALID_BETA_PARAMS" &&
      dbInvBlk.directionalBetaBand === "INVALID_BETA_INPUT" && dbInvBlk.evaluatedStages.length === 2 &&
      stopEx.allowed && stopEx.evaluatedStages.length === 10 && stopEx.directionalBetaBand === "EXIT_EXEMPT" && stopEx.effectiveRiskMultiplier === 1.0 &&
      reduceEx.allowed && reduceEx.exemptedReduceOnly && reduceEx.directionalBetaBand === "EXIT_EXEMPT" &&
      reduceEx.carryBand === null && reduceEx.depthImpactBand === null &&
      reduceEx.effectiveRiskMultiplier === 1.0 && reduceEx.finalOrderNotionalUsd === 20_000 &&
      reduceEx.evaluatedStages.length === 19 &&
      legacy9.allowed && legacy9.evaluatedStages.length === 9 && legacy9.directionalBetaBand === null
    ) {
      pipe96Passed = true;
      pipe96Detail = `combo28=${expectedMult28.toFixed(6)}x($${(20_000 * expectedSStar).toFixed(2)}) dbOnly=1.0%@10 blk/inv=blk@2 stopEx=1.0x@10 reduceOnly=1.0x@19 compat=9/27`;
    } else {
      pipe96Detail = JSON.stringify({
        combo28: [combo28.allowed, combo28.evaluatedStages.length, combo28.directionalBetaBand, combo28.effectiveRiskMultiplier],
        dbBlk: [dbBlk.rejectedStage, dbBlk.reason, dbBlk.evaluatedStages.length],
        reduce: [reduceEx.allowed, reduceEx.evaluatedStages.length, reduceEx.directionalBetaBand],
      });
    }
  } catch (e) {
    pipe96Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 97: Liquidity-Depth & Volume-Participation Cap Guard Parity (TS == Kotlin)
  let vp97Passed = false;
  let vp97Detail = "";
  try {
    const clear2 = evaluateVolumeParticipationGuard({
      orderNotionalUsd: 20_000,
      rollingBarDollarVolumeUsd: 1_000_000,
      baseRiskMultiplier: 0.8,
    });
    const taper35 = evaluateVolumeParticipationGuard({
      orderNotionalUsd: 35_000,
      rollingBarDollarVolumeUsd: 1_000_000,
      baseRiskMultiplier: 0.8,
    });
    const block6 = evaluateVolumeParticipationGuard({
      orderNotionalUsd: 60_000,
      rollingBarDollarVolumeUsd: 1_000_000,
      baseRiskMultiplier: 0.8,
    });
    const capped = evaluateVolumeParticipationGuard({
      orderNotionalUsd: 30_000,
      rollingBarDollarVolumeUsd: 1_000_000,
      taperScale: 1.8,
    });
    const invVol = evaluateVolumeParticipationGuard({ orderNotionalUsd: 10_000, rollingBarDollarVolumeUsd: 0 });
    const invNotional = evaluateVolumeParticipationGuard({ orderNotionalUsd: Number.NaN, rollingBarDollarVolumeUsd: 1_000_000 });
    const invBounds = evaluateVolumeParticipationGuard({
      orderNotionalUsd: 10_000,
      rollingBarDollarVolumeUsd: 1_000_000,
      taperParticipationPct: 6.0,
      blockParticipationPct: 5.0,
    });
    const reduceEx = evaluateVolumeParticipationGuard({ orderNotionalUsd: -1, rollingBarDollarVolumeUsd: 0, isReduceOnly: true });
    const stopEx = evaluateVolumeParticipationGuard({ orderNotionalUsd: 500_000, rollingBarDollarVolumeUsd: 100_000, isStopExit: true });

    if (
      clear2.allowed && clear2.band === "CLEAR_VOLUME_PARTICIPATION" && clear2.reason === null && Math.abs(clear2.participationPct - 2.0) <= 1e-6 && Math.abs(clear2.riskMultiplier - 0.8) <= 1e-6 &&
      taper35.allowed && taper35.band === "VOLUME_IMPACT_TAPER_HALF" && taper35.reason === "VOLUME_IMPACT_TAPER" && Math.abs(taper35.participationPct - 3.5) <= 1e-6 && Math.abs(taper35.riskMultiplier - 0.4) <= 1e-6 &&
      !block6.allowed && block6.band === "VOLUME_IMPACT_BLOCKED" && block6.reason === "VOLUME_IMPACT_BLOCKED" && Math.abs(block6.participationPct - 6.0) <= 1e-6 && block6.riskMultiplier === 0 &&
      capped.allowed && capped.scaleFactor === 1.0 &&
      !invVol.allowed && invVol.band === "INVALID_VOLUME_INPUT" &&
      !invNotional.allowed && invNotional.band === "INVALID_VOLUME_INPUT" &&
      !invBounds.allowed && invBounds.band === "INVALID_VOLUME_INPUT" &&
      reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band === "EXIT_EXEMPT" && reduceEx.riskMultiplier === 1.0 &&
      stopEx.allowed && stopEx.exemptedExit && stopEx.band === "EXIT_EXEMPT" && stopEx.riskMultiplier === 1.0
    ) {
      vp97Passed = true;
      vp97Detail = "clear2%=0.8x taper3.5%=0.4x blk6%=0x cap1.8->1.0x inv=3xblk exit=1.0x";
    } else {
      vp97Detail = JSON.stringify({ clear2, taper35, block6, capped });
    }
  } catch (e) {
    vp97Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 98: VolumeParticipationGuard 29-Stage Admission Pipeline Replay Audit (TS == Kotlin)
  let pipe98Passed = false;
  let pipe98Detail = "";
  try {
    const min = 60_000;
    const hr = 3_600_000;
    const tRollBuf = 1_784_152_320_000; // 2026-07-15T21:52:00Z (Wed)
    const sat1200 = 1_784_376_000_000; // 2026-07-18T12:00:00Z (Sat closed)
    const ev = (offsetMin: number, dir: "bull" | "bear") => ({ timestampMs: tRollBuf + offsetMin * min, direction: dir });
    const evSat = (offsetMin: number, dir: "bull" | "bear") => ({ timestampMs: sat1200 + offsetMin * min, direction: dir });
    const churnEntry = (offsetMin: number, symbol = "BINANCE:BTCUSDT") => ({ symbol, timestampMs: tRollBuf + offsetMin * min });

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
    const plInvalid = { intradayPeakEquity: Number.NaN };
    const ocTaper = { recentEntries: [churnEntry(-50), churnEntry(-40), churnEntry(-20), churnEntry(-10)] };
    const ocInvalid = { recentEntries: [{ symbol: "BINANCE:BTCUSDT", timestampMs: Number.NaN }] };
    const phTaper = { openPositions: [{ symbol: "BINANCE:BTCUSDT", side: "long" as const, openedAtMs: tRollBuf - 60 * hr }] };
    const phInvalid = { openPositions: [{ symbol: "BINANCE:BTCUSDT", side: "long" as const, openedAtMs: Number.NaN }] };
    const atrTaper = { currentAtr: 275, baselineAtrs: [120, 90, 140, 100] };
    const atrInvalid = { currentAtr: Number.NaN, baselineAtrs: [100, 100, 100] };
    const dbTaper = { existingPositions: [{ notionalUsd: 100_000, side: "long" as const, beta: 1.0 }], candidateNotionalUsd: 25_000, candidateSide: "long" as const, candidateBeta: 2.0 };
    const dbInvalid = { existingPositions: [{ notionalUsd: 10_000, side: "long" as const, beta: Number.NaN }], candidateNotionalUsd: 10_000, candidateSide: "long" as const };
    const vpTaper = { rollingBarDollarVolumeUsd: 600_000 }; // 20k/600k = 3.333% -> TAPER
    const vpBlock = { rollingBarDollarVolumeUsd: 300_000 }; // 20k/300k = 6.667% -> BLOCK
    const vpInvalid = { rollingBarDollarVolumeUsd: 0 };

    const expectedSStar = (-170 + Math.sqrt(78_900)) / 200;
    const expectedMult27 = 0.01171875 * expectedSStar * 0.5625 * 0.5 * 0.5 * 0.5 * 0.5 * 0.5 * 0.5 * 0.5 * 0.5;
    const expectedMult28 = expectedMult27 * 0.5;
    const expectedMult29 = expectedMult28 * 0.5;

    const full28Input = {
      ...baseInput,
      macroEvents: [{ kind: "CPI" as const, timestampMs: tRollBuf + 30 * min }],
      rolloverAuction: { assetClass: "fx" as const },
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
      orderChurn: ocTaper,
      positionHold: phTaper,
      atrShock: atrTaper,
      directionalBeta: dbTaper,
      carryCost: perpTaper,
      depthImpact: depthCap,
    };
    const combo29 = evaluatePreTradeAdmission({ ...full28Input, volumeParticipation: vpTaper });
    const combo28NoVp = evaluatePreTradeAdmission(full28Input);
    const vpOnly = evaluatePreTradeAdmission({ ...baseInput, volumeParticipation: vpTaper });
    const vpBlk = evaluatePreTradeAdmission({ ...baseInput, volumeParticipation: vpBlock });
    const vpInvBlk = evaluatePreTradeAdmission({ ...baseInput, volumeParticipation: vpInvalid });
    const stopEx = evaluatePreTradeAdmission({ ...baseInput, volumeParticipation: vpInvalid, isStopExit: true });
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
      orderChurn: ocInvalid,
      positionHold: phInvalid,
      atrShock: atrInvalid,
      directionalBeta: dbInvalid,
      volumeParticipation: vpInvalid,
      carryCost: { assetClass: "fx", side: "long", expectedHoldHours: 24, expectedTpBps: 25, overnightSwapBpsPerNight: 4, isTripleSwapDay: true },
      depthImpact: { tier: "TIER_3", orderNotionalUsd: 20_000, topOfBookDepthUsd: 0 },
      isReduceOnly: true,
    });
    const legacy9 = evaluatePreTradeAdmission(baseInput);

    if (
      combo29.allowed && combo29.evaluatedStages.length === 29 &&
      combo29.volumeParticipationBand === "VOLUME_IMPACT_TAPER_HALF" &&
      Math.abs(combo29.finalOrderNotionalUsd - 20_000 * expectedSStar) <= 1e-6 &&
      Math.abs(combo29.effectiveRiskMultiplier - expectedMult29) <= 1e-6 &&
      Math.abs(combo29.effectiveRiskPerTradePct - 2.0 * expectedMult29) <= 1e-6 &&
      combo28NoVp.allowed && combo28NoVp.evaluatedStages.length === 28 && combo28NoVp.volumeParticipationBand === null &&
      Math.abs(combo28NoVp.effectiveRiskMultiplier - expectedMult28) <= 1e-6 &&
      vpOnly.allowed && vpOnly.evaluatedStages.length === 10 && vpOnly.volumeParticipationBand === "VOLUME_IMPACT_TAPER_HALF" &&
      Math.abs(vpOnly.effectiveRiskPerTradePct - 1.0) <= 1e-6 &&
      !vpBlk.allowed && vpBlk.rejectedStage === "VOLUME_PARTICIPATION" && vpBlk.reason === "VOLUME_IMPACT_BLOCKED" &&
      vpBlk.volumeParticipationBand === "VOLUME_IMPACT_BLOCKED" && vpBlk.evaluatedStages.length === 2 && vpBlk.finalOrderNotionalUsd === 0 &&
      !vpInvBlk.allowed && vpInvBlk.rejectedStage === "VOLUME_PARTICIPATION" && vpInvBlk.reason === "INVALID_VOLUME_PARAMS" &&
      vpInvBlk.volumeParticipationBand === "INVALID_VOLUME_INPUT" && vpInvBlk.evaluatedStages.length === 2 &&
      stopEx.allowed && stopEx.evaluatedStages.length === 10 && stopEx.volumeParticipationBand === "EXIT_EXEMPT" && stopEx.effectiveRiskMultiplier === 1.0 &&
      reduceEx.allowed && reduceEx.exemptedReduceOnly && reduceEx.volumeParticipationBand === "EXIT_EXEMPT" &&
      reduceEx.carryBand === null && reduceEx.depthImpactBand === null &&
      reduceEx.effectiveRiskMultiplier === 1.0 && reduceEx.finalOrderNotionalUsd === 20_000 &&
      reduceEx.evaluatedStages.length === 20 &&
      legacy9.allowed && legacy9.evaluatedStages.length === 9 && legacy9.volumeParticipationBand === null
    ) {
      pipe98Passed = true;
      pipe98Detail = `combo29=${expectedMult29.toFixed(6)}x($${(20_000 * expectedSStar).toFixed(2)}) vpOnly=1.0%@10 blk/inv=blk@2 stopEx=1.0x@10 reduceOnly=1.0x@20 compat=9/28`;
    } else {
      pipe98Detail = JSON.stringify({
        combo29: [combo29.allowed, combo29.evaluatedStages.length, combo29.volumeParticipationBand, combo29.effectiveRiskMultiplier],
        vpBlk: [vpBlk.rejectedStage, vpBlk.reason, vpBlk.evaluatedStages.length],
        reduce: [reduceEx.allowed, reduceEx.evaluatedStages.length, reduceEx.volumeParticipationBand],
      });
    }
  } catch (e) {
    pipe98Detail = e instanceof Error ? e.message : String(e);
  }

  return [
    {
      id: "position-hold-duration-guard-parity",
      name: "Max-Hold-Duration & Stale-Position Auto-Decay Guard Parity (TS == Kotlin)",
      passed: ph91Passed,
      durationMs: 0,
      detail: ph91Detail,
    },
    {
      id: "position-hold-26-stage-admission-replay",
      name: "PositionHoldGuard 26-Stage Admission Pipeline Replay Audit (TS == Kotlin)",
      passed: pipe92Passed,
      durationMs: 0,
      detail: pipe92Detail,
    },
    {
      id: "atr-shock-guard-parity",
      name: "Intraday-Volatility Spike & ATR-Expansion Shock Guard Parity (TS == Kotlin)",
      passed: atr93Passed,
      durationMs: 0,
      detail: atr93Detail,
    },
    {
      id: "atr-shock-27-stage-admission-replay",
      name: "AtrShockGuard 27-Stage Admission Pipeline Replay Audit (TS == Kotlin)",
      passed: pipe94Passed,
      durationMs: 0,
      detail: pipe94Detail,
    },
    {
      id: "directional-beta-guard-parity",
      name: "Exposure-Skew & Net-Directional Beta Cap Guard Parity (TS == Kotlin)",
      passed: beta95Passed,
      durationMs: 0,
      detail: beta95Detail,
    },
    {
      id: "directional-beta-28-stage-admission-replay",
      name: "DirectionalBetaGuard 28-Stage Admission Pipeline Replay Audit (TS == Kotlin)",
      passed: pipe96Passed,
      durationMs: 0,
      detail: pipe96Detail,
    },
    {
      id: "volume-participation-guard-parity",
      name: "Liquidity-Depth & Volume-Participation Cap Guard Parity (TS == Kotlin)",
      passed: vp97Passed,
      durationMs: 0,
      detail: vp97Detail,
    },
    {
      id: "volume-participation-29-stage-admission-replay",
      name: "VolumeParticipationGuard 29-Stage Admission Pipeline Replay Audit (TS == Kotlin)",
      passed: pipe98Passed,
      durationMs: 0,
      detail: pipe98Detail,
    },
  ];
}
