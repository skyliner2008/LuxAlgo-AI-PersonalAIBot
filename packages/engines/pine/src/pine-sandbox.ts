export const MAX_SOURCE_BYTES = 1_000_000;
export const HEAVY_SOURCE_THRESHOLD_BYTES = 100_000;
export const DEFAULT_BUILTIN_MAX_LOOPS = 15_000_000;
export const DEFAULT_BUILTIN_TIMEOUT_MS = 45_000;
export const DEFAULT_CUSTOM_MAX_LOOPS = 5_000_000;
export const DEFAULT_CUSTOM_TIMEOUT_MS = 20_000;

export interface PineExecutionBudget {
  effectiveMaxLoops: number;
  effectiveTimeoutMs: number;
  isHeavy: boolean;
}

/**
 * Validates Pine script source against null-byte injection and UTF-8 byte-size overflow
 * (while preserving valid UTF-8 Thai comments & strings).
 */
export function validatePineSourceSecurity(source: string): void {
  if (typeof source !== "string") {
    throw new Error("Pine script source must be a string.");
  }
  if (source.includes("\0")) {
    throw new Error("Pine script must not contain null bytes.");
  }
  const byteLength = Buffer.byteLength(source, "utf8");
  if (byteLength > MAX_SOURCE_BYTES) {
    throw new Error(`Pine script exceeds maximum allowed size (${MAX_SOURCE_BYTES} bytes).`);
  }
}

/**
 * Validates script size & minimum bar count, then computes bounded PineTS
 * execution loop/timeout budgets (stricter defaults for ad-hoc custom scripts).
 */
export function resolvePineExecutionBudget(params: {
  strategyId: string;
  source: string;
  hasCustomSource: boolean;
  barsCount: number;
  maxLoops?: number;
  timeoutMs?: number;
}): PineExecutionBudget {
  validatePineSourceSecurity(params.source);
  if (!Number.isFinite(params.barsCount) || params.barsCount < 5) {
    throw new Error("Need at least 5 bars to evaluate Pine Script.");
  }

  const isAdHocCustom = params.strategyId === "custom" && params.hasCustomSource;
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

  return {
    effectiveMaxLoops,
    effectiveTimeoutMs,
    isHeavy: params.source.length >= HEAVY_SOURCE_THRESHOLD_BYTES,
  };
}

/**
 * Strip non-directive `//` comments and verbose `tooltip="..."` strings from
 * very large Pine scripts (>200 KB) so compilation stays fast & well within
 * memory/AST budgets while preserving exact runtime behavior.
 */
export function compactLargePineSource(source: string): string {
  if (typeof source !== "string") return "";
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

export function disposePineInstance(instance: unknown): void {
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
