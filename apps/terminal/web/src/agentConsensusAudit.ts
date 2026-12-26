export type ConsensusSyncTier =
  | "empty"
  | "high_sync"
  | "mixed"
  | "high_dissent";

export const HIGH_SYNC_MIN_PCT = 80;
export const HIGH_DISSENT_MAX_PCT = 50;

export interface ConsensusRunInput {
  finalAction?: string;
  stages?: ReadonlyArray<{
    role?: string;
    status?: string;
    data?: unknown;
  }>;
}

export interface AgentConsensusAudit {
  totalRuns: number;
  agreedRuns: number;
  dissentedRuns: number;
  syncRatePct: number;
  dissentRatePct: number;
  pairConflictCount: number;
  riskOverrideCount: number;
  execOverrideCount: number;
  tier: ConsensusSyncTier;
}

type NormalizedBias = "long" | "short" | "neutral";

function asRec(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}

function normalizeBias(raw: unknown): NormalizedBias | null {
  if (typeof raw !== "string") return null;
  const b = raw.trim().toLowerCase();
  if (!b) return null;
  if (b === "long" || b === "bull" || b === "bullish" || b === "buy") return "long";
  if (b === "short" || b === "bear" || b === "bearish" || b === "sell") return "short";
  if (b === "neutral" || b === "flat" || b === "hold" || b === "none") return "neutral";
  return null;
}

/**
 * Pure TS stage-consensus audit across 4-Agent studio runs (`Researcher`,
 * `Analyst`, `Risk Officer`, `Executor`). Measures how often pipeline stages
 * align cleanly vs disagree/override (`HIGH_SYNC >=80% / MIXED / HIGH_DISSENT <50%`).
 */
export function auditAgentConsensus(
  runs: readonly ConsensusRunInput[],
): AgentConsensusAudit {
  const totalRuns = runs.length;
  if (totalRuns === 0) {
    return {
      totalRuns: 0,
      agreedRuns: 0,
      dissentedRuns: 0,
      syncRatePct: 0,
      dissentRatePct: 0,
      pairConflictCount: 0,
      riskOverrideCount: 0,
      execOverrideCount: 0,
      tier: "empty",
    };
  }

  let agreedRuns = 0;
  let pairConflictCount = 0;
  let riskOverrideCount = 0;
  let execOverrideCount = 0;

  for (const run of runs) {
    const action = (run.finalAction ?? "").trim().toLowerCase();
    let researcherBias: NormalizedBias | null = null;
    let analystBias: NormalizedBias | null = null;
    let riskBlocked = action === "blocked";
    let execStageSkipped = false;

    for (const st of run.stages ?? []) {
      const role = (st.role ?? "").trim().toLowerCase();
      const status = (st.status ?? "").trim().toLowerCase();
      const data = asRec(st.data);
      if (role === "researcher" && researcherBias === null && data) {
        researcherBias = normalizeBias(data.bias ?? data.stance ?? data.direction);
      } else if (role === "analyst" && analystBias === null && data) {
        analystBias = normalizeBias(data.bias ?? data.direction);
      } else if (role === "risk-officer") {
        if (status === "blocked" || data?.approved === false) {
          riskBlocked = true;
        }
      } else if (role === "executor") {
        if (status === "blocked" || status === "skipped") {
          execStageSkipped = true;
        }
      }
    }

    const analystDirectional = analystBias === "long" || analystBias === "short";
    const hasPairConflict =
      researcherBias !== null && analystBias !== null && researcherBias !== analystBias;
    const hasRiskOverride = riskBlocked && (analystDirectional || analystBias === null);
    const hasExecOverride =
      execStageSkipped || (!riskBlocked && analystDirectional && action === "hold");

    if (hasPairConflict) pairConflictCount += 1;
    if (hasRiskOverride) riskOverrideCount += 1;
    if (hasExecOverride) execOverrideCount += 1;

    if (!hasPairConflict && !hasRiskOverride && !hasExecOverride) {
      agreedRuns += 1;
    }
  }

  const dissentedRuns = totalRuns - agreedRuns;
  const syncRatePct = (agreedRuns / totalRuns) * 100;
  const dissentRatePct = (dissentedRuns / totalRuns) * 100;

  const tier: ConsensusSyncTier =
    syncRatePct >= HIGH_SYNC_MIN_PCT
      ? "high_sync"
      : syncRatePct < HIGH_DISSENT_MAX_PCT
        ? "high_dissent"
        : "mixed";

  return {
    totalRuns,
    agreedRuns,
    dissentedRuns,
    syncRatePct,
    dissentRatePct,
    pairConflictCount,
    riskOverrideCount,
    execOverrideCount,
    tier,
  };
}
