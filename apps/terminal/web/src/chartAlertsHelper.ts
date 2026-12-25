import { symbolsMatchChart } from "./positionLines.js";

export interface ChartAlertLike {
  id: string;
  symbol: string;
  condition: "above" | "below" | string;
  targetPrice: number;
  active: boolean;
  triggered: boolean;
}

export interface ChartAlertsSummary<T extends ChartAlertLike = ChartAlertLike> {
  total: number;
  active: number;
  triggered: number;
  paused: number;
  nearestDistancePct: number | null;
  nearestCondition: "above" | "below" | null;
  nearestTargetPrice: number | null;
  triggeredAlerts: T[];
}

export function computeDistanceToPricePct(targetPrice: number, livePrice: number): number | null {
  if (!Number.isFinite(targetPrice) || targetPrice <= 0) return null;
  if (!Number.isFinite(livePrice) || livePrice <= 0) return null;
  const pct = ((targetPrice - livePrice) / livePrice) * 100;
  return Number.isFinite(pct) ? pct : null;
}

export function formatDistancePct(pct: number | null): string {
  if (pct === null || !Number.isFinite(pct)) return "—";
  const sign = pct >= 0 ? "+" : "";
  return `${sign}${pct.toFixed(Math.abs(pct) < 10 ? 2 : 1)}%`;
}

export function summarizeChartAlerts<T extends ChartAlertLike>(
  alerts: readonly T[],
  activeSymbol: string,
  livePrice: number,
): ChartAlertsSummary<T> {
  const matched = alerts.filter((al) => symbolsMatchChart(al.symbol, activeSymbol));
  let active = 0;
  let triggered = 0;
  let paused = 0;
  let nearestDistancePct: number | null = null;
  let nearestCondition: "above" | "below" | null = null;
  let nearestTargetPrice: number | null = null;
  const triggeredAlerts: T[] = [];

  for (const al of matched) {
    if (al.triggered) {
      triggered += 1;
      triggeredAlerts.push(al);
    } else if (al.active) {
      active += 1;
      const dist = computeDistanceToPricePct(al.targetPrice, livePrice);
      if (dist !== null && (nearestDistancePct === null || Math.abs(dist) < Math.abs(nearestDistancePct))) {
        nearestDistancePct = dist;
        nearestCondition = al.condition.toLowerCase() === "below" ? "below" : "above";
        nearestTargetPrice = al.targetPrice;
      }
    } else {
      paused += 1;
    }
  }

  return {
    total: matched.length,
    active,
    triggered,
    paused,
    nearestDistancePct,
    nearestCondition,
    nearestTargetPrice,
    triggeredAlerts,
  };
}
