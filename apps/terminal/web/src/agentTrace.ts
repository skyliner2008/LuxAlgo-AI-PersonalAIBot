export type AgentActionFilter = "all" | "executed" | "proposed" | "blocked" | "hold" | "reflected";

export interface AgentToolCallLike {
  id: string;
  name: string;
  durationMs: number;
  ok: boolean;
  resultPreview: string;
}

export interface AgentStageLike {
  role: string;
  title: string;
  status: string;
  summary: string;
  thoughts: string[];
  toolCalls: AgentToolCallLike[];
  data?: unknown;
}

export interface AgentRunLike {
  id: string;
  startedAt: string;
  finishedAt?: string;
  symbol: string;
  trigger: string;
  providerUsed: string;
  modelUsed: string;
  finalAction: string;
  orderSummary?: string;
  stages: AgentStageLike[];
}

export interface AgentActionCounts {
  all: number;
  executed: number;
  proposed: number;
  blocked: number;
  hold: number;
  reflected: number;
}

export interface TelemetryMetric {
  label: string;
  value: string;
  tone: "ok" | "warn" | "err" | "cyan" | "neutral";
}

export interface StageTelemetrySummary {
  metrics: TelemetryMetric[];
  reasons: string[];
  toolCount: number;
  toolOkCount: number;
  totalToolMs: number;
  hasStructuredData: boolean;
  rawDataPreview: string | null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function fmtPrice(v: unknown): string | null {
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  const dec = Math.abs(v) < 10 ? 5 : 2;
  return `$${v.toLocaleString(undefined, { minimumFractionDigits: dec, maximumFractionDigits: dec })}`;
}

function fmtUsd(v: unknown): string | null {
  if (typeof v !== "number" || !Number.isFinite(v)) return null;
  return `$${v.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function countAgentRunsByAction(runs: readonly AgentRunLike[]): AgentActionCounts {
  const counts: AgentActionCounts = {
    all: runs.length,
    executed: 0,
    proposed: 0,
    blocked: 0,
    hold: 0,
    reflected: 0,
  };
  for (const r of runs) {
    const a = r.finalAction.toLowerCase();
    if (a === "executed") counts.executed += 1;
    else if (a === "proposed") counts.proposed += 1;
    else if (a === "blocked") counts.blocked += 1;
    else if (a === "hold") counts.hold += 1;
    else if (a === "reflected") counts.reflected += 1;
  }
  return counts;
}

export function listDistinctRunSymbols(runs: readonly AgentRunLike[]): string[] {
  const set = new Set<string>();
  for (const r of runs) {
    const sym = r.symbol?.trim().toUpperCase();
    if (sym) set.add(sym);
  }
  return Array.from(set).sort();
}

export function filterAgentRuns<T extends AgentRunLike>(
  runs: readonly T[],
  filter: { action: AgentActionFilter; symbol: string; query?: string },
): T[] {
  const symFilter = filter.symbol.trim().toUpperCase();
  const q = (filter.query ?? "").trim().toLowerCase();
  return runs.filter((run) => {
    if (filter.action !== "all" && run.finalAction.toLowerCase() !== filter.action) {
      return false;
    }
    if (symFilter && symFilter !== "ALL" && run.symbol.trim().toUpperCase() !== symFilter) {
      return false;
    }
    if (q) {
      const hay = [
        run.symbol,
        run.trigger,
        run.finalAction,
        run.modelUsed,
        run.providerUsed,
        run.orderSummary ?? "",
        ...run.stages.map((s) => s.summary),
      ]
        .join(" ")
        .toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

export function summarizeRunDurationMs(run: Pick<AgentRunLike, "startedAt" | "finishedAt">): number | null {
  if (!run.finishedAt) return null;
  const start = Date.parse(run.startedAt);
  const end = Date.parse(run.finishedAt);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return null;
  return Math.round(end - start);
}

export function extractStageTelemetry(stage: AgentStageLike): StageTelemetrySummary {
  const data = asRecord(stage.data);
  const metrics: TelemetryMetric[] = [];
  const reasons: string[] = [];

  if (stage.role === "analyst" && data) {
    if (typeof data.bias === "string") {
      const b = data.bias.toLowerCase();
      metrics.push({
        label: "Bias",
        value: b.toUpperCase(),
        tone: b === "long" ? "ok" : b === "short" ? "err" : "neutral",
      });
    }
    if (typeof data.confidence === "number" && Number.isFinite(data.confidence)) {
      metrics.push({
        label: "Conf",
        value: `${data.confidence.toFixed(0)}%`,
        tone: data.confidence >= 65 ? "ok" : "warn",
      });
    }
    const px = fmtPrice(data.currentPrice);
    if (px) metrics.push({ label: "Entry", value: px, tone: "cyan" });
    const sl = fmtPrice(data.stopLoss);
    if (sl) metrics.push({ label: "SL", value: sl, tone: "err" });
    const tp = fmtPrice(data.takeProfit);
    if (tp) metrics.push({ label: "TP", value: tp, tone: "ok" });
  } else if (stage.role === "risk-officer" && data) {
    if (typeof data.riskApproved === "boolean") {
      metrics.push({
        label: "Gate",
        value: data.riskApproved ? "PASS" : "BLOCKED",
        tone: data.riskApproved ? "ok" : "err",
      });
    }
    if (typeof data.proposedQty === "number" && Number.isFinite(data.proposedQty)) {
      metrics.push({ label: "Qty", value: String(data.proposedQty), tone: "cyan" });
    }
    const notional = fmtUsd(data.proposedNotionalUsd);
    if (notional) metrics.push({ label: "Notional", value: notional, tone: "neutral" });
    if ("maxPosNotional" in data) {
      const cap = data.maxPosNotional;
      metrics.push({
        label: "Cap",
        value: typeof cap === "number" && Number.isFinite(cap) ? (fmtUsd(cap) ?? "—") : "∞",
        tone: "neutral",
      });
    }
    const estRisk = fmtUsd(data.estimatedStopLossUsd);
    if (estRisk) metrics.push({ label: "Risk", value: estRisk, tone: "warn" });
    const budget = fmtUsd(data.riskBudgetUsd);
    if (budget) metrics.push({ label: "Budget", value: budget, tone: "neutral" });
    if (Array.isArray(data.reasons)) {
      for (const item of data.reasons) {
        if (typeof item === "string" && item.trim()) reasons.push(item.trim());
      }
    }
  } else if (stage.role === "execution" && data) {
    if (typeof data.ok === "boolean") {
      metrics.push({
        label: "Exec",
        value: data.ok ? "OK" : "REJECTED",
        tone: data.ok ? "ok" : "err",
      });
    }
    const sr = asRecord(data.signalRecord);
    if (sr) {
      if (typeof sr.status === "string") {
        metrics.push({ label: "Status", value: sr.status, tone: sr.status === "executed" ? "ok" : "warn" });
      }
      if (typeof sr.guardrailFailed === "string" && sr.guardrailFailed) {
        metrics.push({ label: "Guard", value: sr.guardrailFailed, tone: "err" });
      }
      if (typeof sr.rejectReason === "string" && sr.rejectReason.trim()) {
        reasons.push(sr.rejectReason.trim());
      } else if (typeof sr.error === "string" && sr.error.trim()) {
        reasons.push(sr.error.trim());
      }
    }
  }

  let rawDataPreview: string | null = null;
  if (stage.data !== undefined && stage.data !== null) {
    try {
      const full = JSON.stringify(stage.data, null, 2);
      rawDataPreview = full.length > 1200 ? `${full.slice(0, 1200)}\n... (truncated)` : full;
    } catch {
      rawDataPreview = String(stage.data);
    }
  }

  const toolCount = stage.toolCalls.length;
  const toolOkCount = stage.toolCalls.filter((tc) => tc.ok).length;
  const totalToolMs = Math.round(stage.toolCalls.reduce((sum, tc) => sum + (Number.isFinite(tc.durationMs) ? tc.durationMs : 0), 0));

  return {
    metrics,
    reasons,
    toolCount,
    toolOkCount,
    totalToolMs,
    hasStructuredData: data !== null,
    rawDataPreview,
  };
}
