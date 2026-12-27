import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, extname, join } from "node:path";
import { Indicator, PineTS } from "pinets";
import type {
  KernelEventBus,
  MarketBar,
  PineAlertOutput,
  PineDrawingBox,
  PineDrawingLabel,
  PineDrawingLine,
  PineDrawingTable,
  PineDrawingTableCell,
  PinePlotSeries,
  PineRunResult,
  PineStrategyFile,
  PineStrategyMetrics,
  PineStrategyTrade,
  Timeframe,
} from "@luxalgo-ai/shared";
import { timeframeToMs, timeframeToPine } from "@luxalgo-ai/shared";

/**
 * Strip non-directive `//` comments and verbose `tooltip="..."` strings from
 * very large Pine scripts (>200 KB) so compilation stays fast & well within
 * memory/AST budgets while preserving exact runtime behavior.
 */
function compactLargePineSource(source: string): string {
  if (source.length < 200_000) return source;
  const lines = source.split(/\r?\n/);
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    if (i === 0 && /^\s*\/\/@version/.test(line)) {
      out.push(line);
      continue;
    }
    let inStr: string | null = null;
    let esc = false;
    let res = "";
    for (let j = 0; j < line.length; j++) {
      const ch = line[j]!;
      if (inStr) {
        res += ch;
        if (esc) {
          esc = false;
          continue;
        }
        if (ch === "\\") {
          esc = true;
          continue;
        }
        if (ch === inStr) inStr = null;
      } else {
        if (ch === '"' || ch === "'") {
          inStr = ch;
          res += ch;
          continue;
        }
        if (ch === "/" && line[j + 1] === "/") break;
        res += ch;
      }
    }
    if (res.trim().length > 0) {
      out.push(res.replace(/[ \t]+$/, ""));
    }
  }
  return out
    .join("\n")
    .replace(/,\s*\n?\s*tooltip\s*=\s*"(?:[^"\\]|\\.)*"/g, "")
    .replace(/,\s*\n?\s*tooltip\s*=\s*'(?:[^'\\]|\\.)*'/g, "");
}

function mapXLoc(raw: unknown): "bar_index" | "bar_time" {
  return raw === "bt" || raw === "bar_time" ? "bar_time" : "bar_index";
}

function mapExtend(raw: unknown): "none" | "left" | "right" | "both" {
  if (raw === "left" || raw === "right" || raw === "both") return raw;
  if (raw === "l") return "left";
  if (raw === "r") return "right";
  if (raw === "b") return "both";
  return "none";
}

function mapLineStyle(raw: unknown): "solid" | "dashed" | "dotted" {
  const s = String(raw ?? "").toLowerCase();
  if (s.includes("dash")) return "dashed";
  if (s.includes("dot")) return "dotted";
  return "solid";
}

function mapTextSize(raw: unknown): "auto" | "tiny" | "small" | "normal" | "large" | "huge" {
  const s = String(raw ?? "small").toLowerCase();
  if (s === "auto" || s === "tiny" || s === "small" || s === "normal" || s === "large" || s === "huge") {
    return s;
  }
  return "small";
}

function mapHAlign(raw: unknown): "left" | "center" | "right" {
  const s = String(raw ?? "center").toLowerCase();
  if (s === "left" || s === "right") return s;
  return "center";
}

function mapVAlign(raw: unknown): "top" | "center" | "bottom" {
  const s = String(raw ?? "center").toLowerCase();
  if (s === "top" || s === "bottom") return s;
  return "center";
}

function mapYLoc(raw: unknown): "price" | "abovebar" | "belowbar" | "top" | "bottom" {
  const s = String(raw ?? "pr").toLowerCase();
  if (s === "ab" || s === "abovebar") return "abovebar";
  if (s === "bl" || s === "belowbar") return "belowbar";
  if (s === "top") return "top";
  if (s === "bottom") return "bottom";
  return "price";
}

function mapLabelStyle(raw: unknown): string {
  const s = String(raw ?? "label_up").replace(/^style_/, "");
  return s || "label_up";
}

function mapTablePos(raw: unknown): PineDrawingTable["position"] {
  const valid = new Set([
    "top_left",
    "top_center",
    "top_right",
    "middle_left",
    "middle_center",
    "middle_right",
    "bottom_left",
    "bottom_center",
    "bottom_right",
  ]);
  const s = String(raw ?? "bottom_right").toLowerCase();
  return (valid.has(s) ? s : "bottom_right") as PineDrawingTable["position"];
}

function extractDrawingList(plots: Record<string, RawPlotEntry> | undefined, key: string): Array<Record<string, unknown>> {
  const raw = plots?.[key]?.data;
  if (!Array.isArray(raw) || raw.length === 0) return [];
  const lastEntry = raw[raw.length - 1] as unknown as { value?: unknown };
  if (Array.isArray(lastEntry?.value)) {
    return lastEntry.value as Array<Record<string, unknown>>;
  }
  return [];
}

interface RawPlotEntry {
  title?: string;
  options?: { color?: string; overlay?: boolean };
  data?: Array<{ time?: number; value?: number | null; options?: { color?: string } }>;
}

interface RawAlertEvent {
  type?: "alert" | "alertcondition" | "order_fill";
  id?: string;
  message?: string;
  bar_index?: number;
  time?: number;
  order?: {
    id: string;
    action: "buy" | "sell";
    contracts: number;
    price: number;
    comment: string;
  };
}

interface RawTrade {
  id: string | number;
  entry_id?: string;
  entry_price?: number;
  entry_time?: number;
  exit_id?: string;
  exit_price?: number;
  exit_time?: number;
  size?: number;
  profit?: number;
  status?: "open" | "closed";
}

interface RawStrategyState {
  initial_capital?: number;
  equity?: number;
  netprofit?: number;
  grossprofit?: number;
  grossloss?: number;
  openprofit?: number;
  max_drawdown?: number;
  max_drawdown_percent_value?: number;
  wintrades?: number;
  losstrades?: number;
  eventrades?: number;
  sharpe_ratio?: number | null;
  position_size?: number;
  position_avg_price?: number;
  closedtrades?: RawTrade[];
  opentrades?: RawTrade[];
}

export interface PineEngineOptions {
  strategiesDir: string;
  bus: KernelEventBus;
}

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
const MAX_SOURCE_BYTES = 1_000_000;
const HEAVY_SOURCE_THRESHOLD_BYTES = 100_000;
const DEFAULT_BUILTIN_MAX_LOOPS = 15_000_000;
const DEFAULT_BUILTIN_TIMEOUT_MS = 45_000;
const DEFAULT_CUSTOM_MAX_LOOPS = 5_000_000;
const DEFAULT_CUSTOM_TIMEOUT_MS = 20_000;
const RESULT_CACHE_TTL_MS = 20_000;
const MAX_RESULT_CACHE_ENTRIES = 6;
const compactedSourceCache = new Map<string, string>();

const DISPOSABLE_CTX_FIELDS = [
  "taState",
  "var",
  "let",
  "const",
  "_varSnapshot",
  "params",
  "inputs",
  "callParams",
  "_callStack",
  "_pathStack",
  "_ltfTruncatedBodies",
  "_inputOptionsCache",
  "_requestParamSources",
  "marketData",
  "data",
  "plots",
  "alerts",
  "warnings",
  "strategy",
  "pine",
  "indicator",
  "fullContext",
  "transpiledFn",
  "pineTSCode",
  "result",
  "_drawingHelpers",
] as const;

const DISPOSABLE_PINE_FIELDS = [
  "data",
  "open",
  "high",
  "low",
  "close",
  "volume",
  "hl2",
  "hlc3",
  "ohlc4",
  "hlcc4",
  "openTime",
  "closeTime",
  "_readyPromise",
  "_transpiledCode",
  "_currentIndicator",
  "_lastResult",
  "_lastPineTSCode",
  "source",
] as const;

function disposePineInstance(instance: unknown): void {
  if (!instance || typeof instance !== "object") return;
  const rec = instance as Record<string, unknown>;
  for (const field of DISPOSABLE_PINE_FIELDS) {
    try {
      rec[field] = undefined;
    } catch {
      // Ignore read-only/getter properties on upstream PineTS instances
    }
  }
}

/**
 * Recursively clears internal PineTS execution caches (`ctx.cache[k].context`
 * secondary `request.security` contexts, `ctx.lctx` loop series maps, and
 * `var`/`let`/`_varSnapshot` histories) once `mapRunOutput` has materialized
 * plain detached output objects.
 *
 * Cuts post-run retained V8 heap on `smc-mtf-ob-sweeps-v15-6.pine` from
 * `~993 MB` to `~39-48 MB` (`-95%+`) and drops 2nd-run peak heap from
 * `~1,080 MB` to `~264 MB` without modifying upstream `repos/PineTS`.
 */
export function disposePineContext(ctx: unknown, seen = new WeakSet<object>()): void {
  if (!ctx || typeof ctx !== "object" || seen.has(ctx)) return;
  seen.add(ctx);
  const rec = ctx as Record<string, unknown>;

  const cache = rec.cache;
  if (cache && typeof cache === "object") {
    const cacheRec = cache as Record<string, unknown>;
    for (const key of Object.keys(cacheRec)) {
      const entry = cacheRec[key];
      if (entry && typeof entry === "object") {
        const entryRec = entry as Record<string, unknown>;
        if (entryRec.context) disposePineContext(entryRec.context, seen);
        if (entryRec.pineTS) disposePineInstance(entryRec.pineTS);
        try {
          entryRec.context = undefined;
          entryRec.pineTS = undefined;
        } catch {
          // Ignore non-writable cache entry fields
        }
      }
      delete cacheRec[key];
    }
  }

  if (rec.fullContext && rec.fullContext !== ctx) {
    disposePineContext(rec.fullContext, seen);
  }
  if (rec.pine) {
    disposePineInstance(rec.pine);
  }
  if (rec.lctx instanceof Map) {
    for (const v of rec.lctx.values()) {
      if (v instanceof Map) v.clear();
      else if (Array.isArray(v)) v.length = 0;
    }
    rec.lctx.clear();
  }

  for (const field of DISPOSABLE_CTX_FIELDS) {
    try {
      const val = rec[field];
      if (val instanceof Map) {
        val.clear();
      } else if (Array.isArray(val)) {
        val.length = 0;
      } else if (
        val &&
        typeof val === "object" &&
        field !== "pine" &&
        field !== "indicator" &&
        field !== "fullContext"
      ) {
        const obj = val as Record<string, unknown>;
        for (const k of Object.keys(obj)) {
          delete obj[k];
        }
      }
      rec[field] = undefined;
    } catch {
      // Ignore non-writable properties
    }
  }
}

function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

function getCompactedPineSource(source: string): { prepared: string; sourceHash: string } {
  const sourceHash = sha256Hex(source);
  if (source.length < 200_000) {
    return { prepared: source, sourceHash };
  }
  const cached = compactedSourceCache.get(sourceHash);
  if (cached !== undefined) {
    // Promote hit to MRU position for true O(1) LRU eviction
    compactedSourceCache.delete(sourceHash);
    compactedSourceCache.set(sourceHash, cached);
    return { prepared: cached, sourceHash };
  }
  const prepared = compactLargePineSource(source);
  while (compactedSourceCache.size >= MAX_COMPACT_CACHE_ENTRIES) {
    const oldest = compactedSourceCache.keys().next().value;
    if (oldest === undefined) break;
    compactedSourceCache.delete(oldest);
  }
  compactedSourceCache.set(sourceHash, prepared);
  return { prepared, sourceHash };
}

function fingerprintBars(bars: MarketBar[]): string {
  const h = createHash("sha256");
  for (let i = 0; i < bars.length; i++) {
    const b = bars[i]!;
    h.update(`${b.time},${b.open},${b.high},${b.low},${b.close},${b.volume};`);
  }
  return h.digest("hex");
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
  private readonly inFlightRuns = new Map<string, Promise<PineRunResult>>();
  private readonly resultCache = new Map<string, { expiresAt: number; slotKey: string; result: PineRunResult }>();
  private cacheHits = 0;
  private cacheMisses = 0;
  private cacheEvictions = 0;
  private slotSupersedes = 0;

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
    return this.inFlightRuns.size;
  }

  getCacheStats(): PineCacheStats {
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

  private pruneExpiredResultCache(now: number): void {
    for (const [k, v] of this.resultCache) {
      if (v.expiresAt <= now) {
        this.resultCache.delete(k);
        this.cacheEvictions++;
      }
    }
  }

  private storeResultCache(cacheKey: string, slotKey: string, result: PineRunResult): void {
    const now = Date.now();
    this.pruneExpiredResultCache(now);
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
    this.resultCache.set(cacheKey, { expiresAt: now + RESULT_CACHE_TTL_MS, slotKey, result });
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
    if (!source) {
      throw new Error(`Pine strategy not found: ${strategyId}`);
    }
    if (source.length > MAX_SOURCE_BYTES) {
      throw new Error(`Pine script exceeds maximum allowed size (${MAX_SOURCE_BYTES} bytes).`);
    }
    if (params.bars.length < 5) {
      throw new Error("Need at least 5 bars to evaluate Pine Script.");
    }

    const isAdHocCustom = strategyId === "custom" && Boolean(params.source);
    const effectiveMaxLoops =
      typeof params.maxLoops === "number" && Number.isFinite(params.maxLoops)
        ? Math.max(1_000, Math.min(20_000_000, Math.round(params.maxLoops)))
        : isAdHocCustom
          ? DEFAULT_CUSTOM_MAX_LOOPS
          : DEFAULT_BUILTIN_MAX_LOOPS;
    const effectiveTimeoutMs =
      typeof params.timeoutMs === "number" && Number.isFinite(params.timeoutMs)
        ? Math.max(1_000, Math.min(60_000, Math.round(params.timeoutMs)))
        : isAdHocCustom
          ? DEFAULT_CUSTOM_TIMEOUT_MS
          : DEFAULT_BUILTIN_TIMEOUT_MS;

    const alertMode = params.alertMode ?? "all";
    const { prepared: preparedSource, sourceHash } = getCompactedPineSource(source);
    const slotKey = `${strategyId}|${sourceHash}|${params.symbol.toUpperCase()}|${params.timeframe}|${alertMode}`;
    const cacheKey = sha256Hex(
      `${slotKey}|${params.bars.length}|${fingerprintBars(params.bars)}`,
    );

    if (!params.skipCache) {
      const hit = this.resultCache.get(cacheKey);
      if (hit && hit.expiresAt > Date.now()) {
        // Promote hit to MRU position for true O(1) LRU eviction
        this.resultCache.delete(cacheKey);
        this.resultCache.set(cacheKey, hit);
        this.cacheHits++;
        this.lastResult = hit.result;
        return { ...hit.result };
      }
      if (hit) {
        this.resultCache.delete(cacheKey);
        this.cacheEvictions++;
      }
      const pending = this.inFlightRuns.get(cacheKey);
      if (pending) {
        return pending.then((r) => ({ ...r }));
      }
      this.cacheMisses++;
    }

    const isHeavy = source.length >= HEAVY_SOURCE_THRESHOLD_BYTES;
    const execute = async (): Promise<PineRunResult> => {
      const started = performance.now();
      const tfMs = timeframeToMs(params.timeframe);
      const klines = params.bars.map((b) => ({
        openTime: b.time,
        closeTime: b.time + tfMs - 1,
        open: b.open,
        high: b.high,
        low: b.low,
        close: b.close,
        volume: b.volume,
      }));

      const pine = new PineTS(klines, params.symbol, timeframeToPine(params.timeframe));
      pine.setMaxLoops(effectiveMaxLoops);
      pine.setExecutionTimeout(effectiveTimeoutMs);
      pine.setAlertMode(alertMode);

      const indicator = new Indicator(preparedSource);
      let ctx:
        | {
            plots?: Record<string, RawPlotEntry>;
            alerts?: RawAlertEvent[];
            strategy?: RawStrategyState;
            warnings?: Array<{ message: string; bar?: number }>;
          }
        | undefined;
      try {
        ctx = (await pine.run(indicator)) as unknown as {
          plots?: Record<string, RawPlotEntry>;
          alerts?: RawAlertEvent[];
          strategy?: RawStrategyState;
          warnings?: Array<{ message: string; bar?: number }>;
        };
        return this.mapRunOutput(strategyId, params, ctx, started);
      } finally {
        disposePineContext(ctx);
        disposePineInstance(pine);
      }
    };

    const promise = (isHeavy ? this.withHeavyRunLock(execute) : execute()).then((result) => {
      if (!params.skipCache) {
        this.storeResultCache(cacheKey, slotKey, result);
      }
      this.lastResult = result;
      return { ...result };
    });

    if (!params.skipCache) {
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
    return promise;
  }

  private mapRunOutput(
    strategyId: string,
    params: {
      symbol: string;
      timeframe: Timeframe;
      bars: MarketBar[];
    },
    ctx: {
      plots?: Record<string, RawPlotEntry>;
      alerts?: RawAlertEvent[];
      strategy?: RawStrategyState;
      warnings?: Array<{ message: string; bar?: number }>;
    },
    started: number,
  ): PineRunResult {

    const plots: PinePlotSeries[] = [];
    if (ctx.plots) {
      for (const [key, entry] of Object.entries(ctx.plots)) {
        if (key.startsWith("__") || key.startsWith("plotcandle")) continue;
        const rawData = Array.isArray(entry?.data) ? entry.data : [];
        const points = rawData
          .map((pt, idx) => {
            const t = typeof pt?.time === "number" ? pt.time : params.bars[idx]?.time;
            const v = typeof pt?.value === "number" && Number.isFinite(pt.value) ? pt.value : null;
            return t !== undefined ? { time: t, value: v } : null;
          })
          .filter((p): p is { time: number; value: number | null } => p !== null);

        if (points.some((p) => p.value !== null)) {
          const firstColor = entry?.options?.color ?? rawData.find((d) => d?.options?.color)?.options?.color;
          plots.push({
            key,
            title: entry?.title ?? key,
            ...(typeof firstColor === "string" ? { color: firstColor } : {}),
            overlay: entry?.options?.overlay ?? true,
            data: points,
          });
        }
      }
    }

    const boxes: PineDrawingBox[] = extractDrawingList(ctx.plots, "__boxes__")
      .filter((b) => !b._deleted && typeof b.top === "number" && typeof b.bottom === "number" && Number.isFinite(b.top) && Number.isFinite(b.bottom))
      .slice(-220)
      .map((b, idx) => ({
        id: `box-${b.id ?? idx}`,
        xloc: mapXLoc(b.xloc),
        left: Number(b.left ?? 0),
        top: Number(b.top),
        right: Number(b.right ?? 0),
        bottom: Number(b.bottom),
        extend: mapExtend(b.extend),
        ...(typeof b.bgcolor === "string" && b.bgcolor ? { bgColor: b.bgcolor } : {}),
        ...(typeof b.border_color === "string" && b.border_color ? { borderColor: b.border_color } : {}),
        borderWidth: typeof b.border_width === "number" ? b.border_width : 1,
        borderStyle: mapLineStyle(b.border_style),
        ...(typeof b.text === "string" && b.text ? { text: b.text } : {}),
        ...(typeof b.text_color === "string" && b.text_color ? { textColor: b.text_color } : {}),
        textSize: mapTextSize(b.text_size),
        hAlign: mapHAlign(b.text_halign),
        vAlign: mapVAlign(b.text_valign),
      }));

    const lines: PineDrawingLine[] = extractDrawingList(ctx.plots, "__lines__")
      .filter((l) => !l._deleted && typeof l.y1 === "number" && typeof l.y2 === "number" && Number.isFinite(l.y1) && Number.isFinite(l.y2))
      .slice(-260)
      .map((l, idx) => ({
        id: `line-${l.id ?? idx}`,
        xloc: mapXLoc(l.xloc),
        x1: Number(l.x1 ?? 0),
        y1: Number(l.y1),
        x2: Number(l.x2 ?? 0),
        y2: Number(l.y2),
        extend: mapExtend(l.extend),
        ...(typeof l.color === "string" && l.color ? { color: l.color } : {}),
        width: typeof l.width === "number" ? l.width : 1,
        style: mapLineStyle(l.style),
      }));

    const labels: PineDrawingLabel[] = extractDrawingList(ctx.plots, "__labels__")
      .filter((lb) => !lb._deleted && typeof lb.y === "number" && Number.isFinite(lb.y))
      .slice(-220)
      .map((lb, idx) => ({
        id: `label-${lb.id ?? idx}`,
        xloc: mapXLoc(lb.xloc),
        x: Number(lb.x ?? 0),
        y: Number(lb.y),
        yloc: mapYLoc(lb.yloc),
        ...(typeof lb.text === "string" ? { text: lb.text } : {}),
        style: mapLabelStyle(lb.style),
        ...(typeof lb.color === "string" && lb.color ? { color: lb.color } : {}),
        ...(typeof lb.textcolor === "string" && lb.textcolor ? { textColor: lb.textcolor } : {}),
        size: mapTextSize(lb.size),
        noFill: lb.color === null || lb.color === undefined || lb.color === "",
      }));

    const tables: PineDrawingTable[] = extractDrawingList(ctx.plots, "__tables__")
      .filter((tb) => !tb._deleted && Array.isArray(tb.cells))
      .map((tb, idx) => {
        const rawRows = tb.cells as Array<Array<Record<string, unknown> | null>>;
        const cells: Array<Array<PineDrawingTableCell | null>> = rawRows.map((row) =>
          Array.isArray(row)
            ? row.map((cell) =>
                cell && typeof cell === "object" && (cell.text || cell.bgcolor)
                  ? {
                      ...(typeof cell.text === "string" ? { text: cell.text } : {}),
                      ...(typeof cell.text_color === "string" && cell.text_color ? { textColor: cell.text_color } : {}),
                      ...(typeof cell.bgcolor === "string" && cell.bgcolor ? { bgColor: cell.bgcolor } : {}),
                      hAlign: mapHAlign(cell.text_halign),
                      vAlign: mapVAlign(cell.text_valign),
                      textSize: mapTextSize(cell.text_size),
                    }
                  : null,
              )
            : [],
        );
        const hasAnyContent = cells.some((r) => r.some((c) => c !== null && (c.text?.trim() || c.bgColor)));
        return hasAnyContent
          ? {
              id: `table-${tb.id ?? idx}`,
              position: mapTablePos(tb.position),
              columns: Number(tb.columns ?? cells[0]?.length ?? 0),
              rows: Number(tb.rows ?? cells.length),
              ...(typeof tb.bgcolor === "string" && tb.bgcolor ? { bgColor: tb.bgcolor } : {}),
              ...(typeof tb.frame_color === "string" && tb.frame_color ? { frameColor: tb.frame_color } : {}),
              frameWidth: Number(tb.frame_width ?? 0),
              ...(typeof tb.border_color === "string" && tb.border_color ? { borderColor: tb.border_color } : {}),
              borderWidth: Number(tb.border_width ?? 1),
              cells,
            }
          : null;
      })
      .filter((t): t is PineDrawingTable => t !== null);

    const alerts: PineAlertOutput[] = (ctx.alerts ?? []).map((a, idx) => ({
      type: a.type ?? "alert",
      id: a.id ?? `alert-${idx}`,
      message: a.message ?? "",
      barIndex: a.bar_index ?? 0,
      time: a.time ?? params.bars[a.bar_index ?? params.bars.length - 1]?.time ?? Date.now(),
      ...(a.order ? { order: { ...a.order } } : {}),
    }));

    const rawStrat = ctx.strategy;
    let strategy: PineStrategyMetrics | null = null;
    const trades: PineStrategyTrade[] = [];

    if (rawStrat && typeof rawStrat.initial_capital === "number") {
      const wins = rawStrat.wintrades ?? 0;
      const losses = rawStrat.losstrades ?? 0;
      const evens = rawStrat.eventrades ?? 0;
      const totalClosed = wins + losses + evens;
      const grossProfit = Number((rawStrat.grossprofit ?? 0).toFixed(2));
      const grossLoss = Number(Math.abs(rawStrat.grossloss ?? 0).toFixed(2));
      const profitFactor = grossLoss > 0 ? Number((grossProfit / grossLoss).toFixed(2)) : grossProfit > 0 ? 99 : null;

      strategy = {
        initialCapital: Number((rawStrat.initial_capital ?? 100000).toFixed(2)),
        equity: Number((rawStrat.equity ?? rawStrat.initial_capital ?? 100000).toFixed(2)),
        netProfit: Number((rawStrat.netprofit ?? 0).toFixed(2)),
        grossProfit,
        grossLoss,
        openProfit: Number((rawStrat.openprofit ?? 0).toFixed(2)),
        maxDrawdown: Number((rawStrat.max_drawdown ?? 0).toFixed(2)),
        maxDrawdownPct: Number((rawStrat.max_drawdown_percent_value ?? 0).toFixed(2)),
        winTrades: wins,
        lossTrades: losses,
        evenTrades: evens,
        totalClosedTrades: totalClosed,
        winRatePct: totalClosed > 0 ? Number(((wins / totalClosed) * 100).toFixed(1)) : 0,
        profitFactor,
        sharpeRatio: typeof rawStrat.sharpe_ratio === "number" && Number.isFinite(rawStrat.sharpe_ratio)
          ? Number(rawStrat.sharpe_ratio.toFixed(2))
          : null,
        positionSize: Number((rawStrat.position_size ?? 0).toFixed(6)),
        positionAvgPrice: Number((rawStrat.position_avg_price ?? 0).toFixed(4)),
      };

      for (const t of [...(rawStrat.closedtrades ?? []), ...(rawStrat.opentrades ?? [])]) {
        trades.push({
          id: t.id,
          entryId: t.entry_id ?? "Entry",
          entryPrice: Number((t.entry_price ?? 0).toFixed(4)),
          entryTime: t.entry_time ?? 0,
          ...(t.exit_id ? { exitId: t.exit_id } : {}),
          ...(t.exit_price !== undefined ? { exitPrice: Number(t.exit_price.toFixed(4)) } : {}),
          ...(t.exit_time !== undefined ? { exitTime: t.exit_time } : {}),
          size: Number((t.size ?? 0).toFixed(6)),
          ...(t.profit !== undefined ? { profit: Number(t.profit.toFixed(2)) } : {}),
          status: t.status ?? (t.exit_time ? "closed" : "open"),
        });
      }
    }

    const latestSignal = this.extractLatestSignal(alerts, trades, params.bars);

    const result: PineRunResult = {
      strategyId,
      symbol: params.symbol,
      timeframe: params.timeframe,
      barsEvaluated: params.bars.length,
      durationMs: Number((performance.now() - started).toFixed(1)),
      plots,
      ...(boxes.length > 0 ? { boxes } : {}),
      ...(lines.length > 0 ? { lines } : {}),
      ...(labels.length > 0 ? { labels } : {}),
      ...(tables.length > 0 ? { tables } : {}),
      alerts: alerts.slice(-60),
      strategy,
      trades: trades.slice(-80),
      warnings: (ctx.warnings ?? []).slice(-20).map((w) => ({
        message: String(w?.message ?? ""),
        ...(typeof w?.bar === "number" ? { bar: w.bar } : {}),
      })),
      latestSignal,
    };

    this.lastResult = result;
    return result;
  }

  private extractLatestSignal(
    alerts: PineAlertOutput[],
    trades: PineStrategyTrade[],
    bars: MarketBar[],
  ): PineRunResult["latestSignal"] {
    const lastPrice = bars[bars.length - 1]?.close ?? 0;
    const lastTime = bars[bars.length - 1]?.time ?? Date.now();

    for (let i = alerts.length - 1; i >= 0; i--) {
      const a = alerts[i]!;
      if (a.order) {
        return {
          action: a.order.action,
          price: a.order.price || lastPrice,
          time: a.time || lastTime,
          message: a.message || `${a.order.action.toUpperCase()} ${a.order.id}`,
        };
      }
      const upper = a.message.toUpperCase();
      if (upper.startsWith("BUY") || upper.includes("LONG")) {
        return { action: "buy", price: lastPrice, time: a.time || lastTime, message: a.message };
      }
      if (upper.startsWith("SELL") || upper.includes("SHORT")) {
        return { action: "sell", price: lastPrice, time: a.time || lastTime, message: a.message };
      }
    }

    const lastTrade = trades[trades.length - 1];
    if (lastTrade) {
      return {
        action: lastTrade.size >= 0 ? "buy" : "sell",
        price: lastTrade.entryPrice || lastPrice,
        time: lastTrade.entryTime || lastTime,
        message: `${lastTrade.entryId} @ ${lastTrade.entryPrice}`,
      };
    }
    return null;
  }

  private async scanOnBarClose(symbol: string, timeframe: Timeframe, bars: MarketBar[]): Promise<void> {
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
        const freshAlert = [...res.alerts].reverse().find((a) => a.barIndex >= lastBarIndex - 1);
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
