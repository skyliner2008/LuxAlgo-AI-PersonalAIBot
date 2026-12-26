import type { PineRunResult, Timeframe } from "@luxalgo-ai/shared";

export type PineFreshnessTier = "fresh" | "aging" | "stale" | "none";

export interface PineSignalFreshnessResult {
  tier: PineFreshnessTier;
  action: "buy" | "sell" | null;
  price: number | null;
  signalTimeMs: number | null;
  source: "signal" | "trade" | "none";
  elapsedMs: number | null;
  barsAgo: number | null;
}

const FRESH_MAX_BARS = 3;
const AGING_MAX_BARS = 12;

function timeframeMs(tf: Timeframe): number {
  switch (tf) {
    case "1m":
      return 60_000;
    case "5m":
      return 300_000;
    case "15m":
      return 900_000;
    case "1h":
      return 3_600_000;
    case "4h":
      return 14_400_000;
    case "1d":
      return 86_400_000;
  }
}

function normalizeEpochMs(raw: number | undefined | null): number | null {
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) return null;
  return raw > 1e12 ? raw : raw * 1000;
}

/**
 * Pure TS helper measuring elapsed bars and time since the latest PineTS buy/sell
 * signal (falling back to the newest trade entry when `latestSignal` is null).
 * Accepts optional `referenceTimeMs` (e.g. latest chart bar timestamp) so closed
 * weekend markets report bar-accurate freshness instead of wall-clock drift.
 */
export function evaluatePineSignalFreshness(
  result: Pick<PineRunResult, "latestSignal" | "trades" | "timeframe"> | null | undefined,
  referenceTimeMs = Date.now(),
): PineSignalFreshnessResult {
  if (!result) {
    return {
      tier: "none",
      action: null,
      price: null,
      signalTimeMs: null,
      source: "none",
      elapsedMs: null,
      barsAgo: null,
    };
  }

  let action: "buy" | "sell" | null = null;
  let price: number | null = null;
  let signalTimeMs: number | null = null;
  let source: "signal" | "trade" | "none" = "none";

  const sigMs = normalizeEpochMs(result.latestSignal?.time);
  if (result.latestSignal && sigMs !== null) {
    action = result.latestSignal.action === "sell" ? "sell" : "buy";
    price = Number.isFinite(result.latestSignal.price) ? result.latestSignal.price : null;
    signalTimeMs = sigMs;
    source = "signal";
  } else if (Array.isArray(result.trades) && result.trades.length > 0) {
    for (const tr of result.trades) {
      const entryMs = normalizeEpochMs(tr.entryTime);
      if (entryMs === null) continue;
      if (signalTimeMs === null || entryMs > signalTimeMs) {
        signalTimeMs = entryMs;
        action = tr.size < 0 ? "sell" : "buy";
        price = Number.isFinite(tr.entryPrice) ? tr.entryPrice : null;
        source = "trade";
      }
    }
  }

  if (signalTimeMs === null) {
    return {
      tier: "none",
      action: null,
      price: null,
      signalTimeMs: null,
      source: "none",
      elapsedMs: null,
      barsAgo: null,
    };
  }

  const refMs = normalizeEpochMs(referenceTimeMs) ?? Date.now();
  const elapsedMs = Math.max(0, refMs - signalTimeMs);
  const barsAgo = Math.floor(elapsedMs / timeframeMs(result.timeframe));

  const tier: PineFreshnessTier =
    barsAgo <= FRESH_MAX_BARS
      ? "fresh"
      : barsAgo <= AGING_MAX_BARS
        ? "aging"
        : "stale";

  return {
    tier,
    action,
    price,
    signalTimeMs,
    source,
    elapsedMs,
    barsAgo,
  };
}

export function formatSignalAge(elapsedMs: number | null): string {
  if (elapsedMs === null || !Number.isFinite(elapsedMs) || elapsedMs < 0) return "—";
  if (elapsedMs < 60_000) return "<1m";
  if (elapsedMs < 3_600_000) return `${Math.floor(elapsedMs / 60_000)}m`;
  if (elapsedMs < 86_400_000) return `${(elapsedMs / 3_600_000).toFixed(1)}h`;
  return `${(elapsedMs / 86_400_000).toFixed(1)}d`;
}
