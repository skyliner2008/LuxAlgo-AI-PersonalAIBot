export const MAX_PINE_SNAPSHOTS = 4;
export const PINE_COMPARE_STORAGE_KEY = "luxalgo-pine-compare-v1";

export interface PineRunSnapshot {
  id: string;
  at: string;
  strategyName: string;
  symbol: string;
  timeframe: string;
  netProfit: number;
  returnPct: number;
  profitFactor: number | null;
  profitFactorInfinite: boolean;
  maxDrawdownPct: number;
  closedTrades: number;
  winRatePct: number | null;
}

export interface PineSnapshotDelta {
  netProfitUsd: number;
  maxDrawdownPp: number;
  winRatePp: number | null;
}

export function buildPineRunSignature(s: Omit<PineRunSnapshot, "id" | "at">): string {
  const net = Number.isFinite(s.netProfit) ? Math.round(s.netProfit * 100) : 0;
  const dd = Number.isFinite(s.maxDrawdownPct) ? Math.round(s.maxDrawdownPct * 100) : 0;
  return [
    s.strategyName.trim().toLowerCase(),
    s.symbol.trim().toUpperCase(),
    s.timeframe.trim().toLowerCase(),
    Math.max(0, Math.round(Number.isFinite(s.closedTrades) ? s.closedTrades : 0)),
    net,
    dd,
  ].join("|");
}

function isValidSnapshot(v: unknown): v is PineRunSnapshot {
  if (!v || typeof v !== "object") return false;
  const r = v as Partial<PineRunSnapshot>;
  return (
    typeof r.id === "string" &&
    r.id.trim().length > 0 &&
    typeof r.strategyName === "string" &&
    r.strategyName.trim().length > 0 &&
    typeof r.symbol === "string" &&
    r.symbol.trim().length > 0 &&
    typeof r.timeframe === "string" &&
    typeof r.netProfit === "number" &&
    Number.isFinite(r.netProfit) &&
    typeof r.returnPct === "number" &&
    Number.isFinite(r.returnPct) &&
    typeof r.maxDrawdownPct === "number" &&
    Number.isFinite(r.maxDrawdownPct) &&
    typeof r.closedTrades === "number" &&
    Number.isFinite(r.closedTrades)
  );
}

export function upsertPineSnapshot(
  existing: ReadonlyArray<PineRunSnapshot>,
  entry: PineRunSnapshot,
): PineRunSnapshot[] {
  const sig = buildPineRunSignature(entry);
  const filtered = existing.filter((s) => s.id !== entry.id && buildPineRunSignature(s) !== sig);
  return [entry, ...filtered].slice(0, MAX_PINE_SNAPSHOTS);
}

export function removePineSnapshot(
  existing: ReadonlyArray<PineRunSnapshot>,
  id: string,
): PineRunSnapshot[] {
  return existing.filter((s) => s.id !== id);
}

export function computePineSnapshotDelta(
  latest: PineRunSnapshot,
  other: PineRunSnapshot,
): PineSnapshotDelta {
  const winRatePp =
    latest.winRatePct !== null &&
    other.winRatePct !== null &&
    Number.isFinite(latest.winRatePct) &&
    Number.isFinite(other.winRatePct)
      ? latest.winRatePct - other.winRatePct
      : null;
  return {
    netProfitUsd: latest.netProfit - other.netProfit,
    maxDrawdownPp: latest.maxDrawdownPct - other.maxDrawdownPct,
    winRatePp,
  };
}

export function parseStoredPineSnapshots(raw: string | null | undefined): PineRunSnapshot[] {
  if (!raw || typeof raw !== "string") return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const valid: PineRunSnapshot[] = [];
    for (const item of parsed) {
      if (!isValidSnapshot(item)) continue;
      valid.push({
        id: item.id,
        at: typeof item.at === "string" ? item.at : "",
        strategyName: item.strategyName.trim().slice(0, 48),
        symbol: item.symbol.trim().toUpperCase(),
        timeframe: item.timeframe.trim(),
        netProfit: item.netProfit,
        returnPct: item.returnPct,
        profitFactor: typeof item.profitFactor === "number" && Number.isFinite(item.profitFactor) ? item.profitFactor : null,
        profitFactorInfinite: Boolean(item.profitFactorInfinite),
        maxDrawdownPct: Math.max(0, item.maxDrawdownPct),
        closedTrades: Math.max(0, Math.round(item.closedTrades)),
        winRatePct: typeof item.winRatePct === "number" && Number.isFinite(item.winRatePct) ? item.winRatePct : null,
      });
      if (valid.length >= MAX_PINE_SNAPSHOTS) break;
    }
    return valid;
  } catch {
    return [];
  }
}

export function loadPineSnapshots(): PineRunSnapshot[] {
  try {
    if (typeof window === "undefined" || !window.localStorage) return [];
    return parseStoredPineSnapshots(window.localStorage.getItem(PINE_COMPARE_STORAGE_KEY));
  } catch {
    return [];
  }
}

export function savePineSnapshots(list: ReadonlyArray<PineRunSnapshot>): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(PINE_COMPARE_STORAGE_KEY, JSON.stringify(list.slice(0, MAX_PINE_SNAPSHOTS)));
  } catch {
    // Ignore storage quota / privacy mode errors
  }
}
