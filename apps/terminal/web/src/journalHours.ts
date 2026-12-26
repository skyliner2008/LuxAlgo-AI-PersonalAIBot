export type UtcHourBlockId = "00-05" | "06-11" | "12-17" | "18-23";

export interface HourTradeLike {
  status?: string;
  openedAt?: string;
  closedAt?: string;
  netPnl?: number | null;
}

export interface JournalHourBlockRow {
  id: UtcHourBlockId;
  label: string;
  trades: number;
  wins: number;
  losses: number;
  breakevens: number;
  winRatePct: number | null;
  netPnlUsd: number;
  intensityPct: number;
}

export interface JournalHourSummary {
  blocks: JournalHourBlockRow[];
  totalClosed: number;
  bestBlock: UtcHourBlockId | null;
  worstBlock: UtcHourBlockId | null;
  maxAbsNetPnlUsd: number;
}

const EPS = 1e-9;
const BLOCK_ORDER: readonly UtcHourBlockId[] = ["00-05", "06-11", "12-17", "18-23"];
const BLOCK_LABELS: Record<UtcHourBlockId, string> = {
  "00-05": "00–05 UTC",
  "06-11": "06–11 UTC",
  "12-17": "12–17 UTC",
  "18-23": "18–23 UTC",
};

function parseValidMs(iso: string | undefined): number | null {
  if (typeof iso !== "string" || iso.trim().length === 0) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

function blockForUtcHour(hour: number): UtcHourBlockId {
  if (hour < 6) return "00-05";
  if (hour < 12) return "06-11";
  if (hour < 18) return "12-17";
  return "18-23";
}

/**
 * Buckets closed trade Net P&L and win rate into four 6-hour UTC windows
 * (`00-05 / 06-11 / 12-17 / 18-23`) using `closedAt ?? openedAt` and 1e-9
 * breakeven parity matching `journalAnalytics.ts` and Mobile `QuantPaperEngine.kt`.
 */
export function computeJournalHourBlocks(trades: readonly HourTradeLike[]): JournalHourSummary {
  const acc = new Map<
    UtcHourBlockId,
    { trades: number; wins: number; losses: number; breakevens: number; netPnlUsd: number }
  >();
  for (const id of BLOCK_ORDER) {
    acc.set(id, { trades: 0, wins: 0, losses: 0, breakevens: 0, netPnlUsd: 0 });
  }

  let totalClosed = 0;
  for (const tr of trades) {
    if ((tr.status ?? "").toLowerCase() !== "closed") continue;
    if (typeof tr.netPnl !== "number" || !Number.isFinite(tr.netPnl)) continue;
    const ms = parseValidMs(tr.closedAt) ?? parseValidMs(tr.openedAt);
    if (ms === null) continue;
    const blockId = blockForUtcHour(new Date(ms).getUTCHours());
    const row = acc.get(blockId);
    if (!row) continue;
    row.trades += 1;
    row.netPnlUsd += tr.netPnl;
    if (tr.netPnl > EPS) row.wins += 1;
    else if (tr.netPnl < -EPS) row.losses += 1;
    else row.breakevens += 1;
    totalClosed += 1;
  }

  let maxAbsNetPnlUsd = 0;
  let bestBlock: UtcHourBlockId | null = null;
  let bestPnl = EPS;
  let worstBlock: UtcHourBlockId | null = null;
  let worstPnl = -EPS;

  for (const id of BLOCK_ORDER) {
    const row = acc.get(id)!;
    const absNet = Math.abs(row.netPnlUsd);
    if (absNet > maxAbsNetPnlUsd) maxAbsNetPnlUsd = absNet;
    if (row.trades > 0 && row.netPnlUsd > bestPnl) {
      bestPnl = row.netPnlUsd;
      bestBlock = id;
    }
    if (row.trades > 0 && row.netPnlUsd < worstPnl) {
      worstPnl = row.netPnlUsd;
      worstBlock = id;
    }
  }

  const blocks: JournalHourBlockRow[] = BLOCK_ORDER.map((id) => {
    const row = acc.get(id)!;
    const intensityPct =
      maxAbsNetPnlUsd > EPS ? Math.min(100, (Math.abs(row.netPnlUsd) / maxAbsNetPnlUsd) * 100) : 0;
    return {
      id,
      label: BLOCK_LABELS[id],
      trades: row.trades,
      wins: row.wins,
      losses: row.losses,
      breakevens: row.breakevens,
      winRatePct: row.trades > 0 ? (row.wins / row.trades) * 100 : null,
      netPnlUsd: row.netPnlUsd,
      intensityPct,
    };
  });

  return {
    blocks,
    totalClosed,
    bestBlock,
    worstBlock,
    maxAbsNetPnlUsd,
  };
}
