import { createHash } from "node:crypto";
import type { MarketBar, PineRunResult } from "@luxalgo-ai/shared";
import { compactLargePineSource } from "./pine-sandbox.js";

export interface PineCacheStats {
  resultCacheSize: number;
  maxResultCacheEntries: number;
  compactedSourceCacheSize: number;
  maxCompactedSourceCacheEntries: number;
  inFlightRuns: number;
  cacheHits: number;
  cacheMisses: number;
  cacheEvictions: number;
  slotSupersedes: number;
}

const MAX_COMPACT_CACHE_ENTRIES = 16;
const RESULT_CACHE_TTL_MS = 20_000;
const MAX_RESULT_CACHE_ENTRIES = 6;
const compactedSourceCache = new Map<string, string>();

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

export function getCompactedPineSource(source: string): { prepared: string; sourceHash: string } {
  const safeSource = typeof source === "string" ? source : "";
  const sourceHash = sha256Hex(safeSource);
  if (safeSource.length < 200_000) {
    return { prepared: safeSource, sourceHash };
  }
  const cached = compactedSourceCache.get(sourceHash);
  if (cached !== undefined) {
    // Promote hit to MRU position for true O(1) LRU eviction
    compactedSourceCache.delete(sourceHash);
    compactedSourceCache.set(sourceHash, cached);
    return { prepared: cached, sourceHash };
  }
  const prepared = compactLargePineSource(safeSource);
  while (compactedSourceCache.size >= MAX_COMPACT_CACHE_ENTRIES) {
    const oldest = compactedSourceCache.keys().next().value;
    if (oldest === undefined) break;
    compactedSourceCache.delete(oldest);
  }
  compactedSourceCache.set(sourceHash, prepared);
  return { prepared, sourceHash };
}

export function fingerprintBars(bars: MarketBar[]): string {
  const h = createHash("sha256");
  if (!Array.isArray(bars)) return h.digest("hex");
  const fmt = (v: number): string => (Number.isFinite(v) ? String(v === 0 ? 0 : v) : "NF");
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    if (!b || typeof b !== "object") {
      h.update("NULL;");
      continue;
    }
    h.update(`${fmt(b.time)},${fmt(b.open)},${fmt(b.high)},${fmt(b.low)},${fmt(b.close)},${fmt(b.volume)};`);
  }
  return h.digest("hex");
}

const PINE_HIDDEN_CHARS_RE = /[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;

export function buildPineCacheKeys(params: {
  strategyId: string;
  sourceHash: string;
  symbol: string;
  timeframe: string;
  alertMode: string;
  bars: MarketBar[];
}): { slotKey: string; cacheKey: string } {
  const safeBars = Array.isArray(params.bars) ? params.bars : [];
  const clean = (v: unknown) => String(v ?? "").replace(PINE_HIDDEN_CHARS_RE, "").trim();
  const slotKey = `${clean(params.strategyId)}|${clean(params.sourceHash)}|${clean(params.symbol).toUpperCase()}|${clean(params.timeframe).toLowerCase()}|${clean(params.alertMode).toLowerCase()}`;
  const cacheKey = sha256Hex(`${slotKey}|${safeBars.length}|${fingerprintBars(safeBars)}`);
  return { slotKey, cacheKey };
}

/**
 * Bounded LRU result cache with TTL expiry, per-slot tick superseding,
 * and singleflight in-flight deduplication for PineTS evaluations.
 */
export class PineResultCache {
  private readonly inFlightRuns = new Map<string, Promise<PineRunResult>>();
  private readonly resultCache = new Map<
    string,
    { expiresAt: number; slotKey: string; result: PineRunResult }
  >();
  private cacheHits = 0;
  private cacheMisses = 0;
  private cacheEvictions = 0;
  private slotSupersedes = 0;

  get(cacheKey: string, now = Date.now()): PineRunResult | null {
    if (typeof cacheKey !== "string" || !cacheKey.trim()) return null;
    const hit = this.resultCache.get(cacheKey);
    if (!hit) return null;
    const safeNow = Number.isFinite(now) ? now : Date.now();
    if (hit.expiresAt > safeNow) {
      // Promote hit to MRU position for true O(1) LRU eviction
      this.resultCache.delete(cacheKey);
      this.resultCache.set(cacheKey, hit);
      this.cacheHits++;
      return hit.result;
    }
    this.resultCache.delete(cacheKey);
    this.cacheEvictions++;
    return null;
  }

  getInFlight(cacheKey: string): Promise<PineRunResult> | undefined {
    if (typeof cacheKey !== "string" || !cacheKey.trim()) return undefined;
    return this.inFlightRuns.get(cacheKey);
  }

  recordCacheMiss(): void {
    this.cacheMisses++;
  }

  set(cacheKey: string, slotKey: string, result: PineRunResult, now = Date.now()): void {
    if (typeof cacheKey !== "string" || !cacheKey.trim() || typeof slotKey !== "string" || !slotKey.trim()) return;
    const safeNow = Number.isFinite(now) ? now : Date.now();
    this.pruneExpired(safeNow);
    // Supersede stale bar-fingerprint entries for the same (strategy, sourceHash, symbol, tf, alertMode)
    // so live 1m tick updates never evict unrelated warm symbols from the bounded LRU cache.
    for (const [k, v] of this.resultCache) {
      if (v.slotKey === slotKey && k !== cacheKey) {
        this.resultCache.delete(k);
        this.slotSupersedes++;
      }
    }
    if (this.resultCache.has(cacheKey)) {
      this.resultCache.delete(cacheKey);
    } else {
      while (this.resultCache.size >= MAX_RESULT_CACHE_ENTRIES) {
        const oldest = this.resultCache.keys().next().value;
        if (oldest === undefined) break;
        this.resultCache.delete(oldest);
        this.cacheEvictions++;
      }
    }
    this.resultCache.set(cacheKey, { expiresAt: safeNow + RESULT_CACHE_TTL_MS, slotKey, result });
  }

  trackInFlight(cacheKey: string, promise: Promise<PineRunResult>): void {
    if (typeof cacheKey !== "string" || !cacheKey.trim()) return;
    this.inFlightRuns.set(cacheKey, promise);
    const cleanup = () => {
      if (this.inFlightRuns.get(cacheKey) === promise) {
        this.inFlightRuns.delete(cacheKey);
      }
    };
    // IMPORTANT: Use .then(cleanup, cleanup) — NOT .finally(cleanup) — because .finally()
    // creates a derived Promise that re-rejects unhandled and crashes Node.js on syntax errors!
    void promise.then(cleanup, cleanup);
  }

  getInFlightCount(): number {
    return this.inFlightRuns.size;
  }

  getStats(): PineCacheStats {
    return {
      resultCacheSize: this.resultCache.size,
      maxResultCacheEntries: MAX_RESULT_CACHE_ENTRIES,
      compactedSourceCacheSize: compactedSourceCache.size,
      maxCompactedSourceCacheEntries: MAX_COMPACT_CACHE_ENTRIES,
      inFlightRuns: this.inFlightRuns.size,
      cacheHits: this.cacheHits,
      cacheMisses: this.cacheMisses,
      cacheEvictions: this.cacheEvictions,
      slotSupersedes: this.slotSupersedes,
    };
  }

  private pruneExpired(now: number): void {
    for (const [k, v] of this.resultCache) {
      if (v.expiresAt <= now) {
        this.resultCache.delete(k);
        this.cacheEvictions++;
      }
    }
  }
}
