import { classifyWorkingOrderKind } from "./ordersFilter.js";

const DUST_QTY_EPS = 1e-8;
const RISK_EPS = 1e-9;

export interface PositionRiskLike {
  symbol: string;
  quantity: number;
  averageEntryPrice: number;
  currentPrice: number;
  unrealizedPnl: number;
}

export interface OrderLegLike {
  symbol: string;
  side: string;
  type: "market" | "limit" | "stop" | "stop_limit" | "trailing_stop";
  status?: string;
  clientOrderId?: string;
  limitPrice?: number;
  stopPrice?: number;
}

export interface PortfolioPositionRiskAudit {
  positionCount: number;
  totalNotionalUsd: number;
  totalUnrealizedPnlUsd: number;
  totalRiskToSlUsd: number;
  unprotectedCount: number;
  unprotectedSymbols: string[];
  weightedRewardRiskRatio: number | null;
}

const CLOSED_ORDER_STATUSES = new Set(["filled", "canceled", "cancelled", "rejected", "expired"]);

function normalizeBare(raw: string): string {
  const upper = (raw ?? "").trim().toUpperCase();
  const idx = upper.lastIndexOf(":");
  return idx >= 0 && idx < upper.length - 1 ? upper.slice(idx + 1) : upper;
}

function legPrice(ord: OrderLegLike, preferLimit: boolean): number | null {
  const primary = preferLimit ? ord.limitPrice : ord.stopPrice;
  const fallback = preferLimit ? ord.stopPrice : ord.limitPrice;
  const val =
    typeof primary === "number" && Number.isFinite(primary) && primary > 0
      ? primary
      : typeof fallback === "number" && Number.isFinite(fallback) && fallback > 0
        ? fallback
        : null;
  return val;
}

/**
 * Pure TS parity port of Mobile `PositionRiskSummaryHelper.kt`, linking Web paper positions
 * with opposite-side working bracket legs (`openOrders`) to compute open notional,
 * unrealized P&L, portfolio Risk-to-SL (profit-locked stops = $0 risk), weighted R:R,
 * and positions lacking a protective stop-loss.
 */
export function computePositionRiskAudit(
  positions: readonly PositionRiskLike[],
  openOrders: readonly OrderLegLike[],
): PortfolioPositionRiskAudit {
  const working = openOrders.filter((ord) => {
    const st = (ord?.status ?? "new").trim().toLowerCase();
    return !CLOSED_ORDER_STATUSES.has(st);
  });

  let positionCount = 0;
  let totalNotionalUsd = 0;
  let totalUnrealizedPnlUsd = 0;
  let totalRiskToSlUsd = 0;
  let totalRewardUsd = 0;
  const unprotectedSymbols: string[] = [];

  for (const pos of positions) {
    if (!pos || typeof pos.quantity !== "number" || !Number.isFinite(pos.quantity)) continue;
    const absQty = Math.abs(pos.quantity);
    if (absQty <= DUST_QTY_EPS) continue;
    positionCount += 1;

    const isShort = pos.quantity < 0;
    const closingSide = isShort ? "buy" : "sell";
    const entry = Number.isFinite(pos.averageEntryPrice) && pos.averageEntryPrice > 0 ? pos.averageEntryPrice : 0;
    const mark = Number.isFinite(pos.currentPrice) && pos.currentPrice > 0 ? pos.currentPrice : entry;
    totalNotionalUsd += absQty * mark;
    if (typeof pos.unrealizedPnl === "number" && Number.isFinite(pos.unrealizedPnl)) {
      totalUnrealizedPnlUsd += pos.unrealizedPnl;
    }

    const symBare = normalizeBare(pos.symbol);
    const matchedLegs = working.filter(
      (ord) => normalizeBare(ord.symbol) === symBare && ord.side.trim().toLowerCase() === closingSide,
    );

    const slLeg =
      matchedLegs.find((ord) => classifyWorkingOrderKind(ord) === "sl") ??
      matchedLegs.find((ord) => ord.type === "stop" || ord.type === "stop_limit" || ord.type === "trailing_stop");
    const tpLeg =
      matchedLegs.find((ord) => classifyWorkingOrderKind(ord) === "tp") ??
      matchedLegs.find((ord) => ord.type === "limit");

    const sl = slLeg ? legPrice(slLeg, false) : null;
    const tp = tpLeg ? legPrice(tpLeg, true) : null;

    if (sl === null || entry <= 0) {
      unprotectedSymbols.push(pos.symbol);
    } else {
      const riskPerUnit = isShort ? Math.max(0, sl - entry) : Math.max(0, entry - sl);
      totalRiskToSlUsd += riskPerUnit * absQty;
    }

    if (tp !== null && entry > 0) {
      const rewPerUnit = isShort ? Math.max(0, entry - tp) : Math.max(0, tp - entry);
      totalRewardUsd += rewPerUnit * absQty;
    }
  }

  const weightedRewardRiskRatio =
    totalRiskToSlUsd > RISK_EPS && totalRewardUsd > 0 ? totalRewardUsd / totalRiskToSlUsd : null;

  return {
    positionCount,
    totalNotionalUsd,
    totalUnrealizedPnlUsd,
    totalRiskToSlUsd,
    unprotectedCount: unprotectedSymbols.length,
    unprotectedSymbols,
    weightedRewardRiskRatio,
  };
}
