/**
 * Deterministic pre-trade News-Blackout (`±15m` UTC event buffer) and FX Rollover (`21:55–22:05 UTC`)
 * spread-spike exclusion guard, with reduce-only exemption so exits are never trapped.
 * Exact parity with Mobile `SessionBlackoutGuard.kt`.
 */

import { resolveLiquidityAssetClass, type LiquidityAssetClass } from "./risk-guards.js";

export const DEFAULT_NEWS_BLACKOUT_BUFFER_MS = 15 * 60_000;
export const FX_ROLLOVER_BLACKOUT_START_MIN = 21 * 60 + 55; // 21:55 UTC
export const FX_ROLLOVER_BLACKOUT_END_MIN = 22 * 60 + 5;    // 22:05 UTC
const MS_PER_UTC_DAY_SESSION = 86_400_000;
const ROLLOVER_START_MS = FX_ROLLOVER_BLACKOUT_START_MIN * 60_000;
const ROLLOVER_END_MS = FX_ROLLOVER_BLACKOUT_END_MIN * 60_000;

export type SessionBlackoutReason = "NEWS_BLACKOUT_WINDOW" | "FX_ROLLOVER_BLACKOUT";

export interface SessionBlackoutGuardResult {
  allowed: boolean;
  reason: SessionBlackoutReason | null;
  assetClass: LiquidityAssetClass;
  inNewsBlackout: boolean;
  inFxRollover: boolean;
  remainingBlackoutMs: number;
  exemptedReduceOnly: boolean;
}

function utcMsOfDay(timestampMs: number): number {
  return ((timestampMs % MS_PER_UTC_DAY_SESSION) + MS_PER_UTC_DAY_SESSION) % MS_PER_UTC_DAY_SESSION;
}

/** True when `timestampMs` lies within `[21:55:00.000, 22:05:00.000] UTC`. */
export function isInFxRolloverBlackoutWindow(timestampMs: number): boolean {
  if (!Number.isFinite(timestampMs) || timestampMs <= 0) return false;
  const mod = utcMsOfDay(timestampMs);
  return mod >= ROLLOVER_START_MS && mod <= ROLLOVER_END_MS;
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
  const safeNow = Number.isFinite(params.nowMs) && params.nowMs > 0 ? params.nowMs : 0;
  const safeBuffer =
    typeof params.blackoutBufferMs === "number" && Number.isFinite(params.blackoutBufferMs) && params.blackoutBufferMs >= 0
      ? params.blackoutBufferMs
      : DEFAULT_NEWS_BLACKOUT_BUFFER_MS;
  const reduceOnly = params.isReduceOnly === true;

  let inNewsBlackout = false;
  let newsRemainingMs = 0;
  if (safeNow > 0 && params.newsEventTimestampsMs) {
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

  if (reduceOnly) {
    return {
      allowed: true,
      reason: null,
      assetClass,
      inNewsBlackout,
      inFxRollover,
      remainingBlackoutMs: 0,
      exemptedReduceOnly: inNewsBlackout || inFxRollover,
    };
  }
  if (inNewsBlackout) {
    return {
      allowed: false,
      reason: "NEWS_BLACKOUT_WINDOW",
      assetClass,
      inNewsBlackout: true,
      inFxRollover,
      remainingBlackoutMs: newsRemainingMs,
      exemptedReduceOnly: false,
    };
  }
  if (inFxRollover) {
    return {
      allowed: false,
      reason: "FX_ROLLOVER_BLACKOUT",
      assetClass,
      inNewsBlackout: false,
      inFxRollover: true,
      remainingBlackoutMs: rolloverRemainingMs,
      exemptedReduceOnly: false,
    };
  }
  return {
    allowed: true,
    reason: null,
    assetClass,
    inNewsBlackout: false,
    inFxRollover: false,
    remainingBlackoutMs: 0,
    exemptedReduceOnly: false,
  };
}
