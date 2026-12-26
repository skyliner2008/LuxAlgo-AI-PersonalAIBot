import type { PayoutTrackerResult } from "./payoutTracker.js";
import type { RiskChallengeDaysResult } from "./riskChallengeTimer.js";
import type { RiskConsistencyGateResult } from "./riskConsistencyGate.js";

export type ChecklistGateStatus = "pass" | "pending" | "blocked";
export type PayoutOverallStatus = "ready" | "in_progress" | "blocked";

export interface PayoutChecklistGate {
  id: "target" | "consistency" | "days";
  status: ChecklistGateStatus;
  detail: string;
}

export interface RiskPayoutChecklistInput {
  payout: PayoutTrackerResult;
  consistency: RiskConsistencyGateResult;
  tradingDays: RiskChallengeDaysResult;
  breached?: string | null;
  killSwitchArmed?: boolean;
}

export interface RiskPayoutChecklistResult {
  gates: PayoutChecklistGate[];
  passedCount: number;
  totalGates: number;
  overallStatus: PayoutOverallStatus;
  payoutReady: boolean;
  estimatedPayoutUsd: number;
  blockerReason: string | null;
}

/**
 * Unifies the 3 prop-firm payout gates (`profit target`, `best-day consistency`, and
 * `minimum trading days`) plus live account breach / kill-switch status into a single
 * pass/pending/blocked checklist.
 */
export function buildRiskPayoutChecklist(
  input: RiskPayoutChecklistInput,
): RiskPayoutChecklistResult {
  const breach = typeof input.breached === "string" && input.breached.trim().length > 0
    ? input.breached.trim()
    : null;
  const hardBlocked = breach !== null || input.killSwitchArmed === true;

  const targetStatus: ChecklistGateStatus = input.payout.passed
    ? "pass"
    : hardBlocked
      ? "blocked"
      : "pending";
  const targetDetail = input.payout.passed
    ? `${input.payout.progressPct.toFixed(0)}%`
    : `${Math.max(0, input.payout.progressPct).toFixed(0)}% · -$${Math.round(input.payout.remainingToTargetUsd).toLocaleString()}`;

  const consistencyStatus: ChecklistGateStatus = input.consistency.payoutEligible
    ? "pass"
    : input.consistency.status === "breach"
      ? "blocked"
      : "pending";
  const consistencyDetail = input.consistency.bestDaySharePct !== null
    ? input.consistency.extraProfitNeededUsd > 1e-6
      ? `${input.consistency.bestDaySharePct.toFixed(1)}% (+$${Math.ceil(input.consistency.extraProfitNeededUsd).toLocaleString()})`
      : `${input.consistency.bestDaySharePct.toFixed(1)}% ≤ ${input.consistency.targetSharePct}%`
    : "—";

  const daysStatus: ChecklistGateStatus = input.tradingDays.daysMet
    ? "pass"
    : hardBlocked
      ? "blocked"
      : "pending";
  const daysDetail = `${input.tradingDays.completedDays}/${input.tradingDays.minTradingDays}d`;

  const gates: PayoutChecklistGate[] = [
    { id: "target", status: targetStatus, detail: targetDetail },
    { id: "consistency", status: consistencyStatus, detail: consistencyDetail },
    { id: "days", status: daysStatus, detail: daysDetail },
  ];

  const passedCount = gates.filter((g) => g.status === "pass").length;
  const totalGates = gates.length;

  let overallStatus: PayoutOverallStatus;
  let blockerReason: string | null = null;
  if (hardBlocked) {
    overallStatus = "blocked";
    blockerReason = breach ?? "kill-switch";
  } else if (passedCount === totalGates) {
    overallStatus = "ready";
  } else if (gates.some((g) => g.status === "blocked")) {
    overallStatus = "blocked";
    blockerReason = "consistency-breach";
  } else {
    overallStatus = "in_progress";
  }

  return {
    gates,
    passedCount,
    totalGates,
    overallStatus,
    payoutReady: overallStatus === "ready",
    estimatedPayoutUsd: Number.isFinite(input.payout.estimatedPayoutUsd) ? input.payout.estimatedPayoutUsd : 0,
    blockerReason,
  };
}
