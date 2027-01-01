/**
 * Max-Hold-Duration & Stale-Position Auto-Decay Guard.
 * Deterministic, stateless, zero imports — strict acyclic DAG.
 * Exact `<= 1e-6` parity with Mobile `state/PositionHoldGuard.kt`:
 *  - `isReduceOnly` / `isStopExit` exits are always exempt (`1.0x`, `EXIT_EXEMPT`).
 *  - Non-finite or invalid bounds (`nowMs < 0`, `taperAfterMs < 0`, `maxHoldMs <= 0`,
 *    `taperAfterMs > maxHoldMs`, blank `symbol`, invalid `side`, or position with
 *    non-finite/negative/future `openedAtMs`) fail closed (`INVALID_HOLD_INPUT`,
 *    `INVALID_HOLD_PARAMS`, `0x`).
 *  - Evaluates oldest open same-symbol same-side position hold duration (`oldestHoldMs`):
 *      - `> maxHoldMs` (default `96h`) -> `HOLD_EXPIRED_BLOCKED` (`HOLD_DURATION_EXCEEDED`, `0x`).
 *      - `> taperAfterMs` (default `48h`) -> `HOLD_AGING_TAPER_HALF` (`HOLD_AGING_TAPER`, capped `<= 1.0x`).
 *      - Otherwise -> `CLEAR_FRESH_HOLD` (`1.0x`).
 */

export const POSITION_HOLD_DEFAULT_TAPER_AFTER_MS = 48 * 3_600_000; // 48h
export const POSITION_HOLD_DEFAULT_MAX_HOLD_MS = 96 * 3_600_000; // 96h
export const POSITION_HOLD_DEFAULT_TAPER_SCALE = 0.5;
const HOLD_HIDDEN_CHARS_RE =
  /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;

export type PositionHoldBand =
  | "EXIT_EXEMPT"
  | "INVALID_HOLD_INPUT"
  | "HOLD_EXPIRED_BLOCKED"
  | "HOLD_AGING_TAPER_HALF"
  | "CLEAR_FRESH_HOLD";

export type PositionHoldReason =
  | "INVALID_HOLD_PARAMS"
  | "HOLD_DURATION_EXCEEDED"
  | "HOLD_AGING_TAPER";

export interface OpenPositionHoldRecord {
  symbol: string;
  side: "long" | "short";
  openedAtMs: number;
}

export interface PositionHoldInput {
  symbol: string;
  side: "long" | "short";
  nowMs: number;
  openPositions: readonly OpenPositionHoldRecord[];
  taperAfterMs?: number;
  maxHoldMs?: number;
  taperScale?: number;
  baseRiskMultiplier?: number;
  isReduceOnly?: boolean;
  isStopExit?: boolean;
}

export interface PositionHoldResult {
  allowed: boolean;
  band: PositionHoldBand;
  reason: PositionHoldReason | null;
  oldestHoldMs: number;
  matchingOpenCount: number;
  scaleFactor: number;
  riskMultiplier: number;
  exemptedExit: boolean;
}

export function evaluatePositionHoldGuard(input: PositionHoldInput): PositionHoldResult {
  const safeBase =
    input.baseRiskMultiplier !== undefined &&
    Number.isFinite(input.baseRiskMultiplier) &&
    input.baseRiskMultiplier >= 0
      ? input.baseRiskMultiplier
      : 1.0;
  const safeTaperScale =
    input.taperScale !== undefined && Number.isFinite(input.taperScale) && input.taperScale > 0
      ? Math.min(1.0, input.taperScale)
      : POSITION_HOLD_DEFAULT_TAPER_SCALE;

  if (input.isReduceOnly === true || input.isStopExit === true) {
    return {
      allowed: true,
      band: "EXIT_EXEMPT",
      reason: null,
      oldestHoldMs: 0,
      matchingOpenCount: 0,
      scaleFactor: 1.0,
      riskMultiplier: 1.0,
      exemptedExit: true,
    };
  }

  const normSymbol = (typeof input.symbol === "string" ? input.symbol : "")
    .replace(HOLD_HIDDEN_CHARS_RE, "")
    .trim()
    .toUpperCase();
  const normSide = (typeof input.side === "string" ? input.side : "")
    .replace(HOLD_HIDDEN_CHARS_RE, "")
    .trim()
    .toLowerCase();
  const taperAfterMs = input.taperAfterMs ?? POSITION_HOLD_DEFAULT_TAPER_AFTER_MS;
  const maxHoldMs = input.maxHoldMs ?? POSITION_HOLD_DEFAULT_MAX_HOLD_MS;

  if (
    !normSymbol ||
    (normSide !== "long" && normSide !== "short") ||
    !Number.isFinite(input.nowMs) ||
    !Number.isFinite(taperAfterMs) ||
    !Number.isFinite(maxHoldMs) ||
    input.nowMs < 0 ||
    taperAfterMs < 0 ||
    maxHoldMs <= 0 ||
    taperAfterMs > maxHoldMs
  ) {
    return {
      allowed: false,
      band: "INVALID_HOLD_INPUT",
      reason: "INVALID_HOLD_PARAMS",
      oldestHoldMs: 0,
      matchingOpenCount: 0,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  let oldestHoldMs = 0;
  let matchingOpenCount = 0;

  const openPositions = Array.isArray(input.openPositions) ? input.openPositions : null;
  if (!openPositions) {
    return {
      allowed: false,
      band: "INVALID_HOLD_INPUT",
      reason: "INVALID_HOLD_PARAMS",
      oldestHoldMs: 0,
      matchingOpenCount: 0,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  for (const pos of openPositions) {
    if (!pos || typeof pos !== "object" || !Number.isFinite(pos.openedAtMs) || pos.openedAtMs < 0 || pos.openedAtMs > input.nowMs) {
      return {
        allowed: false,
        band: "INVALID_HOLD_INPUT",
        reason: "INVALID_HOLD_PARAMS",
        oldestHoldMs: 0,
        matchingOpenCount: 0,
        scaleFactor: 0,
        riskMultiplier: 0,
        exemptedExit: false,
      };
    }
    const posSym = (typeof pos.symbol === "string" ? pos.symbol : "")
      .replace(HOLD_HIDDEN_CHARS_RE, "")
      .trim()
      .toUpperCase();
    const posSide = (typeof pos.side === "string" ? pos.side : "")
      .replace(HOLD_HIDDEN_CHARS_RE, "")
      .trim()
      .toLowerCase();
    if (posSym === normSymbol && posSide === normSide) {
      matchingOpenCount += 1;
      const ageMs = input.nowMs - pos.openedAtMs;
      if (ageMs > oldestHoldMs) oldestHoldMs = ageMs;
    }
  }

  if (matchingOpenCount > 0 && oldestHoldMs > maxHoldMs) {
    return {
      allowed: false,
      band: "HOLD_EXPIRED_BLOCKED",
      reason: "HOLD_DURATION_EXCEEDED",
      oldestHoldMs,
      matchingOpenCount,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  if (matchingOpenCount > 0 && oldestHoldMs > taperAfterMs) {
    return {
      allowed: true,
      band: "HOLD_AGING_TAPER_HALF",
      reason: "HOLD_AGING_TAPER",
      oldestHoldMs,
      matchingOpenCount,
      scaleFactor: safeTaperScale,
      riskMultiplier: safeBase * safeTaperScale,
      exemptedExit: false,
    };
  }

  return {
    allowed: true,
    band: "CLEAR_FRESH_HOLD",
    reason: null,
    oldestHoldMs,
    matchingOpenCount,
    scaleFactor: 1.0,
    riskMultiplier: safeBase,
    exemptedExit: false,
  };
}
