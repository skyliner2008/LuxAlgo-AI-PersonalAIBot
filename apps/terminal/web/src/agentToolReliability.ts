import type {
  ToolAuditRunInput,
  ToolCallAuditSummary,
} from "./toolCallAudit.js";

export type ToolReliabilityTier = "reliable" | "degraded" | "critical" | "empty";

export const TOOL_DEGRADED_FAIL_PCT = 5;
export const TOOL_CRITICAL_FAIL_PCT = 20;

export interface ToolWorstFailure {
  name: string;
  failures: number;
  calls: number;
  failureRatePct: number;
}

export interface ToolReliabilitySummary {
  totalCalls: number;
  successCalls: number;
  failedCalls: number;
  successRatePct: number;
  failureRatePct: number;
  failingToolCount: number;
  worstTool: ToolWorstFailure | null;
  retryCount: number;
  recoveredRetries: number;
  tier: ToolReliabilityTier;
}

/**
 * Pure TS tool-error rate & retry-resilience audit built directly on top of
 * `ToolCallAuditSummary` (zero duplicate per-tool aggregation).
 * Tracks consecutive same-tool retries following an `ok === false` call inside
 * each 4-agent stage and classifies overall health into `reliable / degraded / critical / empty`.
 */
export function evaluateToolReliability(
  summary: ToolCallAuditSummary,
  runs: readonly ToolAuditRunInput[] = [],
): ToolReliabilitySummary {
  const totalCalls = summary.totalCalls;
  const failedCalls = summary.totalFailures;

  if (totalCalls <= 0) {
    return {
      totalCalls: 0,
      successCalls: 0,
      failedCalls: 0,
      successRatePct: 0,
      failureRatePct: 0,
      failingToolCount: 0,
      worstTool: null,
      retryCount: 0,
      recoveredRetries: 0,
      tier: "empty",
    };
  }

  const successCalls = Math.max(0, totalCalls - failedCalls);
  const failureRatePct = summary.overallFailureRatePct;
  const successRatePct = (successCalls / totalCalls) * 100;

  let failingToolCount = 0;
  let worstTool: ToolWorstFailure | null = null;
  for (const row of summary.rows) {
    if (row.failures <= 0) continue;
    failingToolCount += 1;
    if (
      !worstTool ||
      row.failures > worstTool.failures ||
      (row.failures === worstTool.failures && row.failureRatePct > worstTool.failureRatePct) ||
      (row.failures === worstTool.failures &&
        row.failureRatePct === worstTool.failureRatePct &&
        row.name.localeCompare(worstTool.name) < 0)
    ) {
      worstTool = {
        name: row.name,
        failures: row.failures,
        calls: row.calls,
        failureRatePct: row.failureRatePct,
      };
    }
  }

  let retryCount = 0;
  let recoveredRetries = 0;
  for (const run of runs) {
    for (const st of run?.stages ?? []) {
      const tcs = st?.toolCalls ?? [];
      for (let i = 1; i < tcs.length; i += 1) {
        const prev = tcs[i - 1];
        const curr = tcs[i];
        const prevName = typeof prev?.name === "string" ? prev.name.trim() : "";
        const currName = typeof curr?.name === "string" ? curr.name.trim() : "";
        if (!prevName || prevName !== currName) continue;
        if (prev?.ok === false) {
          retryCount += 1;
          if (curr?.ok !== false) {
            recoveredRetries += 1;
          }
        }
      }
    }
  }

  const tier: ToolReliabilityTier =
    failureRatePct >= TOOL_CRITICAL_FAIL_PCT
      ? "critical"
      : failureRatePct >= TOOL_DEGRADED_FAIL_PCT ||
          (worstTool !== null &&
            worstTool.calls >= 2 &&
            worstTool.failureRatePct >= TOOL_CRITICAL_FAIL_PCT)
        ? "degraded"
        : "reliable";

  return {
    totalCalls,
    successCalls,
    failedCalls,
    successRatePct,
    failureRatePct,
    failingToolCount,
    worstTool,
    retryCount,
    recoveredRetries,
    tier,
  };
}
