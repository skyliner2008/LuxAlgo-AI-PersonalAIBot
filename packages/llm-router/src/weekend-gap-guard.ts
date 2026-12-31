/**
 * Weekend-Gap & Pre-Close Illiquidity Guard.
 * Deterministic, stateless, zero imports — strict acyclic DAG.
 * Uses pure UTC epoch arithmetic (1970-01-01 was Thursday, dow=4) so Web TS
 * and KMP commonMain Kotlin match identically to `<= 1e-6` with zero locale/TZ APIs:
 *  - `isReduceOnly` / `isStopExit` exits are always exempt (`1.0x`, `EXIT_EXEMPT`).
 *  - Non-finite or negative `nowMs` fails closed (`INVALID_WEEKEND_INPUT`, `0x`).
 *  - Crypto assets (`BTC`, `ETH`, `SOL`, `*USDT`/`*USDC`/`*BUSD`/`*PERP`) trade 24/7
 *    (`CRYPTO_24_7_CLEAR`, `1.0x`).
 *  - FX / Metals / US-Equities (all non-crypto):
 *    - Friday `19:30 <= UTC < 20:30` -> `PRE_CLOSE_TAPER_HALF` (`taperScale`, default `0.5x`,
 *      capped strictly `<= 1.0x`).
 *    - Friday `>= 20:30 UTC`, all of Saturday, and Sunday `< 22:15 UTC` ->
 *      `WEEKEND_BLOCKED` (`0x`, deterministic `reopensAtMs` = Sunday `22:15:00Z`).
 *    - Sunday `>= 22:15 UTC` through Friday `< 19:30 UTC` -> `CLEAR_FULL` (`1.0x`).
 */

export const WEEKEND_GAP_MS_PER_MIN = 60_000;
export const WEEKEND_GAP_MS_PER_DAY = 86_400_000;
export const WEEKEND_GAP_FRIDAY_TAPER_START_MIN = 19 * 60 + 30; // 1170 (19:30 UTC)
export const WEEKEND_GAP_FRIDAY_BLOCK_START_MIN = 20 * 60 + 30; // 1230 (20:30 UTC)
export const WEEKEND_GAP_SUNDAY_REOPEN_MIN = 22 * 60 + 15; // 1335 (22:15 UTC)
export const WEEKEND_GAP_DEFAULT_TAPER_SCALE = 0.5;

export type WeekendGapAssetClass = "crypto" | "fx" | "metals" | "equity";

export type WeekendGapBand =
  | "EXIT_EXEMPT"
  | "INVALID_WEEKEND_INPUT"
  | "CRYPTO_24_7_CLEAR"
  | "CLEAR_FULL"
  | "PRE_CLOSE_TAPER_HALF"
  | "WEEKEND_BLOCKED";

export type WeekendGapReason =
  | "INVALID_WEEKEND_TIMESTAMP"
  | "WEEKEND_PRE_CLOSE_TAPER"
  | "WEEKEND_MARKET_CLOSED";

export interface WeekendGapInput {
  nowMs: number;
  symbol?: string;
  assetClass?: WeekendGapAssetClass | null;
  taperScale?: number;
  baseRiskMultiplier?: number;
  isReduceOnly?: boolean;
  isStopExit?: boolean;
}

export interface WeekendGapResult {
  allowed: boolean;
  band: WeekendGapBand;
  reason: WeekendGapReason | null;
  assetClass: WeekendGapAssetClass;
  utcDayOfWeek: number;
  minuteOfDayUtc: number;
  scaleFactor: number;
  riskMultiplier: number;
  reopensAtMs: number | null;
  minutesUntilTransition: number;
  exemptedExit: boolean;
}

const CRYPTO_PREFIXES = [
  "BTC",
  "ETH",
  "SOL",
  "BNB",
  "XRP",
  "DOGE",
  "ADA",
  "AVAX",
  "LINK",
  "DOT",
  "MATIC",
  "LTC",
  "SUI",
  "TON",
];

const FX_CODES = new Set(["EUR", "USD", "GBP", "JPY", "CHF", "AUD", "CAD", "NZD"]);

export function resolveWeekendGapAssetClass(
  symbol?: string,
  explicit?: WeekendGapAssetClass | null,
): WeekendGapAssetClass {
  if (explicit === "crypto" || explicit === "fx" || explicit === "metals" || explicit === "equity") {
    return explicit;
  }
  const raw = (typeof symbol === "string" ? symbol : "").trim().toUpperCase();
  const colonIdx = raw.lastIndexOf(":");
  const bare = (colonIdx >= 0 ? raw.slice(colonIdx + 1) : raw).replace(/[^A-Z0-9]/g, "");
  if (bare.length === 0) return "equity";
  if (
    bare.endsWith("USDT") ||
    bare.endsWith("USDC") ||
    bare.endsWith("BUSD") ||
    bare.includes("PERP") ||
    CRYPTO_PREFIXES.some((p) => bare === p || (bare.startsWith(p) && bare.endsWith("USD")))
  ) {
    return "crypto";
  }
  if (
    bare.startsWith("XAU") ||
    bare.startsWith("XAG") ||
    bare.startsWith("XPT") ||
    bare.startsWith("XPD") ||
    bare === "GOLD" ||
    bare === "SILVER"
  ) {
    return "metals";
  }
  if (bare.length === 6 && FX_CODES.has(bare.slice(0, 3)) && FX_CODES.has(bare.slice(3, 6))) {
    return "fx";
  }
  return "equity";
}

export function evaluateWeekendGapGuard(input: WeekendGapInput): WeekendGapResult {
  const safeBase =
    input.baseRiskMultiplier !== undefined &&
    Number.isFinite(input.baseRiskMultiplier) &&
    input.baseRiskMultiplier >= 0
      ? input.baseRiskMultiplier
      : 1.0;
  const safeTaperScale =
    input.taperScale !== undefined && Number.isFinite(input.taperScale) && input.taperScale > 0
      ? Math.min(1.0, input.taperScale)
      : WEEKEND_GAP_DEFAULT_TAPER_SCALE;
  const assetClass = resolveWeekendGapAssetClass(input.symbol, input.assetClass);

  if (input.isReduceOnly === true || input.isStopExit === true) {
    return {
      allowed: true,
      band: "EXIT_EXEMPT",
      reason: null,
      assetClass,
      utcDayOfWeek: -1,
      minuteOfDayUtc: -1,
      scaleFactor: 1.0,
      riskMultiplier: 1.0,
      reopensAtMs: null,
      minutesUntilTransition: 0,
      exemptedExit: true,
    };
  }

  if (!Number.isFinite(input.nowMs) || input.nowMs < 0 || input.nowMs > 8.64e15) {
    return {
      allowed: false,
      band: "INVALID_WEEKEND_INPUT",
      reason: "INVALID_WEEKEND_TIMESTAMP",
      assetClass,
      utcDayOfWeek: -1,
      minuteOfDayUtc: -1,
      scaleFactor: 0,
      riskMultiplier: 0,
      reopensAtMs: null,
      minutesUntilTransition: 0,
      exemptedExit: false,
    };
  }

  const floorMs = Math.floor(input.nowMs);
  const dayIndex = Math.floor(floorMs / WEEKEND_GAP_MS_PER_DAY);
  const utcDayOfWeek = (((dayIndex + 4) % 7) + 7) % 7; // 0=Sun .. 5=Fri, 6=Sat
  const msInDay = floorMs - dayIndex * WEEKEND_GAP_MS_PER_DAY;
  const minuteOfDayUtc = msInDay / WEEKEND_GAP_MS_PER_MIN;

  if (assetClass === "crypto") {
    return {
      allowed: true,
      band: "CRYPTO_24_7_CLEAR",
      reason: null,
      assetClass,
      utcDayOfWeek,
      minuteOfDayUtc,
      scaleFactor: 1.0,
      riskMultiplier: safeBase,
      reopensAtMs: null,
      minutesUntilTransition: 0,
      exemptedExit: false,
    };
  }

  // Friday pre-close taper: 19:30 <= UTC < 20:30
  if (
    utcDayOfWeek === 5 &&
    minuteOfDayUtc >= WEEKEND_GAP_FRIDAY_TAPER_START_MIN &&
    minuteOfDayUtc < WEEKEND_GAP_FRIDAY_BLOCK_START_MIN
  ) {
    return {
      allowed: true,
      band: "PRE_CLOSE_TAPER_HALF",
      reason: "WEEKEND_PRE_CLOSE_TAPER",
      assetClass,
      utcDayOfWeek,
      minuteOfDayUtc,
      scaleFactor: safeTaperScale,
      riskMultiplier: safeBase * safeTaperScale,
      reopensAtMs: null,
      minutesUntilTransition: WEEKEND_GAP_FRIDAY_BLOCK_START_MIN - minuteOfDayUtc,
      exemptedExit: false,
    };
  }

  // Hard weekend entry block: Fri >= 20:30 UTC, all Sat, Sun < 22:15 UTC
  const inFridayClosed = utcDayOfWeek === 5 && minuteOfDayUtc >= WEEKEND_GAP_FRIDAY_BLOCK_START_MIN;
  const inSaturdayClosed = utcDayOfWeek === 6;
  const inSundayClosed = utcDayOfWeek === 0 && minuteOfDayUtc < WEEKEND_GAP_SUNDAY_REOPEN_MIN;
  if (inFridayClosed || inSaturdayClosed || inSundayClosed) {
    const sunDayOffset = utcDayOfWeek === 5 ? 2 : utcDayOfWeek === 6 ? 1 : 0;
    const reopensAtMs =
      (dayIndex + sunDayOffset) * WEEKEND_GAP_MS_PER_DAY +
      WEEKEND_GAP_SUNDAY_REOPEN_MIN * WEEKEND_GAP_MS_PER_MIN;
    return {
      allowed: false,
      band: "WEEKEND_BLOCKED",
      reason: "WEEKEND_MARKET_CLOSED",
      assetClass,
      utcDayOfWeek,
      minuteOfDayUtc,
      scaleFactor: 0,
      riskMultiplier: 0,
      reopensAtMs,
      minutesUntilTransition: (reopensAtMs - floorMs) / WEEKEND_GAP_MS_PER_MIN,
      exemptedExit: false,
    };
  }

  return {
    allowed: true,
    band: "CLEAR_FULL",
    reason: null,
    assetClass,
    utcDayOfWeek,
    minuteOfDayUtc,
    scaleFactor: 1.0,
    riskMultiplier: safeBase,
    reopensAtMs: null,
    minutesUntilTransition: 0,
    exemptedExit: false,
  };
}
