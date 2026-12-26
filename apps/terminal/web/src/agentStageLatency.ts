import { computePercentile } from "./agentMetrics.js";
import type { AgentRunLike } from "./agentTrace.js";

export type CanonicalStageRole = "analyst" | "risk-officer" | "execution" | "memory";

export const STAGE_ROLE_ORDER: readonly CanonicalStageRole[] = [
  "analyst",
  "risk-officer",
  "execution",
  "memory",
];

export interface AgentStageLatencyRow {
  role: CanonicalStageRole;
  stageCount: number;
  toolCalls: number;
  failedCalls: number;
  totalToolMs: number;
  avgStageMs: number | null;
  p95StageMs: number | null;
  maxStageMs: number | null;
  sharePct: number;
  isBottleneck: boolean;
}

export interface AgentStageLatencySummary {
  stages: AgentStageLatencyRow[];
  totalStageInstances: number;
  totalMeasuredMs: number;
  bottleneckRole: CanonicalStageRole | null;
  bottleneckSharePct: number;
}

function normalizeStageRole(raw: string | undefined): CanonicalStageRole | null {
  const clean = (raw ?? "").trim().toLowerCase();
  if (clean.includes("analyst")) return "analyst";
  if (clean.includes("risk")) return "risk-officer";
  if (clean.includes("exec")) return "execution";
  if (clean.includes("mem") || clean.includes("reflect")) return "memory";
  return null;
}

/**
 * Pure TS bottleneck analyzer breaking down measured tool-call duration (avg / p95 / max)
 * across Stages 1-4 (`analyst / risk-officer / execution / memory`) and flagging the slowest stage.
 * Reuses `computePercentile` from `agentMetrics.ts`.
 */
export function computeAgentStageLatency(
  runs: readonly AgentRunLike[],
): AgentStageLatencySummary {
  const acc = new Map<
    CanonicalStageRole,
    {
      stageCount: number;
      toolCalls: number;
      failedCalls: number;
      totalToolMs: number;
      durations: number[];
    }
  >();

  for (const role of STAGE_ROLE_ORDER) {
    acc.set(role, {
      stageCount: 0,
      toolCalls: 0,
      failedCalls: 0,
      totalToolMs: 0,
      durations: [],
    });
  }

  let totalStageInstances = 0;
  let totalMeasuredMs = 0;

  for (const run of runs) {
    for (const stage of run.stages ?? []) {
      const role = normalizeStageRole(stage.role);
      if (!role) continue;
      const bucket = acc.get(role)!;
      bucket.stageCount += 1;
      totalStageInstances += 1;

      let stageMs = 0;
      let hasMeasuredTool = false;
      for (const tc of stage.toolCalls ?? []) {
        bucket.toolCalls += 1;
        if (!tc.ok) bucket.failedCalls += 1;
        if (typeof tc.durationMs === "number" && Number.isFinite(tc.durationMs) && tc.durationMs >= 0) {
          stageMs += tc.durationMs;
          hasMeasuredTool = true;
        }
      }
      if (hasMeasuredTool) {
        bucket.totalToolMs += stageMs;
        bucket.durations.push(stageMs);
        totalMeasuredMs += stageMs;
      }
    }
  }

  let bottleneckRole: CanonicalStageRole | null = null;
  let maxAvgMs = 0;

  const provisional = STAGE_ROLE_ORDER.map((role) => {
    const b = acc.get(role)!;
    const sorted = b.durations.slice().sort((x, y) => x - y);
    const avgStageMs = sorted.length > 0 ? b.totalToolMs / sorted.length : null;
    const p95StageMs = computePercentile(sorted, 95);
    const maxStageMs = sorted.length > 0 ? (sorted[sorted.length - 1] ?? null) : null;
    const sharePct = totalMeasuredMs > 0 ? (b.totalToolMs / totalMeasuredMs) * 100 : 0;

    if (avgStageMs !== null && avgStageMs > maxAvgMs) {
      maxAvgMs = avgStageMs;
      bottleneckRole = role;
    }

    return {
      role,
      stageCount: b.stageCount,
      toolCalls: b.toolCalls,
      failedCalls: b.failedCalls,
      totalToolMs: b.totalToolMs,
      avgStageMs,
      p95StageMs,
      maxStageMs,
      sharePct,
    };
  });

  const stages: AgentStageLatencyRow[] = provisional.map((row) => ({
    ...row,
    isBottleneck: bottleneckRole !== null && row.role === bottleneckRole,
  }));

  const bottleneckRow = bottleneckRole ? stages.find((s) => s.role === bottleneckRole) : undefined;

  return {
    stages,
    totalStageInstances,
    totalMeasuredMs,
    bottleneckRole,
    bottleneckSharePct: bottleneckRow?.sharePct ?? 0,
  };
}
