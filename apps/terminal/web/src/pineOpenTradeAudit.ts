import type { PineStrategyTrade } from "@luxalgo-ai/shared";

export type PineOpenBias = "long" | "short" | "hedged" | "flat";

export interface PineOpenTradeAuditSummary {
  totalTrades: number;
  openCount: number;
  closedCount: number;
  longOpenCount: number;
  shortOpenCount: number;
  netOpenBias: PineOpenBias;
  avgOpenDriftPct: number | null;
  latestOpenDriftPct: number | null;
  oldestOpenAgeMs: number | null;
}

function normalizeEpochMs(raw: number | undefined | null): number | null {
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) return null;
  return raw > 1e12 ? raw : raw * 1000;
}

/**
 * Pure TS audit comparing open vs closed `PineStrategyTrade` legs, computing
 * open side bias (`long/short/hedged/flat`), direction-aware unrealized drift %
 * against live mark price, and oldest open trade age.
 */
export function auditPineOpenTrades(
  trades: readonly PineStrategyTrade[] | null | undefined,
  currentPrice: number | null | undefined,
  referenceTimeMs = Date.now(),
): PineOpenTradeAuditSummary {
  if (!Array.isArray(trades) || trades.length === 0) {
    return {
      totalTrades: 0,
      openCount: 0,
      closedCount: 0,
      longOpenCount: 0,
      shortOpenCount: 0,
      netOpenBias: "flat",
      avgOpenDriftPct: null,
      latestOpenDriftPct: null,
      oldestOpenAgeMs: null,
    };
  }

  const mark =
    typeof currentPrice === "number" && Number.isFinite(currentPrice) && currentPrice > 0
      ? currentPrice
      : null;
  const refMs = normalizeEpochMs(referenceTimeMs) ?? Date.now();

  let openCount = 0;
  let closedCount = 0;
  let longOpenCount = 0;
  let shortOpenCount = 0;
  let driftSum = 0;
  let driftCount = 0;
  let latestEntryMs = -1;
  let latestOpenDriftPct: number | null = null;
  let oldestOpenAgeMs: number | null = null;

  for (const tr of trades) {
    if (!tr) continue;
    if (tr.status === "open") {
      openCount += 1;
      const isLong = tr.size >= 0;
      if (isLong) longOpenCount += 1;
      else shortOpenCount += 1;

      const entryMs = normalizeEpochMs(tr.entryTime);
      if (entryMs !== null) {
        const ageMs = Math.max(0, refMs - entryMs);
        if (oldestOpenAgeMs === null || ageMs > oldestOpenAgeMs) {
          oldestOpenAgeMs = ageMs;
        }
      }

      if (mark !== null && Number.isFinite(tr.entryPrice) && tr.entryPrice > 0) {
        const driftPct = isLong
          ? ((mark - tr.entryPrice) / tr.entryPrice) * 100
          : ((tr.entryPrice - mark) / tr.entryPrice) * 100;
        driftSum += driftPct;
        driftCount += 1;
        const cmpMs = entryMs ?? 0;
        if (cmpMs >= latestEntryMs) {
          latestEntryMs = cmpMs;
          latestOpenDriftPct = driftPct;
        }
      }
    } else {
      closedCount += 1;
    }
  }

  const netOpenBias: PineOpenBias =
    openCount === 0
      ? "flat"
      : longOpenCount > 0 && shortOpenCount > 0
        ? "hedged"
        : longOpenCount > 0
          ? "long"
          : "short";

  return {
    totalTrades: openCount + closedCount,
    openCount,
    closedCount,
    longOpenCount,
    shortOpenCount,
    netOpenBias,
    avgOpenDriftPct: driftCount > 0 ? driftSum / driftCount : null,
    latestOpenDriftPct,
    oldestOpenAgeMs,
  };
}
