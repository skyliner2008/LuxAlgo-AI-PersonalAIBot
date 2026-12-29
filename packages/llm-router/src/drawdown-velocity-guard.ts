/**
 * Intraday Drawdown-Velocity & Equity-Slope Shock Guard.
 * Deterministic, stateless, zero imports — strict acyclic DAG.
 * Exact `<= 1e-6` parity with Mobile `state/DrawdownVelocityGuard.kt`:
 *  - `isReduceOnly` / `isStopExit` exits are always exempt (`1.0x`, `EXIT_EXEMPT`).
 *  - Non-finite or non-positive peakEquity / elapsedHours, negative currentEquity,
 *    or invalid threshold bounds fail closed (`INVALID_DD_VELOCITY_INPUT`, `0x`).
 *  - `drawdownPct = max(0, ((peakEquity - currentEquity) / peakEquity) * 100)`.
 *  - `velocityPctPerHour = drawdownPct / elapsedHours`:
 *      - `> blockPctPerHour` (default `3.0%/hr`) -> `DD_VELOCITY_BLOCKED` (`0x`).
 *      - `> taperPctPerHour` (default `1.5%/hr`) -> `DD_VELOCITY_TAPER_HALF` (capped `<= 1.0x`).
 *      - Otherwise -> `CLEAR_DD_VELOCITY` (`1.0x`).
 */

export const DD_VELOCITY_DEFAULT_TAPER_PCT_PER_HR = 1.5;
export const DD_VELOCITY_DEFAULT_BLOCK_PCT_PER_HR = 3.0;
export const DD_VELOCITY_DEFAULT_TAPER_SCALE = 0.5;

export type DrawdownVelocityBand =
  | "EXIT_EXEMPT"
  | "INVALID_DD_VELOCITY_INPUT"
  | "DD_VELOCITY_BLOCKED"
  | "DD_VELOCITY_TAPER_HALF"
  | "CLEAR_DD_VELOCITY";

export type DrawdownVelocityReason =
  | "INVALID_DD_VELOCITY_PARAMS"
  | "DD_VELOCITY_BLOCKED"
  | "DD_VELOCITY_TAPER";

export interface DrawdownVelocityInput {
  peakEquity: number;
  currentEquity: number;
  elapsedHours: number;
  taperPctPerHour?: number;
  blockPctPerHour?: number;
  taperScale?: number;
  baseRiskMultiplier?: number;
  isReduceOnly?: boolean;
  isStopExit?: boolean;
}

export interface DrawdownVelocityResult {
  allowed: boolean;
  band: DrawdownVelocityBand;
  reason: DrawdownVelocityReason | null;
  drawdownPct: number;
  velocityPctPerHour: number;
  scaleFactor: number;
  riskMultiplier: number;
  exemptedExit: boolean;
}

export function evaluateDrawdownVelocityGuard(
  input: DrawdownVelocityInput,
): DrawdownVelocityResult {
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
      : DD_VELOCITY_DEFAULT_TAPER_SCALE;

  if (input.isReduceOnly === true || input.isStopExit === true) {
    return {
      allowed: true,
      band: "EXIT_EXEMPT",
      reason: null,
      drawdownPct: 0,
      velocityPctPerHour: 0,
      scaleFactor: 1.0,
      riskMultiplier: 1.0,
      exemptedExit: true,
    };
  }

  const taperPctPerHour = input.taperPctPerHour ?? DD_VELOCITY_DEFAULT_TAPER_PCT_PER_HR;
  const blockPctPerHour = input.blockPctPerHour ?? DD_VELOCITY_DEFAULT_BLOCK_PCT_PER_HR;

  if (
    !Number.isFinite(input.peakEquity) ||
    !Number.isFinite(input.currentEquity) ||
    !Number.isFinite(input.elapsedHours) ||
    !Number.isFinite(taperPctPerHour) ||
    !Number.isFinite(blockPctPerHour) ||
    input.peakEquity <= 0 ||
    input.currentEquity < 0 ||
    input.elapsedHours <= 0 ||
    taperPctPerHour < 0 ||
    blockPctPerHour <= 0 ||
    taperPctPerHour > blockPctPerHour
  ) {
    return {
      allowed: false,
      band: "INVALID_DD_VELOCITY_INPUT",
      reason: "INVALID_DD_VELOCITY_PARAMS",
      drawdownPct: 0,
      velocityPctPerHour: 0,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  const drawdownPct = Math.max(
    0,
    ((input.peakEquity - input.currentEquity) / input.peakEquity) * 100.0,
  );
  const velocityPctPerHour = drawdownPct / input.elapsedHours;

  if (velocityPctPerHour > blockPctPerHour) {
    return {
      allowed: false,
      band: "DD_VELOCITY_BLOCKED",
      reason: "DD_VELOCITY_BLOCKED",
      drawdownPct,
      velocityPctPerHour,
      scaleFactor: 0,
      riskMultiplier: 0,
      exemptedExit: false,
    };
  }

  if (velocityPctPerHour > taperPctPerHour) {
    return {
      allowed: true,
      band: "DD_VELOCITY_TAPER_HALF",
      reason: "DD_VELOCITY_TAPER",
      drawdownPct,
      velocityPctPerHour,
      scaleFactor: safeTaperScale,
      riskMultiplier: safeBase * safeTaperScale,
      exemptedExit: false,
    };
  }

  return {
    allowed: true,
    band: "CLEAR_DD_VELOCITY",
    reason: null,
    drawdownPct,
    velocityPctPerHour,
    scaleFactor: 1.0,
    riskMultiplier: safeBase,
    exemptedExit: false,
  };
}
