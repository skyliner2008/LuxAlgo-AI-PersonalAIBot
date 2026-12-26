import { computeRiskOfRuin } from "./riskOfRuin.js";

export type RiskSlopeTier = "steep" | "moderate" | "flat" | "negative_ev" | "invalid";

export const DEFAULT_SLOPE_STEP_PCT = 0.25;
export const SLOPE_STEEP_PP = 5.0;
export const SLOPE_MODERATE_PP = 1.5;

export interface RiskSensitivityInput {
  winRate: number;
  avgWinR: number;
  avgLossR?: number;
  riskPerTradePct: number;
  maxDrawdownPct: number;
  stepPct?: number;
}

export interface RiskSensitivityResult {
  valid: boolean;
  stepPct: number;
  lowRiskPct: number;
  baseRiskPct: number;
  highRiskPct: number;
  lowRuinPct: number;
  baseRuinPct: number;
  highRuinPct: number;
  baseSurvivalPct: number;
  upDeltaRuinPp: number;
  downSaveRuinPp: number;
  slopePerStepPp: number;
  tier: RiskSlopeTier;
}

/**
 * Pure TS local Risk-of-Ruin sensitivity evaluator for `RiskTab`.
 * Reuses `computeRiskOfRuin` at `risk - step`, `risk`, and `risk + step`
 * to quantify how steeply blow-up probability changes per `+0.25%` risk creep.
 */
export function computeRiskSensitivitySlope(
  input: RiskSensitivityInput,
): RiskSensitivityResult {
  const stepPct =
    typeof input.stepPct === "number" && Number.isFinite(input.stepPct) && input.stepPct > 0
      ? input.stepPct
      : DEFAULT_SLOPE_STEP_PCT;
  const avgLossR = input.avgLossR ?? 1;

  const base = computeRiskOfRuin({
    winRate: input.winRate,
    avgWinR: input.avgWinR,
    avgLossR,
    riskPerTradePct: input.riskPerTradePct,
    maxDrawdownPct: input.maxDrawdownPct,
  });

  if (!base.valid) {
    return {
      valid: false,
      stepPct,
      lowRiskPct: 0,
      baseRiskPct: 0,
      highRiskPct: 0,
      lowRuinPct: 0,
      baseRuinPct: 0,
      highRuinPct: 0,
      baseSurvivalPct: 0,
      upDeltaRuinPp: 0,
      downSaveRuinPp: 0,
      slopePerStepPp: 0,
      tier: "invalid",
    };
  }

  const baseRiskPct = input.riskPerTradePct;
  const lowRiskPct = Math.max(0.05, baseRiskPct - stepPct);
  const highRiskPct = baseRiskPct + stepPct;

  const low = computeRiskOfRuin({
    winRate: input.winRate,
    avgWinR: input.avgWinR,
    avgLossR,
    riskPerTradePct: lowRiskPct,
    maxDrawdownPct: input.maxDrawdownPct,
  });
  const high = computeRiskOfRuin({
    winRate: input.winRate,
    avgWinR: input.avgWinR,
    avgLossR,
    riskPerTradePct: highRiskPct,
    maxDrawdownPct: input.maxDrawdownPct,
  });

  const upDeltaRuinPp = high.riskOfRuinPct - base.riskOfRuinPct;
  const downSaveRuinPp = base.riskOfRuinPct - low.riskOfRuinPct;
  const span = Math.max(1e-6, highRiskPct - lowRiskPct);
  const slopePerStepPp = ((high.riskOfRuinPct - low.riskOfRuinPct) * stepPct) / span;

  let tier: RiskSlopeTier;
  if (base.expectancyR <= 0) {
    tier = "negative_ev";
  } else if (upDeltaRuinPp >= SLOPE_STEEP_PP || slopePerStepPp >= SLOPE_STEEP_PP) {
    tier = "steep";
  } else if (upDeltaRuinPp >= SLOPE_MODERATE_PP || slopePerStepPp >= SLOPE_MODERATE_PP) {
    tier = "moderate";
  } else {
    tier = "flat";
  }

  return {
    valid: true,
    stepPct,
    lowRiskPct,
    baseRiskPct,
    highRiskPct,
    lowRuinPct: low.riskOfRuinPct,
    baseRuinPct: base.riskOfRuinPct,
    highRuinPct: high.riskOfRuinPct,
    baseSurvivalPct: Math.max(0, 100 - base.riskOfRuinPct),
    upDeltaRuinPp,
    downSaveRuinPp,
    slopePerStepPp,
    tier,
  };
}
