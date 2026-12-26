import type { AgentRunLike } from "./agentTrace.js";

export type SymbolFocusTier = "concentrated" | "broad" | "unmapped" | "empty";

export const SYMBOL_FOCUS_CONC_PCT = 60;

export interface AgentSymbolFocusRow {
  symbol: string;
  runs: number;
  actionable: number;
  executed: number;
  sharePct: number;
  actionableYieldPct: number;
}

export interface AgentSymbolFocusSummary {
  totalRuns: number;
  mappedRuns: number;
  unmappedRuns: number;
  distinctSymbols: number;
  topSymbol: string | null;
  topSharePct: number;
  bestYieldSymbol: string | null;
  bestYieldPct: number;
  rows: AgentSymbolFocusRow[];
  tier: SymbolFocusTier;
}

function normalizeRunSymbol(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().toUpperCase();
  if (!trimmed || trimmed === "GLOBAL" || trimmed === "ALL" || trimmed === "—") {
    return null;
  }
  const colonIdx = trimmed.lastIndexOf(":");
  const bare = colonIdx >= 0 ? trimmed.slice(colonIdx + 1).trim() : trimmed;
  return bare.length > 0 ? bare : null;
}

function isActionable(action: string | null | undefined): boolean {
  const a = (action ?? "").trim().toLowerCase();
  return a === "executed" || a === "proposed" || a === "blocked";
}

function isExecuted(action: string | null | undefined): boolean {
  return (action ?? "").trim().toLowerCase() === "executed";
}

/**
 * Pure TS symbol-focus concentration & actionable-yield audit for `AgentsTab`.
 * Aggregates run history by normalized ticker symbol (stripping exchange prefix),
 * surfaces top-1 share %, distinct symbol count, unmapped/global runs, and the
 * highest-converting ticker.
 */
export function computeAgentSymbolFocus(
  runs: readonly AgentRunLike[] | null | undefined,
  maxRows: number = 4,
): AgentSymbolFocusSummary {
  const safeRuns = Array.isArray(runs) ? runs.filter((r) => !!r) : [];
  if (safeRuns.length === 0) {
    return {
      totalRuns: 0,
      mappedRuns: 0,
      unmappedRuns: 0,
      distinctSymbols: 0,
      topSymbol: null,
      topSharePct: 0,
      bestYieldSymbol: null,
      bestYieldPct: 0,
      rows: [],
      tier: "empty",
    };
  }

  const map = new Map<string, { runs: number; actionable: number; executed: number }>();
  let unmappedRuns = 0;

  for (const run of safeRuns) {
    const sym = normalizeRunSymbol(run.symbol);
    if (!sym) {
      unmappedRuns += 1;
      continue;
    }
    const slot = map.get(sym) ?? { runs: 0, actionable: 0, executed: 0 };
    slot.runs += 1;
    if (isActionable(run.finalAction)) slot.actionable += 1;
    if (isExecuted(run.finalAction)) slot.executed += 1;
    map.set(sym, slot);
  }

  const totalRuns = safeRuns.length;
  const mappedRuns = totalRuns - unmappedRuns;
  if (map.size === 0) {
    return {
      totalRuns,
      mappedRuns: 0,
      unmappedRuns,
      distinctSymbols: 0,
      topSymbol: null,
      topSharePct: 0,
      bestYieldSymbol: null,
      bestYieldPct: 0,
      rows: [],
      tier: "unmapped",
    };
  }

  const allRows: AgentSymbolFocusRow[] = Array.from(map.entries())
    .map(([symbol, slot]) => ({
      symbol,
      runs: slot.runs,
      actionable: slot.actionable,
      executed: slot.executed,
      sharePct: (slot.runs / totalRuns) * 100,
      actionableYieldPct: slot.runs > 0 ? (slot.actionable / slot.runs) * 100 : 0,
    }))
    .sort((a, b) => {
      if (b.runs !== a.runs) return b.runs - a.runs;
      if (b.actionableYieldPct !== a.actionableYieldPct) {
        return b.actionableYieldPct - a.actionableYieldPct;
      }
      return a.symbol.localeCompare(b.symbol);
    });

  const topRow = allRows[0];
  const topSymbol = topRow ? topRow.symbol : null;
  const topSharePct = topRow ? topRow.sharePct : 0;

  const bestRow = allRows
    .filter((r) => r.actionable > 0)
    .sort((a, b) => {
      if (b.actionableYieldPct !== a.actionableYieldPct) {
        return b.actionableYieldPct - a.actionableYieldPct;
      }
      if (b.runs !== a.runs) return b.runs - a.runs;
      return a.symbol.localeCompare(b.symbol);
    })[0];

  const distinctSymbols = allRows.length;
  const tier: SymbolFocusTier =
    (distinctSymbols >= 2 && topSharePct >= SYMBOL_FOCUS_CONC_PCT) ||
    (distinctSymbols === 1 && mappedRuns >= 3)
      ? "concentrated"
      : "broad";

  const cap = Math.max(1, Math.floor(maxRows));
  return {
    totalRuns,
    mappedRuns,
    unmappedRuns,
    distinctSymbols,
    topSymbol,
    topSharePct,
    bestYieldSymbol: bestRow ? bestRow.symbol : null,
    bestYieldPct: bestRow ? bestRow.actionableYieldPct : 0,
    rows: allRows.slice(0, cap),
    tier,
  };
}
