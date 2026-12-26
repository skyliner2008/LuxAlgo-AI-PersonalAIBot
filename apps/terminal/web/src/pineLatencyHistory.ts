import { computePercentile } from "./agentMetrics.js";

export const PINE_LATENCY_STORAGE_KEY = "luxalgo_pine_latency_history_v1";
export const MAX_PINE_LATENCY_SAMPLES = 8;
export const PINE_SLOW_RUN_MS = 10_000;

export interface PineLatencySample {
  id: string;
  strategyId: string;
  symbol: string;
  timeframe: string;
  durationMs: number;
  bars: number;
  at: string;
}

export interface PineLatencySummary {
  count: number;
  latestMs: number | null;
  avgMs: number | null;
  p95Ms: number | null;
  maxMs: number | null;
  minMs: number | null;
  slowCount: number;
  slowThresholdMs: number;
  hasSlowRun: boolean;
}

type StorageLike = Pick<Storage, "getItem" | "setItem">;

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export function appendPineLatencySample(
  prev: readonly PineLatencySample[],
  input: Omit<PineLatencySample, "id" | "at"> & { id?: string; at?: string },
  maxSamples = MAX_PINE_LATENCY_SAMPLES,
): PineLatencySample[] {
  if (!Number.isFinite(input.durationMs) || input.durationMs < 0) {
    return [...prev];
  }
  const cap = Number.isFinite(maxSamples) && maxSamples >= 1 ? Math.floor(maxSamples) : MAX_PINE_LATENCY_SAMPLES;
  const entry: PineLatencySample = {
    id: input.id ?? `pl-${Date.now()}-${Math.round(input.durationMs)}`,
    strategyId: String(input.strategyId || "custom").slice(0, 64),
    symbol: String(input.symbol || "").slice(0, 32),
    timeframe: String(input.timeframe || "").slice(0, 12),
    durationMs: Math.round(input.durationMs * 10) / 10,
    bars: Number.isFinite(input.bars) && input.bars >= 0 ? Math.floor(input.bars) : 0,
    at: input.at ?? new Date().toISOString(),
  };
  const next = [...prev, entry];
  return next.length > cap ? next.slice(next.length - cap) : next;
}

export function summarizePineLatency(
  samples: readonly PineLatencySample[],
  slowThresholdMs = PINE_SLOW_RUN_MS,
): PineLatencySummary {
  const threshold =
    Number.isFinite(slowThresholdMs) && slowThresholdMs > 0 ? slowThresholdMs : PINE_SLOW_RUN_MS;
  const durations = samples
    .map((s) => s.durationMs)
    .filter((d): d is number => typeof d === "number" && Number.isFinite(d) && d >= 0);

  if (durations.length === 0) {
    return {
      count: 0,
      latestMs: null,
      avgMs: null,
      p95Ms: null,
      maxMs: null,
      minMs: null,
      slowCount: 0,
      slowThresholdMs: threshold,
      hasSlowRun: false,
    };
  }

  const sorted = [...durations].sort((a, b) => a - b);
  const sum = durations.reduce((acc, v) => acc + v, 0);
  const slowCount = durations.filter((d) => d >= threshold).length;
  const latestMs = durations[durations.length - 1] ?? null;
  const minMs = sorted[0] ?? null;
  const maxMs = sorted[sorted.length - 1] ?? null;
  const p95Ms = computePercentile(sorted, 95);

  return {
    count: durations.length,
    latestMs,
    avgMs: sum / durations.length,
    p95Ms,
    maxMs,
    minMs,
    slowCount,
    slowThresholdMs: threshold,
    hasSlowRun: slowCount > 0,
  };
}

export function parseStoredPineLatency(
  raw: string | null | undefined,
  maxSamples = MAX_PINE_LATENCY_SAMPLES,
): PineLatencySample[] {
  if (!raw || typeof raw !== "string") return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const cap = Number.isFinite(maxSamples) && maxSamples >= 1 ? Math.floor(maxSamples) : MAX_PINE_LATENCY_SAMPLES;
    const valid: PineLatencySample[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const rec = item as Partial<PineLatencySample>;
      if (typeof rec.durationMs !== "number" || !Number.isFinite(rec.durationMs) || rec.durationMs < 0) {
        continue;
      }
      valid.push({
        id: typeof rec.id === "string" && rec.id.length > 0 ? rec.id : `pl-restored-${valid.length}`,
        strategyId: typeof rec.strategyId === "string" ? rec.strategyId.slice(0, 64) : "custom",
        symbol: typeof rec.symbol === "string" ? rec.symbol.slice(0, 32) : "",
        timeframe: typeof rec.timeframe === "string" ? rec.timeframe.slice(0, 12) : "",
        durationMs: Math.round(rec.durationMs * 10) / 10,
        bars: typeof rec.bars === "number" && Number.isFinite(rec.bars) && rec.bars >= 0 ? Math.floor(rec.bars) : 0,
        at: typeof rec.at === "string" ? rec.at : "",
      });
    }
    return valid.length > cap ? valid.slice(valid.length - cap) : valid;
  } catch {
    return [];
  }
}

export function loadPineLatencyHistory(storage: StorageLike | null = getDefaultStorage()): PineLatencySample[] {
  if (!storage) return [];
  try {
    return parseStoredPineLatency(storage.getItem(PINE_LATENCY_STORAGE_KEY));
  } catch {
    return [];
  }
}

export function savePineLatencyHistory(
  samples: readonly PineLatencySample[],
  storage: StorageLike | null = getDefaultStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(PINE_LATENCY_STORAGE_KEY, JSON.stringify(samples.slice(-MAX_PINE_LATENCY_SAMPLES)));
  } catch {
    // Ignore storage quota errors cleanly.
  }
}

export function formatLatencyMs(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return "—";
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.round(ms)}ms`;
}
