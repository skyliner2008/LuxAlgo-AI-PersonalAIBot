import { computeFillLatencyAudit, type SignalAuditInput } from "./fillLatencyAudit.js";

export type EndpointHealthTier = "healthy" | "caution" | "degraded";

export interface EndpointSignalInput extends SignalAuditInput {
  endpointId?: string | null;
}

export interface EndpointAuditRow {
  endpointId: string;
  totalSignals: number;
  executedCount: number;
  rejectedCount: number;
  errorCount: number;
  passRatePct: number;
  rejectRatePct: number;
  avgLatencyMs: number | null;
  topRejectRule: string | null;
  topRejectCount: number;
  tier: EndpointHealthTier;
}

export interface EndpointAuditSummary {
  totalEndpoints: number;
  totalSignals: number;
  degradedCount: number;
  rows: EndpointAuditRow[];
}

/**
 * Pure TS webhook audit grouping Flight Recorder signals by `endpointId`,
 * reusing `computeFillLatencyAudit` for exact pass/reject counts, avg latency,
 * top reject rule, and `healthy / caution / degraded` health tiers.
 */
export function computeEndpointAudit(
  signals: readonly EndpointSignalInput[],
  maxRows = 6,
): EndpointAuditSummary {
  const groups = new Map<string, EndpointSignalInput[]>();
  let totalSignals = 0;

  for (const sig of signals) {
    if (!sig) continue;
    totalSignals += 1;
    const key = (typeof sig.endpointId === "string" ? sig.endpointId.trim() : "") || "default";
    let list = groups.get(key);
    if (!list) {
      list = [];
      groups.set(key, list);
    }
    list.push(sig);
  }

  let degradedCount = 0;
  const allRows: EndpointAuditRow[] = Array.from(groups.entries()).map(([endpointId, list]) => {
    const audit = computeFillLatencyAudit(list);
    const total = audit.totalSignals;
    const passRatePct = audit.passRatePct ?? 0;
    const rejectRatePct = total > 0 ? ((audit.rejectedCount + audit.errorCount) / total) * 100 : 0;
    const top = audit.topRejectRules[0] ?? null;

    const tier: EndpointHealthTier =
      audit.errorCount > 0 || (total >= 2 && rejectRatePct >= 50)
        ? "degraded"
        : rejectRatePct >= 25
          ? "caution"
          : "healthy";

    if (tier === "degraded") degradedCount += 1;

    return {
      endpointId,
      totalSignals: total,
      executedCount: audit.executedCount,
      rejectedCount: audit.rejectedCount,
      errorCount: audit.errorCount,
      passRatePct,
      rejectRatePct,
      avgLatencyMs: audit.avgLatencyMs,
      topRejectRule: top?.rule ?? null,
      topRejectCount: top?.count ?? 0,
      tier,
    };
  });

  allRows.sort((a, b) => (b.totalSignals - a.totalSignals) || (b.rejectRatePct - a.rejectRatePct) || a.endpointId.localeCompare(b.endpointId));
  const limit = Number.isFinite(maxRows) && maxRows > 0 ? Math.floor(maxRows) : 6;

  return {
    totalEndpoints: allRows.length,
    totalSignals,
    degradedCount,
    rows: allRows.slice(0, limit),
  };
}
