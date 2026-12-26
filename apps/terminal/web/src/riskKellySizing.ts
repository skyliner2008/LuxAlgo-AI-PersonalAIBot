export type KellySizingTier =
  | "conservative"
  | "optimal"
  | "aggressive"
  | "negative_edge"
  | "insufficient";

export interface RiskKellySizingInput {
  /** Win rate as a 0..1 fraction (matches journal metrics & MC simulator). */
  winRate: number | null | undefined;
  /** Payoff ratio: average win divided by average loss (b > 0). */
  avgWinLossRatio: number | null | undefined;
  /** Current risk per trade in percent (e.g. 1.0 = 1%). */
  currentRiskPct: number | null | undefined;
  /** Optional closed trade count for low-sample flagging (< 15 trades). */
  closedTrades?: number | null;
}

export interface RiskKellySizingResult {
  tier: KellySizingTier;
  fullKellyPct: number | null;
  quarterKellyPct: number | null;
  halfKellyPct: number | null;
  currentRiskPct: number;
  /** Current risk divided by full Kelly (null when full Kelly <= 0 or unavailable). */
  fractionOfFullKelly: number | null;
  isLowSample: boolean;
}

export const KELLY_LOW_SAMPLE_TRADES = 15;

function toFiniteNumber(value: unknown): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/**
 * Pure TS Kelly-criterion position sizing helper comparing live `riskPerTradePct`
 * against Quarter-Kelly (`0.25 * f*`) and Half-Kelly (`0.50 * f*`), where
 * `f* = p - (1 - p) / b` (`p` = win rate 0..1, `b` = avgWin / avgLoss).
 *
 * Classifies positive-edge setups as:
 * - `conservative`: currentRiskPct <= quarterKellyPct
 * - `optimal`: quarterKellyPct < currentRiskPct <= halfKellyPct
 * - `aggressive`: currentRiskPct > halfKellyPct
 * Non-positive expectancy returns `negative_edge` (0% recommended).
 */
export function computeRiskKellySizing(
  input: RiskKellySizingInput,
): RiskKellySizingResult {
  const p = toFiniteNumber(input.winRate);
  const b = toFiniteNumber(input.avgWinLossRatio);
  const rawRisk = toFiniteNumber(input.currentRiskPct);
  const currentRiskPct = rawRisk !== null && rawRisk > 0 ? rawRisk : 0;
  const trades = toFiniteNumber(input.closedTrades);
  const isLowSample =
    trades !== null && trades > 0 && trades < KELLY_LOW_SAMPLE_TRADES;

  if (
    p === null ||
    b === null ||
    p <= 0 ||
    p > 1 ||
    b <= 0
  ) {
    return {
      tier: "insufficient",
      fullKellyPct: null,
      quarterKellyPct: null,
      halfKellyPct: null,
      currentRiskPct,
      fractionOfFullKelly: null,
      isLowSample,
    };
  }

  const fullKelly = p - (1 - p) / b;
  if (!Number.isFinite(fullKelly)) {
    return {
      tier: "insufficient",
      fullKellyPct: null,
      quarterKellyPct: null,
      halfKellyPct: null,
      currentRiskPct,
      fractionOfFullKelly: null,
      isLowSample,
    };
  }

  const fullKellyPct = fullKelly * 100;
  if (fullKelly <= 0) {
    return {
      tier: "negative_edge",
      fullKellyPct,
      quarterKellyPct: 0,
      halfKellyPct: 0,
      currentRiskPct,
      fractionOfFullKelly: null,
      isLowSample,
    };
  }

  const quarterKellyPct = fullKellyPct * 0.25;
  const halfKellyPct = fullKellyPct * 0.5;
  const eps = 1e-9;

  let tier: KellySizingTier;
  if (currentRiskPct <= quarterKellyPct + eps) {
    tier = "conservative";
  } else if (currentRiskPct <= halfKellyPct + eps) {
    tier = "optimal";
  } else {
    tier = "aggressive";
  }

  return {
    tier,
    fullKellyPct,
    quarterKellyPct,
    halfKellyPct,
    currentRiskPct,
    fractionOfFullKelly: currentRiskPct / fullKellyPct,
    isLowSample,
  };
}
