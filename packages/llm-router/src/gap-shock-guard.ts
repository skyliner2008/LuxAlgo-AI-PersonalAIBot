/**
 * Liquidity-Gap & Price-Jump Shock Guard.
 * Deterministic, stateless, zero imports — strict acyclic DAG.
 * Exact `<= 1e-6` parity with Mobile `state/GapShockGuard.kt`:
 *  - `isReduceOnly` / `isStopExit` exits are always exempt (`1.0x`, `EXIT_EXEMPT`).
 *  - Non-finite / non-positive `openPrice`, `prevClose`, `atr`, or invalid bounds fail closed
 *    (`INVALID_GAP_SHOCK_INPUT`, `0x`).
 *  - `gapAtrMultiple = |openPrice - prevClose| / atr`.
 *  - `> blockMultiple` (default `2.5`) -> `GAP_SHOCK_BLOCKED` (`0x`).
 *  - `> taperMultiple` (default `1.5`) -> `GAP_SHOCK_TAPER_HALF` (capped `<= 1.0x`).
 *  - `<= taperMultiple` -> `GAP_CLEAR` (`1.0x`).
 */

export const GAP_SHOCK_DEFAULT_TAPER_MULTIPLE = 1.5;
export const GAP_SHOCK_DEFAULT_BLOCK_MULTIPLE = 2.5;
export const GAP_SHOCK_DEFAULT_TAPER_SCALE = 0.5;

export type GapShockBand =
  | "EXIT_EXEMPT"
  | "INVALID_GAP_SHOCK_INPUT"
  | "GAP_SHOCK_BLOCKED"
  | "GAP_SHOCK_TAPER_HALF"
  | "GAP_CLEAR";

export type GapShockReason =
  | "INVALID_GAP_SHOCK_PARAMS"
  | "GAP_SHOCK_BLOCKED"
  | "GAP_SHOCK_TAPER";

export interface GapShockInput {
  openPrice: number;
  prevClose: number;
  atr: number;
  taperMultiple?: number;
  blockMultiple?: number;
  taperScale?: number;
  baseRiskMultiplier?: number;
  isReduceOnly?: boolean;
  isStopExit?: boolean;
}

export interface GapShockResult {
  allowed: boolean;
  band: GapShockBand;
  reason: GapShockReason | null;
  gapAtrMultiple: number;
  scaleFactor: number;
  riskMultiplier: number;
  exemptedExit: boolean;
}

export function evaluateGapShockGuard(input: GapShockInput): GapShockResult {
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
      : GAP_SHOCK_DEFAULT_TAPER_SCALE;

  if (input.isReduceOnly === true || input.isStopExit === true) {
    return {
      allowed: true,
      band: "EXIT_EXEMPT",
      reason: null,
      gapAtrMultiple: 0,
      scaleFactor: 1.0,
      riskMultiplier: 1.0,
      exemptedExit: true,
    };
  }

  const taperMultiple = input.taperMultiple ?? GAP_SHOCK_DEFAULT_TAPER_MULTIPLE;
  const blockMultiple = input.blockMultiple ?? GAP_SHOCK_DEFAULT_BLOCK_MULTIPLE;

  if (
    !Number.isFinite(input.openPrice) ||
    !Number.isFinite(input.prevClose) ||
    !Number.isFinite(input.atr) ||
    input.openPrice <= 0 ||
    input.prevClose <= 0 ||
    input.atr <= 0 ||
    !Number.isFinite(taperMultiple) ||
    !Number.isFinite(blockMultiple) ||
    taperMultiple <= 0 ||
    blockMultiple <= taperMultiple
  ) {
    return {
      allowed: false,
      band: "INVALID_GAP_SHOCK_INPUT",
      reason: "INVALID_GAP_SHOCK_PARAMS",
      gapAtrMultiple: Number.NaN,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  const gapAtrMultiple = Math.abs(input.openPrice - input.prevClose) / input.atr;
  if (!Number.isFinite(gapAtrMultiple)) {
    return {
      allowed: false,
      band: "INVALID_GAP_SHOCK_INPUT",
      reason: "INVALID_GAP_SHOCK_PARAMS",
      gapAtrMultiple: Number.NaN,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  if (gapAtrMultiple > blockMultiple) {
    return {
      allowed: false,
      band: "GAP_SHOCK_BLOCKED",
      reason: "GAP_SHOCK_BLOCKED",
      gapAtrMultiple,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  if (gapAtrMultiple > taperMultiple) {
    return {
      allowed: true,
      band: "GAP_SHOCK_TAPER_HALF",
      reason: "GAP_SHOCK_TAPER",
      gapAtrMultiple,
      scaleFactor: safeTaperScale,
      riskMultiplier: safeBase * safeTaperScale,
      exemptedExit: false,
    };
  }

  return {
    allowed: true,
    band: "GAP_CLEAR",
    reason: null,
    gapAtrMultiple,
    scaleFactor: 1.0,
    riskMultiplier: safeBase,
    exemptedExit: false,
  };
}
