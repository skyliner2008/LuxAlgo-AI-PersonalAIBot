/**
 * Intraday HWM drawdown throttle, timeframe-scaled quote freshness guard, and
 * max-hold / time-stop exit helpers extracted from `risk-guards.ts` (Wave 74, Cycle 429)
 * with zero public API breakages.
 */

export const INTRADAY_THROTTLE_TRIGGER_RATIO = 0.5;
export const INTRADAY_THROTTLE_RISK_MULTIPLIER = 0.5;
export const MS_PER_UTC_DAY = 86_400_000;

export type IntradayThrottleMode = "normal" | "throttled" | "locked";

export interface IntradayHwmThrottleResult {
  sessionUtcDay: number;
  previousSessionUtcDay: number;
  sessionReset: boolean;
  effectiveIntradayHwm: number;
  intradayDrawdownUsd: number;
  dailyLimitUsd: number;
  throttleTriggerUsd: number;
  drawdownPctOfDailyLimit: number;
  riskMultiplier: number;
  effectiveRiskPerTradePct: number;
  mode: IntradayThrottleMode;
  throttled: boolean;
  locked: boolean;
}

/**
 * Deterministic UTC session day index (`floor(timestampMs / 86_400_000)`).
 */
export function resolveUtcSessionDay(timestampMs: number): number {
  if (!Number.isFinite(timestampMs)) return 0;
  return Math.floor(timestampMs / MS_PER_UTC_DAY);
}

/**
 * Intraday High-Water-Mark drawdown throttle & UTC session recovery guard
 * (exact `<= 1e-6` parity with Mobile `QuantPaperEngine.evaluateIntradayHwmThrottle`).
 * - Auto-halves `riskPerTradePct` (`0.5x`) once intraday drawdown from session HWM reaches `50%` of daily limit.
 * - Locks new risk (`0.0x`) once intraday drawdown reaches `100%` of daily limit.
 * - Resets HWM & restores `1.0x` risk cleanly when advancing into a new UTC session day.
 */
export function evaluateIntradayHwmThrottle(params: {
  equity: number;
  intradayHighWaterMark: number;
  dailyLossLimitUsd?: number;
  baseRiskPerTradePct: number;
  sessionStartMs: number;
  nowMs: number;
  triggerRatio?: number;
  throttleRiskMultiplier?: number;
}): IntradayHwmThrottleResult {
  const {
    equity,
    intradayHighWaterMark,
    dailyLossLimitUsd = 5_000,
    baseRiskPerTradePct,
    sessionStartMs,
    nowMs,
    triggerRatio = INTRADAY_THROTTLE_TRIGGER_RATIO,
    throttleRiskMultiplier = INTRADAY_THROTTLE_RISK_MULTIPLIER,
  } = params;

  const safeEquity = Number.isFinite(equity) ? Math.max(0, equity) : 0;
  const safePrevHwm = Number.isFinite(intradayHighWaterMark) ? Math.max(0, intradayHighWaterMark) : safeEquity;
  const safeDailyLimit = Number.isFinite(dailyLossLimitUsd) && dailyLossLimitUsd > 0 ? dailyLossLimitUsd : 0;
  const safeBaseRiskPct = Number.isFinite(baseRiskPerTradePct) && baseRiskPerTradePct > 0 ? baseRiskPerTradePct : 0;
  const safeTriggerRatio =
    Number.isFinite(triggerRatio) && triggerRatio > 0 && triggerRatio <= 1
      ? triggerRatio
      : INTRADAY_THROTTLE_TRIGGER_RATIO;
  const safeThrottleMult =
    Number.isFinite(throttleRiskMultiplier) && throttleRiskMultiplier >= 0 && throttleRiskMultiplier <= 1
      ? throttleRiskMultiplier
      : INTRADAY_THROTTLE_RISK_MULTIPLIER;

  const sessionUtcDay = resolveUtcSessionDay(nowMs);
  const previousSessionUtcDay = resolveUtcSessionDay(sessionStartMs);
  const sessionReset = sessionUtcDay > previousSessionUtcDay;
  const throttleTriggerUsd = safeDailyLimit * safeTriggerRatio;

  if (sessionReset) {
    return {
      sessionUtcDay,
      previousSessionUtcDay,
      sessionReset: true,
      effectiveIntradayHwm: safeEquity,
      intradayDrawdownUsd: 0,
      dailyLimitUsd: safeDailyLimit,
      throttleTriggerUsd,
      drawdownPctOfDailyLimit: 0,
      riskMultiplier: 1.0,
      effectiveRiskPerTradePct: safeBaseRiskPct,
      mode: "normal",
      throttled: false,
      locked: false,
    };
  }

  const effectiveIntradayHwm = Math.max(safeEquity, safePrevHwm);
  const intradayDrawdownUsd = Math.max(0, effectiveIntradayHwm - safeEquity);
  const drawdownPctOfDailyLimit = safeDailyLimit > 0 ? (intradayDrawdownUsd / safeDailyLimit) * 100 : 0;

  let mode: IntradayThrottleMode = "normal";
  let riskMultiplier = 1.0;
  if (safeDailyLimit > 0 && intradayDrawdownUsd >= safeDailyLimit - 1e-9) {
    mode = "locked";
    riskMultiplier = 0.0;
  } else if (safeDailyLimit > 0 && intradayDrawdownUsd >= throttleTriggerUsd - 1e-9) {
    mode = "throttled";
    riskMultiplier = safeThrottleMult;
  }

  return {
    sessionUtcDay,
    previousSessionUtcDay,
    sessionReset: false,
    effectiveIntradayHwm,
    intradayDrawdownUsd,
    dailyLimitUsd: safeDailyLimit,
    throttleTriggerUsd,
    drawdownPctOfDailyLimit,
    riskMultiplier,
    effectiveRiskPerTradePct: safeBaseRiskPct * riskMultiplier,
    mode,
    throttled: mode !== "normal",
    locked: mode === "locked",
  };
}

export const STALE_QUOTE_MAX_AGE_1M_MS = 90_000;
export const STALE_QUOTE_MAX_AGE_15M_MS = 300_000;
export const STALE_QUOTE_MAX_AGE_1H_MS = 900_000;
export const DEFAULT_MAX_FUTURE_QUOTE_SKEW_MS = 30_000;

export type QuoteFreshnessReason =
  | "MISSING_QUOTE_TIMESTAMP"
  | "FUTURE_QUOTE_CLOCK_SKEW"
  | "STALE_QUOTE_REJECTED";

export interface QuoteFreshnessGuardResult {
  allowed: boolean;
  reason: QuoteFreshnessReason | null;
  timeframe: string;
  ageMs: number | null;
  maxAgeMs: number;
}

/**
 * Resolves timeframe-scaled maximum quote freshness age in milliseconds
 * (exact parity with Mobile `QuantPaperEngine.resolveMaxQuoteAgeMs`):
 * `1m -> 90s`, `15m -> 5m`, `1h -> 15m`.
 */
export function resolveMaxQuoteAgeMs(timeframe: string): number {
  switch (timeframe.trim().toLowerCase()) {
    case "1m":
      return STALE_QUOTE_MAX_AGE_1M_MS;
    case "3m":
      return 180_000;
    case "5m":
      return 210_000;
    case "15m":
      return STALE_QUOTE_MAX_AGE_15M_MS;
    case "30m":
      return 600_000;
    case "1h":
    case "60m":
      return STALE_QUOTE_MAX_AGE_1H_MS;
    case "2h":
    case "120m":
      return 1_800_000;
    case "4h":
    case "240m":
      return 3_600_000;
    case "1d":
    case "d":
      return 14_400_000;
    case "1w":
    case "w":
      return 86_400_000;
    default:
      return STALE_QUOTE_MAX_AGE_15M_MS;
  }
}

/**
 * Deterministic stale-quote freshness reject guard before 4-Agent / Auto-Bot signal execution
 * (exact parity with Mobile `QuantPaperEngine.evaluateQuoteFreshnessGuard`).
 */
export function evaluateQuoteFreshnessGuard(params: {
  timeframe: string;
  quoteTimestampMs: number | null | undefined;
  nowMs: number;
  maxFutureSkewMs?: number;
  maxAgeMsOverride?: number | null;
}): QuoteFreshnessGuardResult {
  const timeframe = params.timeframe.trim().toLowerCase();
  const maxAgeMs =
    typeof params.maxAgeMsOverride === "number" &&
    Number.isFinite(params.maxAgeMsOverride) &&
    params.maxAgeMsOverride > 0
      ? params.maxAgeMsOverride
      : resolveMaxQuoteAgeMs(timeframe);
  const skewCap =
    typeof params.maxFutureSkewMs === "number" &&
    Number.isFinite(params.maxFutureSkewMs) &&
    params.maxFutureSkewMs >= 0
      ? params.maxFutureSkewMs
      : DEFAULT_MAX_FUTURE_QUOTE_SKEW_MS;

  const qTs = params.quoteTimestampMs;
  if (
    typeof qTs !== "number" ||
    !Number.isFinite(qTs) ||
    qTs <= 0 ||
    !Number.isFinite(params.nowMs) ||
    params.nowMs <= 0
  ) {
    return { allowed: false, reason: "MISSING_QUOTE_TIMESTAMP", timeframe, ageMs: null, maxAgeMs };
  }

  const ageMs = params.nowMs - qTs;
  if (ageMs < -skewCap) {
    return { allowed: false, reason: "FUTURE_QUOTE_CLOCK_SKEW", timeframe, ageMs, maxAgeMs };
  }
  if (ageMs > maxAgeMs) {
    return { allowed: false, reason: "STALE_QUOTE_REJECTED", timeframe, ageMs, maxAgeMs };
  }
  return { allowed: true, reason: null, timeframe, ageMs, maxAgeMs };
}

export const DEFAULT_MAX_HOLD_1M_MS = 1_800_000;
export const DEFAULT_MAX_HOLD_15M_MS = 14_400_000;
export const DEFAULT_MAX_HOLD_1H_MS = 86_400_000;
export const DEFAULT_MAX_HOLD_4H_MS = 345_600_000;
export const DEFAULT_MAX_HOLD_1D_MS = 1_209_600_000;

export type TimeStopExitReason = "TIME_STOP_EXPIRED";

export interface TimeStopExitResult {
  shouldExit: boolean;
  reason: TimeStopExitReason | null;
  heldMs: number | null;
  maxHoldMs: number | null;
  remainingMs: number | null;
  progressExempt: boolean;
}

/**
 * Resolves default timeframe-scaled max hold window in milliseconds
 * (exact parity with Mobile `QuantPaperEngine.resolveDefaultMaxHoldMs`):
 * `1m->30m`, `15m->4h`, `1h->24h`, `4h->96h`, `1d->14d`.
 */
export function resolveDefaultMaxHoldMs(timeframe: string): number {
  switch (timeframe.trim().toLowerCase()) {
    case "1m":
      return DEFAULT_MAX_HOLD_1M_MS;
    case "3m":
      return 3_600_000;
    case "5m":
      return 5_400_000;
    case "15m":
      return DEFAULT_MAX_HOLD_15M_MS;
    case "30m":
      return 28_800_000;
    case "1h":
    case "60m":
      return DEFAULT_MAX_HOLD_1H_MS;
    case "2h":
    case "120m":
      return 172_800_000;
    case "4h":
    case "240m":
      return DEFAULT_MAX_HOLD_4H_MS;
    case "1d":
    case "d":
      return DEFAULT_MAX_HOLD_1D_MS;
    case "1w":
    case "w":
      return 5_184_000_000;
    default:
      return DEFAULT_MAX_HOLD_15M_MS;
  }
}

/**
 * Opt-in deterministic max-hold-time / time-stop exit rule so stagnant capital
 * exits cleanly without waiting indefinitely for SL/TP
 * (exact parity with Mobile `QuantPaperEngine.evaluateTimeStopExit`).
 */
export function evaluateTimeStopExit(params: {
  openedAtMs: number | null | undefined;
  nowMs: number;
  maxHoldMs: number | null | undefined;
  unrealizedR?: number | null;
  minProgressR?: number | null;
}): TimeStopExitResult {
  const maxHold = params.maxHoldMs;
  if (typeof maxHold !== "number" || !Number.isFinite(maxHold) || maxHold <= 0) {
    return {
      shouldExit: false,
      reason: null,
      heldMs: null,
      maxHoldMs: null,
      remainingMs: null,
      progressExempt: false,
    };
  }
  const opened = params.openedAtMs;
  if (
    typeof opened !== "number" ||
    !Number.isFinite(opened) ||
    opened <= 0 ||
    !Number.isFinite(params.nowMs) ||
    params.nowMs <= 0
  ) {
    return {
      shouldExit: false,
      reason: null,
      heldMs: null,
      maxHoldMs: maxHold,
      remainingMs: null,
      progressExempt: false,
    };
  }
  const heldMs = Math.max(0, params.nowMs - opened);
  const remainingMs = Math.max(0, maxHold - heldMs);
  if (heldMs < maxHold) {
    return {
      shouldExit: false,
      reason: null,
      heldMs,
      maxHoldMs: maxHold,
      remainingMs,
      progressExempt: false,
    };
  }
  const minR = params.minProgressR;
  const curR = params.unrealizedR;
  if (
    typeof minR === "number" &&
    Number.isFinite(minR) &&
    typeof curR === "number" &&
    Number.isFinite(curR) &&
    curR >= minR - 1e-9
  ) {
    return {
      shouldExit: false,
      reason: null,
      heldMs,
      maxHoldMs: maxHold,
      remainingMs: 0,
      progressExempt: true,
    };
  }
  return {
    shouldExit: true,
    reason: "TIME_STOP_EXPIRED",
    heldMs,
    maxHoldMs: maxHold,
    remainingMs: 0,
    progressExempt: false,
  };
}
