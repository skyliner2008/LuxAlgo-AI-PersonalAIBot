export type RiskTargetEtaTier = "ready" | "fast" | "steady" | "long" | "no_edge";

export interface DailyStatLike {
  netPnl?: number | null;
}

export interface RiskTargetEtaInput {
  remainingTargetUsd: number;
  extraConsistencyProfitUsd: number;
  targetProfitUsd: number;
  consistencySharePct?: number;
  dailyStats: readonly DailyStatLike[];
}

export interface RiskTargetEtaResult {
  effectiveProfitNeededUsd: number;
  bindingDriver: "target" | "consistency" | "none";
  greenDayCount: number;
  avgGreenDayUsd: number | null;
  consistencyDailyCapUsd: number;
  effectiveDailyPaceUsd: number | null;
  isCappedByConsistency: boolean;
  estimatedDays: number | null;
  tier: RiskTargetEtaTier;
}

const EPS = 1e-6;

function safeNonNeg(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, value) : 0;
}

/**
 * Pure TS consistency-adjusted remaining trading days forecast combining
 * remaining profit target ($), extra dilution profit needed for consistency,
 * average positive daily P&L, and the single-day consistency cap.
 */
export function computeRiskTargetEta(input: RiskTargetEtaInput): RiskTargetEtaResult {
  const remainingTargetUsd = safeNonNeg(input.remainingTargetUsd);
  const extraConsistencyProfitUsd = safeNonNeg(input.extraConsistencyProfitUsd);
  const targetProfitUsd = safeNonNeg(input.targetProfitUsd);
  const capPct =
    typeof input.consistencySharePct === "number" &&
    Number.isFinite(input.consistencySharePct) &&
    input.consistencySharePct > 0 &&
    input.consistencySharePct <= 100
      ? input.consistencySharePct
      : 30;

  const effectiveProfitNeededUsd = Math.max(remainingTargetUsd, extraConsistencyProfitUsd);
  const bindingDriver: "target" | "consistency" | "none" =
    effectiveProfitNeededUsd <= EPS
      ? "none"
      : extraConsistencyProfitUsd > remainingTargetUsd + EPS
        ? "consistency"
        : "target";

  let greenSum = 0;
  let greenDayCount = 0;
  for (const row of input.dailyStats) {
    if (row && typeof row.netPnl === "number" && Number.isFinite(row.netPnl) && row.netPnl > EPS) {
      greenSum += row.netPnl;
      greenDayCount += 1;
    }
  }

  const avgGreenDayUsd = greenDayCount > 0 ? greenSum / greenDayCount : null;
  const consistencyDailyCapUsd = targetProfitUsd > 0 ? targetProfitUsd * (capPct / 100) : 0;
  const isCappedByConsistency =
    avgGreenDayUsd !== null &&
    consistencyDailyCapUsd > EPS &&
    avgGreenDayUsd > consistencyDailyCapUsd + EPS;
  const effectiveDailyPaceUsd =
    avgGreenDayUsd === null
      ? null
      : isCappedByConsistency
        ? consistencyDailyCapUsd
        : avgGreenDayUsd;

  if (effectiveProfitNeededUsd <= EPS) {
    return {
      effectiveProfitNeededUsd: 0,
      bindingDriver: "none",
      greenDayCount,
      avgGreenDayUsd,
      consistencyDailyCapUsd,
      effectiveDailyPaceUsd,
      isCappedByConsistency,
      estimatedDays: 0,
      tier: "ready",
    };
  }

  if (effectiveDailyPaceUsd === null || effectiveDailyPaceUsd <= EPS) {
    return {
      effectiveProfitNeededUsd,
      bindingDriver,
      greenDayCount,
      avgGreenDayUsd,
      consistencyDailyCapUsd,
      effectiveDailyPaceUsd: null,
      isCappedByConsistency: false,
      estimatedDays: null,
      tier: "no_edge",
    };
  }

  const estimatedDays = Math.ceil(effectiveProfitNeededUsd / effectiveDailyPaceUsd);
  const tier: RiskTargetEtaTier =
    estimatedDays <= 3 ? "fast" : estimatedDays <= 10 ? "steady" : "long";

  return {
    effectiveProfitNeededUsd,
    bindingDriver,
    greenDayCount,
    avgGreenDayUsd,
    consistencyDailyCapUsd,
    effectiveDailyPaceUsd,
    isCappedByConsistency,
    estimatedDays,
    tier,
  };
}
