/**
 * Basis-Deviation & Mark-vs-Last Dislocation Guard.
 * Deterministic, stateless, zero imports — strict acyclic DAG.
 * Exact `<= 1e-6` parity with Mobile `state/BasisDeviationGuard.kt`:
 *  - `isReduceOnly` / `isStopExit` exits are always exempt (`1.0x`, `EXIT_EXEMPT`).
 *  - Non-finite / non-positive `lastPrice`, `markPrice`, or invalid bounds fail closed
 *    (`INVALID_BASIS_DEVIATION_INPUT`, `0x`).
 *  - Computes `basisBps = |lastPrice - markPrice| / markPrice * 10_000`.
 *  - `> blockBps` (default `75.0` bps) -> `BASIS_DISLOCATION_BLOCKED` (`0x`).
 *  - `> taperBps` (default `25.0` bps) -> `BASIS_DEVIATION_TAPER_HALF` (capped `<= 1.0x`).
 *  - `<= taperBps` -> `BASIS_ALIGNED_CLEAR` (`1.0x`).
 */

export const BASIS_DEVIATION_DEFAULT_TAPER_BPS = 25.0;
export const BASIS_DEVIATION_DEFAULT_BLOCK_BPS = 75.0;
export const BASIS_DEVIATION_DEFAULT_TAPER_SCALE = 0.5;

export type BasisDeviationBand =
  | "EXIT_EXEMPT"
  | "INVALID_BASIS_DEVIATION_INPUT"
  | "BASIS_DISLOCATION_BLOCKED"
  | "BASIS_DEVIATION_TAPER_HALF"
  | "BASIS_ALIGNED_CLEAR";

export type BasisDeviationReason =
  | "INVALID_BASIS_DEVIATION_PARAMS"
  | "BASIS_DISLOCATION_BLOCKED"
  | "BASIS_DEVIATION_TAPER";

export interface BasisDeviationInput {
  lastPrice: number;
  markPrice: number;
  taperBps?: number;
  blockBps?: number;
  taperScale?: number;
  baseRiskMultiplier?: number;
  isReduceOnly?: boolean;
  isStopExit?: boolean;
}

export interface BasisDeviationResult {
  allowed: boolean;
  band: BasisDeviationBand;
  reason: BasisDeviationReason | null;
  basisBps: number;
  scaleFactor: number;
  riskMultiplier: number;
  exemptedExit: boolean;
}

export function evaluateBasisDeviationGuard(
  input: BasisDeviationInput,
): BasisDeviationResult {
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
      : BASIS_DEVIATION_DEFAULT_TAPER_SCALE;

  if (input.isReduceOnly === true || input.isStopExit === true) {
    return {
      allowed: true,
      band: "EXIT_EXEMPT",
      reason: null,
      basisBps: 0,
      scaleFactor: 1.0,
      riskMultiplier: 1.0,
      exemptedExit: true,
    };
  }

  const taperBps = input.taperBps ?? BASIS_DEVIATION_DEFAULT_TAPER_BPS;
  const blockBps = input.blockBps ?? BASIS_DEVIATION_DEFAULT_BLOCK_BPS;

  if (
    !Number.isFinite(input.lastPrice) ||
    !Number.isFinite(input.markPrice) ||
    input.lastPrice <= 0 ||
    input.markPrice <= 0 ||
    !Number.isFinite(taperBps) ||
    !Number.isFinite(blockBps) ||
    taperBps <= 0 ||
    blockBps <= taperBps
  ) {
    return {
      allowed: false,
      band: "INVALID_BASIS_DEVIATION_INPUT",
      reason: "INVALID_BASIS_DEVIATION_PARAMS",
      basisBps: Number.NaN,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  const basisBps = (Math.abs(input.lastPrice - input.markPrice) / input.markPrice) * 10_000;

  if (!Number.isFinite(basisBps)) {
    return {
      allowed: false,
      band: "INVALID_BASIS_DEVIATION_INPUT",
      reason: "INVALID_BASIS_DEVIATION_PARAMS",
      basisBps: Number.NaN,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  if (basisBps > blockBps) {
    return {
      allowed: false,
      band: "BASIS_DISLOCATION_BLOCKED",
      reason: "BASIS_DISLOCATION_BLOCKED",
      basisBps,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  if (basisBps > taperBps) {
    return {
      allowed: true,
      band: "BASIS_DEVIATION_TAPER_HALF",
      reason: "BASIS_DEVIATION_TAPER",
      basisBps,
      scaleFactor: safeTaperScale,
      riskMultiplier: safeBase * safeTaperScale,
      exemptedExit: false,
    };
  }

  return {
    allowed: true,
    band: "BASIS_ALIGNED_CLEAR",
    reason: null,
    basisBps,
    scaleFactor: 1.0,
    riskMultiplier: safeBase,
    exemptedExit: false,
  };
}
