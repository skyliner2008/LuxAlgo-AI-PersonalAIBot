export type FunnelDropStage =
  | "none"
  | "signal_filter"
  | "guardrail"
  | "execution";

export interface FunnelRunInput {
  finalAction?: string;
  stages?: ReadonlyArray<{
    role?: string;
    status?: string;
    data?: unknown;
  }>;
}

export interface AgentConversionFunnel {
  totalRuns: number;
  actionableCount: number;
  guardrailPassedCount: number;
  executedCount: number;
  signalRatePct: number;
  passRatePct: number;
  execRatePct: number;
  overallExecPct: number;
  dropSignal: number;
  dropGuardrail: number;
  dropExecution: number;
  primaryDropStage: FunnelDropStage;
}

function asRec(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}

function isDirectionalBias(raw: unknown): boolean | null {
  if (typeof raw !== "string") return null;
  const b = raw.trim().toLowerCase();
  if (!b) return null;
  if (b === "long" || b === "bull" || b === "bullish" || b === "buy") return true;
  if (b === "short" || b === "bear" || b === "bearish" || b === "sell") return true;
  return false;
}

/**
 * Pure TS 4-stage conversion funnel across 4-Agent studio runs:
 * `Total Runs -> Actionable (LONG/SHORT) -> Guardrail Passed -> Executed`.
 * Enforces monotonic stage counts and surfaces the primary drop-off stage.
 */
export function computeConversionFunnel(
  runs: readonly FunnelRunInput[],
): AgentConversionFunnel {
  const totalRuns = runs.length;
  if (totalRuns === 0) {
    return {
      totalRuns: 0,
      actionableCount: 0,
      guardrailPassedCount: 0,
      executedCount: 0,
      signalRatePct: 0,
      passRatePct: 0,
      execRatePct: 0,
      overallExecPct: 0,
      dropSignal: 0,
      dropGuardrail: 0,
      dropExecution: 0,
      primaryDropStage: "none",
    };
  }

  let actionableCount = 0;
  let guardrailPassedCount = 0;
  let executedCount = 0;

  for (const run of runs) {
    const action = (run.finalAction ?? "").trim().toLowerCase();
    const isExecuted = action === "executed";
    const isBlocked = action === "blocked";
    const isProposed = action === "proposed";

    let biasFlag: boolean | null = null;
    let riskBlocked = false;
    for (const st of run.stages ?? []) {
      const role = (st.role ?? "").trim().toLowerCase();
      if (role === "analyst" && biasFlag === null) {
        const data = asRec(st.data);
        biasFlag = data ? isDirectionalBias(data.bias) : null;
      } else if (role === "risk-officer" && (st.status ?? "").trim().toLowerCase() === "blocked") {
        riskBlocked = true;
      }
    }

    const isActionable =
      isExecuted || isProposed || (biasFlag !== null ? biasFlag : action !== "hold");
    if (!isActionable) continue;
    actionableCount += 1;

    const passedGuardrail = isExecuted || (isProposed && !riskBlocked) || (!isBlocked && !riskBlocked && action !== "hold");
    if (!passedGuardrail) continue;
    guardrailPassedCount += 1;

    if (isExecuted) {
      executedCount += 1;
    }
  }

  const dropSignal = totalRuns - actionableCount;
  const dropGuardrail = actionableCount - guardrailPassedCount;
  const dropExecution = guardrailPassedCount - executedCount;

  let primaryDropStage: FunnelDropStage = "none";
  let maxDrop = 0;
  if (dropGuardrail > maxDrop) {
    maxDrop = dropGuardrail;
    primaryDropStage = "guardrail";
  }
  if (dropSignal > maxDrop) {
    maxDrop = dropSignal;
    primaryDropStage = "signal_filter";
  }
  if (dropExecution > maxDrop) {
    primaryDropStage = "execution";
  }

  return {
    totalRuns,
    actionableCount,
    guardrailPassedCount,
    executedCount,
    signalRatePct: (actionableCount / totalRuns) * 100,
    passRatePct: actionableCount > 0 ? (guardrailPassedCount / actionableCount) * 100 : 0,
    execRatePct: guardrailPassedCount > 0 ? (executedCount / guardrailPassedCount) * 100 : 0,
    overallExecPct: (executedCount / totalRuns) * 100,
    dropSignal,
    dropGuardrail,
    dropExecution,
    primaryDropStage,
  };
}
