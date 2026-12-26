import { computeRiskOfRuin } from "./riskOfRuin.js";

export type RiskFrontierStatus =
  | "within_cap"
  | "over_cap"
  | "no_safe"
  | "negative_ev"
  | "invalid";

export const DEFAULT_FRONTIER_GRID: readonly number[] = [0.25, 0.5, 1.0, 1.5, 2.0];
export const DEFAULT_RUIN_CAP_PCT = 5.0;

export interface RiskFrontierInput {
  winRate: number;
  avgWinR: number;
  avgLossR?: number;
  riskPerTradePct: number;
  maxDrawdownPct: number;
  ruinCapPct?: number;
  grid?: readonly number[];
}

export interface RiskFrontierPoint {
  riskPct: number;
  ruinPct: number;
  survivalPct: number;
  growthPerTradePct: number;
  growthToRuinRatio: number;
  safeUnderCap: boolean;
  overKelly: boolean;
  isMaxSafe: boolean;
  isBestRatio: boolean;
}

export interface RiskFrontierResult {
  valid: boolean;
  ruinCapPct: number;
  currentRiskPct: number;
  maxSafeRiskPct: number | null;
  bestRatioRiskPct: number | null;
  bestRatioValue: number;
  status: RiskFrontierStatus;
  points: RiskFrontierPoint[];
}

/**
 * Pure TS optimal-risk frontier evaluator for `RiskTab`.
 * Reuses `computeRiskOfRuin` across a fixed risk-per-trade grid
 * (default 0.25% -> 2.0%) to surface the highest risk % staying below
 * the ruin cap (<5%) and the best expected-growth-per-ruin sweet spot.
 */
export function computeRiskOptimalFrontier(
  input: RiskFrontierInput,
): RiskFrontierResult {
  const ruinCapPct =
    typeof input.ruinCapPct === "number" && Number.isFinite(input.ruinCapPct) && input.ruinCapPct > 0
      ? input.ruinCapPct
      : DEFAULT_RUIN_CAP_PCT;
  const avgLossR = input.avgLossR ?? 1;
  const rawGrid = input.grid && input.grid.length > 0 ? input.grid : DEFAULT_FRONTIER_GRID;
  const grid = Array.from(
    new Set(rawGrid.filter((v) => Number.isFinite(v) && v > 0)),
  ).sort((a, b) => a - b);

  const probe = computeRiskOfRuin({
    winRate: input.winRate,
    avgWinR: input.avgWinR,
    avgLossR,
    riskPerTradePct: input.riskPerTradePct,
    maxDrawdownPct: input.maxDrawdownPct,
  });

  if (!probe.valid || grid.length === 0) {
    return {
      valid: false,
      ruinCapPct,
      currentRiskPct: 0,
      maxSafeRiskPct: null,
      bestRatioRiskPct: null,
      bestRatioValue: 0,
      status: "invalid",
      points: [],
    };
  }

  const rawPoints = grid.map((riskPct) => {
    const res = computeRiskOfRuin({
      winRate: input.winRate,
      avgWinR: input.avgWinR,
      avgLossR,
      riskPerTradePct: riskPct,
      maxDrawdownPct: input.maxDrawdownPct,
    });
    const ruinPct = res.riskOfRuinPct;
    const survivalPct = Math.max(0, 100 - ruinPct);
    const growthPerTradePct = res.expectancyR > 0 ? riskPct * res.expectancyR : 0;
    const growthToRuinRatio =
      res.expectancyR > 0 ? growthPerTradePct / Math.max(0.1, ruinPct) : 0;
    const safeUnderCap = res.expectancyR > 0 && ruinPct < ruinCapPct;
    return {
      riskPct,
      ruinPct,
      survivalPct,
      growthPerTradePct,
      growthToRuinRatio,
      safeUnderCap,
      overKelly: res.overKelly,
      isMaxSafe: false,
      isBestRatio: false,
    };
  });

  let maxSafeRiskPct: number | null = null;
  let bestRatioRiskPct: number | null = null;
  let bestRatioValue = 0;

  if (probe.expectancyR > 0) {
    const safePoints = rawPoints.filter((p) => p.safeUnderCap);
    const lastSafe = safePoints[safePoints.length - 1];
    if (lastSafe) {
      maxSafeRiskPct = lastSafe.riskPct;
    }
    const candidates = safePoints.length > 0 ? safePoints : rawPoints;
    for (const p of candidates) {
      if (p.growthToRuinRatio > bestRatioValue) {
        bestRatioValue = p.growthToRuinRatio;
        bestRatioRiskPct = p.riskPct;
      }
    }
  }

  const points: RiskFrontierPoint[] = rawPoints.map((p) => ({
    ...p,
    isMaxSafe: maxSafeRiskPct !== null && Math.abs(p.riskPct - maxSafeRiskPct) < 1e-9,
    isBestRatio: bestRatioRiskPct !== null && Math.abs(p.riskPct - bestRatioRiskPct) < 1e-9,
  }));

  let status: RiskFrontierStatus;
  if (probe.expectancyR <= 0) {
    status = "negative_ev";
  } else if (maxSafeRiskPct === null) {
    status = "no_safe";
  } else if (input.riskPerTradePct <= maxSafeRiskPct + 1e-6) {
    status = "within_cap";
  } else {
    status = "over_cap";
  }

  return {
    valid: true,
    ruinCapPct,
    currentRiskPct: input.riskPerTradePct,
    maxSafeRiskPct,
    bestRatioRiskPct,
    bestRatioValue,
    status,
    points,
  };
}
