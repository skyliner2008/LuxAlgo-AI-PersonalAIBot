/**
 * Cross-Venue Quote-Staleness & Drift Guard.
 * Deterministic, stateless, zero imports — strict acyclic DAG.
 * Exact `<= 1e-6` parity with Mobile `state/QuoteStalenessGuard.kt`:
 *  - `isReduceOnly` / `isStopExit` exits are always exempt (`1.0x`, `EXIT_EXEMPT`).
 *  - Non-finite / negative `ageMs = nowMs - quoteMs`, or invalid bounds fail closed
 *    (`INVALID_QUOTE_STALENESS_INPUT`, `0x`).
 *  - Optional `venuePriceA` / `venuePriceB`: if both finite & positive, `driftBps = |A-B|/((A+B)/2)*10_000`.
 *    `driftBps > blockDriftBps` (default `50`) -> `STALE_QUOTE_BLOCKED` (`0x`).
 *    `driftBps > taperDriftBps` (default `20`) -> `STALE_QUOTE_TAPER_HALF` (capped `<= 1.0x`).
 *  - `ageMs > blockMs` (default `10_000`) -> `STALE_QUOTE_BLOCKED` (`0x`).
 *  - `ageMs > taperMs` (default `2_000`) -> `STALE_QUOTE_TAPER_HALF` (capped `<= 1.0x`).
 *  - Otherwise -> `QUOTE_FRESH_CLEAR` (`1.0x`).
 */

export const QUOTE_STALENESS_DEFAULT_TAPER_MS = 2_000;
export const QUOTE_STALENESS_DEFAULT_BLOCK_MS = 10_000;
export const QUOTE_STALENESS_DEFAULT_TAPER_DRIFT_BPS = 20;
export const QUOTE_STALENESS_DEFAULT_BLOCK_DRIFT_BPS = 50;
export const QUOTE_STALENESS_DEFAULT_TAPER_SCALE = 0.5;

export type QuoteStalenessBand =
  | "EXIT_EXEMPT"
  | "INVALID_QUOTE_STALENESS_INPUT"
  | "STALE_QUOTE_BLOCKED"
  | "STALE_QUOTE_TAPER_HALF"
  | "QUOTE_FRESH_CLEAR";

export type QuoteStalenessReason =
  | "INVALID_QUOTE_STALENESS_PARAMS"
  | "STALE_QUOTE_BLOCKED"
  | "STALE_QUOTE_TAPER";

export interface QuoteStalenessInput {
  nowMs: number;
  quoteMs: number;
  venuePriceA?: number;
  venuePriceB?: number;
  taperMs?: number;
  blockMs?: number;
  taperDriftBps?: number;
  blockDriftBps?: number;
  taperScale?: number;
  baseRiskMultiplier?: number;
  isReduceOnly?: boolean;
  isStopExit?: boolean;
}

export interface QuoteStalenessResult {
  allowed: boolean;
  band: QuoteStalenessBand;
  reason: QuoteStalenessReason | null;
  ageMs: number;
  driftBps: number;
  scaleFactor: number;
  riskMultiplier: number;
  exemptedExit: boolean;
}

export function evaluateQuoteStalenessGuard(
  input: QuoteStalenessInput,
): QuoteStalenessResult {
  const safeBase =
    input.baseRiskMultiplier !== undefined &&
    Number.isFinite(input.baseRiskMultiplier) &&
    input.baseRiskMultiplier >= 0
      ? input.baseRiskMultiplier
      : 1.0;
  const safeTaperScale =
    input.taperScale !== undefined &&
    Number.isFinite(input.taperScale) &&
    input.taperScale > 0
      ? Math.min(1.0, input.taperScale)
      : QUOTE_STALENESS_DEFAULT_TAPER_SCALE;

  if (input.isReduceOnly === true || input.isStopExit === true) {
    return {
      allowed: true,
      band: "EXIT_EXEMPT",
      reason: null,
      ageMs: 0,
      driftBps: 0,
      scaleFactor: 1.0,
      riskMultiplier: 1.0,
      exemptedExit: true,
    };
  }

  const taperMs = input.taperMs ?? QUOTE_STALENESS_DEFAULT_TAPER_MS;
  const blockMs = input.blockMs ?? QUOTE_STALENESS_DEFAULT_BLOCK_MS;
  const taperDriftBps = input.taperDriftBps ?? QUOTE_STALENESS_DEFAULT_TAPER_DRIFT_BPS;
  const blockDriftBps = input.blockDriftBps ?? QUOTE_STALENESS_DEFAULT_BLOCK_DRIFT_BPS;
  const ageMs = input.nowMs - input.quoteMs;

  if (
    !Number.isFinite(input.nowMs) ||
    !Number.isFinite(input.quoteMs) ||
    !Number.isFinite(ageMs) ||
    ageMs < 0 ||
    !Number.isFinite(taperMs) ||
    !Number.isFinite(blockMs) ||
    taperMs <= 0 ||
    blockMs <= taperMs ||
    !Number.isFinite(taperDriftBps) ||
    !Number.isFinite(blockDriftBps) ||
    taperDriftBps <= 0 ||
    blockDriftBps <= taperDriftBps
  ) {
    return {
      allowed: false,
      band: "INVALID_QUOTE_STALENESS_INPUT",
      reason: "INVALID_QUOTE_STALENESS_PARAMS",
      ageMs: Number.NaN,
      driftBps: Number.NaN,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  let driftBps = 0;
  const hasVenueA = input.venuePriceA !== undefined;
  const hasVenueB = input.venuePriceB !== undefined;
  if (hasVenueA || hasVenueB) {
    const a = input.venuePriceA ?? Number.NaN;
    const b = input.venuePriceB ?? Number.NaN;
    if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0 || b <= 0) {
      return {
        allowed: false,
        band: "INVALID_QUOTE_STALENESS_INPUT",
        reason: "INVALID_QUOTE_STALENESS_PARAMS",
        ageMs,
        driftBps: Number.NaN,
        scaleFactor: 0,
        riskMultiplier: 0,
        exemptedExit: false,
      };
    }
    const mid = a / 2 + b / 2;
    driftBps = (Math.abs(a - b) / mid) * 10_000;
    if (!Number.isFinite(driftBps)) {
      return {
        allowed: false,
        band: "INVALID_QUOTE_STALENESS_INPUT",
        reason: "INVALID_QUOTE_STALENESS_PARAMS",
        ageMs,
        driftBps: Number.NaN,
        scaleFactor: 0,
        riskMultiplier: 0,
        exemptedExit: false,
      };
    }
  }

  if (ageMs > blockMs || driftBps > blockDriftBps) {
    return {
      allowed: false,
      band: "STALE_QUOTE_BLOCKED",
      reason: "STALE_QUOTE_BLOCKED",
      ageMs,
      driftBps,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  if (ageMs > taperMs || driftBps > taperDriftBps) {
    return {
      allowed: true,
      band: "STALE_QUOTE_TAPER_HALF",
      reason: "STALE_QUOTE_TAPER",
      ageMs,
      driftBps,
      scaleFactor: safeTaperScale,
      riskMultiplier: safeBase * safeTaperScale,
      exemptedExit: false,
    };
  }

  return {
    allowed: true,
    band: "QUOTE_FRESH_CLEAR",
    reason: null,
    ageMs,
    driftBps,
    scaleFactor: 1.0,
    riskMultiplier: safeBase,
    exemptedExit: false,
  };
}
