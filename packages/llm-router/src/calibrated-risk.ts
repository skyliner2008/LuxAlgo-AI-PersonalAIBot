/**
 * Composite Admission Calibration Helper.
 * Combines Walk-Forward IS/OOS overfit-decay (`evaluateWalkForwardOverfitDecay`),
 * rolling-N-trade ECMA regime filter (`evaluateEquityCurveMaFilter`), and
 * 4-agent signal confidence calibration (`evaluateSignalConfidenceCalibration`)
 * into a single deterministic multiplier with strict fail-closed `0x` precedence
 * and full `reduceOnly` exit exemption.
 * Exact `<= 1e-6` parity with Mobile `state/PreTradeAdmissionPipeline.kt`.
 */
import {
  DEFAULT_CONFIDENCE_TAPER_MULTIPLIER,
  DEFAULT_MIN_ENTRY_CONFIDENCE,
  DEFAULT_TAPER_UPPER_CONFIDENCE,
  evaluateSignalConfidenceCalibration,
  type AgentVoteInput,
  type AlignmentState,
  type ConfidenceCalibrationResult,
} from "./confidence-calibration.js";
import {
  DEFAULT_ECMA_TAPER_MULTIPLIER,
  DEFAULT_ECMA_WINDOW_TRADES,
  DEFAULT_WF_MIN_DECAY_RATIO,
  DEFAULT_WF_MIN_IS_SAMPLES,
  DEFAULT_WF_MIN_OOS_SAMPLES,
  DEFAULT_WF_TAPER_MULTIPLIER,
  evaluateEquityCurveMaFilter,
  evaluateWalkForwardOverfitDecay,
  type EquityCurveMaResult,
  type WalkForwardDecayResult,
} from "./walkforward-guard.js";

export type CalibratedRiskBlockingStage = "WALK_FORWARD" | "CONFIDENCE_CALIBRATION" | "BASE_RISK";

export interface CalibratedRiskInput {
  proposedSide: "buy" | "sell" | "long" | "short";
  rawConfidence: number;
  votes: readonly AgentVoteInput[];
  inSampleRMultiples: readonly number[];
  outOfSampleRMultiples: readonly number[];
  equityCurve: readonly number[];
  baseRiskMultiplier?: number;
  regimeAlignment?: AlignmentState;
  mtfAlignment?: AlignmentState;
  priorBelowMa?: boolean;
  ecmaWindowTrades?: number;
  ecmaTaperMultiplier?: number;
  minIsSamples?: number;
  minOosSamples?: number;
  minDecayRatio?: number;
  wfTaperMultiplier?: number;
  blockOnNegativeOos?: boolean;
  minEntryConfidence?: number;
  taperUpperConfidence?: number;
  confidenceTaperMultiplier?: number;
  isReduceOnly?: boolean;
}

export interface CalibratedRiskResult {
  allowed: boolean;
  effectiveRiskMultiplier: number;
  baseRiskMultiplier: number;
  taperApplied: boolean;
  exemptedReduceOnly: boolean;
  blockingStage: CalibratedRiskBlockingStage | null;
  blockingReason: string | null;
  activeReasons: string[];
  walkForward: WalkForwardDecayResult;
  ecma: EquityCurveMaResult;
  confidence: ConfidenceCalibrationResult;
}

export function computeCalibratedRiskMultiplier(input: CalibratedRiskInput): CalibratedRiskResult {
  const safeBase =
    input.baseRiskMultiplier !== undefined &&
    Number.isFinite(input.baseRiskMultiplier) &&
    input.baseRiskMultiplier >= 0
      ? input.baseRiskMultiplier
      : 1;
  const isReduceOnly = input.isReduceOnly === true;

  const walkForward = evaluateWalkForwardOverfitDecay({
    inSampleRMultiples: input.inSampleRMultiples,
    outOfSampleRMultiples: input.outOfSampleRMultiples,
    baseRiskMultiplier: safeBase,
    minIsSamples: input.minIsSamples ?? DEFAULT_WF_MIN_IS_SAMPLES,
    minOosSamples: input.minOosSamples ?? DEFAULT_WF_MIN_OOS_SAMPLES,
    minDecayRatio: input.minDecayRatio ?? DEFAULT_WF_MIN_DECAY_RATIO,
    taperMultiplier: input.wfTaperMultiplier ?? DEFAULT_WF_TAPER_MULTIPLIER,
    blockOnNegativeOos: input.blockOnNegativeOos ?? true,
  });

  const ecma = evaluateEquityCurveMaFilter({
    equityCurve: input.equityCurve,
    windowTrades: input.ecmaWindowTrades ?? DEFAULT_ECMA_WINDOW_TRADES,
    baseRiskMultiplier: walkForward.riskMultiplier,
    taperMultiplier: input.ecmaTaperMultiplier ?? DEFAULT_ECMA_TAPER_MULTIPLIER,
    priorBelowMa: input.priorBelowMa ?? false,
    isReduceOnly,
  });

  const confidence = evaluateSignalConfidenceCalibration({
    proposedSide: input.proposedSide,
    rawConfidence: input.rawConfidence,
    votes: input.votes,
    regimeAlignment: input.regimeAlignment,
    mtfAlignment: input.mtfAlignment,
    minEntryConfidence: input.minEntryConfidence ?? DEFAULT_MIN_ENTRY_CONFIDENCE,
    taperUpperConfidence: input.taperUpperConfidence ?? DEFAULT_TAPER_UPPER_CONFIDENCE,
    taperMultiplier: input.confidenceTaperMultiplier ?? DEFAULT_CONFIDENCE_TAPER_MULTIPLIER,
    isReduceOnly,
  });

  // Reduce-only exits must never be blocked or zeroed out by entry-only calibration/decay guards.
  if (isReduceOnly) {
    return {
      allowed: true,
      effectiveRiskMultiplier: 1,
      baseRiskMultiplier: safeBase,
      taperApplied: false,
      exemptedReduceOnly: true,
      blockingStage: null,
      blockingReason: null,
      activeReasons: [],
      walkForward,
      ecma,
      confidence,
    };
  }

  let blockingStage: CalibratedRiskBlockingStage | null = null;
  let blockingReason: string | null = null;
  if (!walkForward.allowNewEntries) {
    blockingStage = "WALK_FORWARD";
    blockingReason = walkForward.reason;
  } else if (!confidence.allowAutoEntry) {
    blockingStage = "CONFIDENCE_CALIBRATION";
    blockingReason = confidence.reason;
  } else if (safeBase <= 0) {
    blockingStage = "BASE_RISK";
    blockingReason = "ZERO_BASE_RISK_MULTIPLIER";
  }

  const effectiveRiskMultiplier = blockingStage !== null ? 0 : ecma.riskMultiplier * confidence.riskMultiplier;
  const activeReasons: string[] = [];
  if (walkForward.reason !== null) activeReasons.push(walkForward.reason);
  if (ecma.reason !== null) activeReasons.push(ecma.reason);
  if (confidence.reason !== null) activeReasons.push(confidence.reason);
  if (blockingStage === "BASE_RISK" && blockingReason !== null) activeReasons.push(blockingReason);

  return {
    allowed: blockingStage === null && effectiveRiskMultiplier > 0,
    effectiveRiskMultiplier,
    baseRiskMultiplier: safeBase,
    taperApplied:
      blockingStage === null &&
      (walkForward.taperApplied || ecma.taperApplied || confidence.taperApplied),
    exemptedReduceOnly: false,
    blockingStage,
    blockingReason,
    activeReasons,
    walkForward,
    ecma,
    confidence,
  };
}
