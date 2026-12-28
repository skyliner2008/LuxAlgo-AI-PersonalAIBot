/**
 * Signal Confidence Calibration & Multi-Agent Disagreement Dampener.
 * Penalizes conflicting 4-agent stances plus opposed regime / MTF alignment,
 * blocks auto-entries below `0.55`, tapers risk to `0.6x` inside `[0.55, 0.65)`,
 * and exempts `reduceOnly` closes. Exact `<= 1e-6` parity with Mobile
 * `state/ConfidenceCalibration.kt`.
 */

export const DEFAULT_MIN_ENTRY_CONFIDENCE = 0.55;
export const DEFAULT_TAPER_UPPER_CONFIDENCE = 0.65;
export const DEFAULT_CONFIDENCE_TAPER_MULTIPLIER = 0.6;
export const DEFAULT_CONFLICT_PENALTY_PER_WEIGHT = 0.35;
export const DEFAULT_NEUTRAL_PENALTY_PER_WEIGHT = 0.1;
export const DEFAULT_OPPOSED_ALIGNMENT_PENALTY = 0.12;
export const DEFAULT_NEUTRAL_ALIGNMENT_PENALTY = 0.04;

export type AgentStance = "long" | "short" | "neutral" | "buy" | "sell" | "hold";
export type AlignmentState = "aligned" | "neutral" | "opposed";
export type ConfidenceBand =
  | "REDUCE_ONLY_EXEMPT"
  | "BELOW_MIN_BLOCK"
  | "TAPERED_BAND"
  | "FULL_CONVICTION";
export type ConfidenceCalibrationReason =
  | "LOW_CALIBRATED_CONFIDENCE"
  | "CONFIDENCE_TAPER_APPLIED";

export interface AgentVoteInput {
  agent: string;
  stance: AgentStance;
  weight?: number;
}

export interface ConfidenceCalibrationResult {
  rawConfidence: number;
  calibratedConfidence: number;
  agreeRatio: number;
  opposeRatio: number;
  neutralRatio: number;
  disagreementPenalty: number;
  regimePenalty: number;
  mtfPenalty: number;
  totalPenalty: number;
  band: ConfidenceBand;
  taperApplied: boolean;
  allowAutoEntry: boolean;
  riskMultiplier: number;
  reason: ConfidenceCalibrationReason | null;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value)) return 0;
  if (value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

function stanceToSign(stance: string): -1 | 0 | 1 {
  const s = stance.trim().toLowerCase();
  if (s === "buy" || s === "long") return 1;
  if (s === "sell" || s === "short") return -1;
  return 0;
}

function alignmentPenalty(state: AlignmentState | undefined): number {
  if (!state) return 0;
  const s = state.trim().toLowerCase();
  if (s === "opposed") return DEFAULT_OPPOSED_ALIGNMENT_PENALTY;
  if (s === "neutral") return DEFAULT_NEUTRAL_ALIGNMENT_PENALTY;
  return 0;
}

export function evaluateSignalConfidenceCalibration(params: {
  proposedSide: "buy" | "sell" | "long" | "short";
  rawConfidence: number;
  votes: readonly AgentVoteInput[];
  regimeAlignment?: AlignmentState;
  mtfAlignment?: AlignmentState;
  minEntryConfidence?: number;
  taperUpperConfidence?: number;
  taperMultiplier?: number;
  conflictPenaltyPerWeight?: number;
  neutralPenaltyPerWeight?: number;
  isReduceOnly?: boolean;
}): ConfidenceCalibrationResult {
  const targetSign = stanceToSign(params.proposedSide) || 1;
  const rawConfidence = clamp01(params.rawConfidence);
  const safeMinEntry =
    params.minEntryConfidence !== undefined && Number.isFinite(params.minEntryConfidence)
      ? clamp01(params.minEntryConfidence)
      : DEFAULT_MIN_ENTRY_CONFIDENCE;
  const safeTaperUpper =
    params.taperUpperConfidence !== undefined && Number.isFinite(params.taperUpperConfidence)
      ? Math.max(safeMinEntry, clamp01(params.taperUpperConfidence))
      : Math.max(safeMinEntry, DEFAULT_TAPER_UPPER_CONFIDENCE);
  const safeTaperMult =
    params.taperMultiplier !== undefined &&
    Number.isFinite(params.taperMultiplier) &&
    params.taperMultiplier > 0 &&
    params.taperMultiplier <= 1
      ? params.taperMultiplier
      : DEFAULT_CONFIDENCE_TAPER_MULTIPLIER;
  const safeConflictPen =
    params.conflictPenaltyPerWeight !== undefined &&
    Number.isFinite(params.conflictPenaltyPerWeight) &&
    params.conflictPenaltyPerWeight >= 0
      ? params.conflictPenaltyPerWeight
      : DEFAULT_CONFLICT_PENALTY_PER_WEIGHT;
  const safeNeutralPen =
    params.neutralPenaltyPerWeight !== undefined &&
    Number.isFinite(params.neutralPenaltyPerWeight) &&
    params.neutralPenaltyPerWeight >= 0
      ? params.neutralPenaltyPerWeight
      : DEFAULT_NEUTRAL_PENALTY_PER_WEIGHT;
  const isReduceOnly = params.isReduceOnly ?? false;
  const epsilon = 1e-9;

  let agreeWeight = 0;
  let opposeWeight = 0;
  let neutralWeight = 0;
  for (const vote of params.votes) {
    const w =
      vote.weight !== undefined && Number.isFinite(vote.weight) && vote.weight > 0
        ? vote.weight
        : 1;
    const sign = stanceToSign(vote.stance);
    if (sign === targetSign) {
      agreeWeight += w;
    } else if (sign === -targetSign) {
      opposeWeight += w;
    } else {
      neutralWeight += w;
    }
  }
  const totalWeight = agreeWeight + opposeWeight + neutralWeight;
  const agreeRatio = totalWeight > 0 ? agreeWeight / totalWeight : 0;
  const opposeRatio = totalWeight > 0 ? opposeWeight / totalWeight : 0;
  const neutralRatio = totalWeight > 0 ? neutralWeight / totalWeight : 0;

  const disagreementPenalty = opposeRatio * safeConflictPen + neutralRatio * safeNeutralPen;
  const regimePenalty = alignmentPenalty(params.regimeAlignment);
  const mtfPenalty = alignmentPenalty(params.mtfAlignment);
  const totalPenalty = disagreementPenalty + regimePenalty + mtfPenalty;
  const calibratedConfidence = clamp01(rawConfidence - totalPenalty);

  let band: ConfidenceBand;
  let taperApplied = false;
  let allowAutoEntry = true;
  let riskMultiplier = 1;
  let reason: ConfidenceCalibrationReason | null = null;

  if (isReduceOnly) {
    band = "REDUCE_ONLY_EXEMPT";
  } else if (calibratedConfidence + epsilon < safeMinEntry) {
    band = "BELOW_MIN_BLOCK";
    allowAutoEntry = false;
    riskMultiplier = 0;
    reason = "LOW_CALIBRATED_CONFIDENCE";
  } else if (calibratedConfidence + epsilon < safeTaperUpper) {
    band = "TAPERED_BAND";
    taperApplied = true;
    riskMultiplier = safeTaperMult;
    reason = "CONFIDENCE_TAPER_APPLIED";
  } else {
    band = "FULL_CONVICTION";
  }

  return {
    rawConfidence,
    calibratedConfidence,
    agreeRatio,
    opposeRatio,
    neutralRatio,
    disagreementPenalty,
    regimePenalty,
    mtfPenalty,
    totalPenalty,
    band,
    taperApplied,
    allowAutoEntry,
    riskMultiplier,
    reason,
  };
}
