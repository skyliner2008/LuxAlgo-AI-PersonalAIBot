export const RISK_HISTORY_STORAGE_KEY = "luxalgo_risk_mc_history_v1";
export const MAX_RISK_HISTORY = 5;

export interface RiskHistoryEntry {
  id: string;
  at: string;
  mode: string;
  winRate: number;
  avgWinR: number;
  tradesPerDay: number;
  riskPct: number;
  passProb: number;
  blownProb: number;
  payoutProb: number;
  evTotal: number;
}

export interface RiskHistoryDelta {
  passProbPp: number;
  blownProbPp: number;
  payoutProbPp: number;
  evTotalUsd: number;
}

function safeNum(v: unknown, fallback = 0): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

export function buildRiskSignature(
  entry: Pick<RiskHistoryEntry, "mode" | "winRate" | "avgWinR" | "tradesPerDay" | "riskPct">,
): string {
  return [
    entry.mode.trim().toLowerCase(),
    safeNum(entry.winRate).toFixed(4),
    safeNum(entry.avgWinR).toFixed(3),
    safeNum(entry.tradesPerDay).toFixed(2),
    safeNum(entry.riskPct).toFixed(3),
  ].join("|");
}

export function upsertRiskHistory(
  existing: readonly RiskHistoryEntry[],
  next: RiskHistoryEntry,
  maxItems = MAX_RISK_HISTORY,
): RiskHistoryEntry[] {
  const sig = buildRiskSignature(next);
  const kept = existing.filter((item) => buildRiskSignature(item) !== sig && item.id !== next.id);
  const cap = Number.isFinite(maxItems) && maxItems > 0 ? Math.floor(maxItems) : MAX_RISK_HISTORY;
  return [next, ...kept].slice(0, cap);
}

export function removeRiskHistory(
  existing: readonly RiskHistoryEntry[],
  id: string,
): RiskHistoryEntry[] {
  return existing.filter((item) => item.id !== id);
}

export function computeRiskDelta(
  current: RiskHistoryEntry,
  baseline: RiskHistoryEntry,
): RiskHistoryDelta {
  return {
    passProbPp: (safeNum(current.passProb) - safeNum(baseline.passProb)) * 100,
    blownProbPp: (safeNum(current.blownProb) - safeNum(baseline.blownProb)) * 100,
    payoutProbPp: (safeNum(current.payoutProb) - safeNum(baseline.payoutProb)) * 100,
    evTotalUsd: safeNum(current.evTotal) - safeNum(baseline.evTotal),
  };
}

export function parseStoredRiskHistory(raw: string | null | undefined): RiskHistoryEntry[] {
  if (typeof raw !== "string" || raw.trim().length === 0) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: RiskHistoryEntry[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const o = item as Record<string, unknown>;
      if (typeof o.id !== "string" || !o.id.trim()) continue;
      if (typeof o.mode !== "string" || !o.mode.trim()) continue;
      out.push({
        id: o.id,
        at: typeof o.at === "string" ? o.at : "",
        mode: o.mode,
        winRate: safeNum(o.winRate),
        avgWinR: safeNum(o.avgWinR),
        tradesPerDay: safeNum(o.tradesPerDay),
        riskPct: safeNum(o.riskPct),
        passProb: safeNum(o.passProb),
        blownProb: safeNum(o.blownProb),
        payoutProb: safeNum(o.payoutProb),
        evTotal: safeNum(o.evTotal),
      });
      if (out.length >= MAX_RISK_HISTORY) break;
    }
    return out;
  } catch {
    return [];
  }
}

export function loadRiskHistory(): RiskHistoryEntry[] {
  try {
    if (typeof window === "undefined" || !window.localStorage) return [];
    return parseStoredRiskHistory(window.localStorage.getItem(RISK_HISTORY_STORAGE_KEY));
  } catch {
    return [];
  }
}

export function saveRiskHistory(entries: readonly RiskHistoryEntry[]): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(RISK_HISTORY_STORAGE_KEY, JSON.stringify(entries.slice(0, MAX_RISK_HISTORY)));
  } catch {
    // Ignore storage quota errors gracefully
  }
}
