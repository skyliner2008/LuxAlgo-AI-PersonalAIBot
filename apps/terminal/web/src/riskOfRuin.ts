export type RiskRuinTier = "optimal" | "caution" | "high" | "negative_ev";
export type DrawdownAlertLevel = "ok" | "warning" | "critical";

export const DD_ALERT_WARN_PCT = 60;
export const DD_ALERT_CRITICAL_PCT = 80;

export interface RiskOfRuinInput {
  winRate: number;
  avgWinR: number;
  avgLossR?: number;
  riskPerTradePct: number;
  maxDrawdownPct: number;
}

export interface RiskOfRuinResult {
  valid: boolean;
  expectancyR: number;
  fullKellyPct: number;
  halfKellyPct: number;
  quarterKellyPct: number;
  riskOfRuinPct: number;
  unitsToRuin: number;
  tier: RiskRuinTier;
  overKelly: boolean;
}

export interface DrawdownAlertStatus {
  level: DrawdownAlertLevel;
  dailyLevel: DrawdownAlertLevel;
  maxLevel: DrawdownAlertLevel;
  worstUsedPct: number;
  warnPct: number;
  criticalPct: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function levelForPct(usedPct: number, warnPct: number, criticalPct: number): DrawdownAlertLevel {
  if (!Number.isFinite(usedPct) || usedPct < 0) return "ok";
  if (usedPct >= criticalPct) return "critical";
  if (usedPct >= warnPct) return "warning";
  return "ok";
}

export function evaluateDrawdownAlerts(
  dailyLossPctUsed: number,
  maxLossPctUsed: number,
  warnPct: number = DD_ALERT_WARN_PCT,
  criticalPct: number = DD_ALERT_CRITICAL_PCT,
): DrawdownAlertStatus {
  const safeDaily = Number.isFinite(dailyLossPctUsed) ? Math.max(0, dailyLossPctUsed) : 0;
  const safeMax = Number.isFinite(maxLossPctUsed) ? Math.max(0, maxLossPctUsed) : 0;
  const dailyLevel = levelForPct(safeDaily, warnPct, criticalPct);
  const maxLevel = levelForPct(safeMax, warnPct, criticalPct);
  const level: DrawdownAlertLevel =
    dailyLevel === "critical" || maxLevel === "critical"
      ? "critical"
      : dailyLevel === "warning" || maxLevel === "warning"
        ? "warning"
        : "ok";
  return {
    level,
    dailyLevel,
    maxLevel,
    worstUsedPct: Math.max(safeDaily, safeMax),
    warnPct,
    criticalPct,
  };
}

/**
 * Pure Kelly fraction and approximate Risk-of-Ruin calculator.
 * Uses normalized edge = E[R] / E[|R|], which reduces exactly to Gambler's Ruin (q/p)^U
 * when avgWinR === avgLossR, and clamps all outputs safely inside finite bounds.
 */
export function computeRiskOfRuin(input: RiskOfRuinInput): RiskOfRuinResult {
  const avgLossR = input.avgLossR ?? 1;
  if (
    !Number.isFinite(input.winRate) ||
    !Number.isFinite(input.avgWinR) ||
    !Number.isFinite(avgLossR) ||
    !Number.isFinite(input.riskPerTradePct) ||
    !Number.isFinite(input.maxDrawdownPct) ||
    input.winRate < 0 ||
    input.winRate > 1 ||
    input.avgWinR <= 0 ||
    avgLossR <= 0 ||
    input.riskPerTradePct <= 0 ||
    input.maxDrawdownPct <= 0
  ) {
    return {
      valid: false,
      expectancyR: 0,
      fullKellyPct: 0,
      halfKellyPct: 0,
      quarterKellyPct: 0,
      riskOfRuinPct: 100,
      unitsToRuin: 0,
      tier: "negative_ev",
      overKelly: false,
    };
  }

  const p = input.winRate;
  const q = 1 - p;
  const b = input.avgWinR / avgLossR;
  const expectancyR = p * input.avgWinR - q * avgLossR;
  const rawKelly = b > 0 ? p - q / b : -1;
  const fullKellyPct = clamp(rawKelly * 100, 0, 100);
  const halfKellyPct = fullKellyPct * 0.5;
  const quarterKellyPct = fullKellyPct * 0.25;
  const unitsToRuin = Math.max(1, input.maxDrawdownPct / (input.riskPerTradePct * avgLossR));

  let riskOfRuinPct: number;
  if (expectancyR <= 0) {
    riskOfRuinPct = 100;
  } else if (p >= 1) {
    riskOfRuinPct = 0;
  } else {
    const meanAbsR = p * input.avgWinR + q * avgLossR;
    const edge = clamp(expectancyR / meanAbsR, 0, 0.999999);
    const ratio = (1 - edge) / (1 + edge);
    riskOfRuinPct = clamp(Math.pow(ratio, unitsToRuin) * 100, 0, 100);
  }

  const overKelly = fullKellyPct > 0 && input.riskPerTradePct > halfKellyPct;
  const tier: RiskRuinTier =
    expectancyR <= 0
      ? "negative_ev"
      : riskOfRuinPct < 5 && !overKelly
        ? "optimal"
        : riskOfRuinPct < 20
          ? "caution"
          : "high";

  return {
    valid: true,
    expectancyR,
    fullKellyPct,
    halfKellyPct,
    quarterKellyPct,
    riskOfRuinPct,
    unitsToRuin,
    tier,
    overKelly,
  };
}
