/**
 * Wave 96 deterministic cross-platform risk-sizing parity checks (Checks 111-112+).
 * Wired via `runWave93ParityChecks()` (Wave 96, Cycle 543+).
 */
import {
  evaluateOrderBookImbalanceGuard,
  evaluatePreTradeAdmission,
} from "../../packages/llm-router/src/index.js";
import type { ChaosCheckEntry } from "./replay-checks.js";
import { runWave97ParityChecks } from "./wave97-checks.js";

export async function runWave96ParityChecks(): Promise<ChaosCheckEntry[]> {
  // Check 111: Order-Book Depth & Bid/Ask Imbalance Guard Parity (TS == Kotlin)
  let ob111Passed = false;
  let ob111Detail = "";
  try {
    const longClear = evaluateOrderBookImbalanceGuard({ side: "long", bidDepthUsd: 50_000, askDepthUsd: 50_000, baseRiskMultiplier: 0.8 });
    const shortClear = evaluateOrderBookImbalanceGuard({ side: "short", bidDepthUsd: 20_000, askDepthUsd: 80_000, baseRiskMultiplier: 0.8 });
    const longTaper = evaluateOrderBookImbalanceGuard({ side: "long", bidDepthUsd: 25_000, askDepthUsd: 75_000, baseRiskMultiplier: 0.8 });
    const shortBlocked = evaluateOrderBookImbalanceGuard({ side: "short", bidDepthUsd: 92_000, askDepthUsd: 8_000, baseRiskMultiplier: 0.8 });
    const capped = evaluateOrderBookImbalanceGuard({ side: "long", bidDepthUsd: 20_000, askDepthUsd: 80_000, taperScale: 1.8 });
    const invSide = evaluateOrderBookImbalanceGuard({ side: "flat" as "long", bidDepthUsd: 10, askDepthUsd: 10 });
    const invZero = evaluateOrderBookImbalanceGuard({ side: "long", bidDepthUsd: 0, askDepthUsd: 0 });
    const invBounds = evaluateOrderBookImbalanceGuard({ side: "long", bidDepthUsd: 50, askDepthUsd: 50, taperRatio: 0.9, blockRatio: 0.8 });
    const reduceEx = evaluateOrderBookImbalanceGuard({ side: "" as "long", bidDepthUsd: 0, askDepthUsd: 0, isReduceOnly: true });
    const stopEx = evaluateOrderBookImbalanceGuard({ side: "long", bidDepthUsd: 1, askDepthUsd: 99, isStopExit: true });
    if (
      longClear.allowed && longClear.band === "BOOK_BALANCED_CLEAR" && longClear.reason === null && Math.abs(longClear.opposingShare - 0.5) <= 1e-6 && Math.abs(longClear.riskMultiplier - 0.8) <= 1e-6 &&
      shortClear.allowed && shortClear.band === "BOOK_BALANCED_CLEAR" && Math.abs(shortClear.opposingShare - 0.2) <= 1e-6 && Math.abs(shortClear.riskMultiplier - 0.8) <= 1e-6 &&
      longTaper.allowed && longTaper.band === "BOOK_IMBALANCE_TAPER_HALF" && longTaper.reason === "BOOK_IMBALANCE_TAPER" && Math.abs(longTaper.opposingShare - 0.75) <= 1e-6 && Math.abs(longTaper.riskMultiplier - 0.4) <= 1e-6 &&
      !shortBlocked.allowed && shortBlocked.band === "BOOK_IMBALANCE_BLOCKED" && shortBlocked.reason === "BOOK_IMBALANCE_BLOCKED" && Math.abs(shortBlocked.opposingShare - 0.92) <= 1e-6 && shortBlocked.riskMultiplier === 0 &&
      capped.allowed && capped.scaleFactor === 1.0 &&
      !invSide.allowed && invSide.band === "INVALID_BOOK_IMBALANCE_INPUT" && invSide.reason === "INVALID_BOOK_IMBALANCE_PARAMS" &&
      !invZero.allowed && invZero.band === "INVALID_BOOK_IMBALANCE_INPUT" &&
      !invBounds.allowed && invBounds.band === "INVALID_BOOK_IMBALANCE_INPUT" &&
      reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band === "EXIT_EXEMPT" && reduceEx.riskMultiplier === 1.0 &&
      stopEx.allowed && stopEx.exemptedExit && stopEx.band === "EXIT_EXEMPT" && stopEx.riskMultiplier === 1.0
    ) {
      ob111Passed = true;
      ob111Detail = "L50%=0.8x S20%=0.8x L75%=0.4x S92%=0x cap1.8->1.0x inv=3xblk exit=1.0x";
    } else {
      ob111Detail = JSON.stringify({ longClear, shortClear, longTaper, shortBlocked });
    }
  } catch (e) {
    ob111Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 112: OrderBookImbalanceGuard 36-Stage Admission Pipeline Replay Audit (TS == Kotlin)
  let pipe112Passed = false;
  let pipe112Detail = "";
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
    const obClear = { bidDepthUsd: 50_000, askDepthUsd: 50_000 };
    const obTaper = { bidDepthUsd: 25_000, askDepthUsd: 75_000 };
    const obBlocked = { bidDepthUsd: 8_000, askDepthUsd: 92_000 };
    const obInvalid = { bidDepthUsd: 0, askDepthUsd: 0 };
    const expectedSStar = (-170 + Math.sqrt(78_900)) / 200;
    const expectedMult35 = 0.01171875 * expectedSStar * 0.5625 * Math.pow(0.5, 13);
    const full35 = {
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
      carryCost: { assetClass: "crypto" as const, side: "long" as const, expectedHoldHours: 24, expectedTpBps: 80, fundingRateBpsPer8h: 5 },
      depthImpact: { tier: "TIER_3" as const, orderNotionalUsd: 20_000, topOfBookDepthUsd: 100_000, autoCapToMaxDepth: true },
    };
    const combo36 = evaluatePreTradeAdmission({ ...full35, orderBookImbalance: obClear });
    const combo35NoOb = evaluatePreTradeAdmission(full35);
    const obOnlyTaper = evaluatePreTradeAdmission({ ...baseInput, orderBookImbalance: obTaper });
    const obBlk = evaluatePreTradeAdmission({ ...baseInput, orderBookImbalance: obBlocked });
    const obInvBlk = evaluatePreTradeAdmission({ ...baseInput, orderBookImbalance: obInvalid });
    const stopEx = evaluatePreTradeAdmission({ ...baseInput, orderBookImbalance: obInvalid, isStopExit: true });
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
      fundingCarry: { signedRateBpsPer8h: Number.NaN }, orderBookImbalance: obInvalid,
      carryCost: { assetClass: "fx", side: "long", expectedHoldHours: 24, expectedTpBps: 25, overnightSwapBpsPerNight: 4, isTripleSwapDay: true },
      depthImpact: { tier: "TIER_3", orderNotionalUsd: 20_000, topOfBookDepthUsd: 0 },
      isReduceOnly: true,
    });
    const legacy9 = evaluatePreTradeAdmission(baseInput);
    if (
      combo36.allowed && combo36.evaluatedStages.length === 36 && combo36.orderBookImbalanceBand === "BOOK_BALANCED_CLEAR" &&
      Math.abs(combo36.finalOrderNotionalUsd - 20_000 * expectedSStar) <= 1e-6 &&
      Math.abs(combo36.effectiveRiskMultiplier - expectedMult35) <= 1e-6 &&
      combo35NoOb.allowed && combo35NoOb.evaluatedStages.length === 35 && combo35NoOb.orderBookImbalanceBand === null &&
      obOnlyTaper.allowed && obOnlyTaper.evaluatedStages.length === 10 && obOnlyTaper.orderBookImbalanceBand === "BOOK_IMBALANCE_TAPER_HALF" && Math.abs(obOnlyTaper.effectiveRiskPerTradePct - 1.0) <= 1e-6 &&
      !obBlk.allowed && obBlk.rejectedStage === "ORDERBOOK_IMBALANCE" && obBlk.reason === "BOOK_IMBALANCE_BLOCKED" && obBlk.evaluatedStages.length === 2 && obBlk.finalOrderNotionalUsd === 0 &&
      !obInvBlk.allowed && obInvBlk.rejectedStage === "ORDERBOOK_IMBALANCE" && obInvBlk.reason === "INVALID_BOOK_IMBALANCE_PARAMS" && obInvBlk.evaluatedStages.length === 2 &&
      stopEx.allowed && stopEx.evaluatedStages.length === 10 && stopEx.orderBookImbalanceBand === "EXIT_EXEMPT" && stopEx.effectiveRiskMultiplier === 1.0 &&
      reduceEx.allowed && reduceEx.exemptedReduceOnly && reduceEx.orderBookImbalanceBand === "EXIT_EXEMPT" && reduceEx.carryBand === null && reduceEx.depthImpactBand === null &&
      reduceEx.effectiveRiskMultiplier === 1.0 && reduceEx.finalOrderNotionalUsd === 20_000 && reduceEx.evaluatedStages.length === 27 &&
      legacy9.allowed && legacy9.evaluatedStages.length === 9 && legacy9.orderBookImbalanceBand === null
    ) {
      pipe112Passed = true;
      pipe112Detail = `combo36=${expectedMult35.toFixed(6)}x($${(20_000 * expectedSStar).toFixed(2)}) taper=1.0%@10 blk/inv=blk@2 stopEx=1.0x@10 reduceOnly=1.0x@27 compat=9/35`;
    } else {
      pipe112Detail = JSON.stringify({ combo36: combo36.evaluatedStages.length, obBlk: obBlk.reason, reduce: reduceEx.evaluatedStages.length });
    }
  } catch (e) {
    pipe112Detail = e instanceof Error ? e.message : String(e);
  }

  return [
    {
      id: "orderbook-imbalance-guard-parity",
      name: "Order-Book Depth & Bid/Ask Imbalance Guard Parity (TS == Kotlin)",
      passed: ob111Passed,
      durationMs: 0,
      detail: ob111Detail,
    },
    {
      id: "orderbook-imbalance-36-stage-admission-replay",
      name: "OrderBookImbalanceGuard 36-Stage Admission Pipeline Replay Audit (TS == Kotlin)",
      passed: pipe112Passed,
      durationMs: 0,
      detail: pipe112Detail,
    },
    ...(await runWave97ParityChecks()),
  ];
}
