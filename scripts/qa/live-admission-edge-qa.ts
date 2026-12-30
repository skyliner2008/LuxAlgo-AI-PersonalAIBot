/**
 * Wave 113-116 Stage 2 live-admission edge-case audits extracted from
 * `scripts/qa/live-admission-extended-qa.ts` (Wave 116, Cycle 646) — strict acyclic DAG, zero test drift.
 */
import { FIXED_NOW } from "./live-admission-qa.js";

export async function runStage2LiveSectorBetaAudit(): Promise<string> {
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
    assetSlippageBps: 3,
    nowMs: FIXED_NOW,
    marketContext: { timeframe: "15m", quoteTimestampMs: FIXED_NOW - 1_000, signalTimestampMs: FIXED_NOW - 1_000 },
    journalData: null,
    closedRecentPnls: [],
  };

  const nanNotional = evaluateStage2LiveAdmission({
    ...baseParams,
    proposedNotionalUsd: Number.NaN,
    execSnap: null,
  });
  if (nanNotional.admission !== null) {
    throw new Error(`Expected null admission for NaN proposedNotionalUsd, got ${JSON.stringify(nanNotional.admission)}`);
  }

  const sanitized = evaluateStage2LiveAdmission({
    ...baseParams,
    execSnap: {
      equity: { equity: 100_000 },
      positions: [
        { symbol: "   ", quantity: 10, marketValue: 90_000 },
        { symbol: "AAPL", quantity: Number.NaN, marketValue: 90_000 },
        { symbol: "MSFT", quantity: 10, marketValue: -0, currentPrice: Number.NaN, averageEntryPrice: 100 },
      ],
    },
  });
  if (
    !sanitized.admission?.allowed ||
    sanitized.admission.sectorClusterBand !== "CLEAR_CLUSTER_BALANCE" ||
    sanitized.admission.directionalBetaBand !== "CLEAR_BETA_BALANCE"
  ) {
    throw new Error(`Expected blank/NaN positions skipped cleanly, got ${JSON.stringify(sanitized.admission)}`);
  }

  const clusterTaper = evaluateStage2LiveAdmission({
    ...baseParams,
    proposedNotionalUsd: 10_000,
    proposedQty: 0.2,
    execSnap: {
      equity: { equity: 100_000 },
      positions: [
        { symbol: "BINANCE:ETHUSDT", quantity: 20, marketValue: 50_000 },
      ],
    },
  });
  if (
    !clusterTaper.admission?.allowed ||
    clusterTaper.admission.sectorClusterBand !== "CLUSTER_CAP_TAPER_HALF" ||
    !(clusterTaper.effectiveProposedQty < baseParams.proposedQty)
  ) {
    throw new Error(`Expected CLUSTER_CAP_TAPER_HALF qty taper on crowded crypto longs, got ${JSON.stringify(clusterTaper.admission)}`);
  }
  return `nanNotional=null sanitized=${sanitized.admission.sectorClusterBand}/${sanitized.admission.directionalBetaBand} taper=${clusterTaper.admission.sectorClusterBand}(${clusterTaper.effectiveProposedQty}<${baseParams.proposedQty})`;
}

export async function runStage2LiveBaselineSanitizationAudit(): Promise<string> {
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
    assetSlippageBps: 3,
    nowMs: FIXED_NOW,
    execSnap: null,
    journalData: null,
    closedRecentPnls: [],
  };

  const dirtyBaselines = evaluateStage2LiveAdmission({
    ...baseParams,
    atrValue: Number.POSITIVE_INFINITY,
    marketContext: {
      timeframe: "15m",
      quoteTimestampMs: FIXED_NOW - 1_000,
      signalTimestampMs: FIXED_NOW - 1_000,
      spreadBps: Number.POSITIVE_INFINITY,
      baselineAtrs: [Number.NaN, 0, -5, Number.POSITIVE_INFINITY],
      baselineSpreadsBps: [Number.NaN, 0, -1, Number.POSITIVE_INFINITY],
    },
  });
  if (
    !dirtyBaselines.admission?.allowed ||
    dirtyBaselines.admission.atrShockBand !== null ||
    dirtyBaselines.admission.spreadVelocityBand !== null
  ) {
    throw new Error(`Expected non-finite ATR/spread baselines skipped cleanly, got ${JSON.stringify(dirtyBaselines.admission)}`);
  }

  const mixedValid = evaluateStage2LiveAdmission({
    ...baseParams,
    atrValue: 200,
    marketContext: {
      timeframe: "15m",
      quoteTimestampMs: FIXED_NOW - 1_000,
      signalTimestampMs: FIXED_NOW - 1_000,
      spreadBps: 2.0,
      baselineAtrs: [Number.NaN, 190, 0, 200, 210],
      baselineSpreadsBps: [Number.NEGATIVE_INFINITY, 1.9, 0, 2.0, 2.1],
    },
  });
  if (
    !mixedValid.admission?.allowed ||
    mixedValid.admission.atrShockBand !== "CLEAR_NORMAL_ATR" ||
    mixedValid.admission.spreadVelocityBand !== "CLEAR"
  ) {
    throw new Error(`Expected valid baselines preserved after sanitization, got ${JSON.stringify(mixedValid.admission)}`);
  }
  return `dirty=skipped mixed=${mixedValid.admission.atrShockBand}/${mixedValid.admission.spreadVelocityBand}`;
}

export async function runStage2LiveSlippageVolEdgeAudit(): Promise<string> {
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
    nowMs: FIXED_NOW,
    execSnap: null,
    journalData: null,
    closedRecentPnls: [],
  };

  const sanitizedSlip = evaluateStage2LiveAdmission({
    ...baseParams,
    assetSlippageBps: Number.NaN,
    marketContext: {
      timeframe: "15m",
      quoteTimestampMs: FIXED_NOW - 1_000,
      signalTimestampMs: FIXED_NOW - 1_000,
      realizedAnnualVolPct: Number.POSITIVE_INFINITY,
    },
  });
  if (
    !sanitizedSlip.admission?.allowed ||
    sanitizedSlip.admission.slippageBudgetBand !== "CLEAR_FULL" ||
    sanitizedSlip.admission.volTargetBand !== null
  ) {
    throw new Error(`Expected NaN slippage/Inf vol sanitized cleanly, got ${JSON.stringify(sanitizedSlip.admission)}`);
  }

  const badTp = evaluateStage2LiveAdmission({
    ...baseParams,
    takeProfit: Number.NEGATIVE_INFINITY,
    assetSlippageBps: -10,
    marketContext: {
      timeframe: "15m",
      quoteTimestampMs: FIXED_NOW - 1_000,
      signalTimestampMs: FIXED_NOW - 1_000,
      realizedAnnualVolPct: -5,
    },
  });
  if (badTp.admission?.slippageBudgetBand !== null || badTp.admission?.volTargetBand !== null) {
    throw new Error(`Expected non-finite TP / negative vol skipped cleanly, got ${JSON.stringify(badTp.admission)}`);
  }
  return `nanSlip=${sanitizedSlip.admission.slippageBudgetBand} infVol=skipped badTp=skipped`;
}

export async function runStage2LiveMarginCvarEdgeAudit(): Promise<string> {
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
    equity: 1e-305,
    dailyStartEquity: 1e-305,
    atrValue: 200,
    assetSlippageBps: 2,
    nowMs: FIXED_NOW,
    execSnap: null,
    journalData: null,
    closedRecentPnls: [1e10, Number.NaN, Number.POSITIVE_INFINITY],
  };

  const overflowReturn = evaluateStage2LiveAdmission({
    ...baseParams,
    marketContext: {
      timeframe: "15m",
      quoteTimestampMs: FIXED_NOW - 1_000,
      signalTimestampMs: FIXED_NOW - 1_000,
    },
  });
  if (overflowReturn.admission?.tailCvarBand !== null) {
    throw new Error(`Expected overflowed closedReturnsPct filtered out, got ${JSON.stringify(overflowReturn.admission)}`);
  }

  const badMargin = evaluateStage2LiveAdmission({
    ...baseParams,
    equity: 100_000,
    dailyStartEquity: 100_000,
    proposedNotionalUsd: 1e308,
    execSnap: {
      equity: { equity: 100_000 },
      positions: [{ symbol: "FX:EURUSD", quantity: 1, marketValue: 1e308 }],
      guardrails: { maxPositionSize: 20_000 },
    },
    closedRecentPnls: [],
    marketContext: {
      timeframe: "15m",
      quoteTimestampMs: FIXED_NOW - 1_000,
      signalTimestampMs: FIXED_NOW - 1_000,
    },
  });
  if (badMargin.admission === null || badMargin.admission.marginBufferBand !== null) {
    throw new Error(`Expected overflowed postOrderMarginUsedUsd to skip marginBuffer, got ${JSON.stringify(badMargin.admission)}`);
  }

  const zeroEq = evaluateStage2LiveAdmission({
    ...baseParams,
    equity: Number.NaN,
    dailyStartEquity: Number.NaN,
    closedRecentPnls: [-500, -500, -500],
    marketContext: {
      timeframe: "15m",
      quoteTimestampMs: FIXED_NOW - 1_000,
      signalTimestampMs: FIXED_NOW - 1_000,
    },
  });
  if (zeroEq.admission?.marginBufferBand !== null || zeroEq.admission?.tailCvarBand !== null) {
    throw new Error(`Expected NaN equity to skip marginBuffer & tailCvar, got ${JSON.stringify(zeroEq.admission)}`);
  }
  return `overflowRet=filtered infMargin=skipped nanEq=skipped`;
}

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
  if (zeroDepth.admission?.depthImpactBand !== null) {
    throw new Error(`Expected 0 depth skipped, got ${JSON.stringify(zeroDepth.admission)}`);
  }
  return `nanDepth=skipped zeroDepth=skipped weekend=${dirtyDepth.admission.weekendGapBand}`;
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
