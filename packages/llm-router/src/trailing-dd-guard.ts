/**
 * Prop-firm Trailing-Equity High-Water-Mark (HWM) Floor & UTC Daily Reset Guard.
 * Mirrors upstream `repos/prop-firm-sim/packages/core/src/engine/rules.ts` across all 4 modes:
 * `static-initial`, `trailing-locks-at-initial`, `trailing-realized-eod`, `trailing-intraday-unrealized`.
 * Exact `<= 1e-6` parity with Mobile `state/TrailingDrawdownGuard.kt`.
 */

const MS_PER_UTC_DAY = 86_400_000;

export type TrailingDrawdownMode =
  | "static-initial"
  | "trailing-locks-at-initial"
  | "trailing-realized-eod"
  | "trailing-intraday-unrealized";

export type TrailingDrawdownBreachReason = "daily-loss" | "max-loss";

export interface TrailingDrawdownFloorResult {
  mode: TrailingDrawdownMode;
  peakEquity: number;
  maxFloor: number;
  dailyFloor: number | null;
  activeFloor: number;
  lockCap: number | null;
  floorLocked: boolean;
  dayResetOccurred: boolean;
  effectiveDailyStartEquity: number;
  nextSessionStartMs: number;
  dailyBreached: boolean;
  maxBreached: boolean;
  breached: boolean;
  breachReason: TrailingDrawdownBreachReason | null;
  allowNewEntries: boolean;
  allowReduceOnly: boolean;
  headroomUsd: number;
}

export function evaluateTrailingDrawdownFloor(params: {
  mode: TrailingDrawdownMode;
  initialBalance: number;
  maxLossAmount: number;
  dailyLossLimitUsd?: number;
  equity: number;
  priorPeakEquity?: number;
  priorMaxFloor?: number | null;
  dailyStartEquity?: number;
  priorDayCloseEquity?: number | null;
  sessionStartMs?: number;
  nowMs?: number;
  lockOffsetAmount?: number;
  eodLocksAtInitial?: boolean;
}): TrailingDrawdownFloorResult {
  const safeInitial = Number.isFinite(params.initialBalance) && params.initialBalance > 0 ? params.initialBalance : 0;
  const safeMaxLoss = Number.isFinite(params.maxLossAmount) && params.maxLossAmount >= 0 ? params.maxLossAmount : 0;
  const safeDailyLimit =
    params.dailyLossLimitUsd !== undefined && Number.isFinite(params.dailyLossLimitUsd) && params.dailyLossLimitUsd > 0
      ? params.dailyLossLimitUsd
      : 0;
  const safeEquity = Number.isFinite(params.equity) ? params.equity : safeInitial;
  const safePriorPeak =
    params.priorPeakEquity !== undefined && Number.isFinite(params.priorPeakEquity)
      ? Math.max(safeInitial, params.priorPeakEquity)
      : safeInitial;
  const safeDailyStart =
    params.dailyStartEquity !== undefined && Number.isFinite(params.dailyStartEquity)
      ? params.dailyStartEquity
      : safeInitial;
  const safeLockOffset =
    params.lockOffsetAmount !== undefined && Number.isFinite(params.lockOffsetAmount)
      ? params.lockOffsetAmount
      : 0;
  const sessionStartMs = params.sessionStartMs !== undefined && Number.isFinite(params.sessionStartMs) ? params.sessionStartMs : 0;
  const nowMs = params.nowMs !== undefined && Number.isFinite(params.nowMs) ? params.nowMs : 0;
  const epsilon = safeInitial * 1e-9;

  const utcDayStart = sessionStartMs > 0 ? Math.floor(sessionStartMs / MS_PER_UTC_DAY) : 0;
  const utcDayNow = nowMs > 0 ? Math.floor(nowMs / MS_PER_UTC_DAY) : 0;
  const dayResetOccurred = sessionStartMs > 0 && nowMs > 0 && utcDayNow > utcDayStart;

  const effectiveDailyStartEquity = dayResetOccurred
    ? params.priorDayCloseEquity !== undefined &&
      params.priorDayCloseEquity !== null &&
      Number.isFinite(params.priorDayCloseEquity)
      ? params.priorDayCloseEquity
      : safeEquity
    : safeDailyStart;
  const nextSessionStartMs = dayResetOccurred ? utcDayNow * MS_PER_UTC_DAY : sessionStartMs;

  let peakEquity = safePriorPeak;
  if (params.mode === "trailing-realized-eod") {
    if (dayResetOccurred && effectiveDailyStartEquity > peakEquity) {
      peakEquity = effectiveDailyStartEquity;
    }
  } else if (params.mode === "trailing-locks-at-initial" || params.mode === "trailing-intraday-unrealized") {
    if (safeEquity > peakEquity) {
      peakEquity = safeEquity;
    }
  }

  const lockCap =
    params.mode === "trailing-locks-at-initial"
      ? safeInitial + safeLockOffset
      : params.mode === "trailing-realized-eod" && params.eodLocksAtInitial
        ? safeInitial + safeLockOffset
        : null;

  const baseFloor = safeInitial - safeMaxLoss;
  const candidateFloor = params.mode === "static-initial" ? baseFloor : peakEquity - safeMaxLoss;
  const cappedFloor = lockCap !== null && candidateFloor > lockCap ? lockCap : candidateFloor;
  const priorFloor =
    params.priorMaxFloor !== undefined && params.priorMaxFloor !== null && Number.isFinite(params.priorMaxFloor)
      ? params.priorMaxFloor
      : baseFloor;
  const maxFloor = Math.max(baseFloor, priorFloor, cappedFloor);
  const floorLocked = lockCap !== null && maxFloor >= lockCap - epsilon;

  const dailyFloor = safeDailyLimit > 0 ? effectiveDailyStartEquity - safeDailyLimit : null;
  const dailyBreached = dailyFloor !== null && safeEquity <= dailyFloor + epsilon;
  const maxBreached = safeEquity <= maxFloor + epsilon;

  let breachReason: TrailingDrawdownBreachReason | null = null;
  if (dailyBreached && maxBreached) {
    breachReason = (dailyFloor ?? Number.NEGATIVE_INFINITY) >= maxFloor ? "daily-loss" : "max-loss";
  } else if (dailyBreached) {
    breachReason = "daily-loss";
  } else if (maxBreached) {
    breachReason = "max-loss";
  }

  const activeFloor = dailyFloor !== null ? Math.max(maxFloor, dailyFloor) : maxFloor;
  const breached = breachReason !== null;
  const headroomUsd = Math.max(0, safeEquity - activeFloor);

  return {
    mode: params.mode,
    peakEquity,
    maxFloor,
    dailyFloor,
    activeFloor,
    lockCap,
    floorLocked,
    dayResetOccurred,
    effectiveDailyStartEquity,
    nextSessionStartMs,
    dailyBreached,
    maxBreached,
    breached,
    breachReason,
    allowNewEntries: !breached,
    allowReduceOnly: true,
    headroomUsd,
  };
}
