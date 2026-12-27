export type MistakeCostTier = "severe" | "moderate" | "contained" | "empty";

export const MISTAKE_SEVERE_SHARE_PCT = 50;
export const MISTAKE_MODERATE_SHARE_PCT = 20;

export interface MistakeTradeLike {
  status?: string | null;
  netPnl?: number | null;
  annotations?: { mistakes?: readonly string[] | null } | null;
}

export interface MistakeCostRow {
  key: string;
  label: string;
  count: number;
  netPnlUsd: number;
  lossUsd: number;
  shareOfGrossLossPct: number;
}

export interface JournalMistakeCostSummary {
  totalClosed: number;
  taggedTradeCount: number;
  grossLossUsd: number;
  totalMistakeLossUsd: number;
  totalMistakeNetPnlUsd: number;
  mistakeShareOfGrossLossPct: number;
  topMistake: MistakeCostRow | null;
  rows: MistakeCostRow[];
  tier: MistakeCostTier;
}

const EPS = 1e-9;

/**
 * Pure TS mistake-tag cost attribution analyzer for `JournalTab`.
 * Deduplicates normalized `annotations.mistakes[]` per trade so duplicate tags
 * on one ticket never double-count its loss, and computes each mistake's share
 * of total closed gross loss.
 */
export function computeJournalMistakeCost(
  trades: readonly MistakeTradeLike[] | null | undefined,
  maxRows: number = 3,
): JournalMistakeCostSummary {
  const empty: JournalMistakeCostSummary = {
    totalClosed: 0,
    taggedTradeCount: 0,
    grossLossUsd: 0,
    totalMistakeLossUsd: 0,
    totalMistakeNetPnlUsd: 0,
    mistakeShareOfGrossLossPct: 0,
    topMistake: null,
    rows: [],
    tier: "empty",
  };
  if (!Array.isArray(trades) || trades.length === 0) return empty;

  let totalClosed = 0;
  let taggedTradeCount = 0;
  let grossLossUsd = 0;
  let totalMistakeLossUsd = 0;
  let totalMistakeNetPnlUsd = 0;

  const map = new Map<
    string,
    { label: string; count: number; netPnlUsd: number; lossUsd: number }
  >();

  for (const tr of trades) {
    if (!tr) continue;
    const status = typeof tr.status === "string" ? tr.status.trim().toLowerCase() : "";
    if (status === "open") continue;
    if (typeof tr.netPnl !== "number" || !Number.isFinite(tr.netPnl)) continue;

    totalClosed += 1;
    const lossMag = tr.netPnl < -EPS ? Math.abs(tr.netPnl) : 0;
    grossLossUsd += lossMag;

    const rawTags = tr.annotations?.mistakes;
    if (!Array.isArray(rawTags) || rawTags.length === 0) continue;

    const seen = new Map<string, string>();
    for (const raw of rawTags) {
      if (typeof raw !== "string") continue;
      const clean = raw.trim().replace(/\s+/g, " ");
      if (!clean) continue;
      const key = clean.toLowerCase();
      if (!seen.has(key)) seen.set(key, clean);
    }
    if (seen.size === 0) continue;

    taggedTradeCount += 1;
    totalMistakeLossUsd += lossMag;
    totalMistakeNetPnlUsd += tr.netPnl;

    for (const [key, label] of seen.entries()) {
      const slot = map.get(key) ?? { label, count: 0, netPnlUsd: 0, lossUsd: 0 };
      slot.count += 1;
      slot.netPnlUsd += tr.netPnl;
      slot.lossUsd += lossMag;
      map.set(key, slot);
    }
  }

  if (taggedTradeCount === 0) return { ...empty, totalClosed, grossLossUsd };

  const allRows: MistakeCostRow[] = Array.from(map.entries())
    .map(([key, slot]) => ({
      key,
      label: slot.label,
      count: slot.count,
      netPnlUsd: slot.netPnlUsd,
      lossUsd: slot.lossUsd,
      shareOfGrossLossPct: grossLossUsd > EPS ? (slot.lossUsd / grossLossUsd) * 100 : 0,
    }))
    .sort((a, b) => {
      if (b.lossUsd !== a.lossUsd) return b.lossUsd - a.lossUsd;
      if (b.count !== a.count) return b.count - a.count;
      return a.label.localeCompare(b.label);
    });

  const mistakeShareOfGrossLossPct =
    grossLossUsd > EPS ? (totalMistakeLossUsd / grossLossUsd) * 100 : 0;
  const tier: MistakeCostTier =
    mistakeShareOfGrossLossPct >= MISTAKE_SEVERE_SHARE_PCT
      ? "severe"
      : mistakeShareOfGrossLossPct >= MISTAKE_MODERATE_SHARE_PCT
        ? "moderate"
        : "contained";

  const cap = Math.max(1, Math.floor(maxRows));
  return {
    totalClosed,
    taggedTradeCount,
    grossLossUsd,
    totalMistakeLossUsd,
    totalMistakeNetPnlUsd,
    mistakeShareOfGrossLossPct,
    topMistake: allRows[0] ?? null,
    rows: allRows.slice(0, cap),
    tier,
  };
}
