import type { AgentRunLike } from "./agentTrace.js";

export type AgentRunExportRow = Pick<
  AgentRunLike,
  "id" | "startedAt" | "symbol" | "finalAction"
> & {
  finishedAt?: string;
  providerUsed?: string;
  modelUsed?: string;
  orderSummary?: string;
  stages?: ReadonlyArray<{
    role?: string;
    summary?: string;
    data?: unknown;
  }>;
};

function asRec(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function escapeCsvCell(raw: string): string {
  const clean = raw.replace(/\r?\n/g, " ").trim();
  const guarded =
    clean.length > 0 && (clean[0] === "=" || clean[0] === "+" || clean[0] === "-" || clean[0] === "@")
      ? `'${clean}`
      : clean;
  return guarded.includes(",") || guarded.includes('"')
    ? `"${guarded.replace(/"/g, '""')}"`
    : guarded;
}

function extractAnalystConfidencePct(run: AgentRunExportRow): string {
  for (const st of run.stages ?? []) {
    if (st?.role !== "analyst") continue;
    const raw = asRec(st.data)?.confidence;
    if (typeof raw !== "number" || !Number.isFinite(raw)) continue;
    const pct = raw > 0 && raw <= 1 ? raw * 100 : raw;
    return Math.max(0, Math.min(100, pct)).toFixed(1);
  }
  return "";
}

function computeDurationMs(run: AgentRunExportRow): string {
  if (!run.startedAt || !run.finishedAt) return "";
  const t0 = Date.parse(run.startedAt);
  const t1 = Date.parse(run.finishedAt);
  if (!Number.isFinite(t0) || !Number.isFinite(t1) || t1 < t0) return "";
  return String(Math.round(t1 - t0));
}

function extractSummary(run: AgentRunExportRow): string {
  if (run.orderSummary && run.orderSummary.trim().length > 0) return run.orderSummary;
  const lastStage = (run.stages ?? []).slice().reverse().find((s) => (s?.summary ?? "").trim().length > 0);
  return lastStage?.summary ?? "";
}

/**
 * Formats filtered 4-Agent run history as a formula-injection-safe CSV string.
 */
export function formatAgentRunsCsv(runs: readonly AgentRunExportRow[]): string {
  const lines = ["startedAt,symbol,action,confidencePct,durationMs,provider,model,summary"];
  for (const run of runs) {
    lines.push(
      [
        escapeCsvCell(run.startedAt ?? ""),
        escapeCsvCell(run.symbol ?? ""),
        escapeCsvCell(run.finalAction ?? ""),
        extractAnalystConfidencePct(run),
        computeDurationMs(run),
        escapeCsvCell(run.providerUsed ?? ""),
        escapeCsvCell(run.modelUsed ?? ""),
        escapeCsvCell(extractSummary(run)),
      ].join(","),
    );
  }
  return lines.join("\n");
}

export function buildAgentRunsExportFilename(isoNow?: string): string {
  const fallback = new Date().toISOString();
  const ms = isoNow ? Date.parse(isoNow) : Date.parse(fallback);
  const day = Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : fallback.slice(0, 10);
  return `luxalgo-agent-runs-${day}.csv`;
}
