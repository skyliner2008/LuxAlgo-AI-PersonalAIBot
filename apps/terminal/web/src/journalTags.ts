import { escapeCsvCell } from "./intelExport.js";

export const PRESET_SETUP_TAGS: readonly string[] = [
  "SMC OB",
  "Liquidity Sweep",
  "FVG",
  "Breakout",
  "Pullback",
  "News",
];

export const MAX_TAG_LENGTH = 28;
export const MAX_TAGS_PER_TRADE = 8;

export function normalizeTag(raw: string): string {
  return raw
    .trim()
    .replace(/^#+/, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_TAG_LENGTH);
}

export function normalizeTagList(tags: readonly string[] | undefined): string[] {
  if (!tags || tags.length === 0) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const clean = normalizeTag(raw);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(clean);
    if (out.length >= MAX_TAGS_PER_TRADE) break;
  }
  return out;
}

export function getTradeTags(trade: { annotations?: { tags?: string[] } }): string[] {
  return normalizeTagList(trade.annotations?.tags);
}

export function toggleTag(tags: readonly string[] | undefined, tag: string): string[] {
  const clean = normalizeTag(tag);
  const current = normalizeTagList(tags);
  if (!clean) return current;
  const key = clean.toLowerCase();
  const exists = current.some((t) => t.toLowerCase() === key);
  if (exists) {
    return current.filter((t) => t.toLowerCase() !== key);
  }
  if (current.length >= MAX_TAGS_PER_TRADE) {
    return current;
  }
  return [...current, clean];
}

export function addCustomTag(
  tags: readonly string[] | undefined,
  raw: string,
): { ok: true; tags: string[] } | { ok: false; reason: "empty" | "duplicate" | "limit" } {
  const clean = normalizeTag(raw);
  if (!clean) return { ok: false, reason: "empty" };
  const current = normalizeTagList(tags);
  if (current.some((t) => t.toLowerCase() === clean.toLowerCase())) {
    return { ok: false, reason: "duplicate" };
  }
  if (current.length >= MAX_TAGS_PER_TRADE) {
    return { ok: false, reason: "limit" };
  }
  return { ok: true, tags: [...current, clean] };
}

export function countTradesByTag(
  trades: ReadonlyArray<{ annotations?: { tags?: string[] } }>,
): Array<{ tag: string; count: number }> {
  const map = new Map<string, { tag: string; count: number }>();
  for (const tr of trades) {
    const tags = getTradeTags(tr);
    for (const tag of tags) {
      const key = tag.toLowerCase();
      const prev = map.get(key);
      if (prev) prev.count += 1;
      else map.set(key, { tag, count: 1 });
    }
  }
  return [...map.values()].sort(
    (a, b) => b.count - a.count || a.tag.localeCompare(b.tag),
  );
}

export function filterTradesByTag<T extends { annotations?: { tags?: string[] } }>(
  trades: readonly T[],
  tag: string | null,
): T[] {
  const clean = tag ? normalizeTag(tag).toLowerCase() : "";
  if (!clean) return [...trades];
  return trades.filter((tr) =>
    getTradeTags(tr).some((t) => t.toLowerCase() === clean),
  );
}

export interface TagPerfTradeInput {
  symbol?: string;
  direction?: string;
  status: "open" | "win" | "loss" | "breakeven";
  openedAt?: string;
  closedAt?: string;
  quantity?: number;
  avgEntry?: number;
  avgExit?: number;
  netPnl: number;
  note?: string;
  annotations?: { tags?: string[] };
}

export interface TagPerformanceRow {
  tag: string;
  trades: number;
  wins: number;
  losses: number;
  breakevens: number;
  netPnl: number;
  winRatePct: number | null;
  profitFactor: number | null;
  profitFactorIsInfinite: boolean;
}

const EPS = 1e-9;

export function computeTagPerformance(
  trades: readonly TagPerfTradeInput[],
): TagPerformanceRow[] {
  const map = new Map<
    string,
    { tag: string; wins: number; losses: number; breakevens: number; netPnl: number; grossProfit: number; grossLoss: number }
  >();

  for (const tr of trades) {
    if (tr.status === "open") continue;
    if (typeof tr.netPnl !== "number" || !Number.isFinite(tr.netPnl)) continue;
    const tags = getTradeTags(tr);
    for (const tag of tags) {
      const key = tag.toLowerCase();
      let acc = map.get(key);
      if (!acc) {
        acc = { tag, wins: 0, losses: 0, breakevens: 0, netPnl: 0, grossProfit: 0, grossLoss: 0 };
        map.set(key, acc);
      }
      acc.netPnl += tr.netPnl;
      if (tr.netPnl > EPS) {
        acc.wins += 1;
        acc.grossProfit += tr.netPnl;
      } else if (tr.netPnl < -EPS) {
        acc.losses += 1;
        acc.grossLoss += Math.abs(tr.netPnl);
      } else {
        acc.breakevens += 1;
      }
    }
  }

  return Array.from(map.values())
    .map((acc) => {
      const total = acc.wins + acc.losses + acc.breakevens;
      const winRatePct = total > 0 ? (acc.wins / total) * 100 : null;
      const profitFactorIsInfinite = acc.grossLoss <= EPS && acc.grossProfit > EPS;
      const profitFactor = acc.grossLoss > EPS ? acc.grossProfit / acc.grossLoss : null;
      return {
        tag: acc.tag,
        trades: total,
        wins: acc.wins,
        losses: acc.losses,
        breakevens: acc.breakevens,
        netPnl: acc.netPnl,
        winRatePct,
        profitFactor,
        profitFactorIsInfinite,
      };
    })
    .sort((a, b) => (b.netPnl !== a.netPnl ? b.netPnl - a.netPnl : b.trades - a.trades || a.tag.localeCompare(b.tag)));
}

function fmtCsvPrice(val: number | undefined): string {
  if (typeof val !== "number" || !Number.isFinite(val) || val <= 0) return "";
  return val.toFixed(val < 10 ? 5 : 2);
}

export function formatFilteredTradesCsv(trades: readonly TagPerfTradeInput[]): string {
  const header = "symbol,direction,status,openedAt,closedAt,quantity,avgEntry,avgExit,netPnl,tags,note";
  const rows = trades.map((tr) =>
    [
      escapeCsvCell(tr.symbol ?? ""),
      escapeCsvCell(tr.direction ?? ""),
      escapeCsvCell(tr.status),
      escapeCsvCell(tr.openedAt ?? ""),
      escapeCsvCell(tr.closedAt ?? ""),
      escapeCsvCell(typeof tr.quantity === "number" && Number.isFinite(tr.quantity) ? String(tr.quantity) : ""),
      fmtCsvPrice(tr.avgEntry),
      fmtCsvPrice(tr.avgExit),
      typeof tr.netPnl === "number" && Number.isFinite(tr.netPnl) ? tr.netPnl.toFixed(2) : "0.00",
      escapeCsvCell(getTradeTags(tr).join(" | ")),
      escapeCsvCell(tr.note ?? ""),
    ].join(","),
  );
  return [header, ...rows].join("\n");
}
