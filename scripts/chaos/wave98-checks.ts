/**
 * Wave 98 deterministic cross-platform risk-sizing parity checks (Checks 115+).
 * Wired via `runWave97ParityChecks()` (Wave 98, Cycle 553+).
 */
import {
  evaluatePreTradeAdmission,
  evaluateQuoteStalenessGuard,
} from "../../packages/llm-router/src/index.js";
import type { ChaosCheckEntry } from "./replay-checks.js";
import { runWave99ParityChecks } from "./wave99-checks.js";

export async function runWave98ParityChecks(): Promise<ChaosCheckEntry[]> {
  // Check 115: Cross-Venue Quote-Staleness & Drift Guard Parity (TS == Kotlin)
  let qs115Passed = false;
  let qs115Detail = "";
  try {
    const clear = evaluateQuoteStalenessGuard({ nowMs: 10_000, quoteMs: 9_000, baseRiskMultiplier: 0.8 });
    const taperAge = evaluateQuoteStalenessGuard({ nowMs: 15_000, quoteMs: 11_000, baseRiskMultiplier: 0.8 });
    const taperDrift = evaluateQuoteStalenessGuard({ nowMs: 10_000, quoteMs: 9_500, venuePriceA: 100, venuePriceB: 100.3, baseRiskMultiplier: 0.8 });
    const blockedAge = evaluateQuoteStalenessGuard({ nowMs: 25_000, quoteMs: 10_000, baseRiskMultiplier: 0.8 });
    const blockedDrift = evaluateQuoteStalenessGuard({ nowMs: 10_000, quoteMs: 9_500, venuePriceA: 100, venuePriceB: 101 });
    const capped = evaluateQuoteStalenessGuard({ nowMs: 15_000, quoteMs: 11_000, taperScale: 1.8 });
    const invNegAge = evaluateQuoteStalenessGuard({ nowMs: 5_000, quoteMs: 9_000 });
    const invVenue = evaluateQuoteStalenessGuard({ nowMs: 10_000, quoteMs: 9_000, venuePriceA: 100 });
    const invBounds = evaluateQuoteStalenessGuard({ nowMs: 10_000, quoteMs: 9_000, taperMs: 5_000, blockMs: 2_000 });
    const reduceEx = evaluateQuoteStalenessGuard({ nowMs: 1_000, quoteMs: 5_000, isReduceOnly: true });
    const stopEx = evaluateQuoteStalenessGuard({ nowMs: 50_000, quoteMs: 1_000, isStopExit: true });
    if (
      clear.allowed && clear.band === "QUOTE_FRESH_CLEAR" && clear.reason === null && Math.abs(clear.ageMs - 1_000) <= 1e-6 && Math.abs(clear.riskMultiplier - 0.8) <= 1e-6 &&
      taperAge.allowed && taperAge.band === "STALE_QUOTE_TAPER_HALF" && taperAge.reason === "STALE_QUOTE_TAPER" && Math.abs(taperAge.riskMultiplier - 0.4) <= 1e-6 &&
      taperDrift.allowed && taperDrift.band === "STALE_QUOTE_TAPER_HALF" && taperDrift.driftBps > 20 && taperDrift.driftBps < 50 &&
      !blockedAge.allowed && blockedAge.band === "STALE_QUOTE_BLOCKED" && blockedAge.reason === "STALE_QUOTE_BLOCKED" && blockedAge.riskMultiplier === 0 &&
      !blockedDrift.allowed && blockedDrift.band === "STALE_QUOTE_BLOCKED" &&
      capped.allowed && capped.scaleFactor === 1.0 &&
      !invNegAge.allowed && invNegAge.band === "INVALID_QUOTE_STALENESS_INPUT" &&
      !invVenue.allowed && invVenue.band === "INVALID_QUOTE_STALENESS_INPUT" &&
      !invBounds.allowed && invBounds.band === "INVALID_QUOTE_STALENESS_INPUT" &&
      reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band === "EXIT_EXEMPT" && reduceEx.riskMultiplier === 1.0 &&
      stopEx.allowed && stopEx.exemptedExit && stopEx.band === "EXIT_EXEMPT" && stopEx.riskMultiplier === 1.0
    ) {
      qs115Passed = true;
      qs115Detail = "fresh1s=0.8x age4s=0.4x drift30bp=0.4x blk15s/99bp=0x cap1.8->1.0x inv=3xblk exit=1.0x";
    } else {
      qs115Detail = JSON.stringify({ clear, taperAge, taperDrift, blockedAge, blockedDrift });
    }
  } catch (e) {
    qs115Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 116: QuoteStalenessGuard 38-Stage Admission Pipeline Replay Audit (TS == Kotlin)
  let pipe116Passed = false;
  let pipe116Detail = "";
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
    const qsClear = { quoteMs: tRollBuf - 1_000 };
    const qsTaper = { quoteMs: tRollBuf - 4_000 };
    const qsBlocked = { quoteMs: tRollBuf - 15_000 };
    const qsInvalid = { quoteMs: tRollBuf + 5_000 };
    const expectedSStar = (-170 + Math.sqrt(78_900)) / 200;
    const expectedMult37 = 0.01171875 * expectedSStar * 0.5625 * Math.pow(0.5, 13);
    const full37 = {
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
      gapShock: { openPrice: 101.0, prevClose: 100.0, atr: 1.0 },
      carryCost: { assetClass: "crypto" as const, side: "long" as const, expectedHoldHours: 24, expectedTpBps: 80, fundingRateBpsPer8h: 5 },
      depthImpact: { tier: "TIER_3" as const, orderNotionalUsd: 20_000, topOfBookDepthUsd: 100_000, autoCapToMaxDepth: true },
    };
    const combo38 = evaluatePreTradeAdmission({ ...full37, quoteStaleness: qsClear });
    const combo37NoQs = evaluatePreTradeAdmission(full37);
    const qsOnlyTaper = evaluatePreTradeAdmission({ ...baseInput, quoteStaleness: qsTaper });
    const qsBlk = evaluatePreTradeAdmission({ ...baseInput, quoteStaleness: qsBlocked });
    const qsInvBlk = evaluatePreTradeAdmission({ ...baseInput, quoteStaleness: qsInvalid });
    const stopEx = evaluatePreTradeAdmission({ ...baseInput, quoteStaleness: qsInvalid, isStopExit: true });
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
      gapShock: { openPrice: 0, prevClose: 100.0, atr: 1.0 },
      quoteStaleness: { quoteMs: sat1200 + 5_000 },
      carryCost: { assetClass: "fx", side: "long", expectedHoldHours: 24, expectedTpBps: 25, overnightSwapBpsPerNight: 4, isTripleSwapDay: true },
      depthImpact: { tier: "TIER_3", orderNotionalUsd: 20_000, topOfBookDepthUsd: 0 },
      isReduceOnly: true,
    });
    const legacy9 = evaluatePreTradeAdmission(baseInput);
    if (
      combo38.allowed && combo38.evaluatedStages.length === 38 && combo38.quoteStalenessBand === "QUOTE_FRESH_CLEAR" &&
      Math.abs(combo38.finalOrderNotionalUsd - 20_000 * expectedSStar) <= 1e-6 &&
      Math.abs(combo38.effectiveRiskMultiplier - expectedMult37) <= 1e-6 &&
      combo37NoQs.allowed && combo37NoQs.evaluatedStages.length === 37 && combo37NoQs.quoteStalenessBand === null &&
      qsOnlyTaper.allowed && qsOnlyTaper.evaluatedStages.length === 10 && qsOnlyTaper.quoteStalenessBand === "STALE_QUOTE_TAPER_HALF" && Math.abs(qsOnlyTaper.effectiveRiskPerTradePct - 1.0) <= 1e-6 &&
      !qsBlk.allowed && qsBlk.rejectedStage === "QUOTE_STALENESS" && qsBlk.reason === "STALE_QUOTE_BLOCKED" && qsBlk.evaluatedStages.length === 2 && qsBlk.finalOrderNotionalUsd === 0 &&
      !qsInvBlk.allowed && qsInvBlk.rejectedStage === "QUOTE_STALENESS" && qsInvBlk.reason === "INVALID_QUOTE_STALENESS_PARAMS" && qsInvBlk.evaluatedStages.length === 2 &&
      stopEx.allowed && stopEx.evaluatedStages.length === 10 && stopEx.quoteStalenessBand === "EXIT_EXEMPT" && stopEx.effectiveRiskMultiplier === 1.0 &&
      reduceEx.allowed && reduceEx.exemptedReduceOnly && reduceEx.quoteStalenessBand === "EXIT_EXEMPT" && reduceEx.carryBand === null && reduceEx.depthImpactBand === null &&
      reduceEx.effectiveRiskMultiplier === 1.0 && reduceEx.finalOrderNotionalUsd === 20_000 && reduceEx.evaluatedStages.length === 29 &&
      legacy9.allowed && legacy9.evaluatedStages.length === 9 && legacy9.quoteStalenessBand === null
    ) {
      pipe116Passed = true;
      pipe116Detail = `combo38=${expectedMult37.toFixed(6)}x($${(20_000 * expectedSStar).toFixed(2)}) taper=1.0%@10 blk/inv=blk@2 stopEx=1.0x@10 reduceOnly=1.0x@29 compat=9/37`;
    } else {
      pipe116Detail = JSON.stringify({ combo38: combo38.evaluatedStages.length, qsBlk: qsBlk.reason, reduce: reduceEx.evaluatedStages.length });
    }
  } catch (e) {
    pipe116Detail = e instanceof Error ? e.message : String(e);
  }

  return [
    {
      id: "quote-staleness-guard-parity",
      name: "Cross-Venue Quote-Staleness & Drift Guard Parity (TS == Kotlin)",
      passed: qs115Passed,
      durationMs: 0,
      detail: qs115Detail,
    },
    {
      id: "quote-staleness-38-stage-admission-replay",
      name: "QuoteStalenessGuard 38-Stage Admission Pipeline Replay Audit (TS == Kotlin)",
      passed: pipe116Passed,
      durationMs: 0,
      detail: pipe116Detail,
    },
    ...(await runWave99ParityChecks()),
  ];
}
