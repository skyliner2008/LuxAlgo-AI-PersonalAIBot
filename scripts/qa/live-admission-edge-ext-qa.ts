/**
 * Wave 117–121 Stage 2 live-admission edge-case audits extracted from
 * `scripts/qa/live-admission-edge-qa.ts` (Wave 121, Cycle 671) to keep both
 * modules cleanly below 360 lines with strict acyclic DAG and zero check drift.
 */
import { FIXED_NOW } from "./live-admission-qa.js";

export async function runStage2LiveFundingCarryEdgeAudit(): Promise<string> {
  const { evaluateStage2LiveAdmission } = await import("../../packages/llm-router/src/orchestrator-admission.js");
  const baseParams = {
    symbol: "BTCUSDT",
    bias: "long" as const,
    currentPrice: 50_000,
    stopLoss: 49_500,
    takeProfit: 51_250,
    proposedQty: 0.2,
    proposedNotionalUsd: 10_000,
    estimatedStopLossUsd: 100,
    stopDist: 500,
    qtyScale: 1_000,
    equity: 100_000,
    dailyStartEquity: 100_000,
    atrValue: 200,
    assetSlippageBps: 2,
    nowMs: FIXED_NOW,
    execSnap: null,
    journalData: null,
    closedRecentPnls: [],
  };

  const nanFunding = evaluateStage2LiveAdmission({
    ...baseParams,
    marketContext: {
      timeframe: "15m",
      quoteTimestampMs: FIXED_NOW - 1_000,
      signalTimestampMs: FIXED_NOW - 1_000,
      fundingRateBpsPer8h: Number.NaN,
      expectedHoldHours: -12,
    },
  });
  if (nanFunding.admission?.fundingCarryBand !== null || nanFunding.admission?.carryBand !== null) {
    throw new Error(`Expected NaN funding skipped cleanly, got ${JSON.stringify(nanFunding.admission)}`);
  }

  const badHold = evaluateStage2LiveAdmission({
    ...baseParams,
    takeProfit: Number.POSITIVE_INFINITY,
    marketContext: {
      timeframe: "15m",
      quoteTimestampMs: FIXED_NOW - 1_000,
      signalTimestampMs: FIXED_NOW - 1_000,
      fundingRateBpsPer8h: -0,
      expectedHoldHours: 1e308,
    },
  });
  if (
    badHold.admission?.fundingCarryBand !== "CARRY_CLEAR" ||
    badHold.admission?.carryBand !== null ||
    badHold.admission?.rejectedStage !== "ATR_STOP_RR"
  ) {
    throw new Error(`Expected -0 funding CARRY_CLEAR and Inf TP skipping carryCost, got ${JSON.stringify(badHold.admission)}`);
  }

  const clampedHold = evaluateStage2LiveAdmission({
    ...baseParams,
    marketContext: {
      timeframe: "15m",
      quoteTimestampMs: FIXED_NOW - 1_000,
      signalTimestampMs: FIXED_NOW - 1_000,
      fundingRateBpsPer8h: 1.0,
      expectedHoldHours: -5,
    },
  });
  if (!clampedHold.admission?.allowed || clampedHold.admission.carryBand === null) {
    throw new Error(`Expected negative hold hours falling back to 24h cleanly, got ${JSON.stringify(clampedHold.admission)}`);
  }
  return `nanFunding=skipped negZero=${badHold.admission.fundingCarryBand} badTp=skipped negHold=fallback24h`;
}

export async function runStage2LiveDepthWeekendEdgeAudit(): Promise<string> {
  const { evaluateStage2LiveAdmission } = await import("../../packages/llm-router/src/orchestrator-admission.js");
  const baseParams = {
    symbol: "BTCUSDT",
    bias: "long" as const,
    currentPrice: 50_000,
    stopLoss: 49_500,
    takeProfit: 51_250,
    proposedQty: 0.2,
    proposedNotionalUsd: 10_000,
    estimatedStopLossUsd: 100,
    stopDist: 500,
    qtyScale: 1_000,
    equity: 100_000,
    dailyStartEquity: 100_000,
    atrValue: 200,
    assetSlippageBps: Number.NaN,
    nowMs: FIXED_NOW,
    execSnap: null,
    journalData: null,
    closedRecentPnls: [],
  };

  const dirtyDepth = evaluateStage2LiveAdmission({
    ...baseParams,
    marketContext: {
      timeframe: "15m",
      quoteTimestampMs: FIXED_NOW - 1_000,
      signalTimestampMs: FIXED_NOW - 1_000,
      topOfBookDepthUsd: Number.NaN,
    },
  });
  if (!dirtyDepth.admission?.allowed || dirtyDepth.admission.depthImpactBand !== null || dirtyDepth.admission.weekendGapBand !== "CRYPTO_24_7_CLEAR") {
    throw new Error(`Expected NaN depth skipped & crypto weekend clear, got ${JSON.stringify(dirtyDepth.admission)}`);
  }

  const zeroDepth = evaluateStage2LiveAdmission({
    ...baseParams,
    marketContext: {
      timeframe: "15m",
      quoteTimestampMs: FIXED_NOW - 1_000,
      signalTimestampMs: FIXED_NOW - 1_000,
      topOfBookDepthUsd: 0,
    },
  });
  const subnormalDepth = evaluateStage2LiveAdmission({
    ...baseParams,
    marketContext: {
      timeframe: "15m",
      quoteTimestampMs: FIXED_NOW - 1_000,
      signalTimestampMs: FIXED_NOW - 1_000,
      topOfBookDepthUsd: 1e-320,
      fundingRateBpsPer8h: -0,
      expectedHoldHours: -0,
    },
  });
  if (
    zeroDepth.admission?.depthImpactBand !== null ||
    subnormalDepth.admission?.depthImpactBand !== null ||
    subnormalDepth.admission?.carryBand === null
  ) {
    throw new Error(`Expected 0/subnormal depth skipped & -0 carry clear, got ${JSON.stringify({ zero: zeroDepth.admission, sub: subnormalDepth.admission })}`);
  }
  return `nanDepth=skipped zeroDepth=skipped subDepth=skipped weekend=${dirtyDepth.admission.weekendGapBand}`;
}

export async function runStage2LiveGapStalenessEdgeAudit(): Promise<string> {
  const { evaluateStage2LiveAdmission } = await import("../../packages/llm-router/src/orchestrator-admission.js");
  const baseParams = {
    symbol: "BTCUSDT",
    bias: "long" as const,
    currentPrice: 50_000,
    stopLoss: 49_500,
    takeProfit: 51_250,
    proposedQty: 0.2,
    proposedNotionalUsd: 10_000,
    estimatedStopLossUsd: 100,
    stopDist: 500,
    qtyScale: 1_000,
    equity: 100_000,
    dailyStartEquity: 100_000,
    atrValue: 200,
    assetSlippageBps: 2,
    nowMs: FIXED_NOW,
    execSnap: null,
    journalData: null,
    closedRecentPnls: [],
  };

  const dirtyGap = evaluateStage2LiveAdmission({
    ...baseParams,
    marketContext: {
      timeframe: "15m",
      openPrice: Number.NaN,
      prevClose: -100,
      quoteTimestampMs: -5_000,
      signalTimestampMs: 0,
    },
  });
  const subnormalAtrGap = evaluateStage2LiveAdmission({
    ...baseParams,
    atrValue: 1e-320,
    marketContext: {
      timeframe: "15m",
      openPrice: 50_050,
      prevClose: 50_000,
    },
  });
  if (
    !dirtyGap.admission?.allowed ||
    dirtyGap.admission.gapShockBand !== null ||
    dirtyGap.admission.quoteStalenessBand !== null ||
    subnormalAtrGap.admission?.gapShockBand !== null
  ) {
    throw new Error(`Expected dirty/subnormal gap & negative quoteTs skipped cleanly, got ${JSON.stringify({ dirtyGap: dirtyGap.admission, subnormalAtrGap: subnormalAtrGap.admission })}`);
  }

  const ntpSkew = evaluateStage2LiveAdmission({
    ...baseParams,
    marketContext: {
      timeframe: "15m",
      openPrice: 50_050,
      prevClose: 50_000,
      quoteTimestampMs: FIXED_NOW + 2_000,
      signalTimestampMs: FIXED_NOW + 1_000,
    },
  });
  const futureFar = evaluateStage2LiveAdmission({
    ...baseParams,
    marketContext: {
      timeframe: "15m",
      quoteTimestampMs: FIXED_NOW + 60_000,
      signalTimestampMs: FIXED_NOW + 60_000,
    },
  });
  if (
    !ntpSkew.admission?.allowed ||
    ntpSkew.admission.quoteStalenessBand !== "QUOTE_FRESH_CLEAR" ||
    ntpSkew.admission.gapShockBand === null ||
    futureFar.admission?.quoteStalenessBand !== null ||
    futureFar.admission?.signalFreshnessBand !== null
  ) {
    throw new Error(`Expected minor NTP skew clamped & far-future ts dropped, got ${JSON.stringify({ ntpSkew: ntpSkew.admission, futureFar: futureFar.admission })}`);
  }
  return `dirtyGap=skipped negQuoteTs=skipped farFuture=skipped ntpSkew=${ntpSkew.admission.quoteStalenessBand}`;
}

export async function runStage2LiveFillLatencySessionEdgeAudit(): Promise<string> {
  const { evaluateStage2LiveAdmission } = await import("../../packages/llm-router/src/orchestrator-admission.js");
  const baseParams = {
    symbol: "  btcusdt  ",
    bias: "long" as const,
    currentPrice: 50_000,
    stopLoss: 49_500,
    takeProfit: 51_250,
    proposedQty: 0.2,
    proposedNotionalUsd: 10_000,
    estimatedStopLossUsd: 100,
    stopDist: 500,
    qtyScale: 1_000,
    equity: 100_000,
    dailyStartEquity: 100_000,
    atrValue: 200,
    assetSlippageBps: 2,
    execSnap: null,
    journalData: null,
    closedRecentPnls: [],
  };

  const badLat = evaluateStage2LiveAdmission({
    ...baseParams,
    nowMs: Number.NaN,
    marketContext: { timeframe: "15m", fillLatencyMs: Number.NaN },
  });
  if (
    !badLat.admission?.allowed ||
    badLat.admission.fillLatencyBand !== null ||
    badLat.admission.sessionLiquidityBand === null ||
    badLat.admission.drawdownVelocityBand === null
  ) {
    throw new Error(`Expected NaN nowMs recovered & NaN fillLatency skipped, got ${JSON.stringify(badLat.admission)}`);
  }

  const negZeroLat = evaluateStage2LiveAdmission({
    ...baseParams,
    qtyScale: 0,
    nowMs: FIXED_NOW,
    marketContext: { timeframe: "15m", fillLatencyMs: -0 },
  });
  const negLat = evaluateStage2LiveAdmission({
    ...baseParams,
    nowMs: FIXED_NOW,
    marketContext: { timeframe: "15m", fillLatencyMs: -25 },
  });
  if (
    !negZeroLat.admission?.allowed ||
    !Number.isFinite(negZeroLat.effectiveProposedQty) ||
    negZeroLat.admission.fillLatencyBand === null ||
    negLat.admission?.fillLatencyBand !== null
  ) {
    throw new Error(`Expected -0 fillLatency clear & -25 skipped, got negZero=${negZeroLat.admission?.fillLatencyBand} neg=${negLat.admission?.fillLatencyBand}`);
  }
  return `nanNow=recovered nanLat=skipped negLat=skipped negZero=${negZeroLat.admission.fillLatencyBand} session=${badLat.admission.sessionLiquidityBand}`;
}

export async function runStage2LiveDrawdownLossStreakEdgeAudit(): Promise<string> {
  const { evaluateStage2LiveAdmission } = await import("../../packages/llm-router/src/orchestrator-admission.js");
  const baseParams = {
    symbol: "BTCUSDT",
    bias: "long" as const,
    currentPrice: 50_000,
    stopLoss: 49_500,
    takeProfit: 51_250,
    proposedQty: 0.2,
    proposedNotionalUsd: 10_000,
    estimatedStopLossUsd: 100,
    stopDist: 500,
    qtyScale: 1_000,
    equity: 100_000,
    dailyStartEquity: 100_000,
    atrValue: 200,
    assetSlippageBps: 2,
    nowMs: FIXED_NOW,
    execSnap: null,
    journalData: null,
    marketContext: { timeframe: "15m", quoteTimestampMs: FIXED_NOW - 1_000, signalTimestampMs: FIXED_NOW - 1_000 },
  };

  const zeroEq = evaluateStage2LiveAdmission({
    ...baseParams,
    equity: Number.NaN,
    dailyStartEquity: Number.NaN,
    closedRecentPnls: [Number.NaN, Number.POSITIVE_INFINITY],
  });
  if (zeroEq.admission?.drawdownVelocityBand !== null || zeroEq.admission?.lossStreakBand !== null) {
    throw new Error(`Expected NaN equity/pnls to skip drawdownVelocity & lossStreak, got ${JSON.stringify(zeroEq.admission)}`);
  }

  const negZeroStreak = evaluateStage2LiveAdmission({
    ...baseParams,
    nowMs: FIXED_NOW + 0.9,
    closedRecentPnls: [-0, Number.NaN, 100],
  });
  if (!negZeroStreak.admission?.allowed || negZeroStreak.admission.lossStreakBand === null || negZeroStreak.admission.drawdownVelocityBand === null) {
    throw new Error(`Expected -0/NaN filtered cleanly in lossStreak, got ${JSON.stringify(negZeroStreak.admission)}`);
  }
  return `nanEqDd=skipped nanPnlStreak=skipped negZero=${negZeroStreak.admission.lossStreakBand}`;
}

export {
  runStage2LiveVolumeChurnEdgeAudit,
  runStage2LiveSpreadSessionEdgeAudit,
  runStage2LiveAtrSpreadSlippageEdgeAudit,
  runStage2LiveMarginTailVolEdgeAudit,
  runStage2LiveClusterBetaUnicodeParityAudit,
} from "./live-admission-edge-vol-qa.js";
