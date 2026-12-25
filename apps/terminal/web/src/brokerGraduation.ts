export type GraduationCheckId =
  | "trades"
  | "profitFactor"
  | "edgeScore"
  | "drawdownHeadroom"
  | "guardrailsConfigured"
  | "safetyClear";

export type GraduationCheckStatus = "pass" | "warn" | "fail";

export type GraduationTier = "ready" | "progressing" | "building" | "blocked";

export interface GraduationCheckItem {
  id: GraduationCheckId;
  weight: number;
  status: GraduationCheckStatus;
  critical: boolean;
  valueText: string;
  targetText: string;
}

export interface BrokerGraduationInput {
  closedTrades: number;
  wins: number;
  profitFactor: number | null;
  profitFactorIsInfinite: boolean;
  edgeScore: number | null;
  dailyLossPctUsed: number;
  maxLossPctUsed: number;
  breached: string | null;
  killSwitchOn: boolean;
  pausedEndpointsCount: number;
  maxDailyLoss?: number;
  noDailyLossLimit?: boolean;
  maxPositionNotional?: number;
  unlimitedPositionSize?: boolean;
}

export interface BrokerGraduationReport {
  score: number;
  tier: GraduationTier;
  passedCount: number;
  totalCount: number;
  criticalBlocked: boolean;
  checks: GraduationCheckItem[];
}

export const GRADUATION_THRESHOLDS = {
  minClosedTrades: 20,
  warnClosedTrades: 10,
  minProfitFactor: 1.25,
  warnProfitFactor: 1.0,
  minEdgeScore: 50,
  warnEdgeScore: 35,
  maxPassDdUsedPct: 50,
  maxWarnDdUsedPct: 80,
} as const;

function safeNonNeg(value: number | null | undefined): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : 0;
}

function safeFiniteOrNull(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

export function evaluateBrokerGraduation(input: BrokerGraduationInput): BrokerGraduationReport {
  const closedTrades = Math.floor(safeNonNeg(input.closedTrades));
  const wins = Math.floor(safeNonNeg(input.wins));
  const pf = safeFiniteOrNull(input.profitFactor);
  const edge = safeFiniteOrNull(input.edgeScore);
  const dailyDdUsed = Math.min(100, safeNonNeg(input.dailyLossPctUsed));
  const maxDdUsed = Math.min(100, safeNonNeg(input.maxLossPctUsed));
  const pausedCount = Math.floor(safeNonNeg(input.pausedEndpointsCount));
  const breached = typeof input.breached === "string" && input.breached.trim().length > 0;
  const maxDailyLoss = safeNonNeg(input.maxDailyLoss);
  const maxPosNotional = safeNonNeg(input.maxPositionNotional);

  const tradesStatus: GraduationCheckStatus =
    closedTrades >= GRADUATION_THRESHOLDS.minClosedTrades
      ? "pass"
      : closedTrades >= GRADUATION_THRESHOLDS.warnClosedTrades
        ? "warn"
        : "fail";

  let pfStatus: GraduationCheckStatus = "fail";
  let pfValue = "—";
  if (closedTrades > 0) {
    if (input.profitFactorIsInfinite && wins > 0) {
      pfStatus = "pass";
      pfValue = "∞";
    } else if (pf !== null) {
      pfValue = pf.toFixed(2);
      pfStatus =
        pf >= GRADUATION_THRESHOLDS.minProfitFactor
          ? "pass"
          : pf >= GRADUATION_THRESHOLDS.warnProfitFactor
            ? "warn"
            : "fail";
    }
  }

  const edgeStatus: GraduationCheckStatus =
    edge === null
      ? "fail"
      : edge >= GRADUATION_THRESHOLDS.minEdgeScore
        ? "pass"
        : edge >= GRADUATION_THRESHOLDS.warnEdgeScore
          ? "warn"
          : "fail";

  const worstDdUsed = Math.max(dailyDdUsed, maxDdUsed);
  const ddStatus: GraduationCheckStatus = breached
    ? "fail"
    : worstDdUsed < GRADUATION_THRESHOLDS.maxPassDdUsedPct
      ? "pass"
      : worstDdUsed < GRADUATION_THRESHOLDS.maxWarnDdUsedPct
        ? "warn"
        : "fail";

  const hasDailyCap = !input.noDailyLossLimit && maxDailyLoss > 0;
  const hasNotionalCap = !input.unlimitedPositionSize && maxPosNotional > 0;
  const railsStatus: GraduationCheckStatus =
    hasDailyCap && hasNotionalCap ? "pass" : hasDailyCap || hasNotionalCap ? "warn" : "fail";
  const railsValue = hasDailyCap && hasNotionalCap ? "2/2" : hasDailyCap || hasNotionalCap ? "1/2" : "0/2";

  const safetyStatus: GraduationCheckStatus = input.killSwitchOn
    ? "fail"
    : pausedCount > 0
      ? "warn"
      : "pass";
  const safetyValue = input.killSwitchOn ? "KILL" : pausedCount > 0 ? `PAUSE ${pausedCount}` : "CLEAR";

  const checks: GraduationCheckItem[] = [
    {
      id: "trades",
      weight: 20,
      status: tradesStatus,
      critical: false,
      valueText: `${closedTrades}`,
      targetText: `>= ${GRADUATION_THRESHOLDS.minClosedTrades}`,
    },
    {
      id: "profitFactor",
      weight: 20,
      status: pfStatus,
      critical: false,
      valueText: pfValue,
      targetText: `>= ${GRADUATION_THRESHOLDS.minProfitFactor.toFixed(2)}`,
    },
    {
      id: "edgeScore",
      weight: 15,
      status: edgeStatus,
      critical: false,
      valueText: edge !== null ? edge.toFixed(1) : "—",
      targetText: `>= ${GRADUATION_THRESHOLDS.minEdgeScore}`,
    },
    {
      id: "drawdownHeadroom",
      weight: 20,
      status: ddStatus,
      critical: true,
      valueText: breached ? "BREACH" : `${worstDdUsed.toFixed(0)}%`,
      targetText: `< ${GRADUATION_THRESHOLDS.maxPassDdUsedPct}%`,
    },
    {
      id: "guardrailsConfigured",
      weight: 10,
      status: railsStatus,
      critical: false,
      valueText: railsValue,
      targetText: "2/2",
    },
    {
      id: "safetyClear",
      weight: 15,
      status: safetyStatus,
      critical: true,
      valueText: safetyValue,
      targetText: "CLEAR",
    },
  ];

  const rawScore = checks.reduce(
    (sum, item) => sum + (item.status === "pass" ? item.weight : item.status === "warn" ? item.weight * 0.5 : 0),
    0,
  );
  const score = Math.max(0, Math.min(100, Math.round(rawScore)));
  const passedCount = checks.filter((item) => item.status === "pass").length;
  const criticalBlocked = checks.some((item) => item.critical && item.status === "fail");
  const allCriticalPass = checks.every((item) => !item.critical || item.status === "pass");

  const tier: GraduationTier = criticalBlocked
    ? "blocked"
    : score >= 85 && passedCount >= 5 && allCriticalPass
      ? "ready"
      : score >= 50
        ? "progressing"
        : "building";

  return {
    score,
    tier,
    passedCount,
    totalCount: checks.length,
    criticalBlocked,
    checks,
  };
}
