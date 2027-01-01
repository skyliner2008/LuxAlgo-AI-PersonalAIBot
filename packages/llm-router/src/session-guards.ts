/**
 * Deterministic pre-trade News-Blackout (`±15m` UTC event buffer), FX Rollover (`21:55–22:05 UTC`)
 * spread-spike exclusion, and Friday pre-close weekend-gap guard (`20:45–22:00 UTC` for FX/Metals/Equities),
 * with reduce-only and 24/7 crypto exemptions so exits are never trapped.
 * Exact parity with Mobile `SessionBlackoutGuard.kt`.
 */

import {
  resolveLiquidityAssetClass,
  resolveUtcSessionDay,
  type LiquidityAssetClass,
} from "./risk-guards.js";

export const DEFAULT_NEWS_BLACKOUT_BUFFER_MS = 15 * 60_000;
export const FX_ROLLOVER_BLACKOUT_START_MIN = 21 * 60 + 55; // 21:55 UTC
export const FX_ROLLOVER_BLACKOUT_END_MIN = 22 * 60 + 5;    // 22:05 UTC
export const FRIDAY_PRE_CLOSE_START_MIN = 20 * 60 + 45;     // 20:45 UTC Friday
export const FRIDAY_PRE_CLOSE_END_MIN = 22 * 60;            // 22:00 UTC Friday
const MS_PER_UTC_DAY_SESSION = 86_400_000;
const ROLLOVER_START_MS = FX_ROLLOVER_BLACKOUT_START_MIN * 60_000;
const ROLLOVER_END_MS = FX_ROLLOVER_BLACKOUT_END_MIN * 60_000;
const FRIDAY_PRE_CLOSE_START_MS = FRIDAY_PRE_CLOSE_START_MIN * 60_000;
const FRIDAY_PRE_CLOSE_END_MS = FRIDAY_PRE_CLOSE_END_MIN * 60_000;

export type SessionBlackoutReason =
  | "NEWS_BLACKOUT_WINDOW"
  | "FX_ROLLOVER_BLACKOUT"
  | "FRIDAY_WEEKEND_GAP_GUARD";

export interface SessionBlackoutGuardResult {
  allowed: boolean;
  reason: SessionBlackoutReason | null;
  assetClass: LiquidityAssetClass;
  inNewsBlackout: boolean;
  inFxRollover: boolean;
  inFridayPreClose: boolean;
  remainingBlackoutMs: number;
  exemptedReduceOnly: boolean;
}

function utcMsOfDay(timestampMs: number): number {
  return ((timestampMs % MS_PER_UTC_DAY_SESSION) + MS_PER_UTC_DAY_SESSION) % MS_PER_UTC_DAY_SESSION;
}

const MAX_EPOCH_MS = 8.64e15;

/** True when `timestampMs` lies within `[21:55:00.000, 22:05:00.000] UTC`. */
export function isInFxRolloverBlackoutWindow(timestampMs: number): boolean {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0 || timestampMs > MAX_EPOCH_MS) return false;
  const mod = utcMsOfDay(timestampMs);
  return mod >= ROLLOVER_START_MS && mod <= ROLLOVER_END_MS;
}

/**
 * True when `timestampMs` lies on UTC Friday within `[20:45:00.000, 22:00:00.000]`.
 * Uses pure epoch day arithmetic (1970-01-01 = Thursday, dow 4; Friday = dow 5).
 */
export function isInFridayPreCloseWindow(timestampMs: number): boolean {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0 || timestampMs > MAX_EPOCH_MS) return false;
  const utcDay = resolveUtcSessionDay(timestampMs);
  const dow = ((utcDay % 7) + 11) % 7;
  if (dow !== 5) return false;
  const mod = utcMsOfDay(timestampMs);
  return mod >= FRIDAY_PRE_CLOSE_START_MS && mod <= FRIDAY_PRE_CLOSE_END_MS;
}

/** Evaluates news-event blackout + FX rollover exclusion with optional reduce-only exemption. */
export function evaluateSessionBlackoutGuard(params: {
  symbol: string;
  nowMs: number;
  newsEventTimestampsMs?: readonly number[];
  blackoutBufferMs?: number;
  isReduceOnly?: boolean;
}): SessionBlackoutGuardResult {
  const assetClass = resolveLiquidityAssetClass(params.symbol);
  const safeNow =
    Number.isFinite(params.nowMs) && params.nowMs > 0 && params.nowMs <= MAX_EPOCH_MS
      ? params.nowMs
      : 0;
  const safeBuffer =
    typeof params.blackoutBufferMs === "number" && Number.isFinite(params.blackoutBufferMs) && params.blackoutBufferMs >= 0
      ? params.blackoutBufferMs
      : DEFAULT_NEWS_BLACKOUT_BUFFER_MS;
  const reduceOnly = params.isReduceOnly === true;

  let inNewsBlackout = false;
  let newsRemainingMs = 0;
  if (safeNow > 0 && Array.isArray(params.newsEventTimestampsMs)) {
    for (const evtMs of params.newsEventTimestampsMs) {
      if (!Number.isFinite(evtMs) || evtMs <= 0) continue;
      if (Math.abs(safeNow - evtMs) <= safeBuffer) {
        inNewsBlackout = true;
        const rem = Math.max(0, evtMs + safeBuffer - safeNow);
        if (rem > newsRemainingMs) newsRemainingMs = rem;
      }
    }
  }

  const inFxRollover = assetClass === "fx" && isInFxRolloverBlackoutWindow(safeNow);
  const rolloverRemainingMs = inFxRollover ? Math.max(0, ROLLOVER_END_MS - utcMsOfDay(safeNow)) : 0;
  const inFridayPreClose = assetClass !== "crypto" && isInFridayPreCloseWindow(safeNow);
  const fridayRemainingMs = inFridayPreClose ? Math.max(0, FRIDAY_PRE_CLOSE_END_MS - utcMsOfDay(safeNow)) : 0;

  if (reduceOnly) {
    return {
      allowed: true,
      reason: null,
      assetClass,
      inNewsBlackout,
      inFxRollover,
      inFridayPreClose,
      remainingBlackoutMs: 0,
      exemptedReduceOnly: inNewsBlackout || inFxRollover || inFridayPreClose,
    };
  }
  if (inNewsBlackout) {
    return {
      allowed: false,
      reason: "NEWS_BLACKOUT_WINDOW",
      assetClass,
      inNewsBlackout: true,
      inFxRollover,
      inFridayPreClose,
      remainingBlackoutMs: newsRemainingMs,
      exemptedReduceOnly: false,
    };
  }
  // Check FX rollover before Friday pre-close so Friday 21:55–22:00Z FX reports the longer 22:05Z unlock.
  if (inFxRollover) {
    return {
      allowed: false,
      reason: "FX_ROLLOVER_BLACKOUT",
      assetClass,
      inNewsBlackout: false,
      inFxRollover: true,
      inFridayPreClose,
      remainingBlackoutMs: rolloverRemainingMs,
      exemptedReduceOnly: false,
    };
  }
  if (inFridayPreClose) {
    return {
      allowed: false,
      reason: "FRIDAY_WEEKEND_GAP_GUARD",
      assetClass,
      inNewsBlackout: false,
      inFxRollover: false,
      inFridayPreClose: true,
      remainingBlackoutMs: fridayRemainingMs,
      exemptedReduceOnly: false,
    };
  }
  return {
    allowed: true,
    reason: null,
    assetClass,
    inNewsBlackout: false,
    inFxRollover: false,
    inFridayPreClose: false,
    remainingBlackoutMs: 0,
    exemptedReduceOnly: false,
  };
}

export const DEFAULT_MAX_DAILY_TRADES = 12;
export const DEFAULT_DAILY_PROFIT_TARGET_PCT = 3.0;

export type DailyActivityLockReason = "DAILY_MAX_TRADES_REACHED" | "DAILY_PROFIT_TARGET_LOCKED";

export interface DailyActivityLockResult {
  allowed: boolean;
  reason: DailyActivityLockReason | null;
  tradesToday: number;
  maxDailyTrades: number;
  remainingTrades: number;
  dailyReturnPct: number;
  profitTargetPct: number | null;
  utcDayIndex: number;
  exemptedReduceOnly: boolean;
}

/**
 * Portfolio-wide daily max-trade count (`12`/UTC day) and optional daily profit-target lockout
 * (`+3%` equity lock protecting funded gains, with `reduceOnly` closes always exempted).
 * Exact parity with Mobile `SessionBlackoutGuard.kt`.
 */
export function evaluateDailyTradeCapAndProfitLock(params: {
  equity: number;
  dailyStartEquity: number;
  dailyTradeTimestampsMs: readonly number[];
  nowMs: number;
  maxDailyTrades?: number;
  profitTargetPct?: number | null;
  isReduceOnly?: boolean;
}): DailyActivityLockResult {
  const maxTrades =
    typeof params.maxDailyTrades === "number" && Number.isFinite(params.maxDailyTrades) && params.maxDailyTrades >= 1
      ? Math.floor(params.maxDailyTrades)
      : DEFAULT_MAX_DAILY_TRADES;
  const targetPct =
    params.profitTargetPct === null
      ? null
      : typeof params.profitTargetPct === "number" && Number.isFinite(params.profitTargetPct)
        ? params.profitTargetPct > 0
          ? params.profitTargetPct
          : null
        : DEFAULT_DAILY_PROFIT_TARGET_PCT;

  const utcDayIndex = resolveUtcSessionDay(params.nowMs);
  let tradesToday = 0;
  if (Array.isArray(params.dailyTradeTimestampsMs)) {
    for (const ts of params.dailyTradeTimestampsMs) {
      if (Number.isFinite(ts) && ts > 0 && ts <= MAX_EPOCH_MS && resolveUtcSessionDay(ts) === utcDayIndex) {
        tradesToday += 1;
      }
    }
  }
  const remainingTrades = Math.max(0, maxTrades - tradesToday);
  const dailyReturnPct =
    Number.isFinite(params.equity) && Number.isFinite(params.dailyStartEquity) && params.dailyStartEquity > 0
      ? ((params.equity - params.dailyStartEquity) / params.dailyStartEquity) * 100.0
      : 0.0;

  const profitLocked = targetPct !== null && dailyReturnPct + 1e-9 >= targetPct;
  const capReached = tradesToday >= maxTrades;
  const reduceOnly = params.isReduceOnly === true;

  if (reduceOnly) {
    return {
      allowed: true,
      reason: null,
      tradesToday,
      maxDailyTrades: maxTrades,
      remainingTrades,
      dailyReturnPct,
      profitTargetPct: targetPct,
      utcDayIndex,
      exemptedReduceOnly: profitLocked || capReached,
    };
  }
  if (profitLocked) {
    return {
      allowed: false,
      reason: "DAILY_PROFIT_TARGET_LOCKED",
      tradesToday,
      maxDailyTrades: maxTrades,
      remainingTrades,
      dailyReturnPct,
      profitTargetPct: targetPct,
      utcDayIndex,
      exemptedReduceOnly: false,
    };
  }
  if (capReached) {
    return {
      allowed: false,
      reason: "DAILY_MAX_TRADES_REACHED",
      tradesToday,
      maxDailyTrades: maxTrades,
      remainingTrades,
      dailyReturnPct,
      profitTargetPct: targetPct,
      utcDayIndex,
      exemptedReduceOnly: false,
    };
  }
  return {
    allowed: true,
    reason: null,
    tradesToday,
    maxDailyTrades: maxTrades,
    remainingTrades,
    dailyReturnPct,
    profitTargetPct: targetPct,
    utcDayIndex,
    exemptedReduceOnly: false,
  };
}
