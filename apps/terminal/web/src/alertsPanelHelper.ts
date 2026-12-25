import type { PriceAlert } from "@luxalgo-ai/shared";
import { escapeCsvCell } from "./intelExport.js";

export type AlertStatusFilter = "all" | "active" | "triggered" | "paused";

export function formatAlertPrice(price: number): string {
  if (!Number.isFinite(price)) return "0.00";
  const dec = Math.abs(price) > 0 && Math.abs(price) < 10 ? 5 : 2;
  return price.toLocaleString(undefined, { minimumFractionDigits: dec, maximumFractionDigits: dec });
}

export function formatAlertInputPrice(price: number): string {
  if (!Number.isFinite(price) || price <= 0) return "";
  return price < 10 ? price.toFixed(5) : price.toFixed(2);
}

export function getAlertStatus(alert: PriceAlert): Exclude<AlertStatusFilter, "all"> {
  if (alert.triggered) return "triggered";
  if (alert.active) return "active";
  return "paused";
}

export function countAlertsByStatus(
  alerts: readonly PriceAlert[],
): Record<AlertStatusFilter, number> {
  const counts: Record<AlertStatusFilter, number> = {
    all: alerts.length,
    active: 0,
    triggered: 0,
    paused: 0,
  };
  for (const a of alerts) {
    counts[getAlertStatus(a)] += 1;
  }
  return counts;
}

export function filterAndSortAlerts(
  alerts: readonly PriceAlert[],
  scope: "symbol" | "all",
  activeSymbol: string,
  status: AlertStatusFilter,
): PriceAlert[] {
  const upper = activeSymbol.trim().toUpperCase();
  const scoped =
    scope === "symbol"
      ? alerts.filter((a) => a.symbol.trim().toUpperCase() === upper)
      : alerts;
  const filtered =
    status === "all"
      ? scoped
      : scoped.filter((a) => getAlertStatus(a) === status);
  const rank = (a: PriceAlert) => {
    const s = getAlertStatus(a);
    return s === "active" ? 0 : s === "triggered" ? 1 : 2;
  };
  return [...filtered].sort((a, b) => {
    const ra = rank(a);
    const rb = rank(b);
    if (ra !== rb) return ra - rb;
    return b.createdAt.localeCompare(a.createdAt);
  });
}

export function validateAlertTarget(
  raw: string,
): { ok: true; targetPrice: number } | { ok: false; reason: "invalid" } {
  const clean = raw.trim().replace(/,/g, "");
  if (!clean) return { ok: false, reason: "invalid" };
  const num = Number(clean);
  if (!Number.isFinite(num) || num <= 0) return { ok: false, reason: "invalid" };
  return { ok: true, targetPrice: num };
}

export function formatAlertsCsv(alerts: readonly PriceAlert[]): string {
  const rows: string[] = [
    ["id", "symbol", "condition", "target_price", "status", "note", "triggered_price", "triggered_at", "created_at"]
      .map(escapeCsvCell)
      .join(","),
  ];
  for (const a of alerts) {
    const targetFmt = Number.isFinite(a.targetPrice)
      ? a.targetPrice < 10
        ? a.targetPrice.toFixed(5)
        : a.targetPrice.toFixed(2)
      : "";
    const trigFmt =
      a.triggeredPrice !== null && Number.isFinite(a.triggeredPrice)
        ? a.triggeredPrice < 10
          ? a.triggeredPrice.toFixed(5)
          : a.triggeredPrice.toFixed(2)
        : "";
    rows.push(
      [
        a.id,
        a.symbol,
        a.condition,
        targetFmt,
        getAlertStatus(a),
        a.note ?? "",
        trigFmt,
        a.triggeredAt ?? "",
        a.createdAt,
      ]
        .map(escapeCsvCell)
        .join(","),
    );
  }
  return rows.join("\n");
}
