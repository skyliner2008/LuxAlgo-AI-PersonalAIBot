import { computePercentile } from "./agentMetrics.js";

export interface ToolCallAuditInput {
  name?: string;
  durationMs?: number;
  ok?: boolean;
}

export interface ToolAuditRunInput {
  stages?: ReadonlyArray<{
    toolCalls?: ReadonlyArray<ToolCallAuditInput>;
  }>;
}

export interface ToolAuditInsightInput {
  toolCalls?: ReadonlyArray<ToolCallAuditInput>;
}

export interface ToolAuditRow {
  name: string;
  calls: number;
  failures: number;
  failureRatePct: number;
  avgMs: number | null;
  p95Ms: number | null;
  maxMs: number | null;
}

export interface ToolCallAuditSummary {
  totalCalls: number;
  totalFailures: number;
  overallFailureRatePct: number;
  uniqueTools: number;
  slowestTool: ToolAuditRow | null;
  rows: ToolAuditRow[];
}

interface ToolAcc {
  calls: number;
  failures: number;
  durations: number[];
}

/**
 * Aggregates per-tool invocation counts, failure rates, and avg/p95/max latencies
 * across recent 4-Agent run traces and Live Pulse insights.
 */
export function aggregateToolCallAudit(
  runs: readonly ToolAuditRunInput[],
  insights: readonly ToolAuditInsightInput[] = [],
): ToolCallAuditSummary {
  const byName = new Map<string, ToolAcc>();

  const record = (tc: ToolCallAuditInput | undefined | null) => {
    if (!tc) return;
    const rawName = typeof tc.name === "string" ? tc.name.trim() : "";
    if (!rawName) return;
    let acc = byName.get(rawName);
    if (!acc) {
      acc = { calls: 0, failures: 0, durations: [] };
      byName.set(rawName, acc);
    }
    acc.calls += 1;
    if (tc.ok === false) acc.failures += 1;
    if (typeof tc.durationMs === "number" && Number.isFinite(tc.durationMs) && tc.durationMs >= 0) {
      acc.durations.push(tc.durationMs);
    }
  };

  for (const run of runs) {
    for (const st of run?.stages ?? []) {
      for (const tc of st?.toolCalls ?? []) {
        record(tc);
      }
    }
  }
  for (const ins of insights) {
    for (const tc of ins?.toolCalls ?? []) {
      record(tc);
    }
  }

  let totalCalls = 0;
  let totalFailures = 0;
  const rows: ToolAuditRow[] = [];

  for (const [name, acc] of byName.entries()) {
    totalCalls += acc.calls;
    totalFailures += acc.failures;
    const sorted = acc.durations.slice().sort((a, b) => a - b);
    const avgMs = sorted.length > 0 ? sorted.reduce((s, v) => s + v, 0) / sorted.length : null;
    const p95Ms = computePercentile(sorted, 95);
    const maxMs = sorted.length > 0 ? sorted[sorted.length - 1]! : null;
    rows.push({
      name,
      calls: acc.calls,
      failures: acc.failures,
      failureRatePct: acc.calls > 0 ? (acc.failures / acc.calls) * 100 : 0,
      avgMs,
      p95Ms,
      maxMs,
    });
  }

  rows.sort((a, b) => {
    if (b.calls !== a.calls) return b.calls - a.calls;
    const bm = b.maxMs ?? -1;
    const am = a.maxMs ?? -1;
    if (bm !== am) return bm - am;
    return a.name.localeCompare(b.name);
  });

  let slowestTool: ToolAuditRow | null = null;
  for (const row of rows) {
    const score = row.p95Ms ?? row.maxMs;
    if (score === null) continue;
    const prev = slowestTool ? (slowestTool.p95Ms ?? slowestTool.maxMs ?? -1) : -1;
    if (score > prev) slowestTool = row;
  }

  return {
    totalCalls,
    totalFailures,
    overallFailureRatePct: totalCalls > 0 ? (totalFailures / totalCalls) * 100 : 0,
    uniqueTools: rows.length,
    slowestTool,
    rows,
  };
}

export function filterToolAuditRows(
  rows: readonly ToolAuditRow[],
  query: string,
  errorsOnly: boolean,
): ToolAuditRow[] {
  const tokens = query
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter((tok) => tok.length > 0);

  return rows.filter((row) => {
    if (errorsOnly && row.failures <= 0) return false;
    if (tokens.length === 0) return true;
    const hay = row.name.toLowerCase();
    return tokens.every((tok) => hay.includes(tok));
  });
}
