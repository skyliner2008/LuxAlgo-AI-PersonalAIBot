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
  if (!dirtyGap.admission?.allowed || dirtyGap.admission.gapShockBand !== null || dirtyGap.admission.quoteStalenessBand !== null) {
    throw new Error(`Expected dirty gap/negative quoteTs skipped cleanly, got ${JSON.stringify(dirtyGap.admission)}`);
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
  if (!ntpSkew.admission?.allowed || ntpSkew.admission.quoteStalenessBand !== "QUOTE_FRESH_CLEAR" || ntpSkew.admission.gapShockBand === null) {
    throw new Error(`Expected minor NTP skew clamped to fresh quote, got ${JSON.stringify(ntpSkew.admission)}`);
  }
  return `dirtyGap=skipped negQuoteTs=skipped ntpSkew=${ntpSkew.admission.quoteStalenessBand}`;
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
    nowMs: FIXED_NOW,
    marketContext: { timeframe: "15m", fillLatencyMs: -0 },
  });
  const negLat = evaluateStage2LiveAdmission({
    ...baseParams,
    nowMs: FIXED_NOW,
    marketContext: { timeframe: "15m", fillLatencyMs: -25 },
  });
  if (!negZeroLat.admission?.allowed || negZeroLat.admission.fillLatencyBand === null || negLat.admission?.fillLatencyBand !== null) {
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
    closedRecentPnls: [-0, Number.NaN, 100],
  });
  if (!negZeroStreak.admission?.allowed || negZeroStreak.admission.lossStreakBand === null || negZeroStreak.admission.drawdownVelocityBand === null) {
    throw new Error(`Expected -0/NaN filtered cleanly in lossStreak, got ${JSON.stringify(negZeroStreak.admission)}`);
  }
  return `nanEqDd=skipped nanPnlStreak=skipped negZero=${negZeroStreak.admission.lossStreakBand}`;
}

export async function runStage2LiveVolumeChurnEdgeAudit(): Promise<string> {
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
    journalData: { recentTrades: [{ symbol: "   ", openedAt: FIXED_NOW - 10_000 }] },
    closedRecentPnls: [],
  };

  const dirty = evaluateStage2LiveAdmission({
    ...baseParams,
    marketContext: { timeframe: "15m", rollingBarDollarVolumeUsd: Number.NaN },
    execSnap: {
      equity: { equity: 100_000 },
      positions: [
        { symbol: "BTCUSDT", quantity: Number.NaN, marketValue: 5_000, openedAt: FIXED_NOW - 5_000 },
        { symbol: "BTCUSDT", quantity: 0, marketValue: 5_000, openedAt: FIXED_NOW - 5_000 },
      ],
    },
  });
  if (
    !dirty.admission?.allowed ||
    dirty.admission.volumeParticipationBand !== null ||
    dirty.admission.orderChurnBand !== null ||
    dirty.admission.positionHoldBand !== null
  ) {
    throw new Error(`Expected dirty volume/NaN-qty churn positions skipped cleanly, got ${JSON.stringify(dirty.admission)}`);
  }
  return `nanVol=skipped nanQtyChurn=skipped dustQtyHold=skipped`;
}

export async function runStage2LiveSpreadSessionEdgeAudit(): Promise<string> {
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

  const overflowSpread = evaluateStage2LiveAdmission({
    ...baseParams,
    marketContext: {
      timeframe: "15m",
      bid: 1e308,
      ask: 1.0001e308,
      quoteTimestampMs: FIXED_NOW - 1_000,
      signalTimestampMs: FIXED_NOW - 1_000,
    },
  });
  if (!overflowSpread.admission?.allowed || overflowSpread.admission.sessionLiquidityBand === null) {
    throw new Error(`Expected overflow-safe mid spread & clear session, got ${JSON.stringify(overflowSpread.admission)}`);
  }

  const negZeroSpread = evaluateStage2LiveAdmission({
    ...baseParams,
    nowMs: -500,
    marketContext: {
      timeframe: "15m",
      spreadBps: -0,
      bid: 50_000,
      ask: 50_000,
    },
  });
  if (!negZeroSpread.admission?.allowed || negZeroSpread.admission.sessionLiquidityBand === null) {
    throw new Error(`Expected -0 spread & negative nowMs clamped safely, got ${JSON.stringify(negZeroSpread.admission)}`);
  }
  return `overflowMid=safe negZeroSpread=0 negNow=${negZeroSpread.admission.sessionLiquidityBand}`;
}

export async function runStage2LiveAtrSpreadSlippageEdgeAudit(): Promise<string> {
  const { evaluateStage2LiveAdmission } = await import("../../packages/llm-router/src/orchestrator-admission.js");
  const dirty = evaluateStage2LiveAdmission({
    symbol: "BTCUSDT",
    bias: "long",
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
    assetSlippageBps: -0,
    nowMs: FIXED_NOW,
    execSnap: null,
    journalData: null,
    closedRecentPnls: [],
    marketContext: {
      timeframe: "15m",
      quoteTimestampMs: FIXED_NOW - 1_000,
      signalTimestampMs: FIXED_NOW - 1_000,
      spreadBps: -0,
      baselineAtrs: [Number.NaN, -5, 0, Number.POSITIVE_INFINITY],
      baselineSpreadsBps: [Number.NaN, -2, 0],
    },
  });
  if (
    !dirty.admission?.allowed ||
    dirty.admission.atrShockBand !== null ||
    dirty.admission.spreadVelocityBand !== null ||
    dirty.admission.slippageBudgetBand === null
  ) {
    throw new Error(`Expected dirty atr/spread baselines skipped & -0 slippage normalized, got ${JSON.stringify(dirty.admission)}`);
  }
  return `dirtyAtrBase=skipped dirtySpreadBase=skipped negZeroSlip=0 budget=${dirty.admission.slippageBudgetBand}`;
}

export async function runStage2LiveMarginTailVolEdgeAudit(): Promise<string> {
  const { evaluateStage2LiveAdmission } = await import("../../packages/llm-router/src/orchestrator-admission.js");
  const res = evaluateStage2LiveAdmission({
    symbol: "BTCUSDT",
    bias: "long",
    currentPrice: 50_000,
    stopLoss: Number.POSITIVE_INFINITY,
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
    closedRecentPnls: [-0, Number.NaN, 1e-320],
    marketContext: {
      timeframe: "15m",
      quoteTimestampMs: FIXED_NOW - 1_000,
      signalTimestampMs: FIXED_NOW - 1_000,
      realizedAnnualVolPct: -0,
    },
  });
  if (
    res.admission === null ||
    res.admission.marginBufferBand !== null ||
    res.admission.volTargetBand !== null ||
    res.admission.tailCvarBand === null
  ) {
    throw new Error(`Expected Inf stopLoss skipping marginBuffer & -0 vol skipped, got ${JSON.stringify(res.admission)}`);
  }
  return `infSlMargin=skipped negZeroVol=skipped tail=${res.admission.tailCvarBand}`;
}

export async function runStage2LiveClusterBetaUnicodeParityAudit(): Promise<string> {
  const { evaluateStage2LiveAdmission } = await import("../../packages/llm-router/src/orchestrator-admission.js");
  const baseParams = {
    symbol: "B\u200BTC\uFEFFUSDT",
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
    marketContext: { timeframe: "15m", quoteTimestampMs: FIXED_NOW - 1_000, signalTimestampMs: FIXED_NOW - 1_000 },
    journalData: null,
    closedRecentPnls: [],
  };

  const badBias = evaluateStage2LiveAdmission({
    ...baseParams,
    bias: " \u200Bneutral " as "neutral",
    execSnap: null,
  });
  if (badBias.admission !== null) {
    throw new Error(`Expected hidden-char neutral bias returning null admission, got ${JSON.stringify(badBias.admission)}`);
  }

  const zwSkipped = evaluateStage2LiveAdmission({
    ...baseParams,
    execSnap: {
      equity: { equity: 100_000 },
      positions: [
        { symbol: "\u200B\uFEFF  ", quantity: 10, marketValue: 90_000 },
      ],
    },
  });
  if (
    !zwSkipped.admission?.allowed ||
    zwSkipped.admission.sectorClusterBand !== "CLEAR_CLUSTER_BALANCE" ||
    zwSkipped.admission.directionalBetaBand !== "CLEAR_BETA_BALANCE"
  ) {
    throw new Error(`Expected hidden-char-only position skipped cleanly, got ${JSON.stringify(zwSkipped.admission)}`);
  }

  const zwCrowded = evaluateStage2LiveAdmission({
    ...baseParams,
    execSnap: {
      equity: { equity: 100_000 },
      positions: [
        { symbol: "E\u200BTH\u202EUSDT", quantity: 20, marketValue: 50_000 },
      ],
    },
  });
  if (
    !zwCrowded.admission?.allowed ||
    zwCrowded.admission.sectorClusterBand !== "CLUSTER_CAP_TAPER_HALF"
  ) {
    throw new Error(`Expected zero-width crypto position classified into CRYPTO_MAJOR taper, got ${JSON.stringify(zwCrowded.admission)}`);
  }
  return `zwBias=null zwSym=skipped zwCluster=${zwCrowded.admission.sectorClusterBand}`;
}
