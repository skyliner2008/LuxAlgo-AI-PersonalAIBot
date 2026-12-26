import type { AgentRunLike } from "./agentTrace.js";

export interface AgentSymbolHealthRow {
  symbol: string;
  total: number;
  executed: number;
  proposed: number;
  blocked: number;
  hold: number;
  avgConfidencePct: number | null;
  actionablePct: number;
  lastAction: string;
}

function asRec(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function normalizeConf(raw: unknown): number | null {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return null;
  const pct = raw > 0 && raw <= 1 ? raw * 100 : raw;
  return Math.max(0, Math.min(100, pct));
}

/**
 * Summarizes 4-Agent run outcomes (Exec/Prop/Block/Hold) and average analyst conviction per symbol.
 */
export function buildAgentHealthMatrix(
  runs: readonly AgentRunLike[],
  maxSymbols = 8,
): AgentSymbolHealthRow[] {
  const map = new Map<
    string,
    {
      total: number;
      executed: number;
      proposed: number;
      blocked: number;
      hold: number;
      confSum: number;
      confCount: number;
      lastAction: string;
    }
  >();

  for (const run of runs) {
    const sym = (run?.symbol ?? "").trim().toUpperCase();
    if (!sym) continue;
    let acc = map.get(sym);
    if (!acc) {
      acc = {
        total: 0,
        executed: 0,
        proposed: 0,
        blocked: 0,
        hold: 0,
        confSum: 0,
        confCount: 0,
        lastAction: (run.finalAction ?? "").trim().toLowerCase(),
      };
      map.set(sym, acc);
    }
    acc.total += 1;
    const action = (run.finalAction ?? "").trim().toLowerCase();
    if (action === "executed") acc.executed += 1;
    else if (action === "proposed") acc.proposed += 1;
    else if (action === "blocked") acc.blocked += 1;
    else if (action === "hold") acc.hold += 1;

    for (const st of run.stages ?? []) {
      if (st?.role !== "analyst") continue;
      const data = asRec(st.data);
      const conf = normalizeConf(data?.confidence);
      if (conf !== null) {
        acc.confSum += conf;
        acc.confCount += 1;
      }
    }
  }

  const limit = Number.isFinite(maxSymbols) && maxSymbols > 0 ? Math.floor(maxSymbols) : 8;
  return Array.from(map.entries())
    .map(([symbol, acc]) => ({
      symbol,
      total: acc.total,
      executed: acc.executed,
      proposed: acc.proposed,
      blocked: acc.blocked,
      hold: acc.hold,
      avgConfidencePct: acc.confCount > 0 ? acc.confSum / acc.confCount : null,
      actionablePct: acc.total > 0 ? ((acc.executed + acc.proposed) / acc.total) * 100 : 0,
      lastAction: acc.lastAction,
    }))
    .sort((a, b) => {
      if (b.total !== a.total) return b.total - a.total;
      if (b.actionablePct !== a.actionablePct) return b.actionablePct - a.actionablePct;
      return a.symbol.localeCompare(b.symbol);
    })
    .slice(0, limit);
}
