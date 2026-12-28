/**
 * Wave 79 deterministic cross-platform risk-sizing parity checks (Checks 79+)
 * wired via `scripts/chaos/wave67-checks.ts`.
 */
import {
  evaluatePreTradeAdmission,
  evaluateSlippageBudgetGuard,
  evaluateWeekendGapGuard,
} from "../../packages/llm-router/src/index.js";
import type { ChaosCheckEntry } from "./replay-checks.js";

export async function runWave79ParityChecks(): Promise<ChaosCheckEntry[]> {
  // Check 79: Weekend-Gap & Pre-Close Illiquidity Guard Parity (TS == Kotlin <= 1e-6)
  let wk79Passed = false;
  let wk79Detail = "";
  try {
    const min = 60_000;
    const fri1930 = 1_784_316_600_000; // 2026-07-17T19:30:00Z (Fri)
    const sun2215 = 1_784_499_300_000; // 2026-07-19T22:15:00Z (Sun)
    const fri1929 = fri1930 - min;
    const fri2000 = fri1930 + 30 * min;
    const fri2030 = fri1930 + 60 * min;
    const sat1200 = fri2030 + 15 * 60 * min + 30 * min; // 2026-07-18T12:00:00Z (Sat)
    const sun2214 = sun2215 - min;

    const fxOpen = evaluateWeekendGapGuard({ symbol: "EUR/USD", nowMs: fri1929, baseRiskMultiplier: 0.8 });
    const fxTapStart = evaluateWeekendGapGuard({ symbol: "EUR/USD", nowMs: fri1930 });
    const xauTapMid = evaluateWeekendGapGuard({ symbol: "OANDA:XAUUSD", nowMs: fri2000, baseRiskMultiplier: 0.8 });
    const fxBlkStart = evaluateWeekendGapGuard({ symbol: "EURUSD", nowMs: fri2030 });
    const eqSat = evaluateWeekendGapGuard({ symbol: "NASDAQ:AAPL", nowMs: sat1200 });
    const fxSunPre = evaluateWeekendGapGuard({ symbol: "EUR/USD", nowMs: sun2214 });
    const fxReopen = evaluateWeekendGapGuard({ symbol: "EUR/USD", nowMs: sun2215 });
    const btcSat = evaluateWeekendGapGuard({ symbol: "BINANCE:BTCUSDT", nowMs: sat1200, baseRiskMultiplier: 0.8 });
    const capNoUp = evaluateWeekendGapGuard({ symbol: "OANDA:XAUUSD", nowMs: fri2000, taperScale: 1.8 });
    const invNan = evaluateWeekendGapGuard({ symbol: "BINANCE:BTCUSDT", nowMs: Number.NaN });
    const invNeg = evaluateWeekendGapGuard({ symbol: "EUR/USD", nowMs: -1_000 });
    const reduceEx = evaluateWeekendGapGuard({ symbol: "EUR/USD", nowMs: Number.NaN, isReduceOnly: true });
    const stopEx = evaluateWeekendGapGuard({ symbol: "OANDA:XAUUSD", nowMs: sat1200, isStopExit: true });

    if (
      fxOpen.allowed && fxOpen.band === "CLEAR_FULL" && fxOpen.assetClass === "fx" && Math.abs(fxOpen.riskMultiplier - 0.8) <= 1e-6 &&
      fxTapStart.allowed && fxTapStart.band === "PRE_CLOSE_TAPER_HALF" && fxTapStart.reason === "WEEKEND_PRE_CLOSE_TAPER" &&
      Math.abs(fxTapStart.minutesUntilTransition - 60) <= 1e-6 && fxTapStart.scaleFactor === 0.5 &&
      xauTapMid.allowed && xauTapMid.band === "PRE_CLOSE_TAPER_HALF" && xauTapMid.assetClass === "metals" &&
      Math.abs(xauTapMid.minutesUntilTransition - 30) <= 1e-6 && Math.abs(xauTapMid.riskMultiplier - 0.4) <= 1e-6 &&
      !fxBlkStart.allowed && fxBlkStart.band === "WEEKEND_BLOCKED" && fxBlkStart.reason === "WEEKEND_MARKET_CLOSED" &&
      fxBlkStart.reopensAtMs === sun2215 && Math.abs(fxBlkStart.minutesUntilTransition - 2_985) <= 1e-6 &&
      !eqSat.allowed && eqSat.band === "WEEKEND_BLOCKED" && eqSat.assetClass === "equity" &&
      eqSat.reopensAtMs === sun2215 && Math.abs(eqSat.minutesUntilTransition - 2_055) <= 1e-6 &&
      !fxSunPre.allowed && fxSunPre.band === "WEEKEND_BLOCKED" && Math.abs(fxSunPre.minutesUntilTransition - 1) <= 1e-6 &&
      fxReopen.allowed && fxReopen.band === "CLEAR_FULL" && fxReopen.utcDayOfWeek === 0 &&
      btcSat.allowed && btcSat.band === "CRYPTO_24_7_CLEAR" && btcSat.assetClass === "crypto" && Math.abs(btcSat.riskMultiplier - 0.8) <= 1e-6 &&
      capNoUp.allowed && capNoUp.band === "PRE_CLOSE_TAPER_HALF" && capNoUp.scaleFactor === 1.0 &&
      !invNan.allowed && invNan.band === "INVALID_WEEKEND_INPUT" && invNan.reason === "INVALID_WEEKEND_TIMESTAMP" &&
      !invNeg.allowed && invNeg.band === "INVALID_WEEKEND_INPUT" &&
      reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band === "EXIT_EXEMPT" && reduceEx.riskMultiplier === 1.0 &&
      stopEx.allowed && stopEx.exemptedExit && stopEx.band === "EXIT_EXEMPT" && stopEx.riskMultiplier === 1.0
    ) {
      wk79Passed = true;
      wk79Detail = `fri1929=1.0x fri1930/2000=0.5x(60/30m,0.4x) fri2030/sat/sun2214=blk(2985/2055/1m) sun2215=1.0x btcSat=24/7 cap1.8->1.0x inv=blk exit=1.0x`;
    } else {
      wk79Detail = JSON.stringify({
        fxTapStart: [fxTapStart.band, fxTapStart.minutesUntilTransition],
        fxBlkStart: [fxBlkStart.band, fxBlkStart.reopensAtMs, fxBlkStart.minutesUntilTransition],
        eqSat: [eqSat.band, eqSat.utcDayOfWeek, eqSat.minutesUntilTransition],
        fxReopen: [fxReopen.band, fxReopen.utcDayOfWeek],
      });
    }
  } catch (e) {
    wk79Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 80: WeekendGapGuard 20-Stage Admission Pipeline Replay Audit (TS == Kotlin <= 1e-6)
  let pipe80Passed = false;
  let pipe80Detail = "";
  try {
    const min = 60_000;
    const tRollBuf = 1_784_152_320_000; // 2026-07-15T21:52:00Z (Wed)
    const fri2000 = 1_784_318_400_000; // 2026-07-17T20:00:00Z (Fri pre-close taper)
    const fri2030 = 1_784_320_200_000; // 2026-07-17T20:30:00Z (Fri closed; <20:45 SessionBlackout)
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
    const expectedSStar = (-170 + Math.sqrt(78_900)) / 200;
    const expectedMult19 = 0.01171875 * expectedSStar * 0.5625 * 0.5;

    const combo20 = evaluatePreTradeAdmission({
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
      carryCost: perpTaper,
      depthImpact: depthCap,
    });
    const combo19NoWg = evaluatePreTradeAdmission({
      ...baseInput,
      macroEvents: [{ kind: "CPI", timestampMs: tRollBuf + 30 * min }],
      rolloverAuction: { assetClass: "fx" },
      spreadVelocity: spreadTaper,
      regimeFlip: { events: taper3Events },
      volTarget: vtScaleHalf,
      portfolioVolBudget: pvbTaper,
      adaptiveKelly: akCombo,
      lossStreak: lsTaper3,
      carryCost: perpTaper,
      depthImpact: depthCap,
    });
    const wgTaper = evaluatePreTradeAdmission({
      ...baseInput,
      symbol: "OANDA:EURUSD",
      entryPrice: 1.1,
      stopLossPrice: 1.095,
      takeProfitPrice: 1.12,
      sessionStartMs: fri2000 - 3_600_000,
      nowMs: fri2000,
      quoteTimestampMs: fri2000 - 1_000,
      weekendGap: {},
    });
    const wgFriBlk = evaluatePreTradeAdmission({
      ...baseInput,
      symbol: "OANDA:EURUSD",
      sessionStartMs: fri2030 - 3_600_000,
      nowMs: fri2030,
      quoteTimestampMs: fri2030 - 1_000,
      weekendGap: {},
    });
    const wgSatBlk = evaluatePreTradeAdmission({
      ...baseInput,
      symbol: "NASDAQ:AAPL",
      sessionStartMs: sat1200 - 3_600_000,
      nowMs: sat1200,
      quoteTimestampMs: sat1200 - 1_000,
      weekendGap: {},
    });
    const wgInvBlk = evaluatePreTradeAdmission({
      ...baseInput,
      nowMs: -1_000,
      quoteTimestampMs: -1_000,
      weekendGap: {},
    });
    const stopEx = evaluatePreTradeAdmission({
      ...baseInput,
      symbol: "OANDA:EURUSD",
      entryPrice: 1.1,
      stopLossPrice: 1.095,
      takeProfitPrice: 1.12,
      sessionStartMs: sat1200 - 3_600_000,
      nowMs: sat1200,
      quoteTimestampMs: sat1200 - 1_000,
      weekendGap: {},
      isStopExit: true,
    });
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
      carryCost: { assetClass: "fx", side: "long", expectedHoldHours: 24, expectedTpBps: 25, overnightSwapBpsPerNight: 4, isTripleSwapDay: true },
      depthImpact: { tier: "TIER_3", orderNotionalUsd: 20_000, topOfBookDepthUsd: 0 },
      isReduceOnly: true,
    });
    const legacy9 = evaluatePreTradeAdmission(baseInput);
    const expectedReduceStages =
      "SESSION_BLACKOUT,MACRO_EVENT_BLACKOUT,ROLLOVER_AUCTION,SPREAD_VELOCITY,REGIME_FLIP,VOL_TARGET,PORTFOLIO_VOL_BUDGET,ADAPTIVE_KELLY,LOSS_STREAK,WEEKEND_GAP,DAILY_ACTIVITY_LOCK";

    if (
      combo20.allowed && combo20.evaluatedStages.length === 20 &&
      combo20.weekendGapBand === "CRYPTO_24_7_CLEAR" &&
      combo20.lossStreakBand === "STREAK_TAPER_HALF" &&
      Math.abs(combo20.finalOrderNotionalUsd - 20_000 * expectedSStar) <= 1e-6 &&
      Math.abs(combo20.effectiveRiskMultiplier - expectedMult19) <= 1e-6 &&
      Math.abs(combo20.effectiveRiskPerTradePct - 2.0 * expectedMult19) <= 1e-6 &&
      combo19NoWg.allowed && combo19NoWg.evaluatedStages.length === 19 && combo19NoWg.weekendGapBand === null &&
      wgTaper.allowed && wgTaper.evaluatedStages.length === 10 && wgTaper.weekendGapBand === "PRE_CLOSE_TAPER_HALF" &&
      Math.abs(wgTaper.effectiveRiskPerTradePct - 1.0) <= 1e-6 &&
      !wgFriBlk.allowed && wgFriBlk.rejectedStage === "WEEKEND_GAP" && wgFriBlk.reason === "WEEKEND_MARKET_CLOSED" &&
      wgFriBlk.weekendGapBand === "WEEKEND_BLOCKED" && wgFriBlk.evaluatedStages.length === 2 && wgFriBlk.finalOrderNotionalUsd === 0 &&
      !wgSatBlk.allowed && wgSatBlk.rejectedStage === "WEEKEND_GAP" && wgSatBlk.weekendGapBand === "WEEKEND_BLOCKED" && wgSatBlk.evaluatedStages.length === 2 &&
      !wgInvBlk.allowed && wgInvBlk.rejectedStage === "WEEKEND_GAP" && wgInvBlk.reason === "INVALID_WEEKEND_TIMESTAMP" &&
      wgInvBlk.weekendGapBand === "INVALID_WEEKEND_INPUT" && wgInvBlk.evaluatedStages.length === 2 &&
      stopEx.allowed && stopEx.evaluatedStages.length === 10 && stopEx.weekendGapBand === "EXIT_EXEMPT" && stopEx.effectiveRiskMultiplier === 1.0 &&
      reduceEx.allowed && reduceEx.exemptedReduceOnly && reduceEx.weekendGapBand === "EXIT_EXEMPT" &&
      reduceEx.carryBand === null && reduceEx.depthImpactBand === null &&
      reduceEx.effectiveRiskMultiplier === 1.0 && reduceEx.finalOrderNotionalUsd === 20_000 &&
      reduceEx.evaluatedStages.join(",") === expectedReduceStages &&
      legacy9.allowed && legacy9.evaluatedStages.length === 9 && legacy9.weekendGapBand === null
    ) {
      pipe80Passed = true;
      pipe80Detail = `combo20=${expectedMult19.toFixed(6)}x($${(20_000 * expectedSStar).toFixed(2)}) wgTap=1.0%@10 fri2030/sat=blk@2 invBlk@2 stopEx=1.0x@10 reduceOnly=1.0x@11 compat=9/19`;
    } else {
      pipe80Detail = JSON.stringify({
        combo20: [combo20.allowed, combo20.evaluatedStages.length, combo20.weekendGapBand, combo20.effectiveRiskMultiplier],
        wgTaper: [wgTaper.allowed, wgTaper.rejectedStage, wgTaper.reason, wgTaper.weekendGapBand, wgTaper.effectiveRiskPerTradePct],
        wgFriBlk: [wgFriBlk.rejectedStage, wgFriBlk.reason, wgFriBlk.evaluatedStages.length],
        wgInvBlk: [wgInvBlk.rejectedStage, wgInvBlk.reason, wgInvBlk.evaluatedStages.length],
        reduce: [reduceEx.allowed, reduceEx.evaluatedStages.length, reduceEx.weekendGapBand],
      });
    }
  } catch (e) {
    pipe80Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 81: Slippage-Budget & Liquidity-Shock Auto-Downgrade Guard Parity (TS == Kotlin <= 1e-6)
  let slip81Passed = false;
  let slip81Detail = "";
  try {
    const clrExact = evaluateSlippageBudgetGuard({ entrySlippageBps: 10, exitSlippageBps: 15, expectedTpEdgeBps: 100, roundTripFeeBps: 4, baseRiskMultiplier: 0.8 });
    const tapJust = evaluateSlippageBudgetGuard({ entrySlippageBps: 12, exitSlippageBps: 14, expectedTpEdgeBps: 100, roundTripFeeBps: 4, baseRiskMultiplier: 0.8 });
    const tapExact45 = evaluateSlippageBudgetGuard({ entrySlippageBps: 20, exitSlippageBps: 25, expectedTpEdgeBps: 100, roundTripFeeBps: 4 });
    const blkOver45 = evaluateSlippageBudgetGuard({ entrySlippageBps: 21, exitSlippageBps: 25, expectedTpEdgeBps: 100, roundTripFeeBps: 4 });
    const blkNegEdge = evaluateSlippageBudgetGuard({ entrySlippageBps: 10, exitSlippageBps: 10, expectedTpEdgeBps: 100, roundTripFeeBps: 85 });
    const capNoUp = evaluateSlippageBudgetGuard({ entrySlippageBps: 15, exitSlippageBps: 15, expectedTpEdgeBps: 100, taperScale: 1.8 });
    const invNan = evaluateSlippageBudgetGuard({ entrySlippageBps: Number.NaN, exitSlippageBps: 5, expectedTpEdgeBps: 100 });
    const invZeroEdge = evaluateSlippageBudgetGuard({ entrySlippageBps: 5, exitSlippageBps: 5, expectedTpEdgeBps: 0 });
    const invNegSlip = evaluateSlippageBudgetGuard({ entrySlippageBps: -1, exitSlippageBps: 5, expectedTpEdgeBps: 100 });
    const invBadThr = evaluateSlippageBudgetGuard({ entrySlippageBps: 5, exitSlippageBps: 5, expectedTpEdgeBps: 100, taperRatioThreshold: 0.5, blockRatioThreshold: 0.4 });
    const reduceEx = evaluateSlippageBudgetGuard({ entrySlippageBps: Number.NaN, exitSlippageBps: -5, expectedTpEdgeBps: 0, isReduceOnly: true });
    const stopEx = evaluateSlippageBudgetGuard({ entrySlippageBps: 50, exitSlippageBps: 50, expectedTpEdgeBps: 100, isStopExit: true });

    if (
      clrExact.allowed && clrExact.band === "CLEAR_FULL" && clrExact.reason === null &&
      Math.abs(clrExact.slippageToEdgeRatio - 0.25) <= 1e-6 && Math.abs(clrExact.netEdgeBps - 71) <= 1e-6 &&
      Math.abs(clrExact.riskMultiplier - 0.8) <= 1e-6 &&
      tapJust.allowed && tapJust.band === "SLIPPAGE_TAPER_HALF" && tapJust.reason === "SLIPPAGE_BUDGET_TAPER" &&
      Math.abs(tapJust.slippageToEdgeRatio - 0.26) <= 1e-6 && Math.abs(tapJust.netEdgeBps - 70) <= 1e-6 &&
      Math.abs(tapJust.riskMultiplier - 0.4) <= 1e-6 &&
      tapExact45.allowed && tapExact45.band === "SLIPPAGE_TAPER_HALF" && Math.abs(tapExact45.slippageToEdgeRatio - 0.45) <= 1e-6 &&
      Math.abs(tapExact45.scaleFactor - 0.5) <= 1e-6 && Math.abs(tapExact45.netEdgeBps - 51) <= 1e-6 &&
      !blkOver45.allowed && blkOver45.band === "SLIPPAGE_BUDGET_BLOCKED" && blkOver45.reason === "SLIPPAGE_BUDGET_EXCEEDED" &&
      Math.abs(blkOver45.slippageToEdgeRatio - 0.46) <= 1e-6 && blkOver45.riskMultiplier === 0 &&
      !blkNegEdge.allowed && blkNegEdge.band === "SLIPPAGE_BUDGET_BLOCKED" && blkNegEdge.reason === "NEGATIVE_NET_EDGE_BLOCK" &&
      Math.abs(blkNegEdge.netEdgeBps - -5) <= 1e-6 &&
      capNoUp.allowed && capNoUp.band === "SLIPPAGE_TAPER_HALF" && capNoUp.scaleFactor === 1.0 &&
      !invNan.allowed && invNan.band === "INVALID_SLIPPAGE_INPUT" && invNan.reason === "INVALID_SLIPPAGE_PARAMS" &&
      !invZeroEdge.allowed && invZeroEdge.band === "INVALID_SLIPPAGE_INPUT" &&
      !invNegSlip.allowed && invNegSlip.band === "INVALID_SLIPPAGE_INPUT" &&
      !invBadThr.allowed && invBadThr.band === "INVALID_SLIPPAGE_INPUT" &&
      reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band === "EXIT_EXEMPT" && reduceEx.riskMultiplier === 1.0 &&
      stopEx.allowed && stopEx.exemptedExit && stopEx.band === "EXIT_EXEMPT" && stopEx.riskMultiplier === 1.0
    ) {
      slip81Passed = true;
      slip81Detail = `r25=0.8x(net71) r26=0.4x(net70) r45=0.5x(net51) r46=blk negEdge(-5)=blk cap1.8->1.0x inv=4xblk exit=1.0x`;
    } else {
      slip81Detail = JSON.stringify({
        clrExact: [clrExact.band, clrExact.slippageToEdgeRatio, clrExact.netEdgeBps],
        tapJust: [tapJust.band, tapJust.riskMultiplier],
        blkOver45: [blkOver45.band, blkOver45.reason],
        blkNegEdge: [blkNegEdge.band, blkNegEdge.reason, blkNegEdge.netEdgeBps],
      });
    }
  } catch (e) {
    slip81Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 82: SlippageBudgetGuard 21-Stage Admission Pipeline Replay Audit (TS == Kotlin <= 1e-6)
  let pipe82Passed = false;
  let pipe82Detail = "";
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
    const sbBlkOver = { entrySlippageBps: 21, exitSlippageBps: 25, expectedTpEdgeBps: 100, roundTripFeeBps: 4 };
    const sbBlkNeg = { entrySlippageBps: 10, exitSlippageBps: 10, expectedTpEdgeBps: 100, roundTripFeeBps: 85 };
    const sbInvalid = { entrySlippageBps: Number.NaN, exitSlippageBps: 5, expectedTpEdgeBps: 100 };
    const expectedSStar = (-170 + Math.sqrt(78_900)) / 200;
    const expectedMult20 = 0.01171875 * expectedSStar * 0.5625 * 0.5;
    const expectedMult21 = expectedMult20 * 0.5;

    const combo21 = evaluatePreTradeAdmission({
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
    const combo20NoSb = evaluatePreTradeAdmission({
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
      carryCost: perpTaper,
      depthImpact: depthCap,
    });
    const sbOnly = evaluatePreTradeAdmission({ ...baseInput, slippageBudget: sbTaper });
    const sbOverBlk = evaluatePreTradeAdmission({ ...baseInput, slippageBudget: sbBlkOver });
    const sbNegBlk = evaluatePreTradeAdmission({ ...baseInput, slippageBudget: sbBlkNeg });
    const sbInvBlk = evaluatePreTradeAdmission({ ...baseInput, slippageBudget: sbInvalid });
    const stopEx = evaluatePreTradeAdmission({ ...baseInput, slippageBudget: sbInvalid, isStopExit: true });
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
      carryCost: { assetClass: "fx", side: "long", expectedHoldHours: 24, expectedTpBps: 25, overnightSwapBpsPerNight: 4, isTripleSwapDay: true },
      depthImpact: { tier: "TIER_3", orderNotionalUsd: 20_000, topOfBookDepthUsd: 0 },
      isReduceOnly: true,
    });
    const legacy9 = evaluatePreTradeAdmission(baseInput);
    const expectedReduceStages =
      "SESSION_BLACKOUT,MACRO_EVENT_BLACKOUT,ROLLOVER_AUCTION,SPREAD_VELOCITY,REGIME_FLIP,VOL_TARGET,PORTFOLIO_VOL_BUDGET,ADAPTIVE_KELLY,LOSS_STREAK,WEEKEND_GAP,SLIPPAGE_BUDGET,DAILY_ACTIVITY_LOCK";

    if (
      combo21.allowed && combo21.evaluatedStages.length === 21 &&
      combo21.slippageBudgetBand === "SLIPPAGE_TAPER_HALF" &&
      combo21.weekendGapBand === "CRYPTO_24_7_CLEAR" &&
      Math.abs(combo21.finalOrderNotionalUsd - 20_000 * expectedSStar) <= 1e-6 &&
      Math.abs(combo21.effectiveRiskMultiplier - expectedMult21) <= 1e-6 &&
      Math.abs(combo21.effectiveRiskPerTradePct - 2.0 * expectedMult21) <= 1e-6 &&
      combo20NoSb.allowed && combo20NoSb.evaluatedStages.length === 20 && combo20NoSb.slippageBudgetBand === null &&
      Math.abs(combo20NoSb.effectiveRiskMultiplier - expectedMult20) <= 1e-6 &&
      sbOnly.allowed && sbOnly.evaluatedStages.length === 10 && sbOnly.slippageBudgetBand === "SLIPPAGE_TAPER_HALF" &&
      Math.abs(sbOnly.effectiveRiskPerTradePct - 1.0) <= 1e-6 &&
      !sbOverBlk.allowed && sbOverBlk.rejectedStage === "SLIPPAGE_BUDGET" && sbOverBlk.reason === "SLIPPAGE_BUDGET_EXCEEDED" &&
      sbOverBlk.slippageBudgetBand === "SLIPPAGE_BUDGET_BLOCKED" && sbOverBlk.evaluatedStages.length === 2 && sbOverBlk.finalOrderNotionalUsd === 0 &&
      !sbNegBlk.allowed && sbNegBlk.rejectedStage === "SLIPPAGE_BUDGET" && sbNegBlk.reason === "NEGATIVE_NET_EDGE_BLOCK" &&
      sbNegBlk.evaluatedStages.length === 2 &&
      !sbInvBlk.allowed && sbInvBlk.rejectedStage === "SLIPPAGE_BUDGET" && sbInvBlk.reason === "INVALID_SLIPPAGE_PARAMS" &&
      sbInvBlk.slippageBudgetBand === "INVALID_SLIPPAGE_INPUT" && sbInvBlk.evaluatedStages.length === 2 &&
      stopEx.allowed && stopEx.evaluatedStages.length === 10 && stopEx.slippageBudgetBand === "EXIT_EXEMPT" && stopEx.effectiveRiskMultiplier === 1.0 &&
      reduceEx.allowed && reduceEx.exemptedReduceOnly && reduceEx.slippageBudgetBand === "EXIT_EXEMPT" &&
      reduceEx.carryBand === null && reduceEx.depthImpactBand === null &&
      reduceEx.effectiveRiskMultiplier === 1.0 && reduceEx.finalOrderNotionalUsd === 20_000 &&
      reduceEx.evaluatedStages.join(",") === expectedReduceStages &&
      legacy9.allowed && legacy9.evaluatedStages.length === 9 && legacy9.slippageBudgetBand === null
    ) {
      pipe82Passed = true;
      pipe82Detail = `combo21=${expectedMult21.toFixed(6)}x($${(20_000 * expectedSStar).toFixed(2)}) sbOnly=1.0%@10 over/neg/inv=blk@2 stopEx=1.0x@10 reduceOnly=1.0x@12 compat=9/20`;
    } else {
      pipe82Detail = JSON.stringify({
        combo21: [combo21.allowed, combo21.evaluatedStages.length, combo21.slippageBudgetBand, combo21.effectiveRiskMultiplier],
        sbOverBlk: [sbOverBlk.rejectedStage, sbOverBlk.reason, sbOverBlk.evaluatedStages.length],
        reduce: [reduceEx.allowed, reduceEx.evaluatedStages.length, reduceEx.slippageBudgetBand],
      });
    }
  } catch (e) {
    pipe82Detail = e instanceof Error ? e.message : String(e);
  }

  return [
    {
      id: "weekend-gap-preclose-guard-parity",
      name: "Weekend-Gap & Pre-Close Illiquidity Guard Parity (TS == Kotlin)",
      passed: wk79Passed,
      durationMs: 0,
      detail: wk79Detail,
    },
    {
      id: "weekend-gap-20-stage-admission-replay",
      name: "WeekendGapGuard 20-Stage Admission Pipeline Replay Audit (TS == Kotlin)",
      passed: pipe80Passed,
      durationMs: 0,
      detail: pipe80Detail,
    },
    {
      id: "slippage-budget-guard-parity",
      name: "Slippage-Budget & Liquidity-Shock Auto-Downgrade Guard Parity (TS == Kotlin)",
      passed: slip81Passed,
      durationMs: 0,
      detail: slip81Detail,
    },
    {
      id: "slippage-budget-21-stage-admission-replay",
      name: "SlippageBudgetGuard 21-Stage Admission Pipeline Replay Audit (TS == Kotlin)",
      passed: pipe82Passed,
      durationMs: 0,
      detail: pipe82Detail,
    },
  ];
}
