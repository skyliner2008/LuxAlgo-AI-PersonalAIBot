import type { OrderView, PositionView } from "./types";

export type ChartOrderRole = "tp" | "sl" | "limit" | "stop";

export interface ChartPositionLineSpec {
  id: string;
  price: number;
  color: string;
  lineStyle: "solid" | "dashed";
  width: number;
  title: string;
  kind: "entry" | ChartOrderRole;
}

export interface PositionHudSummary {
  isLong: boolean;
  absQty: number;
  weightedEntry: number;
  totalUnrealizedPnl: number;
  totalPnlPct: number;
  formattedEntry: string;
  formattedPnl: string;
  count: number;
}

const NON_WORKING_STATUSES = new Set([
  "filled",
  "canceled",
  "cancelled",
  "rejected",
  "expired",
  "replaced",
  "done",
]);

export function normalizeBareSymbol(raw: string): string {
  const upper = raw.trim().toUpperCase();
  const colonIdx = upper.lastIndexOf(":");
  return colonIdx >= 0 ? upper.slice(colonIdx + 1) : upper;
}

export function symbolsMatchChart(a: string, b: string): boolean {
  const ua = a.trim().toUpperCase();
  const ub = b.trim().toUpperCase();
  if (!ua || !ub) return false;
  return ua === ub || normalizeBareSymbol(ua) === normalizeBareSymbol(ub);
}

export function formatLevelPrice(price: number): string {
  if (!Number.isFinite(price)) return "0.00";
  const dec = Math.abs(price) < 10 ? 5 : 2;
  return price.toFixed(dec);
}

export function formatSignedUsd(value: number): string {
  if (!Number.isFinite(value)) return "$0.00";
  const sign = value >= 0 ? "+" : "-";
  return `${sign}$${Math.abs(value).toFixed(2)}`;
}

export function filterActiveChartPositions(
  positions: readonly PositionView[],
  chartSymbol: string,
): PositionView[] {
  return positions.filter(
    (pos) =>
      symbolsMatchChart(pos.symbol, chartSymbol) &&
      Number.isFinite(pos.quantity) &&
      Math.abs(pos.quantity) > 1e-6 &&
      Number.isFinite(pos.averageEntryPrice) &&
      pos.averageEntryPrice > 0,
  );
}

export function classifyWorkingOrderRole(ord: OrderView): ChartOrderRole | null {
  const status = (ord.status ?? "").trim().toLowerCase();
  if (status && NON_WORKING_STATUSES.has(status)) return null;
  const cid = (ord.clientOrderId ?? "").toLowerCase();
  if (cid.endsWith(":tp") || cid.includes(":tp:")) return "tp";
  if (cid.endsWith(":sl") || cid.includes(":sl:")) return "sl";
  if (ord.type === "limit" || ord.type === "stop_limit") return "limit";
  if (ord.type === "stop" || ord.type === "trailing_stop") return "stop";
  return null;
}

export function buildChartPositionLines(
  positions: readonly PositionView[],
  openOrders: readonly OrderView[],
  chartSymbol: string,
): ChartPositionLineSpec[] {
  const lines: ChartPositionLineSpec[] = [];

  for (const pos of filterActiveChartPositions(positions, chartSymbol)) {
    const isLong = pos.quantity > 0;
    const absQty = Math.abs(pos.quantity);
    const pnlText = formatSignedUsd(pos.unrealizedPnl);
    lines.push({
      id: `pos-${pos.symbol}-${isLong ? "L" : "S"}`,
      price: pos.averageEntryPrice,
      color: isLong ? "#06b6d4" : "#f97316",
      lineStyle: "solid",
      width: 2,
      kind: "entry",
      title: `ENTRY ${isLong ? "LONG" : "SHORT"} ${absQty} @ ${formatLevelPrice(pos.averageEntryPrice)} (${pnlText})`,
    });
  }

  for (const ord of openOrders) {
    if (!symbolsMatchChart(ord.symbol, chartSymbol)) continue;
    const role = classifyWorkingOrderRole(ord);
    if (!role) continue;
    const level = role === "tp" || role === "limit" ? (ord.limitPrice ?? ord.stopPrice) : (ord.stopPrice ?? ord.limitPrice);
    if (typeof level !== "number" || !Number.isFinite(level) || level <= 0) continue;

    const color =
      role === "tp"
        ? "#10b981"
        : role === "sl"
          ? "#f43f5e"
          : role === "limit"
            ? "#38bdf8"
            : "#f59e0b";
    const label = role.toUpperCase();
    lines.push({
      id: `ord-${ord.id}`,
      price: level,
      color,
      lineStyle: "dashed",
      width: 1.5,
      kind: role,
      title: `${label} ${ord.side.toUpperCase()} @ ${formatLevelPrice(level)}`,
    });
  }

  return lines;
}

export function formatPositionHudSummary(
  positions: readonly PositionView[],
  chartSymbol: string,
): PositionHudSummary | null {
  const matched = filterActiveChartPositions(positions, chartSymbol);
  if (matched.length === 0) return null;

  let signedQty = 0;
  let totalAbsCost = 0;
  let totalAbsQty = 0;
  let totalPnl = 0;
  for (const p of matched) {
    const absQ = Math.abs(p.quantity);
    signedQty += p.quantity;
    totalAbsQty += absQ;
    totalAbsCost += absQ * p.averageEntryPrice;
    totalPnl += Number.isFinite(p.unrealizedPnl) ? p.unrealizedPnl : 0;
  }
  const weightedEntry = totalAbsQty > 0 ? totalAbsCost / totalAbsQty : 0;
  const totalPnlPct = totalAbsCost > 0 ? (totalPnl / totalAbsCost) * 100 : 0;
  return {
    isLong: signedQty >= 0,
    absQty: Math.abs(signedQty) > 1e-6 ? Math.abs(signedQty) : totalAbsQty,
    weightedEntry,
    totalUnrealizedPnl: totalPnl,
    totalPnlPct,
    formattedEntry: formatLevelPrice(weightedEntry),
    formattedPnl: formatSignedUsd(totalPnl),
    count: matched.length,
  };
}
