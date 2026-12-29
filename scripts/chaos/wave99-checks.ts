/**
 * Wave 99 deterministic cross-platform risk-sizing parity checks (Checks 117+).
 * Wired via `runWave98ParityChecks()` (Wave 99, Cycle 558+).
 */
import {
  evaluateFillLatencyGuard,
  evaluatePreTradeAdmission,
} from "../../packages/llm-router/src/index.js";
import type { ChaosCheckEntry } from "./replay-checks.js";

export async function runWave99ParityChecks(): Promise<ChaosCheckEntry[]> {
  // Check 117: Fill-Latency & Execution-Slippage Anomaly Guard Parity (TS == Kotlin)
  let fl117Passed = false;
  let fl117Detail = "";
  try {
    const clear = evaluateFillLatencyGuard({ fillLatencyMs: 250, realizedSlippageBps: 5, baseRiskMultiplier: 0.8 });
    const boundary = evaluateFillLatencyGuard({ fillLatencyMs: 500, realizedSlippageBps: 10, baseRiskMultiplier: 0.8 });
    const taperLat = evaluateFillLatencyGuard({ fillLatencyMs: 900, baseRiskMultiplier: 0.8 });
    const taperSlip = evaluateFillLatencyGuard({ fillLatencyMs: 150, realizedSlippageBps: 15, baseRiskMultiplier: 0.8 });
    const blockedLat = evaluateFillLatencyGuard({ fillLatencyMs: 2_500, baseRiskMultiplier: 0.8 });
    const blockedSlip = evaluateFillLatencyGuard({ fillLatencyMs: 150, realizedSlippageBps: 30 });
    const capped = evaluateFillLatencyGuard({ fillLatencyMs: 900, taperScale: 1.8 });
    const invLat = evaluateFillLatencyGuard({ fillLatencyMs: -5 });
    const invSlip = evaluateFillLatencyGuard({ fillLatencyMs: 100, realizedSlippageBps: Number.NaN });
    const invBounds = evaluateFillLatencyGuard({ fillLatencyMs: 100, taperLatencyMs: 1_500, blockLatencyMs: 1_000 });
    const reduceEx = evaluateFillLatencyGuard({ fillLatencyMs: -10, isReduceOnly: true });
    const stopEx = evaluateFillLatencyGuard({ fillLatencyMs: 9_999, realizedSlippageBps: 80, isStopExit: true });
    if (
      clear.allowed && clear.band === "FILL_LATENCY_CLEAR" && clear.reason === null && Math.abs(clear.riskMultiplier - 0.8) <= 1e-6 &&
      boundary.allowed && boundary.band === "FILL_LATENCY_CLEAR" &&
      taperLat.allowed && taperLat.band === "FILL_LATENCY_TAPER_HALF" && taperLat.reason === "FILL_LATENCY_TAPER" && Math.abs(taperLat.riskMultiplier - 0.4) <= 1e-6 &&
      taperSlip.allowed && taperSlip.band === "FILL_LATENCY_TAPER_HALF" && Math.abs(taperSlip.riskMultiplier - 0.4) <= 1e-6 &&
      !blockedLat.allowed && blockedLat.band === "FILL_LATENCY_BLOCKED" && blockedLat.reason === "FILL_LATENCY_BLOCKED" && blockedLat.riskMultiplier === 0 &&
      !blockedSlip.allowed && blockedSlip.band === "FILL_LATENCY_BLOCKED" &&
      capped.allowed && capped.scaleFactor === 1.0 &&
      !invLat.allowed && invLat.band === "INVALID_FILL_LATENCY_INPUT" && invLat.reason === "INVALID_FILL_LATENCY_PARAMS" &&
      !invSlip.allowed && invSlip.band === "INVALID_FILL_LATENCY_INPUT" &&
      !invBounds.allowed && invBounds.band === "INVALID_FILL_LATENCY_INPUT" &&
      reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band === "EXIT_EXEMPT" && reduceEx.riskMultiplier === 1.0 &&
      stopEx.allowed && stopEx.exemptedExit && stopEx.band === "EXIT_EXEMPT" && stopEx.riskMultiplier === 1.0
    ) {
      fl117Passed = true;
      fl117Detail = "250ms/5bp=0.8x bound500/10=ok 900ms/15bp=0.4x blk2500/30bp=0x cap1.8->1.0x inv=3xblk exit=1.0x";
    } else {
      fl117Detail = JSON.stringify({ clear, boundary, taperLat, taperSlip, blockedLat, blockedSlip });
    }
  } catch (e) {
    fl117Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 118: FillLatencyGuard 39-Stage Admission Pipeline Replay Audit (TS == Kotlin)
  let pipe118Passed = false;
  let pipe118Detail = "";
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
    const flClear = { fillLatencyMs: 250, realizedSlippageBps: 5 };
    const flTaper = { fillLatencyMs: 900, realizedSlippageBps: 5 };
    const flBlocked = { fillLatencyMs: 2_500, realizedSlippageBps: 5 };
    const flInvalid = { fillLatencyMs: -5 };
    const expectedSStar = (-170 + Math.sqrt(78_900)) / 200;
    const expectedMult38 = 0.01171875 * expectedSStar * 0.5625 * Math.pow(0.5, 13);
    const full38 = {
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
      quoteStaleness: { quoteMs: tRollBuf - 1_000 },
      carryCost: { assetClass: "crypto" as const, side: "long" as const, expectedHoldHours: 24, expectedTpBps: 80, fundingRateBpsPer8h: 5 },
      depthImpact: { tier: "TIER_3" as const, orderNotionalUsd: 20_000, topOfBookDepthUsd: 100_000, autoCapToMaxDepth: true },
    };
    const combo39 = evaluatePreTradeAdmission({ ...full38, fillLatency: flClear });
    const combo38NoFl = evaluatePreTradeAdmission(full38);
    const flOnlyTaper = evaluatePreTradeAdmission({ ...baseInput, fillLatency: flTaper });
    const flBlk = evaluatePreTradeAdmission({ ...baseInput, fillLatency: flBlocked });
    const flInvBlk = evaluatePreTradeAdmission({ ...baseInput, fillLatency: flInvalid });
    const stopEx = evaluatePreTradeAdmission({ ...baseInput, fillLatency: flInvalid, isStopExit: true });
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
      fillLatency: flInvalid,
      carryCost: { assetClass: "fx", side: "long", expectedHoldHours: 24, expectedTpBps: 25, overnightSwapBpsPerNight: 4, isTripleSwapDay: true },
      depthImpact: { tier: "TIER_3", orderNotionalUsd: 20_000, topOfBookDepthUsd: 0 },
      isReduceOnly: true,
    });
    const legacy9 = evaluatePreTradeAdmission(baseInput);
    if (
      combo39.allowed && combo39.evaluatedStages.length === 39 && combo39.fillLatencyBand === "FILL_LATENCY_CLEAR" &&
      Math.abs(combo39.finalOrderNotionalUsd - 20_000 * expectedSStar) <= 1e-6 &&
      Math.abs(combo39.effectiveRiskMultiplier - expectedMult38) <= 1e-6 &&
      combo38NoFl.allowed && combo38NoFl.evaluatedStages.length === 38 && combo38NoFl.fillLatencyBand === null &&
      flOnlyTaper.allowed && flOnlyTaper.evaluatedStages.length === 10 && flOnlyTaper.fillLatencyBand === "FILL_LATENCY_TAPER_HALF" && Math.abs(flOnlyTaper.effectiveRiskPerTradePct - 1.0) <= 1e-6 &&
      !flBlk.allowed && flBlk.rejectedStage === "FILL_LATENCY" && flBlk.reason === "FILL_LATENCY_BLOCKED" && flBlk.evaluatedStages.length === 2 && flBlk.finalOrderNotionalUsd === 0 &&
      !flInvBlk.allowed && flInvBlk.rejectedStage === "FILL_LATENCY" && flInvBlk.reason === "INVALID_FILL_LATENCY_PARAMS" && flInvBlk.evaluatedStages.length === 2 &&
      stopEx.allowed && stopEx.evaluatedStages.length === 10 && stopEx.fillLatencyBand === "EXIT_EXEMPT" && stopEx.effectiveRiskMultiplier === 1.0 &&
      reduceEx.allowed && reduceEx.exemptedReduceOnly && reduceEx.fillLatencyBand === "EXIT_EXEMPT" && reduceEx.carryBand === null && reduceEx.depthImpactBand === null &&
      reduceEx.effectiveRiskMultiplier === 1.0 && reduceEx.finalOrderNotionalUsd === 20_000 && reduceEx.evaluatedStages.length === 30 &&
      legacy9.allowed && legacy9.evaluatedStages.length === 9 && legacy9.fillLatencyBand === null
    ) {
      pipe118Passed = true;
      pipe118Detail = `combo39=${expectedMult38.toFixed(6)}x($${(20_000 * expectedSStar).toFixed(2)}) taper=1.0%@10 blk/inv=blk@2 stopEx=1.0x@10 reduceOnly=1.0x@30 compat=9/38`;
    } else {
      pipe118Detail = JSON.stringify({ combo39: combo39.evaluatedStages.length, flBlk: flBlk.reason, reduce: reduceEx.evaluatedStages.length });
    }
  } catch (e) {
    pipe118Detail = e instanceof Error ? e.message : String(e);
  }

  return [
    {
      id: "fill-latency-guard-parity",
      name: "Fill-Latency & Execution-Slippage Anomaly Guard Parity (TS == Kotlin)",
      passed: fl117Passed,
      durationMs: 0,
      detail: fl117Detail,
    },
    {
      id: "fill-latency-39-stage-admission-replay",
      name: "FillLatencyGuard 39-Stage Admission Pipeline Replay Audit (TS == Kotlin)",
      passed: pipe118Passed,
      durationMs: 0,
      detail: pipe118Detail,
    },
  ];
}
