export type EdgeSampleTier =
  | "high_conf"
  | "moderate"
  | "low_sample"
  | "refused"
  | "empty";

export const EDGE_HIGH_CONF_MIN_N = 100;
export const EDGE_MODERATE_MIN_N = 30;
export const EDGE_WIDE_CI_PP = 25;
export const EDGE_DRIFT_PP = 15;

export interface EdgeSampleInput {
  n?: number | null;
  estimate?: number | null;
  ci95?: readonly [number, number] | null;
  refused?: boolean;
  firstHalfEstimate?: number | null;
  secondHalfEstimate?: number | null;
}

export interface EdgeSampleQualityResult {
  n: number;
  ciWidthPp: number | null;
  halfSplitDriftPp: number | null;
  isWideCi: boolean;
  isHalfSplitDrift: boolean;
  isActionable: boolean;
  tier: EdgeSampleTier;
}

/**
 * Pure TS statistical sample-size & Wilson CI confidence grader for `edge-stats`
 * query results (`HIGH_CONF >=100 / MODERATE >=30 / LOW_SAMPLE <30 / REFUSED`),
 * flagging wide 95% confidence intervals (`>25pp`) and H1/H2 stability drift (`>15pp`).
 */
export function gradeEdgeSampleQuality(
  input: EdgeSampleInput | null | undefined,
): EdgeSampleQualityResult {
  if (!input) {
    return {
      n: 0,
      ciWidthPp: null,
      halfSplitDriftPp: null,
      isWideCi: false,
      isHalfSplitDrift: false,
      isActionable: false,
      tier: "empty",
    };
  }

  const n =
    typeof input.n === "number" && Number.isFinite(input.n) && input.n > 0
      ? Math.floor(input.n)
      : 0;

  let ciWidthPp: number | null = null;
  if (
    input.ci95 &&
    typeof input.ci95[0] === "number" &&
    typeof input.ci95[1] === "number" &&
    Number.isFinite(input.ci95[0]) &&
    Number.isFinite(input.ci95[1])
  ) {
    ciWidthPp = Math.max(0, (input.ci95[1] - input.ci95[0]) * 100);
  }

  let halfSplitDriftPp: number | null = null;
  if (
    typeof input.firstHalfEstimate === "number" &&
    typeof input.secondHalfEstimate === "number" &&
    Number.isFinite(input.firstHalfEstimate) &&
    Number.isFinite(input.secondHalfEstimate)
  ) {
    halfSplitDriftPp = Math.abs(input.firstHalfEstimate - input.secondHalfEstimate) * 100;
  }

  const isWideCi = ciWidthPp !== null && ciWidthPp > EDGE_WIDE_CI_PP;
  const isHalfSplitDrift =
    halfSplitDriftPp !== null && halfSplitDriftPp > EDGE_DRIFT_PP;

  const tier: EdgeSampleTier = input.refused
    ? "refused"
    : n === 0
      ? "empty"
      : n >= EDGE_HIGH_CONF_MIN_N
        ? "high_conf"
        : n >= EDGE_MODERATE_MIN_N
          ? "moderate"
          : "low_sample";

  const isActionable =
    (tier === "high_conf" || tier === "moderate") && !isWideCi && !isHalfSplitDrift;

  return {
    n,
    ciWidthPp,
    halfSplitDriftPp,
    isWideCi,
    isHalfSplitDrift,
    isActionable,
    tier,
  };
}
