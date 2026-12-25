export interface AgentToolCallMetric {
  durationMs?: number;
  ok?: boolean;
}

export interface AgentRunMetricInput {
  startedAt: string;
  finishedAt?: string;
  stages?: ReadonlyArray<{
    toolCalls?: ReadonlyArray<AgentToolCallMetric>;
  }>;
}

export interface AgentInsightMetricInput {
  tokensUsed?: number;
  tpmUtilizationPct?: number;
  toolCalls?: ReadonlyArray<AgentToolCallMetric>;
}

export type TpmBudgetTier = "healthy" | "compact" | "throttled";

export interface AgentTelemetrySummary {
  runCount: number;
  avgRunMs: number | null;
  p95RunMs: number | null;
  totalToolCalls: number;
  toolSuccessRatePct: number | null;
  avgToolMs: number | null;
  avgTokensPerPulse: number | null;
  recentTpmSeries: number[];
  peakTpmPct: number;
  budgetTier: TpmBudgetTier;
}

export function computePercentile(sortedValues: readonly number[], p: number): number | null {
  if (sortedValues.length === 0) return null;
  const clampedP = Math.max(0, Math.min(100, Number.isFinite(p) ? p : 50));
  const idx = Math.min(
    sortedValues.length - 1,
    Math.max(0, Math.ceil((clampedP / 100) * sortedValues.length) - 1),
  );
  const val = sortedValues[idx];
  return typeof val === "number" && Number.isFinite(val) ? val : null;
}

export function formatLatencyCompact(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return "—";
  if (ms >= 1000) return `${(ms / 1000).toFixed(2)}s`;
  return `${Math.round(ms)}ms`;
}

export function summarizeAgentMetrics(
  runs: readonly AgentRunMetricInput[],
  insights: readonly AgentInsightMetricInput[],
  currentTpmPct = 0,
  maxSparkBars = 12,
): AgentTelemetrySummary {
  const runDurations: number[] = [];
  let totalToolCalls = 0;
  let okToolCalls = 0;
  let toolDurationSum = 0;
  let toolDurationCount = 0;

  const recordTool = (tc: AgentToolCallMetric) => {
    totalToolCalls += 1;
    if (tc.ok === true) okToolCalls += 1;
    if (typeof tc.durationMs === "number" && Number.isFinite(tc.durationMs) && tc.durationMs >= 0) {
      toolDurationSum += tc.durationMs;
      toolDurationCount += 1;
    }
  };

  for (const run of runs) {
    if (run.finishedAt) {
      const start = Date.parse(run.startedAt);
      const end = Date.parse(run.finishedAt);
      if (Number.isFinite(start) && Number.isFinite(end) && end >= start) {
        runDurations.push(end - start);
      }
    }
    for (const stage of run.stages ?? []) {
      for (const tc of stage.toolCalls ?? []) {
        recordTool(tc);
      }
    }
  }

  let tokenSum = 0;
  let tokenCount = 0;
  const tpmValuesNewestFirst: number[] = [];

  for (const ins of insights) {
    if (typeof ins.tokensUsed === "number" && Number.isFinite(ins.tokensUsed) && ins.tokensUsed > 0) {
      tokenSum += ins.tokensUsed;
      tokenCount += 1;
    }
    if (typeof ins.tpmUtilizationPct === "number" && Number.isFinite(ins.tpmUtilizationPct)) {
      tpmValuesNewestFirst.push(Math.max(0, Math.min(100, ins.tpmUtilizationPct)));
    }
    for (const tc of ins.toolCalls ?? []) {
      recordTool(tc);
    }
  }

  runDurations.sort((a, b) => a - b);
  const avgRunMs =
    runDurations.length > 0
      ? runDurations.reduce((acc, v) => acc + v, 0) / runDurations.length
      : null;
  const p95RunMs = computePercentile(runDurations, 95);
  const toolSuccessRatePct =
    totalToolCalls > 0 ? (okToolCalls / totalToolCalls) * 100 : null;
  const avgToolMs =
    toolDurationCount > 0 ? toolDurationSum / toolDurationCount : null;
  const avgTokensPerPulse =
    tokenCount > 0 ? tokenSum / tokenCount : null;

  const limit = Number.isFinite(maxSparkBars) && maxSparkBars > 0 ? Math.floor(maxSparkBars) : 12;
  const recentTpmSeries = tpmValuesNewestFirst.slice(0, limit).reverse();
  const peakTpmPct = recentTpmSeries.length > 0 ? Math.max(...recentTpmSeries) : 0;

  const safeCurTpm = Number.isFinite(currentTpmPct) ? currentTpmPct : 0;
  const budgetTier: TpmBudgetTier =
    safeCurTpm >= 90 ? "throttled" : safeCurTpm >= 75 ? "compact" : "healthy";

  return {
    runCount: runDurations.length,
    avgRunMs,
    p95RunMs,
    totalToolCalls,
    toolSuccessRatePct,
    avgToolMs,
    avgTokensPerPulse,
    recentTpmSeries,
    peakTpmPct,
    budgetTier,
  };
}
