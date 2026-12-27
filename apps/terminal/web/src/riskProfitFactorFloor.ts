export type PfFloorTier = "robust" | "solid" | "thin" | "below_be" | "invalid";

export const PF_FLOOR_THIN_PP = 5.0;
export const PF_FLOOR_ROBUST_PP = 12.0;

export interface RiskPfFloorInput {
  winRate: number;
  avgWinR: number;
  avgLossR?: number;
}

export interface RiskPfFloorResult {
  valid: boolean;
  currentWrPct: number;
  breakEvenWrPct: number;
  wrMarginPp: number;
  impliedPf: number | null;
  pfInfinite: boolean;
  minAvgWinRAtCurrentWr: number | null;
  expectancyR: number;
  tier: PfFloorTier;
}

const EPS = 1e-9;

/**
 * Pure TS break-even win-rate margin, minimum payoff floor, and implied
 * Profit Factor evaluator for `RiskTab`.
 */
export function computeRiskPfFloor(input: RiskPfFloorInput): RiskPfFloorResult {
  const avgLossR = input.avgLossR ?? 1;
  if (
    !Number.isFinite(input.winRate) ||
    !Number.isFinite(input.avgWinR) ||
    !Number.isFinite(avgLossR) ||
    input.winRate < 0 ||
    input.winRate > 1 ||
    input.avgWinR <= 0 ||
    avgLossR <= 0
  ) {
    return {
      valid: false,
      currentWrPct: 0,
      breakEvenWrPct: 0,
      wrMarginPp: 0,
      impliedPf: null,
      pfInfinite: false,
      minAvgWinRAtCurrentWr: null,
      expectancyR: 0,
      tier: "invalid",
    };
  }

  const p = input.winRate;
  const q = 1 - p;
  const breakEvenWrPct = (avgLossR / (input.avgWinR + avgLossR)) * 100;
  const currentWrPct = p * 100;
  const wrMarginPp = currentWrPct - breakEvenWrPct;
  const grossWinR = p * input.avgWinR;
  const grossLossR = q * avgLossR;
  const pfInfinite = grossWinR > EPS && grossLossR <= EPS;
  const impliedPf = grossLossR > EPS ? grossWinR / grossLossR : null;
  const minAvgWinRAtCurrentWr = p > EPS ? grossLossR / p : null;
  const expectancyR = grossWinR - grossLossR;

  const tier: PfFloorTier =
    wrMarginPp <= EPS
      ? "below_be"
      : wrMarginPp < PF_FLOOR_THIN_PP
        ? "thin"
        : wrMarginPp < PF_FLOOR_ROBUST_PP
          ? "solid"
          : "robust";

  return {
    valid: true,
    currentWrPct,
    breakEvenWrPct,
    wrMarginPp,
    impliedPf,
    pfInfinite,
    minAvgWinRAtCurrentWr,
    expectancyR,
    tier,
  };
}
