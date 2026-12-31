/**
 * Stage 2 Risk Officer live-telemetry admission QA audits extracted from
 * `scripts/loop-engineering-qa.ts` (Wave 106, Cycle 593) — restores
 * `NON_I18N_OVER_900=0` with zero test loss (all 190/190 checks preserved).
 */
import { evaluateStage2RiskOfficer } from "../../packages/llm-router/src/orchestrator-risk.js";

export const FIXED_NOW = 1_784_152_320_000; // 2026-07-15T21:52:00Z (Wed liquid)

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

export function baseCommon(takeProfit: number) {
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

import {
  runStage2LiveWeekendLatencyAudit,
  runStage2LiveSessionFundingAudit,
  runStage2LiveDepthCarryAudit,
  runStage2LiveDrawdownStreakAudit,
  runStage2LiveTimestampSkewAudit,
  runStage2LiveVolumeChurnAudit,
} from "./live-admission-extended-qa.js";
import {
  runStage2LiveSectorBetaAudit,
  runStage2LiveBaselineSanitizationAudit,
  runStage2LiveSlippageVolEdgeAudit,
  runStage2LiveMarginCvarEdgeAudit,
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
} from "./live-admission-edge-qa.js";

export async function runAllStage2LiveAdmissionAudits(
  check: (category: string, name: string, fn: () => Promise<string>) => Promise<void>,
): Promise<void> {
  await check("AgentsE2E", "Stage 2 Risk Officer Live Market Telemetry Admission Wiring", runStage2LiveTelemetryAudit);
  await check("AgentsE2E", "Stage 2 Live Volatility Telemetry (ATR Shock & Spread Velocity)", runStage2LiveVolatilityAudit);
  await check("AgentsE2E", "Stage 2 Live Slippage Budget & Vol-Target Telemetry", runStage2LiveSlippageVolAudit);
  await check("AgentsE2E", "Stage 2 Live Margin Buffer & Tail CVaR Telemetry", runStage2LiveMarginCvarAudit);
  await check("AgentsE2E", "Stage 2 Live Weekend Gap & Fill Latency Telemetry", runStage2LiveWeekendLatencyAudit);
  await check("AgentsE2E", "Stage 2 Live Session Liquidity & Funding Carry Telemetry", runStage2LiveSessionFundingAudit);
  await check("AgentsE2E", "Stage 2 Live Depth Impact & Carry Cost Telemetry", runStage2LiveDepthCarryAudit);
  await check("AgentsE2E", "Stage 2 Live Drawdown Velocity & Streak Tilt Stress", runStage2LiveDrawdownStreakAudit);
  await check("AgentsE2E", "Stage 2 Live Quote/Signal Timestamp Skew Parity", runStage2LiveTimestampSkewAudit);
  await check("AgentsE2E", "Stage 2 Live Volume Participation & Order Churn Parity", runStage2LiveVolumeChurnAudit);
  await check("AgentsE2E", "Stage 2 Live Sector Cluster & Directional Beta Parity", runStage2LiveSectorBetaAudit);
  await check("AgentsE2E", "Stage 2 Live ATR Shock & Spread Velocity Baseline Sanitization", runStage2LiveBaselineSanitizationAudit);
  await check("AgentsE2E", "Stage 2 Live Slippage Budget & Vol Target Non-Finite Edge Parity", runStage2LiveSlippageVolEdgeAudit);
  await check("AgentsE2E", "Stage 2 Live Margin Buffer & Tail CVaR Non-Finite Edge Parity", runStage2LiveMarginCvarEdgeAudit);
  await check("AgentsE2E", "Stage 2 Live Funding Carry & Carry Cost Non-Finite Edge Parity", runStage2LiveFundingCarryEdgeAudit);
  await check("AgentsE2E", "Stage 2 Live Depth Impact & Weekend Gap Non-Finite Edge Parity", runStage2LiveDepthWeekendEdgeAudit);
  await check("AgentsE2E", "Stage 2 Live Gap Shock & Quote Staleness Non-Finite Edge Parity", runStage2LiveGapStalenessEdgeAudit);
  await check("AgentsE2E", "Stage 2 Live Fill Latency & Session Liquidity Non-Finite Edge Parity", runStage2LiveFillLatencySessionEdgeAudit);
  await check("AgentsE2E", "Stage 2 Live Drawdown Velocity & Loss Streak Non-Finite Edge Parity", runStage2LiveDrawdownLossStreakEdgeAudit);
  await check("AgentsE2E", "Stage 2 Live Volume Participation & Order Churn Non-Finite Edge Parity", runStage2LiveVolumeChurnEdgeAudit);
  await check("AgentsE2E", "Stage 2 Live Spread Cost & Session Liquidity Overflow/NowMs Edge Parity", runStage2LiveSpreadSessionEdgeAudit);
  await check("AgentsE2E", "Stage 2 Live ATR Shock, Spread Velocity & Slippage Baseline Edge Parity", runStage2LiveAtrSpreadSlippageEdgeAudit);
  await check("AgentsE2E", "Stage 2 Live Margin Buffer, Tail CVaR & Vol Target Infinity/NegZero Parity", runStage2LiveMarginTailVolEdgeAudit);
  await check("AgentsE2E", "Stage 2 Live Sector Cluster & Directional Beta Unicode/Side Parity", runStage2LiveClusterBetaUnicodeParityAudit);
}

export {
  runStage2LiveWeekendLatencyAudit,
  runStage2LiveSessionFundingAudit,
  runStage2LiveDepthCarryAudit,
  runStage2LiveDrawdownStreakAudit,
  runStage2LiveTimestampSkewAudit,
  runStage2LiveVolumeChurnAudit,
  runStage2LiveSectorBetaAudit,
  runStage2LiveBaselineSanitizationAudit,
  runStage2LiveSlippageVolEdgeAudit,
  runStage2LiveMarginCvarEdgeAudit,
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
};
