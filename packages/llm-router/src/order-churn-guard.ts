/**
 * Symbol-Churn & Overtrading-Frequency Guard.
 * Deterministic, stateless, zero imports — strict acyclic DAG.
 * Exact `<= 1e-6` parity with Mobile `state/OrderChurnGuard.kt`:
 *  - `isReduceOnly` / `isStopExit` exits are always exempt (`1.0x`, `EXIT_EXEMPT`).
 *  - Non-finite or invalid bounds (`nowMs < 0`, `windowMs <= 0`, `taperCount <= 0`,
 *    `blockCount < taperCount`, blank `symbol`, or non-finite/negative entry timestamp)
 *    fail closed (`INVALID_CHURN_INPUT`, `INVALID_CHURN_PARAMS`, `0x`).
 *  - Sliding-window per-symbol entry counter over rolling `[nowMs - windowMs, nowMs]`:
 *      - Ignores exits (`isExit === true`), other symbols, and fills outside the lookback.
 *      - `>= blockCount` (default `6`) -> `CHURN_RATE_BLOCKED` (`0x`) with deterministic `retryAfterMs`.
 *      - `>= taperCount` (default `4`) -> `CHURN_TAPER_HALF` (`CHURN_FREQUENCY_TAPER`, capped `<= 1.0x`).
 *      - Otherwise -> `CLEAR_FREQUENCY` (`1.0x`).
 */

export const CHURN_DEFAULT_WINDOW_MS = 3_600_000; // 60m
export const CHURN_DEFAULT_TAPER_COUNT = 4;
export const CHURN_DEFAULT_BLOCK_COUNT = 6;
export const CHURN_DEFAULT_TAPER_SCALE = 0.5;
const CHURN_HIDDEN_CHARS_RE =
  /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;

export type OrderChurnBand =
  | "EXIT_EXEMPT"
  | "INVALID_CHURN_INPUT"
  | "CHURN_RATE_BLOCKED"
  | "CHURN_TAPER_HALF"
  | "CLEAR_FREQUENCY";

export type OrderChurnReason =
  | "INVALID_CHURN_PARAMS"
  | "CHURN_RATE_BLOCKED"
  | "CHURN_FREQUENCY_TAPER";

export interface OrderChurnEntry {
  symbol: string;
  timestampMs: number;
  isExit?: boolean;
}

export interface OrderChurnInput {
  symbol: string;
  nowMs: number;
  recentEntries: readonly OrderChurnEntry[];
  windowMs?: number;
  taperCount?: number;
  blockCount?: number;
  taperScale?: number;
  baseRiskMultiplier?: number;
  isReduceOnly?: boolean;
  isStopExit?: boolean;
}

export interface OrderChurnResult {
  allowed: boolean;
  band: OrderChurnBand;
  reason: OrderChurnReason | null;
  recentEntryCount: number;
  retryAfterMs: number;
  scaleFactor: number;
  riskMultiplier: number;
  exemptedExit: boolean;
}

export function evaluateOrderChurnGuard(input: OrderChurnInput): OrderChurnResult {
  const safeBase =
    input.baseRiskMultiplier !== undefined &&
    Number.isFinite(input.baseRiskMultiplier) &&
    input.baseRiskMultiplier >= 0
      ? input.baseRiskMultiplier
      : 1.0;
  const safeTaperScale =
    input.taperScale !== undefined && Number.isFinite(input.taperScale) && input.taperScale > 0
      ? Math.min(1.0, input.taperScale)
      : CHURN_DEFAULT_TAPER_SCALE;

  if (input.isReduceOnly === true || input.isStopExit === true) {
    return {
      allowed: true,
      band: "EXIT_EXEMPT",
      reason: null,
      recentEntryCount: 0,
      retryAfterMs: 0,
      scaleFactor: 1.0,
      riskMultiplier: 1.0,
      exemptedExit: true,
    };
  }

  const normSymbol = (typeof input.symbol === "string" ? input.symbol : "")
    .replace(CHURN_HIDDEN_CHARS_RE, "")
    .trim()
    .toUpperCase();
  const windowMs = input.windowMs ?? CHURN_DEFAULT_WINDOW_MS;
  const taperCount = input.taperCount ?? CHURN_DEFAULT_TAPER_COUNT;
  const blockCount = input.blockCount ?? CHURN_DEFAULT_BLOCK_COUNT;

  if (
    !normSymbol ||
    !Number.isFinite(input.nowMs) ||
    !Number.isFinite(windowMs) ||
    !Number.isFinite(taperCount) ||
    !Number.isFinite(blockCount) ||
    input.nowMs < 0 ||
    windowMs <= 0 ||
    taperCount <= 0 ||
    blockCount < taperCount
  ) {
    return {
      allowed: false,
      band: "INVALID_CHURN_INPUT",
      reason: "INVALID_CHURN_PARAMS",
      recentEntryCount: 0,
      retryAfterMs: 0,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  const windowStartMs = input.nowMs - windowMs;
  const matchingTimestamps: number[] = [];

  const entries = Array.isArray(input.recentEntries) ? input.recentEntries : null;
  if (!entries) {
    return {
      allowed: false,
      band: "INVALID_CHURN_INPUT",
      reason: "INVALID_CHURN_PARAMS",
      recentEntryCount: 0,
      retryAfterMs: 0,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  for (const entry of entries) {
    if (!entry || typeof entry !== "object" || !Number.isFinite(entry.timestampMs) || entry.timestampMs < 0) {
      return {
        allowed: false,
        band: "INVALID_CHURN_INPUT",
        reason: "INVALID_CHURN_PARAMS",
        recentEntryCount: 0,
        retryAfterMs: 0,
        scaleFactor: 0,
        riskMultiplier: 0,
        exemptedExit: false,
      };
    }
    if (entry.isExit === true) continue;
    const entrySym = (typeof entry.symbol === "string" ? entry.symbol : "")
      .replace(CHURN_HIDDEN_CHARS_RE, "")
      .trim()
      .toUpperCase();
    if (entrySym !== normSymbol) continue;
    if (entry.timestampMs >= windowStartMs && entry.timestampMs <= input.nowMs) {
      matchingTimestamps.push(entry.timestampMs);
    }
  }

  const count = matchingTimestamps.length;
  if (count >= blockCount) {
    matchingTimestamps.sort((a, b) => a - b);
    const oldestBlockingTs = matchingTimestamps[count - blockCount]!;
    const retryAfterMs = Math.max(0, oldestBlockingTs + windowMs - input.nowMs);
    return {
      allowed: false,
      band: "CHURN_RATE_BLOCKED",
      reason: "CHURN_RATE_BLOCKED",
      recentEntryCount: count,
      retryAfterMs,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  if (count >= taperCount) {
    return {
      allowed: true,
      band: "CHURN_TAPER_HALF",
      reason: "CHURN_FREQUENCY_TAPER",
      recentEntryCount: count,
      retryAfterMs: 0,
      scaleFactor: safeTaperScale,
      riskMultiplier: safeBase * safeTaperScale,
      exemptedExit: false,
    };
  }

  return {
    allowed: true,
    band: "CLEAR_FREQUENCY",
    reason: null,
    recentEntryCount: count,
    retryAfterMs: 0,
    scaleFactor: 1.0,
    riskMultiplier: safeBase,
    exemptedExit: false,
  };
}
