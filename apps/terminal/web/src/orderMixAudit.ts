import { classifyWorkingOrderKind, estimateOrderNotional } from "./ordersFilter.js";
import type { OrderView } from "./types.js";

const DUST_QTY_EPS = 1e-8;
const PCT_EPS = 1e-9;

export const OVERWEIGHT_CONCENTRATION_PCT = 40;

export type ExtendedOrderKind = "market" | "limit" | "stop" | "tp" | "sl";

export interface OrderMixCounts {
  total: number;
  market: number;
  limit: number;
  stop: number;
  tp: number;
  sl: number;
}

export interface ConcentrationPositionLike {
  symbol: string;
  quantity: number;
  averageEntryPrice: number;
  currentPrice: number;
}

export interface SymbolConcentrationRow {
  symbol: string;
  positionNotionalUsd: number;
  workingOrderNotionalUsd: number;
  grossNotionalUsd: number;
  sharePct: number;
  overweight: boolean;
}

export interface OrderMixAndConcentrationAudit {
  kindMix: OrderMixCounts;
  symbolShares: SymbolConcentrationRow[];
  totalGrossNotionalUsd: number;
  topSymbol: string | null;
  topSharePct: number;
  overweightCount: number;
  overweightSymbols: string[];
  overweightThresholdPct: number;
  hasOverweightWarning: boolean;
}

const CLOSED_STATUSES = new Set(["filled", "canceled", "cancelled", "rejected", "expired"]);

function classifyExtendedKind(ord: Pick<OrderView, "clientOrderId" | "type">): ExtendedOrderKind {
  const base = classifyWorkingOrderKind(ord);
  if (base === "tp" || base === "sl" || base === "limit" || base === "stop") return base;
  return "market";
}

/**
 * Pure TS audit summarizing live working orders by kind (`market / limit / stop / tp / sl`)
 * and single-symbol notional concentration `%` across positions and working orders,
 * flagging symbols at or above [overweightThresholdPct] (default 40%).
 */
export function computeOrderMixAudit(
  positions: readonly ConcentrationPositionLike[],
  openOrders: readonly OrderView[],
  overweightThresholdPct = OVERWEIGHT_CONCENTRATION_PCT,
): OrderMixAndConcentrationAudit {
  const threshold =
    Number.isFinite(overweightThresholdPct) && overweightThresholdPct > 0 && overweightThresholdPct <= 100
      ? overweightThresholdPct
      : OVERWEIGHT_CONCENTRATION_PCT;

  const working = openOrders.filter((ord) => {
    const st = (ord.status ?? "new").trim().toLowerCase();
    return !CLOSED_STATUSES.has(st);
  });

  const kindMix: OrderMixCounts = {
    total: working.length,
    market: 0,
    limit: 0,
    stop: 0,
    tp: 0,
    sl: 0,
  };

  const posMap = new Map<string, number>();
  const ordMap = new Map<string, number>();

  for (const pos of positions) {
    if (!pos || typeof pos.quantity !== "number" || !Number.isFinite(pos.quantity)) continue;
    const absQty = Math.abs(pos.quantity);
    if (absQty <= DUST_QTY_EPS) continue;
    const entry = Number.isFinite(pos.averageEntryPrice) && pos.averageEntryPrice > 0 ? pos.averageEntryPrice : 0;
    const mark = Number.isFinite(pos.currentPrice) && pos.currentPrice > 0 ? pos.currentPrice : entry;
    const notional = absQty * mark;
    if (!Number.isFinite(notional) || notional <= 0) continue;
    const sym = (pos.symbol ?? "").trim().toUpperCase() || "UNKNOWN";
    posMap.set(sym, (posMap.get(sym) ?? 0) + notional);
  }

  for (const ord of working) {
    const kind = classifyExtendedKind(ord);
    kindMix[kind] += 1;
    const notional = estimateOrderNotional(ord);
    if (notional > 0) {
      const sym = (ord.symbol ?? "").trim().toUpperCase() || "UNKNOWN";
      ordMap.set(sym, (ordMap.get(sym) ?? 0) + notional);
    }
  }

  const allSymbols = new Set<string>([...posMap.keys(), ...ordMap.keys()]);
  let totalGross = 0;
  const rawRows: Array<{
    symbol: string;
    positionNotionalUsd: number;
    workingOrderNotionalUsd: number;
    grossNotionalUsd: number;
  }> = [];

  for (const sym of allSymbols) {
    const positionNotionalUsd = posMap.get(sym) ?? 0;
    const workingOrderNotionalUsd = ordMap.get(sym) ?? 0;
    // Avoid double-counting protective bracket legs on symbols that already hold an open position.
    const grossNotionalUsd = positionNotionalUsd > 0 ? positionNotionalUsd : workingOrderNotionalUsd;
    if (grossNotionalUsd <= 0) continue;
    totalGross += grossNotionalUsd;
    rawRows.push({
      symbol: sym,
      positionNotionalUsd,
      workingOrderNotionalUsd,
      grossNotionalUsd,
    });
  }

  const symbolShares: SymbolConcentrationRow[] = rawRows
    .map((r) => {
      const sharePct = totalGross > 0 ? (r.grossNotionalUsd / totalGross) * 100 : 0;
      const overweight = totalGross > 0 && sharePct >= threshold - PCT_EPS;
      return {
        symbol: r.symbol,
        positionNotionalUsd: r.positionNotionalUsd,
        workingOrderNotionalUsd: r.workingOrderNotionalUsd,
        grossNotionalUsd: r.grossNotionalUsd,
        sharePct,
        overweight,
      };
    })
    .sort((a, b) =>
      b.grossNotionalUsd !== a.grossNotionalUsd
        ? b.grossNotionalUsd - a.grossNotionalUsd
        : a.symbol.localeCompare(b.symbol),
    );

  const top = symbolShares[0] ?? null;
  const overweightSymbols = symbolShares.filter((r) => r.overweight).map((r) => r.symbol);

  return {
    kindMix,
    symbolShares,
    totalGrossNotionalUsd: totalGross,
    topSymbol: top?.symbol ?? null,
    topSharePct: top?.sharePct ?? 0,
    overweightCount: overweightSymbols.length,
    overweightSymbols,
    overweightThresholdPct: threshold,
    hasOverweightWarning: overweightSymbols.length > 0,
  };
}
