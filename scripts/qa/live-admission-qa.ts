/**
 * Stage 2 Risk Officer live-telemetry admission QA audits extracted from
 * `scripts/loop-engineering-qa.ts` (Wave 106, Cycle 593) — restores
 * `NON_I18N_OVER_900=0` with zero test loss (all 190/190 checks preserved).
 */
import { evaluateStage2RiskOfficer } from "../../packages/llm-router/src/orchestrator-risk.js";

const FIXED_NOW = 1_784_152_320_000; // 2026-07-15T21:52:00Z (Wed liquid)

function createOkInvoke() {
  return async (name: string) => {
    if (name === "execution_get_snapshot") {
      return {
        trace: { id: "t1", name, args: {}, ok: true, durationMs: 0, resultPreview: "" },
        data: { equity: { equity: 100_000 }, positions: [], guardrails: { maxPositionSize: 20_000 } },
      };
    }
    if (name === "risk_check_pretrade") {
      return {
        trace: { id: "t2", name, args: {}, ok: true, durationMs: 0, resultPreview: "" },
        data: { approved: true, reasons: [], dailyHeadroom: 5_000, maxHeadroom: 10_000 },
      };
    }
    return {
      trace: { id: "t3", name, args: {}, ok: true, durationMs: 0, resultPreview: "" },
      data: { metrics: { closedTrades: 0, netPnl: 0 }, recentTrades: [] },
    };
  };
}

function baseCommon(takeProfit: number) {
  return {
    symbol: "BINANCE:BTCUSDT",
    bias: "long" as const,
    confidence: 80,
    currentPrice: 50_000,
    stopLoss: 49_500,
    takeProfit,
    atrValue: 200,
    trailingPlan: null,
    minConfidenceToTrade: 60,
    killSwitchOn: false,
    nowMs: FIXED_NOW,
    invokeTool: createOkInvoke(),
  };
}

export async function runStage2LiveTelemetryAudit(): Promise<string> {
  const common = baseCommon(52_000);
  const clear = await evaluateStage2RiskOfficer({
    ...common,
    marketContext: { timeframe: "15m", quoteTimestampMs: FIXED_NOW - 1_000, signalTimestampMs: FIXED_NOW - 1_000, bid: 49_995, ask: 50_005, openPrice: 50_050, prevClose: 50_000, rollingBarDollarVolumeUsd: 5_000_000 },
  });
  const gapBlk = await evaluateStage2RiskOfficer({
    ...common,
    marketContext: { timeframe: "15m", quoteTimestampMs: FIXED_NOW - 1_000, signalTimestampMs: FIXED_NOW - 1_000, bid: 49_995, ask: 50_005, openPrice: 51_000, prevClose: 50_000, rollingBarDollarVolumeUsd: 5_000_000 },
  });
  const staleTaper = await evaluateStage2RiskOfficer({
    ...common,
    marketContext: { timeframe: "15m", quoteTimestampMs: FIXED_NOW - 4_000, signalTimestampMs: FIXED_NOW - 1_000, bid: 49_995, ask: 50_005, openPrice: 50_050, prevClose: 50_000, rollingBarDollarVolumeUsd: 5_000_000 },
  });
  const volBlk = await evaluateStage2RiskOfficer({
    ...common,
    marketContext: { timeframe: "15m", quoteTimestampMs: FIXED_NOW - 1_000, signalTimestampMs: FIXED_NOW - 1_000, bid: 49_995, ask: 50_005, openPrice: 50_050, prevClose: 50_000, rollingBarDollarVolumeUsd: 100_000 },
  });
  const sigTaper = await evaluateStage2RiskOfficer({
    ...common,
    marketContext: { timeframe: "15m", quoteTimestampMs: FIXED_NOW - 1_000, signalTimestampMs: FIXED_NOW - 180_000, bid: 49_995, ask: 50_005, openPrice: 50_050, prevClose: 50_000, rollingBarDollarVolumeUsd: 5_000_000 },
  });
  const churnBlk = await evaluateStage2RiskOfficer({
    ...common,
    marketContext: { timeframe: "15m", quoteTimestampMs: FIXED_NOW - 1_000, signalTimestampMs: FIXED_NOW - 1_000, bid: 49_995, ask: 50_005, openPrice: 50_050, prevClose: 50_000, rollingBarDollarVolumeUsd: 5_000_000 },
    invokeTool: async (name) => {
      if (name === "execution_get_snapshot") {
        return { trace: { id: "t1", name, args: {}, ok: true, durationMs: 0, resultPreview: "" }, data: { equity: { equity: 100_000 }, positions: [], guardrails: { maxPositionSize: 20_000 } } };
      }
      if (name === "risk_check_pretrade") {
        return { trace: { id: "t2", name, args: {}, ok: true, durationMs: 0, resultPreview: "" }, data: { approved: true, reasons: [], dailyHeadroom: 5_000, maxHeadroom: 10_000 } };
      }
      const recentTrades = Array.from({ length: 6 }, (_, i) => ({
        status: "closed",
        symbol: "BINANCE:BTCUSDT",
        openedAt: new Date(FIXED_NOW - (i + 1) * 300_000).toISOString(),
        closedAt: new Date(FIXED_NOW - i * 300_000).toISOString(),
        netPnl: 25,
      }));
      return { trace: { id: "t3", name, args: {}, ok: true, durationMs: 0, resultPreview: "" }, data: { metrics: { closedTrades: 6, netPnl: 150 }, recentTrades } };
    },
  });
  const holdBlk = await evaluateStage2RiskOfficer({
    ...common,
    marketContext: { timeframe: "15m", quoteTimestampMs: FIXED_NOW - 1_000, signalTimestampMs: FIXED_NOW - 1_000, bid: 49_995, ask: 50_005, openPrice: 50_050, prevClose: 50_000, rollingBarDollarVolumeUsd: 5_000_000 },
    invokeTool: async (name) => {
      if (name === "execution_get_snapshot") {
        return {
          trace: { id: "t1", name, args: {}, ok: true, durationMs: 0, resultPreview: "" },
          data: {
            equity: { equity: 100_000 },
            positions: [{ symbol: "BINANCE:BTCUSDT", quantity: 0.1, marketValue: 5_000, openedAt: new Date(FIXED_NOW - 100 * 3_600_000).toISOString() }],
            guardrails: { maxPositionSize: 20_000 },
          },
        };
      }
      if (name === "risk_check_pretrade") {
        return { trace: { id: "t2", name, args: {}, ok: true, durationMs: 0, resultPreview: "" }, data: { approved: true, reasons: [], dailyHeadroom: 5_000, maxHeadroom: 10_000 } };
      }
      return { trace: { id: "t3", name, args: {}, ok: true, durationMs: 0, resultPreview: "" }, data: { metrics: { closedTrades: 0, netPnl: 0 }, recentTrades: [] } };
    },
  });
  const clusterBlk = await evaluateStage2RiskOfficer({
    ...common,
    marketContext: { timeframe: "15m", quoteTimestampMs: FIXED_NOW - 1_000, signalTimestampMs: FIXED_NOW - 1_000, bid: 49_995, ask: 50_005, openPrice: 50_050, prevClose: 50_000, rollingBarDollarVolumeUsd: 5_000_000 },
    invokeTool: async (name) => {
      if (name === "execution_get_snapshot") {
        return {
          trace: { id: "t1", name, args: {}, ok: true, durationMs: 0, resultPreview: "" },
          data: {
            equity: { equity: 100_000 },
            positions: [{ symbol: "BINANCE:ETHUSDT", quantity: 20, marketValue: 50_000 }],
            guardrails: { maxPositionSize: 20_000 },
          },
        };
      }
      if (name === "risk_check_pretrade") {
        return { trace: { id: "t2", name, args: {}, ok: true, durationMs: 0, resultPreview: "" }, data: { approved: true, reasons: [], dailyHeadroom: 5_000, maxHeadroom: 10_000 } };
      }
      return { trace: { id: "t3", name, args: {}, ok: true, durationMs: 0, resultPreview: "" }, data: { metrics: { closedTrades: 0, netPnl: 0 }, recentTrades: [] } };
    },
  });
  const clearData = clear.stage.data as Record<string, unknown>;
  const gapData = gapBlk.stage.data as Record<string, unknown>;
  const staleData = staleTaper.stage.data as Record<string, unknown>;
  const volData = volBlk.stage.data as Record<string, unknown>;
  const sigData = sigTaper.stage.data as Record<string, unknown>;
  const churnData = churnBlk.stage.data as Record<string, unknown>;
  const holdData = holdBlk.stage.data as Record<string, unknown>;
  const clusterData = clusterBlk.stage.data as Record<string, unknown>;
  if (
    !clear.riskApproved ||
    clearData.admissionAllowed !== true ||
    clearData.signalFreshnessBand !== "CLEAR_FRESH" ||
    clearData.volumeParticipationBand !== "CLEAR_VOLUME_PARTICIPATION" ||
    clearData.sectorClusterBand !== "CLEAR_CLUSTER_BALANCE" ||
    clearData.directionalBetaBand !== "CLEAR_BETA_BALANCE"
  ) {
    throw new Error(`Expected clear admission approved, got ${JSON.stringify(clearData)}`);
  }
  if (gapBlk.riskApproved || gapData.admissionRejectedStage !== "GAP_SHOCK") {
    throw new Error(`Expected GAP_SHOCK block, got ${JSON.stringify(gapData)}`);
  }
  if (!staleTaper.riskApproved || staleData.quoteStalenessBand !== "STALE_QUOTE_TAPER_HALF" || staleTaper.proposedQty >= clear.proposedQty) {
    throw new Error(`Expected stale quote taper qty reduction, got clear=${clear.proposedQty} stale=${staleTaper.proposedQty}`);
  }
  if (volBlk.riskApproved || volData.admissionRejectedStage !== "VOLUME_PARTICIPATION") {
    throw new Error(`Expected VOLUME_PARTICIPATION block, got ${JSON.stringify(volData)}`);
  }
  if (!sigTaper.riskApproved || sigData.signalFreshnessBand !== "SIGNAL_AGING_TAPER_HALF" || sigTaper.proposedQty >= clear.proposedQty) {
    throw new Error(`Expected signal freshness taper qty reduction, got clear=${clear.proposedQty} sig=${sigTaper.proposedQty}`);
  }
  if (churnBlk.riskApproved || churnData.admissionRejectedStage !== "ORDER_CHURN") {
    throw new Error(`Expected ORDER_CHURN block, got ${JSON.stringify(churnData)}`);
  }
  if (holdBlk.riskApproved || holdData.admissionRejectedStage !== "POSITION_HOLD") {
    throw new Error(`Expected POSITION_HOLD block, got ${JSON.stringify(holdData)}`);
  }
  if (clusterBlk.riskApproved || clusterData.admissionRejectedStage !== "SECTOR_CLUSTER") {
    throw new Error(`Expected SECTOR_CLUSTER block, got ${JSON.stringify(clusterData)}`);
  }
  return `clear=${clear.proposedQty}@${clearData.admissionStagesEvaluated}s gapBlk=${gapData.admissionRejectedStage} volBlk=${volData.admissionRejectedStage} churnBlk=${churnData.admissionRejectedStage} holdBlk=${holdData.admissionRejectedStage} clusterBlk=${clusterData.admissionRejectedStage} staleTaper=${staleTaper.proposedQty} sigTaper=${sigTaper.proposedQty}`;
}

export async function runStage2LiveVolatilityAudit(): Promise<string> {
  const common = baseCommon(51_250);
  const clear = await evaluateStage2RiskOfficer({
    ...common,
    marketContext: { timeframe: "15m", quoteTimestampMs: FIXED_NOW - 1_000, signalTimestampMs: FIXED_NOW - 1_000, bid: 49_995, ask: 50_005, openPrice: 50_050, prevClose: 50_000, rollingBarDollarVolumeUsd: 5_000_000, baselineAtrs: [180, 195, 205, 210], baselineSpreadsBps: [1.8, 2.0, 2.1, 1.9] },
  });
  const atrBlk = await evaluateStage2RiskOfficer({
    ...common,
    atrValue: 800,
    marketContext: { timeframe: "15m", quoteTimestampMs: FIXED_NOW - 1_000, signalTimestampMs: FIXED_NOW - 1_000, bid: 49_995, ask: 50_005, openPrice: 50_050, prevClose: 50_000, rollingBarDollarVolumeUsd: 5_000_000, baselineAtrs: [180, 195, 200, 210], baselineSpreadsBps: [1.8, 2.0, 2.1, 1.9] },
  });
  const svBlk = await evaluateStage2RiskOfficer({
    ...common,
    marketContext: { timeframe: "15m", quoteTimestampMs: FIXED_NOW - 1_000, signalTimestampMs: FIXED_NOW - 1_000, bid: 49_970, ask: 50_030, openPrice: 50_050, prevClose: 50_000, rollingBarDollarVolumeUsd: 5_000_000, baselineAtrs: [180, 195, 205, 210], baselineSpreadsBps: [1.8, 2.0, 2.1, 1.9] },
  });
  const clearD = clear.stage.data as Record<string, unknown>;
  const atrD = atrBlk.stage.data as Record<string, unknown>;
  const svD = svBlk.stage.data as Record<string, unknown>;
  if (!clear.riskApproved || clearD.atrShockBand !== "CLEAR_NORMAL_ATR" || clearD.spreadVelocityBand !== "CLEAR") {
    throw new Error(`Expected clear ATR/spread telemetry, got ${JSON.stringify(clearD)}`);
  }
  if (atrBlk.riskApproved || atrD.admissionRejectedStage !== "ATR_SHOCK" || atrD.atrShockBand !== "ATR_SHOCK_BLOCKED") {
    throw new Error(`Expected ATR_SHOCK block, got ${JSON.stringify(atrD)}`);
  }
  if (svBlk.riskApproved || svD.admissionRejectedStage !== "SPREAD_VELOCITY" || svD.spreadVelocityBand !== "VELOCITY_SPIKE_BLOCK") {
    throw new Error(`Expected SPREAD_VELOCITY block, got ${JSON.stringify(svD)}`);
  }
  return `clear@${clearD.admissionStagesEvaluated}s atr=${clearD.atrShockBand} sv=${clearD.spreadVelocityBand} atrBlk=${atrD.admissionRejectedStage} svBlk=${svD.admissionRejectedStage}`;
}

export async function runStage2LiveSlippageVolAudit(): Promise<string> {
  const common = baseCommon(51_250);
  const clear = await evaluateStage2RiskOfficer({
    ...common,
    marketContext: { timeframe: "15m", quoteTimestampMs: FIXED_NOW - 1_000, signalTimestampMs: FIXED_NOW - 1_000, bid: 49_995, ask: 50_005, openPrice: 50_050, prevClose: 50_000, rollingBarDollarVolumeUsd: 5_000_000, baselineAtrs: [180, 195, 205, 210], baselineSpreadsBps: [1.8, 2.0, 2.1, 1.9], realizedAnnualVolPct: 12.0 },
  });
  const slipBlk = await evaluateStage2RiskOfficer({
    ...common,
    takeProfit: 50_050,
    marketContext: { timeframe: "15m", quoteTimestampMs: FIXED_NOW - 1_000, signalTimestampMs: FIXED_NOW - 1_000, bid: 49_995, ask: 50_005, openPrice: 50_050, prevClose: 50_000, rollingBarDollarVolumeUsd: 5_000_000 },
  });
  const volScale = await evaluateStage2RiskOfficer({
    ...common,
    marketContext: { timeframe: "15m", quoteTimestampMs: FIXED_NOW - 1_000, signalTimestampMs: FIXED_NOW - 1_000, bid: 49_995, ask: 50_005, openPrice: 50_050, prevClose: 50_000, rollingBarDollarVolumeUsd: 5_000_000, realizedAnnualVolPct: 30.0 },
  });
  const clearD = clear.stage.data as Record<string, unknown>;
  const slipD = slipBlk.stage.data as Record<string, unknown>;
  const volD = volScale.stage.data as Record<string, unknown>;
  if (!clear.riskApproved || clearD.slippageBudgetBand !== "CLEAR_FULL" || clearD.volTargetBand !== "CLEAR_FULL") {
    throw new Error(`Expected clear slippage/volTarget, got ${JSON.stringify(clearD)}`);
  }
  if (slipBlk.riskApproved || slipD.admissionRejectedStage !== "SLIPPAGE_BUDGET") {
    throw new Error(`Expected SLIPPAGE_BUDGET block, got ${JSON.stringify(slipD)}`);
  }
  if (!volScale.riskApproved || volD.volTargetBand !== "VOL_SCALED_DOWN" || volScale.proposedQty >= clear.proposedQty) {
    throw new Error(`Expected VOL_SCALED_DOWN taper, got clear=${clear.proposedQty} scaled=${volScale.proposedQty} band=${volD.volTargetBand}`);
  }
  return `clear@${clearD.admissionStagesEvaluated}s slip=${clearD.slippageBudgetBand} vt=${clearD.volTargetBand} slipBlk=${slipD.admissionRejectedStage} vtQty=${volScale.proposedQty}<${clear.proposedQty}`;
}

export async function runStage2LiveMarginCvarAudit(): Promise<string> {
  const common = baseCommon(51_250);
  const clear = await evaluateStage2RiskOfficer({
    ...common,
    marketContext: { timeframe: "15m", quoteTimestampMs: FIXED_NOW - 1_000, signalTimestampMs: FIXED_NOW - 1_000, bid: 49_995, ask: 50_005, openPrice: 50_050, prevClose: 50_000, rollingBarDollarVolumeUsd: 5_000_000, baselineAtrs: [180, 195, 205, 210], baselineSpreadsBps: [1.8, 2.0, 2.1, 1.9], realizedAnnualVolPct: 12.0 },
    invokeTool: async (name) => {
      if (name === "execution_get_snapshot") {
        return { trace: { id: "t1", name, args: {}, ok: true, durationMs: 0, resultPreview: "" }, data: { equity: { equity: 100_000 }, positions: [], guardrails: { maxPositionSize: 20_000 } } };
      }
      if (name === "risk_check_pretrade") {
        return { trace: { id: "t2", name, args: {}, ok: true, durationMs: 0, resultPreview: "" }, data: { approved: true, reasons: [], dailyHeadroom: 5_000, maxHeadroom: 10_000 } };
      }
      const recentTrades = [-0.5, 0.8, 1.1, -0.4, 0.9].map((pct, i) => ({
        status: "closed",
        symbol: "OANDA:XAUUSD",
        openedAt: new Date(FIXED_NOW - (i + 1) * 7_200_000).toISOString(),
        closedAt: new Date(FIXED_NOW - i * 7_200_000 - 3_600_000).toISOString(),
        netPnl: pct * 1_000,
      }));
      return { trace: { id: "t3", name, args: {}, ok: true, durationMs: 0, resultPreview: "" }, data: { metrics: { closedTrades: 5, netPnl: 1900 }, recentTrades } };
    },
  });
  const marginBlk = await evaluateStage2RiskOfficer({
    ...common,
    marketContext: { timeframe: "15m", quoteTimestampMs: FIXED_NOW - 1_000, signalTimestampMs: FIXED_NOW - 1_000, bid: 49_995, ask: 50_005, openPrice: 50_050, prevClose: 50_000, rollingBarDollarVolumeUsd: 5_000_000 },
    invokeTool: async (name) => {
      if (name === "execution_get_snapshot") {
        return { trace: { id: "t1", name, args: {}, ok: true, durationMs: 0, resultPreview: "" }, data: { equity: { equity: 100_000 }, positions: [{ symbol: "FX:EURUSD", quantity: 1, marketValue: 35_000 }, { symbol: "OANDA:XAUUSD", quantity: 1, marketValue: 35_000 }], guardrails: { maxPositionSize: 20_000 } } };
      }
      if (name === "risk_check_pretrade") {
        return { trace: { id: "t2", name, args: {}, ok: true, durationMs: 0, resultPreview: "" }, data: { approved: true, reasons: [], dailyHeadroom: 5_000, maxHeadroom: 10_000 } };
      }
      return { trace: { id: "t3", name, args: {}, ok: true, durationMs: 0, resultPreview: "" }, data: { metrics: { closedTrades: 0, netPnl: 0 }, recentTrades: [] } };
    },
  });
  const cvarBlk = await evaluateStage2RiskOfficer({
    ...common,
    marketContext: { timeframe: "15m", quoteTimestampMs: FIXED_NOW - 1_000, signalTimestampMs: FIXED_NOW - 1_000, bid: 49_995, ask: 50_005, openPrice: 50_050, prevClose: 50_000, rollingBarDollarVolumeUsd: 5_000_000 },
    invokeTool: async (name) => {
      if (name === "execution_get_snapshot") {
        return { trace: { id: "t1", name, args: {}, ok: true, durationMs: 0, resultPreview: "" }, data: { equity: { equity: 100_000 }, positions: [], guardrails: { maxPositionSize: 20_000 } } };
      }
      if (name === "risk_check_pretrade") {
        return { trace: { id: "t2", name, args: {}, ok: true, durationMs: 0, resultPreview: "" }, data: { approved: true, reasons: [], dailyHeadroom: 5_000, maxHeadroom: 10_000 } };
      }
      const recentTrades = [-6.5, 0.5, 0.4, 0.3, 0.6].map((pct, i) => ({
        status: "closed",
        symbol: "OANDA:XAUUSD",
        openedAt: new Date(FIXED_NOW - (i + 1) * 7_200_000).toISOString(),
        closedAt: new Date(FIXED_NOW - i * 7_200_000 - 3_600_000).toISOString(),
        netPnl: pct * 1_000,
      }));
      return { trace: { id: "t3", name, args: {}, ok: true, durationMs: 0, resultPreview: "" }, data: { metrics: { closedTrades: 5, netPnl: -4700 }, recentTrades } };
    },
  });
  const clearD = clear.stage.data as Record<string, unknown>;
  const mD = marginBlk.stage.data as Record<string, unknown>;
  const cD = cvarBlk.stage.data as Record<string, unknown>;
  if (!clear.riskApproved || clearD.marginBufferBand !== "CLEAR_FULL" || clearD.tailCvarBand !== "CLEAR_TAIL_CVAR") {
    throw new Error(`Expected clear margin/cvar, got ${JSON.stringify(clearD)}`);
  }
  if (marginBlk.riskApproved || mD.admissionRejectedStage !== "MARGIN_BUFFER") {
    throw new Error(`Expected MARGIN_BUFFER block, got ${JSON.stringify(mD)}`);
  }
  if (cvarBlk.riskApproved || cD.admissionRejectedStage !== "TAIL_CVAR") {
    throw new Error(`Expected TAIL_CVAR block, got ${JSON.stringify(cD)}`);
  }
  return `clear@${clearD.admissionStagesEvaluated}s margin=${clearD.marginBufferBand} cvar=${clearD.tailCvarBand} mBlk=${mD.admissionRejectedStage} cBlk=${cD.admissionRejectedStage}`;
}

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
