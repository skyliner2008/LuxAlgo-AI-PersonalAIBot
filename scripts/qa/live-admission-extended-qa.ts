/**
 * Extended Stage 2 Risk Officer live-telemetry admission audits extracted from
 * `scripts/qa/live-admission-qa.ts` (Wave 110, Cycle 616) — strict acyclic DAG, zero test drift.
 */
import { evaluateStage2RiskOfficer } from "../../packages/llm-router/src/orchestrator-risk.js";
import { baseCommon, FIXED_NOW } from "./live-admission-qa.js";

export async function runStage2LiveWeekendLatencyAudit(): Promise<string> {
  const saturdayUtc = Date.parse("2026-07-18T12:00:00Z"); // Saturday UTC
  const clear = await evaluateStage2RiskOfficer({
    ...baseCommon(51_250),
    marketContext: {
      timeframe: "15m",
      quoteTimestampMs: FIXED_NOW - 1_000,
      signalTimestampMs: FIXED_NOW - 1_000,
      bid: 49_995,
      ask: 50_005,
      openPrice: 50_050,
      prevClose: 50_000,
      rollingBarDollarVolumeUsd: 5_000_000,
      baselineAtrs: [180, 195, 205, 210],
      baselineSpreadsBps: [1.8, 2.0, 2.1, 1.9],
      realizedAnnualVolPct: 12.0,
      fillLatencyMs: 120,
    },
  });
  const weekendBlk = await evaluateStage2RiskOfficer({
    ...baseCommon(2_550),
    symbol: "OANDA:XAUUSD",
    currentPrice: 2_500,
    stopLoss: 2_480,
    atrValue: 10,
    nowMs: saturdayUtc,
    marketContext: {
      timeframe: "15m",
      quoteTimestampMs: saturdayUtc - 1_000,
      signalTimestampMs: saturdayUtc - 1_000,
      bid: 2_499.8,
      ask: 2_500.2,
      openPrice: 2_501,
      prevClose: 2_500,
      rollingBarDollarVolumeUsd: 5_000_000,
      fillLatencyMs: 100,
    },
  });
  const latencyBlk = await evaluateStage2RiskOfficer({
    ...baseCommon(51_250),
    marketContext: {
      timeframe: "15m",
      quoteTimestampMs: FIXED_NOW - 1_000,
      signalTimestampMs: FIXED_NOW - 1_000,
      bid: 49_995,
      ask: 50_005,
      openPrice: 50_050,
      prevClose: 50_000,
      rollingBarDollarVolumeUsd: 5_000_000,
      fillLatencyMs: 2_500,
    },
  });
  const clearD = clear.stage.data as Record<string, unknown>;
  const wD = weekendBlk.stage.data as Record<string, unknown>;
  const lD = latencyBlk.stage.data as Record<string, unknown>;
  if (!clear.riskApproved || clearD.weekendGapBand !== "CRYPTO_24_7_CLEAR" || clearD.fillLatencyBand !== "FILL_LATENCY_CLEAR") {
    throw new Error(`Expected clear weekend/latency, got ${JSON.stringify(clearD)}`);
  }
  if (weekendBlk.riskApproved || wD.admissionRejectedStage !== "WEEKEND_GAP" || wD.weekendGapBand !== "WEEKEND_BLOCKED") {
    throw new Error(`Expected WEEKEND_GAP block on Saturday XAUUSD, got ${JSON.stringify(wD)}`);
  }
  if (latencyBlk.riskApproved || lD.admissionRejectedStage !== "FILL_LATENCY" || lD.fillLatencyBand !== "FILL_LATENCY_BLOCKED") {
    throw new Error(`Expected FILL_LATENCY block at 2500ms, got ${JSON.stringify(lD)}`);
  }
  return `clear@${clearD.admissionStagesEvaluated}s wk=${clearD.weekendGapBand} lat=${clearD.fillLatencyBand} wkBlk=${wD.admissionRejectedStage} latBlk=${lD.admissionRejectedStage}`;
}

export async function runStage2LiveSessionFundingAudit(): Promise<string> {
  const clear = await evaluateStage2RiskOfficer({
    ...baseCommon(51_250),
    marketContext: {
      timeframe: "15m",
      quoteTimestampMs: FIXED_NOW - 1_000,
      signalTimestampMs: FIXED_NOW - 1_000,
      bid: 49_995,
      ask: 50_005,
      openPrice: 50_050,
      prevClose: 50_000,
      rollingBarDollarVolumeUsd: 5_000_000,
      baselineAtrs: [180, 195, 205, 210],
      baselineSpreadsBps: [1.8, 2.0, 2.1, 1.9],
      realizedAnnualVolPct: 12.0,
      fillLatencyMs: 120,
      fundingRateBpsPer8h: 2.0,
    },
  });
  const taper = await evaluateStage2RiskOfficer({
    ...baseCommon(51_250),
    marketContext: {
      timeframe: "15m",
      quoteTimestampMs: FIXED_NOW - 1_000,
      signalTimestampMs: FIXED_NOW - 1_000,
      bid: 49_995,
      ask: 50_005,
      openPrice: 50_050,
      prevClose: 50_000,
      rollingBarDollarVolumeUsd: 5_000_000,
      fundingRateBpsPer8h: 18.0,
    },
  });
  const blocked = await evaluateStage2RiskOfficer({
    ...baseCommon(51_250),
    marketContext: {
      timeframe: "15m",
      quoteTimestampMs: FIXED_NOW - 1_000,
      signalTimestampMs: FIXED_NOW - 1_000,
      bid: 49_995,
      ask: 50_005,
      openPrice: 50_050,
      prevClose: 50_000,
      rollingBarDollarVolumeUsd: 5_000_000,
      fundingRateBpsPer8h: 35.0,
    },
  });
  const cD = clear.stage.data as Record<string, unknown>;
  const tD = taper.stage.data as Record<string, unknown>;
  const bD = blocked.stage.data as Record<string, unknown>;
  if (!clear.riskApproved || cD.fundingCarryBand !== "CARRY_CLEAR" || !cD.sessionLiquidityBand) {
    throw new Error(`Expected clear funding/session, got ${JSON.stringify(cD)}`);
  }
  if (!taper.riskApproved || tD.fundingCarryBand !== "ADVERSE_CARRY_TAPER_HALF" || !(taper.proposedQty < clear.proposedQty)) {
    throw new Error(`Expected ADVERSE_CARRY_TAPER_HALF qty taper, got ${JSON.stringify(tD)}`);
  }
  if (blocked.riskApproved || bD.admissionRejectedStage !== "FUNDING_CARRY" || bD.fundingCarryBand !== "EXTREME_CARRY_BLOCKED") {
    throw new Error(`Expected FUNDING_CARRY block at +35bps/8h, got ${JSON.stringify(bD)}`);
  }
  return `clear@${cD.admissionStagesEvaluated}s sess=${cD.sessionLiquidityBand} fc=${cD.fundingCarryBand} taper=${taper.proposedQty}<${clear.proposedQty} blk=${bD.admissionRejectedStage}`;
}

export async function runStage2LiveDepthCarryAudit(): Promise<string> {
  const clear = await evaluateStage2RiskOfficer({
    ...baseCommon(51_250),
    marketContext: {
      timeframe: "15m",
      quoteTimestampMs: FIXED_NOW - 1_000,
      signalTimestampMs: FIXED_NOW - 1_000,
      bid: 49_995,
      ask: 50_005,
      openPrice: 50_050,
      prevClose: 50_000,
      rollingBarDollarVolumeUsd: 5_000_000,
      fundingRateBpsPer8h: 1.0,
      expectedHoldHours: 24,
      topOfBookDepthUsd: 500_000,
    },
  });
  const thinDepth = await evaluateStage2RiskOfficer({
    ...baseCommon(51_250),
    marketContext: {
      timeframe: "15m",
      quoteTimestampMs: FIXED_NOW - 1_000,
      signalTimestampMs: FIXED_NOW - 1_000,
      bid: 49_995,
      ask: 50_005,
      openPrice: 50_050,
      prevClose: 50_000,
      rollingBarDollarVolumeUsd: 5_000_000,
      fundingRateBpsPer8h: 1.0,
      expectedHoldHours: 24,
      topOfBookDepthUsd: 5_000,
    },
  });
  const highCarry = await evaluateStage2RiskOfficer({
    ...baseCommon(51_250),
    marketContext: {
      timeframe: "15m",
      quoteTimestampMs: FIXED_NOW - 1_000,
      signalTimestampMs: FIXED_NOW - 1_000,
      bid: 49_995,
      ask: 50_005,
      openPrice: 50_050,
      prevClose: 50_000,
      rollingBarDollarVolumeUsd: 5_000_000,
      fundingRateBpsPer8h: 12.0,
      expectedHoldHours: 96,
      topOfBookDepthUsd: 500_000,
    },
  });
  const cD = clear.stage.data as Record<string, unknown>;
  const dD = thinDepth.stage.data as Record<string, unknown>;
  const kD = highCarry.stage.data as Record<string, unknown>;
  if (!clear.riskApproved || cD.carryBand !== "CARRY_ACCEPTABLE" || cD.depthImpactBand !== "DEPTH_ACCEPTABLE") {
    throw new Error(`Expected CARRY_ACCEPTABLE/DEPTH_ACCEPTABLE, got ${JSON.stringify(cD)}`);
  }
  if (thinDepth.riskApproved || dD.admissionRejectedStage !== "DEPTH_IMPACT") {
    throw new Error(`Expected DEPTH_IMPACT block on thin book, got ${JSON.stringify(dD)}`);
  }
  if (highCarry.riskApproved || kD.admissionRejectedStage !== "CARRY_COST") {
    throw new Error(`Expected CARRY_COST block on high multi-day carry, got ${JSON.stringify(kD)}`);
  }
  return `clear@${cD.admissionStagesEvaluated}s carry=${cD.carryBand} depth=${cD.depthImpactBand} dBlk=${dD.admissionRejectedStage} cBlk=${kD.admissionRejectedStage}`;
}

export async function runStage2LiveDrawdownStreakAudit(): Promise<string> {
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
    atrValue: 200,
    assetSlippageBps: 3,
    nowMs: FIXED_NOW,
    marketContext: {
      timeframe: "15m",
      quoteTimestampMs: FIXED_NOW - 1_000,
      signalTimestampMs: FIXED_NOW - 1_000,
      bid: 49_995,
      ask: 50_005,
      openPrice: 50_050,
      prevClose: 50_000,
      rollingBarDollarVolumeUsd: 5_000_000,
    },
    execSnap: null,
    journalData: null,
  };

  const clear = evaluateStage2LiveAdmission({
    ...baseParams,
    equity: 100_000,
    dailyStartEquity: 100_000,
    closedRecentPnls: [120, 85, -40],
  });
  const rapidDd = evaluateStage2LiveAdmission({
    ...baseParams,
    equity: 96_000,
    dailyStartEquity: 100_000,
    closedRecentPnls: [],
  });
  const nanStreak = evaluateStage2LiveAdmission({
    ...baseParams,
    equity: 100_000,
    dailyStartEquity: 100_000,
    closedRecentPnls: [Number.NaN, Number.POSITIVE_INFINITY, -250, -220, -210, -200, -190],
  });

  if (!clear.admission?.allowed) {
    throw new Error(`Expected clear admission, got ${JSON.stringify(clear.admission)}`);
  }
  const ddEffect =
    !rapidDd.admission?.allowed ||
    (rapidDd.admission.effectiveRiskMultiplier < 0.999 && rapidDd.effectiveProposedQty < clear.effectiveProposedQty);
  if (!ddEffect) {
    throw new Error(`Expected DRAWDOWN_VELOCITY block/taper on 4% drop, got ${JSON.stringify(rapidDd.admission)}`);
  }
  const streakEffect =
    !nanStreak.admission?.allowed ||
    nanStreak.admission.lossStreakBand !== clear.admission.lossStreakBand ||
    nanStreak.effectiveProposedQty < clear.effectiveProposedQty;
  if (!streakEffect) {
    throw new Error(`Expected NaN-sanitized losing streak block/taper, got ${JSON.stringify(nanStreak.admission)}`);
  }
  return `clear@${clear.admission.evaluatedStages.length}s ddBand=${rapidDd.admission.drawdownVelocityBand ?? rapidDd.admission.rejectedStage} streakBand=${nanStreak.admission.lossStreakBand ?? nanStreak.admission.rejectedStage} nanFiltered=ok`;
}

export async function runStage2LiveTimestampSkewAudit(): Promise<string> {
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
    execSnap: null,
    journalData: null,
    closedRecentPnls: [],
  };
  const ntpJitter = evaluateStage2LiveAdmission({
    ...baseParams,
    marketContext: { timeframe: "15m", quoteTimestampMs: FIXED_NOW + 2_000, signalTimestampMs: FIXED_NOW + 1_500 },
  });
  const secUnits = evaluateStage2LiveAdmission({
    ...baseParams,
    marketContext: {
      timeframe: "15m",
      quoteTimestampMs: Math.floor((FIXED_NOW - 1_000) / 1_000),
      signalTimestampMs: Math.floor((FIXED_NOW - 2_000) / 1_000),
    },
  });
  const hugeFuture = evaluateStage2LiveAdmission({
    ...baseParams,
    marketContext: { timeframe: "15m", quoteTimestampMs: FIXED_NOW + 60_000, signalTimestampMs: FIXED_NOW + 60_000 },
  });
  if (!ntpJitter.admission?.allowed || ntpJitter.admission.quoteStalenessBand === null || ntpJitter.admission.signalFreshnessBand === null) {
    throw new Error(`Expected NTP jitter clamped & evaluated, got ${JSON.stringify(ntpJitter.admission)}`);
  }
  if (!secUnits.admission?.allowed || secUnits.admission.quoteStalenessBand === null || secUnits.admission.signalFreshnessBand === null) {
    throw new Error(`Expected Unix-seconds normalized to ms, got ${JSON.stringify(secUnits.admission)}`);
  }
  if (!hugeFuture.admission?.allowed || hugeFuture.admission.quoteStalenessBand !== null || hugeFuture.admission.signalFreshnessBand !== null) {
    throw new Error(`Expected huge future skew dropped cleanly, got ${JSON.stringify(hugeFuture.admission)}`);
  }
  return `ntp=${ntpJitter.admission.quoteStalenessBand} sec=${secUnits.admission.signalFreshnessBand} farFuture=dropped`;
}

export async function runStage2LiveVolumeChurnAudit(): Promise<string> {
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
    marketContext: {
      timeframe: "15m",
      quoteTimestampMs: FIXED_NOW - 1_000,
      signalTimestampMs: FIXED_NOW - 1_000,
      rollingBarDollarVolumeUsd: Number.NaN,
    },
    execSnap: null,
    closedRecentPnls: [],
  };
  const fallbackTs = evaluateStage2LiveAdmission({
    ...baseParams,
    journalData: {
      recentTrades: [
        { symbol: "   ", openedAt: FIXED_NOW - 60_000 },
        { symbol: "BTCUSDT", openedAt: FIXED_NOW + 60_000, closedAt: FIXED_NOW - 60_000 },
        { symbol: "BTCUSDT", openedAt: FIXED_NOW - 120_000 },
        { symbol: "BTCUSDT", openedAt: FIXED_NOW - 180_000 },
      ],
    },
  });
  const thinVol = evaluateStage2LiveAdmission({
    ...baseParams,
    marketContext: {
      timeframe: "15m",
      quoteTimestampMs: FIXED_NOW - 1_000,
      signalTimestampMs: FIXED_NOW - 1_000,
      rollingBarDollarVolumeUsd: 15_000,
    },
    journalData: null,
  });
  if (!fallbackTs.admission?.allowed || fallbackTs.admission.volumeParticipationBand !== null || fallbackTs.admission.orderChurnBand === null) {
    throw new Error(`Expected NaN vol skipped & fallback closedAt churn evaluated, got ${JSON.stringify(fallbackTs.admission)}`);
  }
  if (thinVol.admission?.allowed || thinVol.admission?.rejectedStage !== "VOLUME_PARTICIPATION") {
    throw new Error(`Expected VOLUME_PARTICIPATION block on thin bar volume, got ${JSON.stringify(thinVol.admission)}`);
  }
  return `nanVol=skipped churn=${fallbackTs.admission.orderChurnBand} thinBlk=${thinVol.admission.rejectedStage}`;
}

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
