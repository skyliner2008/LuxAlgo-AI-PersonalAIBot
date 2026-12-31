/**
 * Wave 122–126 Stage 2 live-admission volume/spread/ATR/margin/cluster edge audits
 * extracted from `scripts/qa/live-admission-edge-ext-qa.ts` (Wave 127, Cycle 701)
 * to keep both QA modules cleanly below 360 lines with zero check drift.
 */
import { FIXED_NOW } from "./live-admission-qa.js";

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
    marketContext: { timeframe: "15m", rollingBarDollarVolumeUsd: 1e-320 },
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
  const hugeGross = evaluateStage2LiveAdmission({
    ...baseParams,
    marketContext: { timeframe: "15m" },
    execSnap: {
      equity: { equity: 100_000 },
      positions: [
        { symbol: "AAPL", quantity: 1, marketValue: 1e308 },
        { symbol: "MSFT", quantity: 1, marketValue: 1e308 },
      ],
    },
  });
  if (hugeGross.admission?.marginBufferBand === undefined) {
    throw new Error(`Expected hugeGross overflow handled cleanly, got ${JSON.stringify(hugeGross.admission)}`);
  }
  return `subVol=skipped nanQtyChurn=skipped dustQtyHold=skipped hugeGross=safe`;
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
      baselineAtrs: [Number.NaN, -5, 0, Number.POSITIVE_INFINITY, 1e-320],
      baselineSpreadsBps: [Number.NaN, -2, 0, 1e-320],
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
    execSnap: {
      equity: { equity: 100_000 },
      positions: [null as unknown as { symbol: string; quantity: number }],
    },
    journalData: null,
    closedRecentPnls: [-0, Number.NaN, 1e-320],
    marketContext: {
      timeframe: " 1\u200B\u20605m ",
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
        { symbol: "E\u200B\u0000TH\u202EUSDT", quantity: 20, marketValue: 50_000 },
      ],
    },
  });
  if (
    !zwCrowded.admission?.allowed ||
    zwCrowded.admission.sectorClusterBand !== "CLUSTER_CAP_TAPER_HALF"
  ) {
    throw new Error(`Expected zero-width crypto position classified into CRYPTO_MAJOR taper, got ${JSON.stringify(zwCrowded.admission)}`);
  }
  const overflowMargin = evaluateStage2LiveAdmission({
    ...baseParams,
    proposedNotionalUsd: 1e308,
    execSnap: {
      equity: { equity: 100_000 },
      positions: [
        { symbol: "AAPL", quantity: 1, marketValue: 1e308 },
      ],
    },
  });
  if (
    overflowMargin.admission === null ||
    overflowMargin.admission.allowed ||
    overflowMargin.admission.marginBufferBand === null
  ) {
    throw new Error(`Expected huge postOrderMarginUsedUsd clamped to MAX_VALUE & blocked by marginBuffer, got ${JSON.stringify(overflowMargin.admission)}`);
  }

  return `zwBias=null zwSym=skipped zwCluster=${zwCrowded.admission.sectorClusterBand} overflowMargin=blocked`;
}
