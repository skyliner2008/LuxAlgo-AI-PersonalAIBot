/**
 * Session-Open Auction & Daily FX Rollover Illiquidity Guard.
 * Protects entries against:
 *  1. Daily FX / Metals rollover spread-blowout (`21:55–22:15 UTC` hard block `0x`,
 *     ±5m outer buffer taper `0.5x`: `21:50–21:55` & `22:15–22:20 UTC`).
 *  2. US Equity opening-auction whipsaws (`09:30–09:35 ET` hard block `0x`,
 *     post-open buffer taper `0.5x`: `09:35–09:40 ET`, Mon–Fri, pure DST math).
 * Crypto is exempt 24/7; `isReduceOnly` and `isStopExit` exits are always exempt (`1.0x`).
 * Exact `<= 1e-6` parity with Mobile `state/RolloverAuctionGuard.kt`.
 */

export const ROLLOVER_GUARD_DEFAULT_TAPER_MULTIPLIER = 0.5;
export const FX_ROLLOVER_START_MIN_UTC = 21 * 60 + 55; // 21:55 UTC
export const FX_ROLLOVER_END_MIN_UTC = 22 * 60 + 15;   // 22:15 UTC
export const FX_ROLLOVER_DEFAULT_BUFFER_MIN = 5;
export const EQUITY_OPEN_START_MIN_ET = 9 * 60 + 30;   // 09:30 ET
export const EQUITY_OPEN_END_MIN_ET = 9 * 60 + 35;     // 09:35 ET
export const EQUITY_OPEN_DEFAULT_POST_BUFFER_MIN = 5;

const MS_PER_MIN = 60_000;
const MS_PER_HOUR = 3_600_000;
const MS_PER_DAY = 86_400_000;

export type RolloverAssetClass = "fx" | "metals" | "equity" | "crypto";
export type RolloverAuctionBand = "EXIT_EXEMPT" | "HARD_BLOCK" | "BUFFER_TAPER" | "CLEAR";
export type RolloverAuctionReason =
  | "FX_ROLLOVER_ILLIQUIDITY_BLOCK"
  | "FX_ROLLOVER_BUFFER_TAPER"
  | "EQUITY_OPEN_AUCTION_BLOCK"
  | "EQUITY_OPEN_AUCTION_TAPER";

export interface RolloverAuctionGuardInput {
  assetClass: RolloverAssetClass | string;
  nowMs: number;
  baseRiskMultiplier?: number;
  taperMultiplier?: number;
  fxBufferMin?: number;
  equityPostBufferMin?: number;
  isReduceOnly?: boolean;
  isStopExit?: boolean;
}

export interface RolloverAuctionGuardResult {
  assetClass: RolloverAssetClass;
  allowed: boolean;
  band: RolloverAuctionBand;
  reason: RolloverAuctionReason | null;
  inHardBlock: boolean;
  inBufferTaper: boolean;
  isUsEasternDst: boolean;
  taperApplied: boolean;
  exemptedExit: boolean;
  remainingWindowMs: number;
  riskMultiplier: number;
}

const ROLLOVER_HIDDEN_CHARS_RE = /[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]+/g;

function normalizeAssetClass(raw: string): RolloverAssetClass {
  const c = (typeof raw === "string" ? raw : "").replace(ROLLOVER_HIDDEN_CHARS_RE, "").trim().toLowerCase();
  if (c === "fx" || c === "metals" || c === "equity" || c === "crypto") return c;
  return "equity";
}

function floorDiv(a: number, b: number): number {
  return Math.floor(a / b);
}

/** Howard Hinnant `days_from_civil` (UTC epoch days, 1970-01-01 = 0). */
function daysFromCivil(year: number, month: number, day: number): number {
  const y = month <= 2 ? year - 1 : year;
  const era = floorDiv(y, 400);
  const yoe = y - era * 400;
  const mPrime = month + (month > 2 ? -3 : 9);
  const doy = floorDiv(153 * mPrime + 2, 5) + day - 1;
  const doe = yoe * 365 + floorDiv(yoe, 4) - floorDiv(yoe, 100) + doy;
  return era * 146097 + doe - 719468;
}

/** Howard Hinnant `civil_from_days` returning UTC year only (for DST bounds). */
function yearFromDays(epochDay: number): number {
  const z = epochDay + 719468;
  const era = floorDiv(z, 146097);
  const doe = z - era * 146097;
  const yoe = floorDiv(doe - floorDiv(doe, 1460) + floorDiv(doe, 36524) - floorDiv(doe, 146096), 365);
  const y = yoe + era * 400;
  const doy = doe - (365 * yoe + floorDiv(yoe, 4) - floorDiv(yoe, 100));
  const mp = floorDiv(5 * doy + 2, 153);
  const m = mp + (mp < 10 ? 3 : -9);
  return y + (m <= 2 ? 1 : 0);
}

function dayOfWeekFromEpochDay(epochDay: number): number {
  // 0 = Sunday, 1 = Monday, ..., 6 = Saturday (1970-01-01 = Thursday = 4)
  return ((epochDay % 7) + 11) % 7;
}

function nthSundayEpochDay(year: number, month: number, n: number): number {
  const firstDay = daysFromCivil(year, month, 1);
  const firstDow = dayOfWeekFromEpochDay(firstDay);
  const toFirstSun = (7 - firstDow) % 7;
  return firstDay + toFirstSun + (n - 1) * 7;
}

/** Pure deterministic US Eastern DST check (2nd Sun Mar 07:00 UTC to 1st Sun Nov 06:00 UTC). */
export function isUsEasternDstUtc(timestampMs: number): boolean {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) return false;
  const utcDay = floorDiv(timestampMs, MS_PER_DAY);
  const year = yearFromDays(utcDay);
  const dstStartMs = nthSundayEpochDay(year, 3, 2) * MS_PER_DAY + 7 * MS_PER_HOUR;
  const dstEndMs = nthSundayEpochDay(year, 11, 1) * MS_PER_DAY + 6 * MS_PER_HOUR;
  return timestampMs >= dstStartMs && timestampMs < dstEndMs;
}

export function evaluateRolloverAuctionGuard(input: RolloverAuctionGuardInput): RolloverAuctionGuardResult {
  const assetClass = normalizeAssetClass(input.assetClass);
  const safeNow = Number.isFinite(input.nowMs) && input.nowMs > 0 ? input.nowMs : 0;
  const safeBase =
    input.baseRiskMultiplier !== undefined &&
    Number.isFinite(input.baseRiskMultiplier) &&
    input.baseRiskMultiplier >= 0
      ? input.baseRiskMultiplier
      : 1;
  const safeTaperMult =
    input.taperMultiplier !== undefined &&
    Number.isFinite(input.taperMultiplier) &&
    input.taperMultiplier > 0 &&
    input.taperMultiplier <= 1
      ? input.taperMultiplier
      : ROLLOVER_GUARD_DEFAULT_TAPER_MULTIPLIER;
  const fxBufMin =
    input.fxBufferMin !== undefined && Number.isFinite(input.fxBufferMin) && input.fxBufferMin >= 0
      ? input.fxBufferMin
      : FX_ROLLOVER_DEFAULT_BUFFER_MIN;
  const eqPostBufMin =
    input.equityPostBufferMin !== undefined &&
    Number.isFinite(input.equityPostBufferMin) &&
    input.equityPostBufferMin >= 0
      ? input.equityPostBufferMin
      : EQUITY_OPEN_DEFAULT_POST_BUFFER_MIN;
  const isExit = input.isReduceOnly === true || input.isStopExit === true;
  const isDst = safeNow > 0 ? isUsEasternDstUtc(safeNow) : false;

  let inHardBlock = false;
  let inBufferTaper = false;
  let remainingWindowMs = 0;
  let blockReason: RolloverAuctionReason | null = null;
  let taperReason: RolloverAuctionReason | null = null;

  if (safeNow > 0 && assetClass !== "crypto") {
    if (assetClass === "fx" || assetClass === "metals") {
      const utcMsOfDay = ((safeNow % MS_PER_DAY) + MS_PER_DAY) % MS_PER_DAY;
      const startMs = FX_ROLLOVER_START_MIN_UTC * MS_PER_MIN;
      const endMs = FX_ROLLOVER_END_MIN_UTC * MS_PER_MIN;
      const preStartMs = startMs - fxBufMin * MS_PER_MIN;
      const postEndMs = endMs + fxBufMin * MS_PER_MIN;
      if (utcMsOfDay >= startMs && utcMsOfDay <= endMs) {
        inHardBlock = true;
        blockReason = "FX_ROLLOVER_ILLIQUIDITY_BLOCK";
        remainingWindowMs = Math.max(0, endMs - utcMsOfDay);
      } else if (fxBufMin > 0 && utcMsOfDay >= preStartMs && utcMsOfDay <= postEndMs) {
        inBufferTaper = true;
        taperReason = "FX_ROLLOVER_BUFFER_TAPER";
        remainingWindowMs =
          utcMsOfDay < startMs
            ? Math.max(0, startMs - utcMsOfDay)
            : Math.max(0, postEndMs - utcMsOfDay);
      }
    } else if (assetClass === "equity") {
      const etMs = safeNow - (isDst ? 4 : 5) * MS_PER_HOUR;
      const etDay = floorDiv(etMs, MS_PER_DAY);
      const etDow = dayOfWeekFromEpochDay(etDay);
      if (etDow >= 1 && etDow <= 5) {
        const etMsOfDay = ((etMs % MS_PER_DAY) + MS_PER_DAY) % MS_PER_DAY;
        const startMs = EQUITY_OPEN_START_MIN_ET * MS_PER_MIN;
        const endMs = EQUITY_OPEN_END_MIN_ET * MS_PER_MIN;
        const postEndMs = endMs + eqPostBufMin * MS_PER_MIN;
        if (etMsOfDay >= startMs && etMsOfDay <= endMs) {
          inHardBlock = true;
          blockReason = "EQUITY_OPEN_AUCTION_BLOCK";
          remainingWindowMs = Math.max(0, endMs - etMsOfDay);
        } else if (eqPostBufMin > 0 && etMsOfDay > endMs && etMsOfDay <= postEndMs) {
          inBufferTaper = true;
          taperReason = "EQUITY_OPEN_AUCTION_TAPER";
          remainingWindowMs = Math.max(0, postEndMs - etMsOfDay);
        }
      }
    }
  }

  if (isExit) {
    return {
      assetClass,
      allowed: true,
      band: "EXIT_EXEMPT",
      reason: null,
      inHardBlock,
      inBufferTaper,
      isUsEasternDst: isDst,
      taperApplied: false,
      exemptedExit: true,
      remainingWindowMs,
      riskMultiplier: 1,
    };
  }
  if (inHardBlock) {
    return {
      assetClass,
      allowed: false,
      band: "HARD_BLOCK",
      reason: blockReason,
      inHardBlock: true,
      inBufferTaper: false,
      isUsEasternDst: isDst,
      taperApplied: false,
      exemptedExit: false,
      remainingWindowMs,
      riskMultiplier: 0,
    };
  }
  if (inBufferTaper) {
    return {
      assetClass,
      allowed: true,
      band: "BUFFER_TAPER",
      reason: taperReason,
      inHardBlock: false,
      inBufferTaper: true,
      isUsEasternDst: isDst,
      taperApplied: true,
      exemptedExit: false,
      remainingWindowMs,
      riskMultiplier: safeBase * safeTaperMult,
    };
  }
  return {
    assetClass,
    allowed: true,
    band: "CLEAR",
    reason: null,
    inHardBlock: false,
    inBufferTaper: false,
    isUsEasternDst: isDst,
    taperApplied: false,
    exemptedExit: false,
    remainingWindowMs: 0,
    riskMultiplier: safeBase,
  };
}
