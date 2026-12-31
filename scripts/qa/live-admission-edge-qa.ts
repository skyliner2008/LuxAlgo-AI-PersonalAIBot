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
  if (
    badMargin.admission === null ||
    badMargin.admission.allowed ||
    badMargin.admission.marginBufferBand !== "MARGIN_BUFFER_BLOCKED"
  ) {
    throw new Error(`Expected overflowed postOrderMarginUsedUsd clamped to MAX_VALUE & blocked by marginBuffer, got ${JSON.stringify(badMargin.admission)}`);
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

export {
  runStage2LiveFundingCarryEdgeAudit,
  runStage2LiveDepthWeekendEdgeAudit,
  runStage2LiveGapStalenessEdgeAudit,
  runStage2LiveFillLatencySessionEdgeAudit,
  runStage2LiveDrawdownLossStreakEdgeAudit,
  runStage2LiveVolumeChurnEdgeAudit,
  runStage2LiveSpreadSessionEdgeAudit,
  runStage2LiveAtrSpreadSlippageEdgeAudit,
  runStage2LiveMarginTailVolEdgeAudit,
  runStage2LiveClusterBetaUnicodeParityAudit,
} from "./live-admission-edge-ext-qa.js";
