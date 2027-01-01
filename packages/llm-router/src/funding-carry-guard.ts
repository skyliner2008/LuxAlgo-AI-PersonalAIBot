/**
 * Funding-Rate Carry & Borrow-Cost Guard.
 * Deterministic, stateless, zero imports — strict acyclic DAG.
 * Exact `<= 1e-6` parity with Mobile `state/FundingCarryGuard.kt`:
 *  - `isReduceOnly` / `isStopExit` exits are always exempt (`1.0x`, `EXIT_EXEMPT`).
 *  - Signed 8h rate convention: positive rate means LONG pays SHORT.
 *    `adverseCarryBps = side === "long" ? signedRateBpsPer8h : -signedRateBpsPer8h`.
 *  - Non-finite `signedRateBpsPer8h`, invalid `side`, or invalid bounds fail closed
 *    (`INVALID_FUNDING_CARRY_INPUT`, `0x`).
 *  - `> blockBps` (default `30.0` bps/8h) -> `EXTREME_CARRY_BLOCKED` (`0x`).
 *  - `> taperBps` (default `10.0` bps/8h) -> `ADVERSE_CARRY_TAPER_HALF` (capped `<= 1.0x`).
 *  - `<= taperBps` (including favorable carry earned) -> `CARRY_CLEAR` (`1.0x`).
 */

export const FUNDING_CARRY_DEFAULT_TAPER_BPS = 10.0;
export const FUNDING_CARRY_DEFAULT_BLOCK_BPS = 30.0;
export const FUNDING_CARRY_DEFAULT_TAPER_SCALE = 0.5;
const FUNDING_HIDDEN_CHARS_RE =
  /[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;

export type FundingCarryBand =
  | "EXIT_EXEMPT"
  | "INVALID_FUNDING_CARRY_INPUT"
  | "EXTREME_CARRY_BLOCKED"
  | "ADVERSE_CARRY_TAPER_HALF"
  | "CARRY_CLEAR";

export type FundingCarryReason =
  | "INVALID_FUNDING_CARRY_PARAMS"
  | "EXTREME_CARRY_BLOCKED"
  | "ADVERSE_CARRY_TAPER";

export interface FundingCarryInput {
  side: "long" | "short";
  signedRateBpsPer8h: number;
  taperBps?: number;
  blockBps?: number;
  taperScale?: number;
  baseRiskMultiplier?: number;
  isReduceOnly?: boolean;
  isStopExit?: boolean;
}

export interface FundingCarryResult {
  allowed: boolean;
  band: FundingCarryBand;
  reason: FundingCarryReason | null;
  adverseCarryBps: number;
  scaleFactor: number;
  riskMultiplier: number;
  exemptedExit: boolean;
}

export function evaluateFundingCarryGuard(
  input: FundingCarryInput,
): FundingCarryResult {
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
      : FUNDING_CARRY_DEFAULT_TAPER_SCALE;

  if (input.isReduceOnly === true || input.isStopExit === true) {
    return {
      allowed: true,
      band: "EXIT_EXEMPT",
      reason: null,
      adverseCarryBps: 0,
      scaleFactor: 1.0,
      riskMultiplier: 1.0,
      exemptedExit: true,
    };
  }

  const normalizedSide =
    typeof input.side === "string"
      ? input.side.replace(FUNDING_HIDDEN_CHARS_RE, "").trim().toLowerCase()
      : "";
  const taperBps = input.taperBps ?? FUNDING_CARRY_DEFAULT_TAPER_BPS;
  const blockBps = input.blockBps ?? FUNDING_CARRY_DEFAULT_BLOCK_BPS;

  if (
    (normalizedSide !== "long" && normalizedSide !== "short") ||
    !Number.isFinite(input.signedRateBpsPer8h) ||
    !Number.isFinite(taperBps) ||
    !Number.isFinite(blockBps) ||
    taperBps <= 0 ||
    blockBps <= taperBps
  ) {
    return {
      allowed: false,
      band: "INVALID_FUNDING_CARRY_INPUT",
      reason: "INVALID_FUNDING_CARRY_PARAMS",
      adverseCarryBps: Number.NaN,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  const rawAdverseCarryBps =
    normalizedSide === "long" ? input.signedRateBpsPer8h : -input.signedRateBpsPer8h;
  const adverseCarryBps = rawAdverseCarryBps === 0 ? 0 : rawAdverseCarryBps;

  if (adverseCarryBps > blockBps) {
    return {
      allowed: false,
      band: "EXTREME_CARRY_BLOCKED",
      reason: "EXTREME_CARRY_BLOCKED",
      adverseCarryBps,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  if (adverseCarryBps > taperBps) {
    return {
      allowed: true,
      band: "ADVERSE_CARRY_TAPER_HALF",
      reason: "ADVERSE_CARRY_TAPER",
      adverseCarryBps,
      scaleFactor: safeTaperScale,
      riskMultiplier: safeBase * safeTaperScale,
      exemptedExit: false,
    };
  }

  return {
    allowed: true,
    band: "CARRY_CLEAR",
    reason: null,
    adverseCarryBps,
    scaleFactor: 1.0,
    riskMultiplier: safeBase,
    exemptedExit: false,
  };
}
