import { computePercentile } from "./agentMetrics.js";

export interface SignalAuditInput {
  status?: string;
  latencyMs?: number;
  decisions?: ReadonlyArray<{ rule?: string; outcome?: string }>;
}

export interface RejectRuleCount {
  rule: string;
  count: number;
}

export type SignalLatencyTier = "fast" | "normal" | "slow" | "no_data";

export interface FillLatencyAuditSummary {
  totalSignals: number;
  executedCount: number;
  rejectedCount: number;
  errorCount: number;
  passRatePct: number | null;
  avgLatencyMs: number | null;
  p95LatencyMs: number | null;
  maxLatencyMs: number | null;
  verdictPassCount: number;
  verdictRejectCount: number;
  verdictSkipCount: number;
  topRejectRules: RejectRuleCount[];
  tier: SignalLatencyTier;
}

/**
 * Aggregates signal execution latency (avg/p95/max) and guardrail verdict pass/reject counts
 * across recent Flight Recorder signals.
 */
export function computeFillLatencyAudit(
  signals: readonly SignalAuditInput[],
): FillLatencyAuditSummary {
  let executedCount = 0;
  let rejectedCount = 0;
  let errorCount = 0;
  let verdictPassCount = 0;
  let verdictRejectCount = 0;
  let verdictSkipCount = 0;
  const latencies: number[] = [];
  const rejectRules = new Map<string, number>();

  for (const sig of signals) {
    if (!sig) continue;
    const status = (sig.status ?? "").trim().toLowerCase();
    if (status === "executed" || status === "filled") executedCount += 1;
    else if (status === "rejected" || status === "blocked") rejectedCount += 1;
    else if (status === "error" || status === "failed") errorCount += 1;

    if (typeof sig.latencyMs === "number" && Number.isFinite(sig.latencyMs) && sig.latencyMs >= 0) {
      latencies.push(sig.latencyMs);
    }

    for (const d of sig.decisions ?? []) {
      const outcome = (d?.outcome ?? "").trim().toLowerCase();
      if (outcome === "pass") verdictPassCount += 1;
      else if (outcome === "reject") {
        verdictRejectCount += 1;
        const rule = typeof d.rule === "string" ? d.rule.trim() : "";
        if (rule) rejectRules.set(rule, (rejectRules.get(rule) ?? 0) + 1);
      } else if (outcome === "skip") {
        verdictSkipCount += 1;
      }
    }
  }

  latencies.sort((a, b) => a - b);
  const avgLatencyMs =
    latencies.length > 0
      ? latencies.reduce((sum, v) => sum + v, 0) / latencies.length
      : null;
  const p95LatencyMs = computePercentile(latencies, 95);
  const maxLatencyMs = latencies.length > 0 ? latencies[latencies.length - 1]! : null;

  const topRejectRules = Array.from(rejectRules.entries())
    .map(([rule, count]) => ({ rule, count }))
    .sort((a, b) => b.count - a.count || a.rule.localeCompare(b.rule))
    .slice(0, 3);

  const totalSignals = signals.filter(Boolean).length;
  const passRatePct = totalSignals > 0 ? (executedCount / totalSignals) * 100 : null;
  const tier: SignalLatencyTier =
    p95LatencyMs === null
      ? "no_data"
      : p95LatencyMs <= 150
        ? "fast"
        : p95LatencyMs <= 500
          ? "normal"
          : "slow";

  return {
    totalSignals,
    executedCount,
    rejectedCount,
    errorCount,
    passRatePct,
    avgLatencyMs,
    p95LatencyMs,
    maxLatencyMs,
    verdictPassCount,
    verdictRejectCount,
    verdictSkipCount,
    topRejectRules,
    tier,
  };
}
