/**
 * Deterministic Stage 2 Risk Officer sizing, trailing-stop bracket planning,
 * consecutive-loss breaker, and portfolio correlation evaluation helpers.
 * Extracted from `orchestrator.ts` (Cycle 354).
 */

import { evaluatePreTradeAdmission } from "./order-admission.js";
import {
  computeDynamicStopUpdate,
  computeVolatilityScaleFactor,
  countConsecutiveLosses,
  evaluateCircuitBreaker,
  evaluatePortfolioCorrelationGuard,
  resolveAssetSlippageBps,
  resolveBaselineAtrPct,
} from "./regime-scoring.js";
import type { LiveRiskMarketContext } from "./orchestrator-cycle.js";
import type { AgentRunRecord, AgentStageTrace, ToolCallTrace } from "./types.js";
import type { InvokeToolFn } from "./orchestrator-prompts.js";

export interface TrailingStopPlan {
  atrValue: number;
  breakevenTriggerPrice: number;
  trailTriggerPrice: number;
  trailDistanceUsd: number;
  breakevenStopPreview: number | null;
}

export interface ExecSnapshotPayload {
  equity?: { equity?: number };
  positions?: Array<{
    symbol: string;
    quantity: number;
    marketValue?: number;
    currentPrice?: number;
    averageEntryPrice?: number;
    openedAt?: string | number;
  }>;
  guardrails?: {
    maxPositionSize?: number | { notional?: number; quantity?: number };
    unlimitedPositionSize?: boolean;
  };
  status?: { guardrails?: { maxPositionSize?: number | { notional?: number; quantity?: number } } };
}

export interface JournalOverviewPayload {
  metrics?: { closedTrades?: number; netPnl?: number; winRate?: number | null };
  edgeScore?: { score?: number | null };
  recentTrades?: Array<{ status?: string; symbol?: string; openedAt?: string; closedAt?: string; netPnl?: number }>;
}

export function buildTrailingStopPlan(params: {
  bias: "long" | "short" | "neutral";
  currentPrice: number;
  stopLoss: number;
  atrValue: number;
}): TrailingStopPlan | null {
  if (params.bias === "neutral") return null;
  const { bias, currentPrice, stopLoss, atrValue } = params;
  const bePreview = computeDynamicStopUpdate({
    side: bias,
    entryPrice: currentPrice,
    currentPrice: bias === "long" ? currentPrice + atrValue : currentPrice - atrValue,
    currentStopLoss: stopLoss,
    atrValue,
  });
  return {
    atrValue: Number(atrValue.toFixed(4)),
    breakevenTriggerPrice: Number((bias === "long" ? currentPrice + atrValue : currentPrice - atrValue).toFixed(2)),
    trailTriggerPrice: Number((bias === "long" ? currentPrice + atrValue * 1.5 : currentPrice - atrValue * 1.5).toFixed(2)),
    trailDistanceUsd: Number((atrValue * 1.2).toFixed(4)),
    breakevenStopPreview:
      bePreview?.nextStopLoss !== null && bePreview?.nextStopLoss !== undefined
        ? Number(bePreview.nextStopLoss.toFixed(2))
        : null,
  };
}

export async function evaluateStage2RiskOfficer(params: {
  symbol: string;
  bias: "long" | "short" | "neutral";
  confidence: number;
  currentPrice: number;
  stopLoss: number;
  takeProfit: number;
  atrValue: number;
  trailingPlan: TrailingStopPlan | null;
  minConfidenceToTrade: number;
  killSwitchOn: boolean;
  marketContext?: LiveRiskMarketContext;
  nowMs?: number;
  invokeTool: InvokeToolFn;
}): Promise<{
  stage: AgentStageTrace;
  riskApproved: boolean;
  riskReasons: string[];
  proposedQty: number;
  journalTrace: ToolCallTrace;
  journalData: JournalOverviewPayload | null;
}> {
  const { symbol, bias, confidence, currentPrice, stopLoss, takeProfit, atrValue, trailingPlan } = params;
  const riskTools: ToolCallTrace[] = [];
  const execSnapRes = await params.invokeTool("execution_get_snapshot", {});
  riskTools.push(execSnapRes.trace);
  const execSnap = execSnapRes.data as ExecSnapshotPayload | null;

  const equity = execSnap?.equity?.equity ?? 100_000;
  const rawMaxPos = execSnap?.guardrails?.maxPositionSize ?? execSnap?.status?.guardrails?.maxPositionSize;
  const isUnlimitedPos = Boolean(execSnap?.guardrails?.unlimitedPositionSize);
  const configuredNotionalCap =
    typeof rawMaxPos === "number" ? rawMaxPos : typeof rawMaxPos?.notional === "number" ? rawMaxPos.notional : undefined;
  const configuredQtyCap =
    typeof rawMaxPos === "object" && rawMaxPos !== null && typeof rawMaxPos.quantity === "number"
      ? rawMaxPos.quantity
      : undefined;
  const maxPosNotional = isUnlimitedPos
    ? Infinity
    : configuredNotionalCap !== undefined && configuredNotionalCap > 0
      ? configuredNotionalCap
      : 20_000;
  const maxPosQty = isUnlimitedPos
    ? Infinity
    : configuredQtyCap !== undefined && configuredQtyCap > 0
      ? configuredQtyCap
      : Infinity;

  const riskBudgetUsd = Number((equity * 0.0075).toFixed(2));
  const stopDist = Math.max(0.01, Math.abs(currentPrice - stopLoss));
  const qtyByRisk = riskBudgetUsd / stopDist;
  const qtyByNotionalCap = Number.isFinite(maxPosNotional)
    ? (maxPosNotional * 0.92) / Math.max(0.01, currentPrice)
    : Infinity;
  const qtyByQtyCap = Number.isFinite(maxPosQty) ? maxPosQty * 0.92 : Infinity;
  const atrPctForSizing = currentPrice > 0 ? (atrValue / currentPrice) * 100 : 0;
  const baselineAtrPct = resolveBaselineAtrPct(symbol);
  const volScale = computeVolatilityScaleFactor({ atrPct: atrPctForSizing, baselineAtrPct });
  const assetSlippageBps = resolveAssetSlippageBps(symbol);
  const rawQty = Math.min(qtyByRisk, qtyByNotionalCap, qtyByQtyCap) * volScale;
  const qtyDecimals = symbol.endsWith("USDT") ? 4 : 2;
  const qtyScale = 10 ** qtyDecimals;
  const proposedQty =
    Number.isFinite(rawQty) && rawQty > 0 ? Math.floor(rawQty * qtyScale + 1e-12) / qtyScale : 0;
  const proposedNotionalUsd = Number((proposedQty * currentPrice).toFixed(2));
  const estimatedStopLossUsd = Number((proposedQty * stopDist).toFixed(2));

  const gateRes = await params.invokeTool("risk_check_pretrade", { estimatedStopLossUsd });
  riskTools.push(gateRes.trace);
  const gate = gateRes.data as { approved?: boolean; reasons?: string[]; dailyHeadroom?: number; maxHeadroom?: number } | null;
  const coachRes = await params.invokeTool("journal_get_overview", {});
  const j = coachRes.data as JournalOverviewPayload | null;

  let riskApproved = Boolean(gate?.approved);
  const riskReasons: string[] = [...(gate?.reasons ?? [])];

  const nowMs = params.nowMs ?? Date.now();
  const dailyStartEquity = equity + Math.max(0, 5_000 - (gate?.dailyHeadroom ?? 5_000));
  const closedRecent = (j?.recentTrades ?? []).filter((t) => t.status !== "open" && typeof t.netPnl === "number");
  const consecLosses = countConsecutiveLosses(closedRecent.map((t) => t.netPnl as number));
  const latestLossClosedAt = closedRecent.find((t) => (t.netPnl ?? 0) < -1e-9)?.closedAt;
  const latestLossMs = latestLossClosedAt ? Date.parse(latestLossClosedAt) : 0;
  const breaker = evaluateCircuitBreaker({
    equity,
    dailyStartEquity,
    dailyLossLimitUsd: 5_000,
    consecutiveLosses: consecLosses,
    maxConsecutiveLosses: 3,
    lastLossAtMs: Number.isFinite(latestLossMs) ? latestLossMs : 0,
    nowMs,
    cooldownMs: 30 * 60_000,
  });
  if (breaker.blocked && breaker.reason === "CONSECUTIVE_LOSS_COOLDOWN") {
    riskApproved = false;
    riskReasons.unshift(
      `Consecutive-loss circuit breaker active (${consecLosses} losses, cooldown ${Math.ceil(breaker.cooldownRemainingMs / 60_000)}m remaining).`,
    );
  }

  // Wire live market & portfolio telemetry into the frozen 39-stage admission pipeline
  const mc = params.marketContext;
  const upperSym = symbol.toUpperCase();
  const assetClass =
    upperSym.endsWith("USDT") || upperSym.includes("BTC") || upperSym.includes("ETH")
      ? "crypto"
      : upperSym.includes("XAU") || upperSym.includes("XAG")
        ? "metals"
        : upperSym.includes("EUR") || upperSym.includes("GBP") || upperSym.includes("JPY") || upperSym.startsWith("FX:")
          ? "fx"
          : "equity";
  const hasBidAsk =
    typeof mc?.bid === "number" && mc.bid > 0 && typeof mc?.ask === "number" && mc.ask >= mc.bid;
  const derivedSpreadBps =
    typeof mc?.spreadBps === "number" && Number.isFinite(mc.spreadBps) && mc.spreadBps >= 0
      ? mc.spreadBps
      : hasBidAsk
        ? ((mc!.ask! - mc!.bid!) / ((mc!.ask! + mc!.bid!) / 2)) * 10_000
        : null;
  const quoteTs =
    typeof mc?.quoteTimestampMs === "number" && Number.isFinite(mc.quoteTimestampMs) && mc.quoteTimestampMs > 0
      ? mc.quoteTimestampMs
      : nowMs;
  const parseTsMs = (raw: string | number | undefined): number | null => {
    if (typeof raw === "number") return Number.isFinite(raw) && raw > 0 && raw <= nowMs ? raw : null;
    if (typeof raw === "string" && raw.trim()) {
      const parsed = Date.parse(raw);
      return Number.isFinite(parsed) && parsed > 0 && parsed <= nowMs ? parsed : null;
    }
    return null;
  };
  const churnEntries: Array<{ symbol: string; timestampMs: number }> = [];
  for (const t of j?.recentTrades ?? []) {
    const ts = parseTsMs(t.openedAt ?? t.closedAt);
    if (ts !== null && typeof t.symbol === "string" && t.symbol.trim()) {
      churnEntries.push({ symbol: t.symbol.trim(), timestampMs: ts });
    }
  }
  const openHoldRecords: Array<{ symbol: string; side: "long" | "short"; openedAtMs: number }> = [];
  for (const p of execSnap?.positions ?? []) {
    if (Math.abs(p.quantity) <= 1e-6) continue;
    const openedMs = parseTsMs(p.openedAt);
    if (openedMs !== null) {
      const pSide = p.quantity >= 0 ? ("long" as const) : ("short" as const);
      openHoldRecords.push({ symbol: p.symbol, side: pSide, openedAtMs: openedMs });
      churnEntries.push({ symbol: p.symbol, timestampMs: openedMs });
    }
  }
  const utcDayStart = Math.floor(nowMs / 86_400_000) * 86_400_000;
  const elapsedHours = Math.max(0.25, (nowMs - utcDayStart) / 3_600_000);
  const admission =
    bias === "neutral" || proposedQty <= 0
      ? null
      : evaluatePreTradeAdmission({
          symbol,
          side: bias,
          timeframe: mc?.timeframe ?? "15m",
          entryPrice: currentPrice,
          stopLossPrice: stopLoss,
          takeProfitPrice: takeProfit,
          proposedNotionalUsd,
          equity,
          dailyStartEquity,
          intradayHighWaterMark: Math.max(equity, dailyStartEquity),
          dailyLossLimitUsd: 5_000,
          baseRiskPerTradePct: 0.75,
          sessionStartMs: utcDayStart,
          nowMs,
          quoteTimestampMs: quoteTs,
          bid: hasBidAsk ? mc!.bid! : null,
          ask: hasBidAsk ? mc!.ask! : null,
          spreadBps: derivedSpreadBps,
          openPrice: mc?.openPrice ?? null,
          prevClose: mc?.prevClose ?? null,
          atrValue,
          roundTripSlippageBps: assetSlippageBps,
          sessionLiquidity: { assetClass },
          drawdownVelocity: { peakEquity: Math.max(equity, dailyStartEquity), currentEquity: equity, elapsedHours },
          lossStreak: closedRecent.length > 0 ? { closedTradePnls: closedRecent.map((t) => t.netPnl as number) } : null,
          orderChurn: churnEntries.length > 0 ? { recentEntries: churnEntries } : null,
          positionHold: openHoldRecords.length > 0 ? { openPositions: openHoldRecords } : null,
          gapShock:
            typeof mc?.openPrice === "number" && mc.openPrice > 0 && typeof mc?.prevClose === "number" && mc.prevClose > 0 && atrValue > 0
              ? { openPrice: mc.openPrice, prevClose: mc.prevClose, atr: atrValue }
              : null,
          quoteStaleness:
            typeof mc?.quoteTimestampMs === "number" && Number.isFinite(mc.quoteTimestampMs) && mc.quoteTimestampMs > 0 && mc.quoteTimestampMs <= nowMs
              ? { quoteMs: mc.quoteTimestampMs }
              : null,
          signalFreshness:
            typeof mc?.signalTimestampMs === "number" && Number.isFinite(mc.signalTimestampMs) && mc.signalTimestampMs > 0 && mc.signalTimestampMs <= nowMs
              ? { signalTimestampMs: mc.signalTimestampMs }
              : null,
          volumeParticipation:
            typeof mc?.rollingBarDollarVolumeUsd === "number" && Number.isFinite(mc.rollingBarDollarVolumeUsd) && mc.rollingBarDollarVolumeUsd > 0
              ? { rollingBarDollarVolumeUsd: mc.rollingBarDollarVolumeUsd }
              : null,
          profitTargetPct: null,
        });

  let effectiveProposedQty = proposedQty;
  let effectiveNotionalUsd = proposedNotionalUsd;
  let effectiveStopLossUsd = estimatedStopLossUsd;
  if (admission) {
    if (!admission.allowed) {
      riskApproved = false;
      riskReasons.unshift(`Admission ${admission.rejectedStage}: ${admission.reason ?? "blocked"}`);
    } else if (admission.effectiveRiskMultiplier > 0 && admission.effectiveRiskMultiplier < 0.999) {
      const scaled = Math.floor(proposedQty * admission.effectiveRiskMultiplier * qtyScale + 1e-12) / qtyScale;
      if (scaled > 0) {
        effectiveProposedQty = scaled;
        effectiveNotionalUsd = Number((effectiveProposedQty * currentPrice).toFixed(2));
        effectiveStopLossUsd = Number((effectiveProposedQty * stopDist).toFixed(2));
      }
    }
  }

  const existingPos = (execSnap?.positions ?? []).find(
    (p) => p.symbol.toUpperCase() === symbol.toUpperCase() && Math.abs(p.quantity) > 1e-6,
  );
  const sameSideExisting = Boolean(
    existingPos && ((bias === "long" && existingPos.quantity > 0) || (bias === "short" && existingPos.quantity < 0)),
  );
  if (sameSideExisting && existingPos) {
    riskApproved = false;
    riskReasons.unshift(
      `Already holding ${existingPos.quantity > 0 ? "LONG" : "SHORT"} ${Math.abs(existingPos.quantity)} ${symbol} — avoiding duplicate position stacking.`,
    );
  }

  const corrGuard =
    bias === "neutral"
      ? null
      : evaluatePortfolioCorrelationGuard({
          equity,
          symbol,
          side: bias,
          proposedNotionalUsd,
          positions: (execSnap?.positions ?? [])
            .filter((p) => Math.abs(p.quantity) > 1e-6)
            .map((p) => ({
              symbol: p.symbol,
              side: p.quantity >= 0 ? ("long" as const) : ("short" as const),
              notionalUsd:
                typeof p.marketValue === "number" && Number.isFinite(p.marketValue)
                  ? Math.abs(p.marketValue)
                  : Math.abs(p.quantity * (p.currentPrice ?? p.averageEntryPrice ?? 0)),
            })),
        });
  if (corrGuard && !corrGuard.allowed && !sameSideExisting) {
    riskApproved = false;
    if (corrGuard.reason === "PORTFOLIO_GROSS_EXPOSURE_CAP") {
      riskReasons.unshift(
        `Portfolio gross exposure $${corrGuard.projectedGrossExposureUsd.toFixed(0)} exceeds $${corrGuard.maxGrossExposureUsd.toFixed(0)} cap.`,
      );
    } else if (corrGuard.reason === "CORRELATED_EXPOSURE_CAP") {
      riskReasons.unshift(
        `Correlated ${corrGuard.targetCluster} ${bias.toUpperCase()} exposure $${corrGuard.projectedClusterExposureUsd.toFixed(0)} exceeds $${corrGuard.maxClusterExposureUsd.toFixed(0)} cap.`,
      );
    } else {
      riskReasons.unshift(
        `Already holding ${corrGuard.sameSideClusterPositions} correlated ${corrGuard.targetCluster} ${bias.toUpperCase()} position(s) — avoiding stacked cluster risk.`,
      );
    }
  }

  if (bias === "neutral") {
    riskApproved = false;
    riskReasons.unshift("Analyst bias is NEUTRAL — no directional edge to risk capital.");
  } else if (confidence < params.minConfidenceToTrade) {
    riskApproved = false;
    riskReasons.unshift(
      `Analyst confidence (${confidence}%) below minimum threshold (${params.minConfidenceToTrade}%).`,
    );
  } else if (proposedQty <= 0) {
    riskApproved = false;
    riskReasons.unshift(
      `Position size cap (${Number.isFinite(maxPosNotional) ? `$${maxPosNotional.toLocaleString()}` : "qty cap"}) leaves zero allowable quantity for ${symbol} @ $${currentPrice.toFixed(2)}.`,
    );
  }
  if (params.killSwitchOn) {
    riskApproved = false;
    riskReasons.unshift("Master Kill Switch is ACTIVE.");
  }

  const admissionTaperNote =
    admission && admission.allowed && admission.effectiveRiskMultiplier < 0.999
      ? ` [admit=${admission.effectiveRiskMultiplier.toFixed(2)}x/${admission.evaluatedStages.length}s]`
      : "";
  const stage: AgentStageTrace = {
    role: "risk-officer",
    title: "2. Risk Officer Agent (RuleState Gate)",
    status: riskApproved ? "ok" : "blocked",
    summary: riskApproved
      ? `APPROVED ${bias.toUpperCase()} ${effectiveProposedQty} ${symbol} (Notional $${effectiveNotionalUsd.toLocaleString()}, Est. Risk $${effectiveStopLossUsd.toFixed(2)}, Daily Headroom $${(gate?.dailyHeadroom ?? 0).toLocaleString()})${admissionTaperNote}.`
      : `BLOCKED: ${riskReasons.join(" | ")}`,
    thoughts: [
      `Proposed bracket: Entry ~$${currentPrice.toFixed(2)} | SL $${stopLoss} | TP $${takeProfit} (2:1 R:R)${trailingPlan ? ` | ATR BE@${trailingPlan.breakevenTriggerPrice} Trail@${trailingPlan.trailTriggerPrice}` : ""}.`,
      `Checked deterministic prop-firm-sim-core RuleState floors (cap: ${Number.isFinite(maxPosNotional) ? `$${maxPosNotional.toLocaleString()}` : "unlimited"})${admission ? ` + live admission (${admission.evaluatedStages.length} stages, ${admission.effectiveRiskMultiplier.toFixed(2)}x)` : ""}.`,
    ],
    toolCalls: riskTools,
    data: {
      riskApproved,
      proposedQty: effectiveProposedQty,
      proposedNotionalUsd: effectiveNotionalUsd,
      equity,
      riskBudgetUsd,
      maxPosNotional: Number.isFinite(maxPosNotional) ? maxPosNotional : null,
      estimatedStopLossUsd: effectiveStopLossUsd,
      stopLoss,
      takeProfit,
      volScale: Number(volScale.toFixed(4)),
      assetSlippageBps,
      ...(admission
        ? {
            admissionAllowed: admission.allowed,
            admissionRejectedStage: admission.rejectedStage,
            admissionReason: admission.reason,
            admissionStagesEvaluated: admission.evaluatedStages.length,
            admissionMultiplier: Number(admission.effectiveRiskMultiplier.toFixed(4)),
            gapShockBand: admission.gapShockBand,
            quoteStalenessBand: admission.quoteStalenessBand,
            signalFreshnessBand: admission.signalFreshnessBand,
            volumeParticipationBand: admission.volumeParticipationBand,
            orderChurnBand: admission.orderChurnBand,
            positionHoldBand: admission.positionHoldBand,
            sessionLiquidityBand: admission.sessionLiquidityBand,
            drawdownVelocityBand: admission.drawdownVelocityBand,
            lossStreakBand: admission.lossStreakBand,
          }
        : {}),
      ...(corrGuard
        ? {
            correlationCluster: corrGuard.targetCluster,
            correlationReason: corrGuard.reason,
            grossExposureUsd: Number(corrGuard.projectedGrossExposureUsd.toFixed(2)),
            maxGrossExposureUsd: Number.isFinite(corrGuard.maxGrossExposureUsd)
              ? Number(corrGuard.maxGrossExposureUsd.toFixed(2))
              : null,
            clusterExposureUsd: Number(corrGuard.projectedClusterExposureUsd.toFixed(2)),
            maxClusterExposureUsd: Number.isFinite(corrGuard.maxClusterExposureUsd)
              ? Number(corrGuard.maxClusterExposureUsd.toFixed(2))
              : null,
          }
        : {}),
      reasons: riskReasons,
    },
  };

  return {
    stage,
    riskApproved,
    riskReasons,
    proposedQty: effectiveProposedQty,
    journalTrace: coachRes.trace,
    journalData: j,
  };
}

export async function executeStage3Order(params: {
  symbol: string;
  bias: "long" | "short" | "neutral";
  currentPrice: number;
  stopLoss: number;
  takeProfit: number;
  proposedQty: number;
  riskApproved: boolean;
  riskReasons: readonly string[];
  analystSummary: string;
  providerUsed: string;
  autonomy: "full-auto" | "co-pilot" | "paused";
  forceExecuteInCoPilot?: boolean;
  invokeTool: InvokeToolFn;
  onDecisionMark?: (mark: {
    symbol: string;
    price: number;
    action: "buy" | "sell" | "close" | "skip" | "blocked";
    title: string;
    summary: string;
    source: "agent";
  }) => void;
}): Promise<{ stage: AgentStageTrace; finalAction: AgentRunRecord["finalAction"]; orderSummary?: string }> {
  const { symbol, bias, currentPrice, stopLoss, takeProfit, proposedQty, autonomy } = params;
  if (!params.riskApproved) {
    const finalAction: AgentRunRecord["finalAction"] = bias === "neutral" ? "hold" : "blocked";
    params.onDecisionMark?.({
      symbol,
      price: currentPrice,
      action: bias === "neutral" ? "skip" : "blocked",
      title: `AGENT ${finalAction.toUpperCase()} ${symbol}`,
      summary: params.riskReasons[0] ?? params.analystSummary,
      source: "agent",
    });
    return {
      finalAction,
      stage: {
        role: "execution",
        title: "3. Execution Agent (trade-relay)",
        status: "skipped",
        summary: `No order submitted (${finalAction.toUpperCase()}).`,
        thoughts: ["Respecting Risk Officer Hard Gate verdict."],
        toolCalls: [],
      },
    };
  }
  if (autonomy !== "full-auto" && !params.forceExecuteInCoPilot) {
    const orderSummary = `PROPOSED ${bias.toUpperCase()} ${proposedQty} ${symbol} @ ~$${currentPrice.toFixed(2)} (SL $${stopLoss} / TP $${takeProfit})`;
    params.onDecisionMark?.({
      symbol,
      price: currentPrice,
      action: "skip",
      title: `AGENT PROPOSAL: ${bias.toUpperCase()} ${symbol}`,
      summary: orderSummary,
      source: "agent",
    });
    return {
      finalAction: "proposed",
      orderSummary,
      stage: {
        role: "execution",
        title: "3. Execution Agent (trade-relay)",
        status: "skipped",
        summary: `${orderSummary} — Autonomy is ${autonomy.toUpperCase()} (switch to FULL-AUTO or approve to execute).`,
        thoughts: ["Order held for human approval because Autonomy Mode != full-auto."],
        toolCalls: [],
      },
    };
  }
  const action = bias === "long" ? "buy" : "sell";
  const orderRes = await params.invokeTool("execution_place_order", {
    action,
    symbol,
    quantity: proposedQty,
    orderType: "market",
    stopLoss,
    takeProfit,
    price: currentPrice,
    source: `agent:${params.providerUsed}`,
  });
  const ordOut = orderRes.data as {
    ok?: boolean;
    signalRecord?: { status?: string; error?: string; rejectReason?: string; guardrailFailed?: string };
  } | null;
  const executed = Boolean(ordOut?.ok);
  const orderSummary = executed
    ? `EXECUTED ${action.toUpperCase()} ${proposedQty} ${symbol} @ $${currentPrice.toFixed(2)} (OCO SL $${stopLoss} / TP $${takeProfit})`
    : `trade-relay rejected: ${ordOut?.signalRecord?.rejectReason ?? ordOut?.signalRecord?.error ?? ordOut?.signalRecord?.guardrailFailed ?? ordOut?.signalRecord?.status ?? "guardrail"}`;
  return {
    finalAction: executed ? "executed" : "blocked",
    orderSummary,
    stage: {
      role: "execution",
      title: "3. Execution Agent (trade-relay)",
      status: executed ? "ok" : "blocked",
      summary: orderSummary,
      thoughts: ["Routed through all 9 trade-relay safety guardrails into Persistent Simulator."],
      toolCalls: [orderRes.trace],
      data: ordOut,
    },
  };
}
