import type { Context } from "hono";
import type { AutonomyMode, Timeframe } from "@luxalgo-ai/shared";
import type { TradingViewMarket } from "@luxalgo-ai/engine-market-feed";

export class HttpValidationError extends Error {
  readonly status = 400;
  constructor(message: string) {
    super(message);
    this.name = "HttpValidationError";
  }
}

export const VALID_TIMEFRAMES = new Set<Timeframe>(["1m", "5m", "15m", "1h", "4h", "1d"]);
export const VALID_AUTONOMY_MODES = new Set<AutonomyMode>(["full-auto", "co-pilot", "paused"]);
export const VALID_TV_MARKETS = new Set<TradingViewMarket>([
  "america",
  "thailand",
  "crypto",
  "forex",
  "cfd",
  "global",
]);

const SYMBOL_REGEX = /^[A-Z0-9._:/\-!]{1,32}$/;
const ENTITY_ID_REGEX = /^[A-Za-z0-9._:\-]{1,128}$/;

export async function readJsonObject(
  c: Context,
  opts: { allowEmpty?: boolean; maxBytes?: number } = {},
): Promise<Record<string, unknown>> {
  const maxBytes = opts.maxBytes ?? 512_000;
  const contentLength = Number(c.req.header("content-length") ?? "");
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    throw new HttpValidationError(`Request payload exceeds ${maxBytes} bytes limit.`);
  }
  const raw = await c.req.text();
  if (Buffer.byteLength(raw, "utf8") > maxBytes) {
    throw new HttpValidationError(`Request payload exceeds ${maxBytes} bytes limit.`);
  }
  if (!raw.trim()) {
    if (opts.allowEmpty) return {};
    throw new HttpValidationError("Request body must be valid JSON object.");
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new HttpValidationError("Malformed JSON request body.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new HttpValidationError("Request body must be a JSON object.");
  }
  return parsed as Record<string, unknown>;
}

export function parseBoundedInt(
  raw: string | undefined,
  field: string,
  opts: { defaultValue: number; min: number; max: number },
): number {
  if (raw === undefined || raw.trim() === "") return opts.defaultValue;
  const num = Number(raw);
  if (!Number.isFinite(num) || !Number.isInteger(num)) {
    throw new HttpValidationError(`${field} must be an integer between ${opts.min} and ${opts.max}.`);
  }
  if (num < opts.min || num > opts.max) {
    throw new HttpValidationError(`${field} must be between ${opts.min} and ${opts.max}.`);
  }
  return num;
}

export function parseOptionalFiniteNumber(
  raw: unknown,
  field: string,
  opts: { min?: number; max?: number; positive?: boolean; integer?: boolean } = {},
): number | undefined {
  if (raw === undefined || raw === null || raw === "") return undefined;
  const num = typeof raw === "number" ? raw : Number(raw);
  if (!Number.isFinite(num)) {
    throw new HttpValidationError(`${field} must be a finite number.`);
  }
  if (opts.integer && !Number.isInteger(num)) {
    throw new HttpValidationError(`${field} must be an integer.`);
  }
  if (opts.positive && num <= 0) {
    throw new HttpValidationError(`${field} must be greater than 0.`);
  }
  if (opts.min !== undefined && num < opts.min) {
    throw new HttpValidationError(`${field} must be >= ${opts.min}.`);
  }
  if (opts.max !== undefined && num > opts.max) {
    throw new HttpValidationError(`${field} must be <= ${opts.max}.`);
  }
  return num;
}

export function validateSymbol(raw: unknown, field = "symbol"): string {
  if (typeof raw !== "string") {
    throw new HttpValidationError(`${field} must be a non-empty string.`);
  }
  const norm = raw.trim().toUpperCase();
  if (!SYMBOL_REGEX.test(norm) || norm.includes("..")) {
    throw new HttpValidationError(`Invalid ${field}: "${raw.slice(0, 40)}".`);
  }
  return norm;
}

export function validateOptionalSymbol(raw: unknown, fallback: string, field = "symbol"): string {
  if (raw === undefined || raw === null || (typeof raw === "string" && raw.trim() === "")) {
    return fallback.toUpperCase();
  }
  return validateSymbol(raw, field);
}

export function validateEntityId(raw: string | undefined, field = "id"): string {
  if (typeof raw !== "string") {
    throw new HttpValidationError(`${field} is required.`);
  }
  const clean = raw.trim();
  if (!ENTITY_ID_REGEX.test(clean) || clean.includes("..")) {
    throw new HttpValidationError(`Invalid ${field}.`);
  }
  return clean;
}

export function validateTimeframe(raw: unknown, fallback: Timeframe): Timeframe {
  if (raw === undefined || raw === null || raw === "") return fallback;
  if (typeof raw !== "string" || !VALID_TIMEFRAMES.has(raw as Timeframe)) {
    throw new HttpValidationError(`Invalid timeframe: "${String(raw)}".`);
  }
  return raw as Timeframe;
}

export function validateAutonomyMode(raw: unknown): AutonomyMode {
  if (typeof raw !== "string" || !VALID_AUTONOMY_MODES.has(raw as AutonomyMode)) {
    throw new HttpValidationError(`Invalid autonomy mode: "${String(raw)}".`);
  }
  return raw as AutonomyMode;
}

export function validateTvMarket(raw: string | undefined, allowAll: true): TradingViewMarket | "all";
export function validateTvMarket(raw: string | undefined, allowAll: false): Exclude<TradingViewMarket, "global">;
export function validateTvMarket(raw: string | undefined, allowAll: boolean): TradingViewMarket | "all" {
  const clean = (raw ?? (allowAll ? "all" : "america")).trim().toLowerCase();
  if (allowAll && clean === "all") return "all";
  if (!VALID_TV_MARKETS.has(clean as TradingViewMarket)) {
    throw new HttpValidationError(`Invalid market: "${clean.slice(0, 32)}".`);
  }
  if (!allowAll && clean === "global") {
    throw new HttpValidationError(`Screener market cannot be "global".`);
  }
  return clean as TradingViewMarket;
}
