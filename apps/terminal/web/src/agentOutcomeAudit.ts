import type { AgentRunLike } from "./agentTrace.js";

export type OutcomeBucketId = "executed" | "proposed" | "blocked" | "hold" | "error";
export type OutcomeAuditTier =
  | "error_spike"
  | "dead_loop"
  | "blocked_heavy"
  | "active"
  | "empty";

export const OUTCOME_ERROR_SPIKE_PCT = 20;
export const OUTCOME_DEAD_LOOP_HOLD_PCT = 75;
export const OUTCOME_DEAD_LOOP_MIN_RUNS = 4;
export const OUTCOME_BLOCKED_HEAVY_PCT = 40;

export interface AgentOutcomeBucket {
  id: OutcomeBucketId;
  count: number;
  sharePct: number;
}

export interface AgentOutcomeAuditSummary {
  totalRuns: number;
  executedCount: number;
  proposedCount: number;
  blockedCount: number;
  holdCount: number;
  errorCount: number;
  holdSharePct: number;
  errorSharePct: number;
  blockedSharePct: number;
  activeSharePct: number;
  buckets: AgentOutcomeBucket[];
  tier: OutcomeAuditTier;
}

export function classifyAgentOutcome(raw: string | null | undefined): OutcomeBucketId {
  const s = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (s.includes("err") || s.includes("fail") || s.includes("timeout")) return "error";
  if (s.includes("exec") || s.includes("fill")) return "executed";
  if (s.includes("prop") || s.includes("draft")) return "proposed";
  if (s.includes("block") || s.includes("reject") || s.includes("deny") || s.includes("veto")) {
    return "blocked";
  }
  return "hold";
}

/**
 * Pure TS action-outcome distribution & dead-loop / error-spike audit for
 * `AgentsTab`. Detects high error rates (`>= 20%`), hold dead loops
 * (`>= 75% hold` across `>= 4` runs), and guardrail-blocked surges (`>= 40%`).
 */
export function computeAgentOutcomeAudit(
  runs: readonly AgentRunLike[] | null | undefined,
): AgentOutcomeAuditSummary {
  const order: OutcomeBucketId[] = ["executed", "proposed", "blocked", "hold", "error"];
  const safeRuns = Array.isArray(runs) ? runs.filter((r) => !!r) : [];
  if (safeRuns.length === 0) {
    return {
      totalRuns: 0,
      executedCount: 0,
      proposedCount: 0,
      blockedCount: 0,
      holdCount: 0,
      errorCount: 0,
      holdSharePct: 0,
      errorSharePct: 0,
      blockedSharePct: 0,
      activeSharePct: 0,
      buckets: order.map((id) => ({ id, count: 0, sharePct: 0 })),
      tier: "empty",
    };
  }

  const counts: Record<OutcomeBucketId, number> = {
    executed: 0,
    proposed: 0,
    blocked: 0,
    hold: 0,
    error: 0,
  };
  for (const r of safeRuns) {
    counts[classifyAgentOutcome(r.finalAction)] += 1;
  }

  const totalRuns = safeRuns.length;
  const holdSharePct = (counts.hold / totalRuns) * 100;
  const errorSharePct = (counts.error / totalRuns) * 100;
  const blockedSharePct = (counts.blocked / totalRuns) * 100;
  const activeSharePct = ((counts.executed + counts.proposed) / totalRuns) * 100;

  const tier: OutcomeAuditTier =
    errorSharePct >= OUTCOME_ERROR_SPIKE_PCT
      ? "error_spike"
      : totalRuns >= OUTCOME_DEAD_LOOP_MIN_RUNS && holdSharePct >= OUTCOME_DEAD_LOOP_HOLD_PCT
        ? "dead_loop"
        : blockedSharePct >= OUTCOME_BLOCKED_HEAVY_PCT
          ? "blocked_heavy"
          : "active";

  return {
    totalRuns,
    executedCount: counts.executed,
    proposedCount: counts.proposed,
    blockedCount: counts.blocked,
    holdCount: counts.hold,
    errorCount: counts.error,
    holdSharePct,
    errorSharePct,
    blockedSharePct,
    activeSharePct,
    buckets: order.map((id) => ({
      id,
      count: counts[id],
      sharePct: (counts[id] / totalRuns) * 100,
    })),
    tier,
  };
}
