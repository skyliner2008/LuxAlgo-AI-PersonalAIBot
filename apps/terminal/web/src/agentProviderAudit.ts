import type { AgentRunLike } from "./agentTrace.js";

export interface AgentProviderAuditRow {
  key: string;
  provider: string;
  model: string;
  runs: number;
  sharePct: number;
  fallback: boolean;
  avgRunMs: number | null;
  blockedCount: number;
  blockRatePct: number;
}

export interface AgentProviderAuditSummary {
  totalRuns: number;
  fallbackRuns: number;
  fallbackRatePct: number;
  hasHighFallback: boolean;
  rows: AgentProviderAuditRow[];
}

function isFallbackProvider(provider: string, model: string): boolean {
  const hay = `${provider} ${model}`.toLowerCase();
  return hay.includes("local") || hay.includes("fallback") || hay.includes("quant");
}

function runDurationMs(run: AgentRunLike): number | null {
  if (!run.startedAt || !run.finishedAt) return null;
  const s = Date.parse(run.startedAt);
  const f = Date.parse(run.finishedAt);
  if (!Number.isFinite(s) || !Number.isFinite(f) || f < s) return null;
  return f - s;
}

/**
 * Pure TS audit summarizing 4-Agent run distribution across `providerUsed / modelUsed`,
 * fallback rate `%`, average run latency, and guardrail block rate per provider.
 */
export function computeAgentProviderAudit(
  runs: readonly AgentRunLike[],
  maxRows = 5,
): AgentProviderAuditSummary {
  const map = new Map<
    string,
    {
      provider: string;
      model: string;
      runs: number;
      fallback: boolean;
      durSum: number;
      durCount: number;
      blockedCount: number;
    }
  >();

  let totalRuns = 0;
  let fallbackRuns = 0;

  for (const run of runs) {
    const provider = (run.providerUsed ?? "").trim() || "unknown";
    const model = (run.modelUsed ?? "").trim() || "default";
    const key = `${provider}::${model}`;
    const fallback = isFallbackProvider(provider, model);

    let acc = map.get(key);
    if (!acc) {
      acc = {
        provider,
        model,
        runs: 0,
        fallback,
        durSum: 0,
        durCount: 0,
        blockedCount: 0,
      };
      map.set(key, acc);
    }

    totalRuns += 1;
    acc.runs += 1;
    if (fallback) fallbackRuns += 1;
    if ((run.finalAction ?? "").trim().toLowerCase() === "blocked") {
      acc.blockedCount += 1;
    }
    const dur = runDurationMs(run);
    if (dur !== null) {
      acc.durSum += dur;
      acc.durCount += 1;
    }
  }

  const limit = Number.isFinite(maxRows) && maxRows > 0 ? Math.floor(maxRows) : 5;
  const rows: AgentProviderAuditRow[] = Array.from(map.entries())
    .map(([key, acc]) => ({
      key,
      provider: acc.provider,
      model: acc.model,
      runs: acc.runs,
      sharePct: totalRuns > 0 ? (acc.runs / totalRuns) * 100 : 0,
      fallback: acc.fallback,
      avgRunMs: acc.durCount > 0 ? acc.durSum / acc.durCount : null,
      blockedCount: acc.blockedCount,
      blockRatePct: acc.runs > 0 ? (acc.blockedCount / acc.runs) * 100 : 0,
    }))
    .sort((a, b) => (b.runs !== a.runs ? b.runs - a.runs : a.key.localeCompare(b.key)))
    .slice(0, limit);

  const fallbackRatePct = totalRuns > 0 ? (fallbackRuns / totalRuns) * 100 : 0;

  return {
    totalRuns,
    fallbackRuns,
    fallbackRatePct,
    hasHighFallback: totalRuns >= 2 && fallbackRatePct >= 40,
    rows,
  };
}

export function formatRunLatencyCompact(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms) || ms < 0) return "—";
  if (ms >= 1000) return `${(ms / 1000).toFixed(1)}s`;
  return `${Math.round(ms)}ms`;
}
