import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { Indicator, PineTS } from "pinets";
import type {
  KernelEventBus,
  MarketBar,
  PineRunResult,
  PineStrategyFile,
  Timeframe,
} from "@luxalgo-ai/shared";
import { timeframeToMs, timeframeToPine } from "@luxalgo-ai/shared";
import {
  disposePineContext,
  disposePineInstance,
  resolvePineExecutionBudget,
  validatePineSourceSecurity,
} from "./pine-sandbox.js";
import {
  buildPineCacheKeys,
  fingerprintBars,
  getCompactedPineSource,
  PineResultCache,
  type PineCacheStats,
} from "./pine-cache.js";

export { buildPineCacheKeys, fingerprintBars };

export interface SanitizedPineKline {
  openTime: number;
  closeTime: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

/**
 * Sanitizes incoming market bars before passing them to PineTS:
 * - Drops rows with non-finite timestamps or OHLC prices.
 * - Enforces `high >= max(open, close, low)` and `low <= min(open, close, high)`.
 * - Clamps negative or non-finite volume to `0`.
 */
export function sanitizePineKlines(bars: MarketBar[], tfMs: number): SanitizedPineKline[] {
  if (!Array.isArray(bars) || bars.length === 0) return [];
  const safeTfMs = Number.isFinite(tfMs) && tfMs >= 1 ? Math.floor(tfMs) : 60_000;
  const out: SanitizedPineKline[] = [];
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i];
    if (
      !b ||
      typeof b !== "object" ||
      !Number.isFinite(b.time) ||
      !Number.isFinite(b.open) ||
      !Number.isFinite(b.high) ||
      !Number.isFinite(b.low) ||
      !Number.isFinite(b.close)
    ) {
      continue;
    }
    const openTime = Math.floor(b.time);
    const open = b.open;
    const close = b.close;
    const high = Math.max(b.high, b.low, open, close);
    const low = Math.min(b.high, b.low, open, close);
    const volume = Number.isFinite(b.volume) && b.volume > 0 ? b.volume : 0;
    out.push({
      openTime,
      closeTime: openTime + safeTfMs - 1,
      open,
      high,
      low,
      close,
      volume,
    });
  }
  return out;
}
import { mapPineRunOutput, type RawPineContext } from "./pine-output-mapper.js";

export { disposePineContext };
export type { PineCacheStats };

export interface PineEngineOptions {
  strategiesDir: string;
  bus: KernelEventBus;
}

export class PineEngineService {
  private readonly strategiesDir: string;
  private readonly bus: KernelEventBus;
  private readonly strategies = new Map<string, PineStrategyFile>();
  private lastResult: PineRunResult | null = null;
  private liveScannerEnabled = true;
  // Serialize heavy (>100KB) PineTS runs because SMC V15.6 retains ~1.04GB V8 heap per active ctx;
  // concurrent heavy runs risk hitting Node's ~2GB default heap limit and OOM-crashing the server.
  private heavyRunChain: Promise<void> = Promise.resolve();
  private readonly cache = new PineResultCache();

  constructor(options: PineEngineOptions) {
    this.strategiesDir = options.strategiesDir;
    this.bus = options.bus;
    this.loadStrategiesFromDisk();

    // Automatically run enabled strategies whenever a market bar closes
    this.bus.on("barClosed", ({ symbol, timeframe, bars }) => {
      if (!this.liveScannerEnabled) return;
      void this.scanOnBarClose(symbol, timeframe, bars);
    });
  }

  loadStrategiesFromDisk(): PineStrategyFile[] {
    if (!existsSync(this.strategiesDir)) {
      mkdirSync(this.strategiesDir, { recursive: true });
    }
    const files = readdirSync(this.strategiesDir).filter((f) => extname(f) === ".pine");
    for (const filename of files) {
      const id = basename(filename, ".pine");
      const source = readFileSync(join(this.strategiesDir, filename), "utf8");
      const existing = this.strategies.get(id);
      const nameMatch = source.match(/(?:strategy|indicator)\(\s*["']([^"']+)["']/);
      this.strategies.set(id, {
        id,
        name: nameMatch?.[1] ?? id,
        filename,
        source,
        enabledForLiveScan: existing ? existing.enabledForLiveScan : id === "ema-rsi-momentum",
      });
    }
    return this.listStrategies();
  }

  listStrategies(): PineStrategyFile[] {
    return [...this.strategies.values()];
  }

  getStrategy(id: string): PineStrategyFile | undefined {
    return this.strategies.get(id);
  }

  saveStrategy(id: string, source: string, enabledForLiveScan?: boolean): PineStrategyFile {
    validatePineSourceSecurity(source);
    const safeId = id.replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64) || "custom-strategy";
    const filename = `${safeId}.pine`;
    if (!existsSync(this.strategiesDir)) {
      mkdirSync(this.strategiesDir, { recursive: true });
    }
    writeFileSync(join(this.strategiesDir, filename), source, "utf8");
    const nameMatch = source.match(/(?:strategy|indicator)\(\s*["']([^"']+)["']/);
    const prev = this.strategies.get(safeId);
    const entry: PineStrategyFile = {
      id: safeId,
      name: nameMatch?.[1] ?? safeId,
      filename,
      source,
      enabledForLiveScan: enabledForLiveScan ?? prev?.enabledForLiveScan ?? false,
    };
    this.strategies.set(safeId, entry);
    return entry;
  }

  setLiveScanner(enabled: boolean): { enabled: boolean } {
    this.liveScannerEnabled = enabled;
    return { enabled: this.liveScannerEnabled };
  }

  isLiveScannerEnabled(): boolean {
    return this.liveScannerEnabled;
  }

  getLastResult(): PineRunResult | null {
    return this.lastResult;
  }

  getInFlightCount(): number {
    return this.cache.getInFlightCount();
  }

  getCacheStats(): PineCacheStats {
    return this.cache.getStats();
  }

  private withHeavyRunLock<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.heavyRunChain.then(fn, fn);
    this.heavyRunChain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  async run(params: {
    strategyId?: string;
    source?: string;
    symbol: string;
    timeframe: Timeframe;
    bars: MarketBar[];
    alertMode?: "all" | "realtime";
    skipCache?: boolean;
    timeoutMs?: number;
    maxLoops?: number;
  }): Promise<PineRunResult> {
    const strategyId = params.strategyId ?? "custom";
    const source = params.source ?? this.strategies.get(strategyId)?.source;
    if (!source || typeof source !== "string") {
      throw new Error(`Pine strategy not found: ${strategyId}`);
    }
    const safeBars = Array.isArray(params.bars) ? params.bars : [];
    const { effectiveMaxLoops, effectiveTimeoutMs, isHeavy } = resolvePineExecutionBudget({
      strategyId,
      source,
      hasCustomSource: Boolean(params.source),
      barsCount: safeBars.length,
      ...(params.maxLoops !== undefined ? { maxLoops: params.maxLoops } : {}),
      ...(params.timeoutMs !== undefined ? { timeoutMs: params.timeoutMs } : {}),
    });

    const alertMode = params.alertMode ?? "all";
    const { prepared: preparedSource, sourceHash } = getCompactedPineSource(source);
    const { slotKey, cacheKey } = buildPineCacheKeys({
      strategyId,
      sourceHash,
      symbol: params.symbol,
      timeframe: params.timeframe,
      alertMode,
      bars: safeBars,
    });

    if (!params.skipCache) {
      const hit = this.cache.get(cacheKey);
      if (hit) {
        this.lastResult = hit;
        return { ...hit };
      }
      const pending = this.cache.getInFlight(cacheKey);
      if (pending) {
        return pending.then((r) => ({ ...r }));
      }
      this.cache.recordCacheMiss();
    }

    const execute = async (): Promise<PineRunResult> => {
      const started = performance.now();
      const tfMs = timeframeToMs(params.timeframe);
      const klines = sanitizePineKlines(safeBars, tfMs);

      const pine = new PineTS(klines, params.symbol, timeframeToPine(params.timeframe));
      pine.setMaxLoops(effectiveMaxLoops);
      pine.setExecutionTimeout(effectiveTimeoutMs);
      pine.setAlertMode(alertMode);

      const indicator = new Indicator(preparedSource);
      let ctx: RawPineContext | undefined;
      try {
        ctx = (await pine.run(indicator)) as unknown as RawPineContext;
        const result = mapPineRunOutput(strategyId, params, ctx, started);
        this.lastResult = result;
        return result;
      } finally {
        disposePineContext(ctx);
        disposePineInstance(pine);
      }
    };

    const promise = (isHeavy ? this.withHeavyRunLock(execute) : execute()).then((result) => {
      if (!params.skipCache) {
        this.cache.set(cacheKey, slotKey, result);
      }
      this.lastResult = result;
      return { ...result };
    });

    if (!params.skipCache) {
      this.cache.trackInFlight(cacheKey, promise);
    }
    return promise;
  }

  private async scanOnBarClose(symbol: string, timeframe: Timeframe, bars: MarketBar[]): Promise<void> {
    if (!Array.isArray(bars) || bars.length === 0) return;
    const lastBarIndex = bars.length - 1;
    for (const strat of this.strategies.values()) {
      if (!strat.enabledForLiveScan) continue;
      try {
        const res = await this.run({
          strategyId: strat.id,
          source: strat.source,
          symbol,
          timeframe,
          bars,
          alertMode: "all",
        });
        // Check if an alert or order_fill fired on the newly closed bar
        const alerts = Array.isArray(res.alerts) ? res.alerts : [];
        const freshAlert = [...alerts].reverse().find((a) => a.barIndex >= lastBarIndex - 1);
        if (freshAlert && res.latestSignal) {
          this.bus.emit("pineSignal", {
            strategyId: strat.id,
            symbol,
            timeframe,
            action: res.latestSignal.action,
            price: res.latestSignal.price,
            time: res.latestSignal.time,
            message: freshAlert.message || res.latestSignal.message,
            runResult: res,
          });
        }
      } catch {
        // Non-fatal in background scanner
      }
    }
  }
}
