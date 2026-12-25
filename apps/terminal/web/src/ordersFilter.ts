import type { OrderView } from "./types";

export type WorkingOrderKind = "tp" | "sl" | "limit" | "stop" | "other";

export interface OrderKindCounts {
  total: number;
  tp: number;
  sl: number;
  limit: number;
  stop: number;
  other: number;
}

export interface SymbolOrderGroup<T extends OrderView = OrderView> {
  symbol: string;
  orders: T[];
  totalNotional: number;
}

export function classifyWorkingOrderKind(
  ord: Pick<OrderView, "clientOrderId" | "type">,
): WorkingOrderKind {
  const cid = (ord.clientOrderId ?? "").toLowerCase();
  if (cid.endsWith(":tp")) return "tp";
  if (cid.endsWith(":sl")) return "sl";
  if (ord.type === "limit" || ord.type === "stop_limit") return "limit";
  if (ord.type === "stop" || ord.type === "trailing_stop") return "stop";
  return "other";
}

export function countOrdersByKind(orders: readonly OrderView[]): OrderKindCounts {
  const counts: OrderKindCounts = { total: orders.length, tp: 0, sl: 0, limit: 0, stop: 0, other: 0 };
  for (const ord of orders) {
    counts[classifyWorkingOrderKind(ord)] += 1;
  }
  return counts;
}

export function estimateOrderNotional(ord: OrderView): number {
  if (typeof ord.notional === "number" && Number.isFinite(ord.notional) && ord.notional > 0) {
    return ord.notional;
  }
  const qty = typeof ord.quantity === "number" && Number.isFinite(ord.quantity) ? Math.abs(ord.quantity) : 0;
  const px =
    typeof ord.limitPrice === "number" && Number.isFinite(ord.limitPrice) && ord.limitPrice > 0
      ? ord.limitPrice
      : typeof ord.stopPrice === "number" && Number.isFinite(ord.stopPrice) && ord.stopPrice > 0
        ? ord.stopPrice
        : typeof ord.filledAvgPrice === "number" && Number.isFinite(ord.filledAvgPrice) && ord.filledAvgPrice > 0
          ? ord.filledAvgPrice
          : 0;
  const est = qty * px;
  return Number.isFinite(est) && est > 0 ? est : 0;
}

export function summarizeOrderNotional(orders: readonly OrderView[]): number {
  let sum = 0;
  for (const ord of orders) {
    sum += estimateOrderNotional(ord);
  }
  return sum;
}

export function groupOrdersBySymbol<T extends OrderView>(orders: readonly T[]): SymbolOrderGroup<T>[] {
  const map = new Map<string, T[]>();
  for (const ord of orders) {
    const sym = ord.symbol.trim().toUpperCase() || "UNKNOWN";
    const list = map.get(sym);
    if (list) list.push(ord);
    else map.set(sym, [ord]);
  }
  return Array.from(map.entries())
    .map(([symbol, list]) => ({
      symbol,
      orders: list,
      totalNotional: summarizeOrderNotional(list),
    }))
    .sort((a, b) => (b.orders.length !== a.orders.length ? b.orders.length - a.orders.length : a.symbol.localeCompare(b.symbol)));
}

export function filterWorkingOrders<T extends OrderView>(
  orders: readonly T[],
  symbolFilter: string | null,
): T[] {
  if (!symbolFilter) return orders.slice();
  const target = symbolFilter.trim().toUpperCase();
  return orders.filter((ord) => ord.symbol.trim().toUpperCase() === target);
}
