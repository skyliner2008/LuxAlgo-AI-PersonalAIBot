export type PineClusterTier = "overtrading" | "clustered" | "steady" | "no_data";

export const CLUSTER_BURST_MAX_GAP_BARS = 3;
export const OVERTRADING_SHARE_PCT = 50;
export const OVERTRADING_MAX_RUN = 4;

export interface PineClusterTradeLike {
  entryTime?: number | null;
  profit?: number | null;
  status?: string | null;
}

export interface PineClusterBarLike {
  time?: number | null;
}

export interface PineTradeClusteringInput {
  trades: readonly PineClusterTradeLike[] | null | undefined;
  bars?: readonly PineClusterBarLike[] | null | undefined;
  timeframe?: string | null | undefined;
}

export interface PineTradeClusteringSummary {
  totalTrades: number;
  burstTrades: number;
  burstSharePct: number;
  maxBurstRun: number;
  avgGapBars: number;
  minGapBars: number;
  burstWinRatePct: number | null;
  steadyWinRatePct: number | null;
  tier: PineClusterTier;
}

function toEpochSec(raw: number | null | undefined): number | null {
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) return null;
  return raw > 1e12 ? raw / 1000 : raw;
}

function parseTimeframeSec(tf: string | null | undefined): number | null {
  if (typeof tf !== "string") return null;
  const s = tf.trim().toLowerCase();
  const m = /^(\d+)\s*([smhdw])$/.exec(s);
  if (!m) return null;
  const n = Number(m[1]);
  const unit = m[2];
  if (!Number.isFinite(n) || n <= 0) return null;
  if (unit === "s") return n;
  if (unit === "m") return n * 60;
  if (unit === "h") return n * 3600;
  if (unit === "d") return n * 86400;
  if (unit === "w") return n * 604800;
  return null;
}

function nearestBarIndex(sortedTimes: readonly number[], tSec: number): number {
  let lo = 0;
  let hi = sortedTimes.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if ((sortedTimes[mid] ?? 0) < tSec) lo = mid + 1;
    else hi = mid;
  }
  if (lo > 0) {
    const cur = sortedTimes[lo] ?? tSec;
    const prev = sortedTimes[lo - 1] ?? tSec;
    if (Math.abs(prev - tSec) < Math.abs(cur - tSec)) return lo - 1;
  }
  return lo;
}

/**
 * Pure TS backtest trade-entry clustering & overtrading detector for `TerminalTab`.
 * Computes bar-spacing gaps between consecutive entries (exact bar lookup when
 * matching chart bars exist, else timeframe-derived spacing), burst share %,
 * max burst run (`<= 3` bars apart), and burst vs steady closed win rate.
 */
export function computePineTradeClustering(
  input: PineTradeClusteringInput,
): PineTradeClusteringSummary {
  const empty: PineTradeClusteringSummary = {
    totalTrades: 0,
    burstTrades: 0,
    burstSharePct: 0,
    maxBurstRun: 0,
    avgGapBars: 0,
    minGapBars: 0,
    burstWinRatePct: null,
    steadyWinRatePct: null,
    tier: "no_data",
  };

  const rawTrades = Array.isArray(input.trades) ? input.trades : [];
  const validTrades = rawTrades
    .map((tr) => {
      const tSec = toEpochSec(tr?.entryTime);
      if (tSec === null) return null;
      return {
        tSec,
        isClosed: (tr?.status ?? "").toLowerCase() === "closed",
        profit:
          typeof tr?.profit === "number" && Number.isFinite(tr.profit)
            ? tr.profit
            : null,
      };
    })
    .filter(
      (t): t is { tSec: number; isClosed: boolean; profit: number | null } =>
        t !== null,
    )
    .sort((a, b) => a.tSec - b.tSec);

  if (validTrades.length < 2) return { ...empty, totalTrades: validTrades.length };

  const barTimes = (Array.isArray(input.bars) ? input.bars : [])
    .map((b) => toEpochSec(b?.time))
    .filter((t): t is number => t !== null)
    .sort((a, b) => a - b);

  const useBarLookup = barTimes.length >= 2;
  const tfSec = parseTimeframeSec(input.timeframe);
  if (!useBarLookup && tfSec === null) {
    return { ...empty, totalTrades: validTrades.length };
  }

  const positions = validTrades.map((t) =>
    useBarLookup ? nearestBarIndex(barTimes, t.tSec) : t.tSec / (tfSec as number),
  );

  const gaps: number[] = [];
  const inBurst: boolean[] = new Array<boolean>(validTrades.length).fill(false);
  let curRun = 1;
  let maxBurstRun = 1;

  for (let i = 1; i < positions.length; i++) {
    const gap = Math.max(0, (positions[i] ?? 0) - (positions[i - 1] ?? 0));
    gaps.push(gap);
    if (gap <= CLUSTER_BURST_MAX_GAP_BARS + 1e-6) {
      inBurst[i - 1] = true;
      inBurst[i] = true;
      curRun += 1;
      if (curRun > maxBurstRun) maxBurstRun = curRun;
    } else {
      curRun = 1;
    }
  }

  const burstTrades = inBurst.filter(Boolean).length;
  const burstSharePct = (burstTrades / validTrades.length) * 100;
  const avgGapBars = gaps.reduce((acc, g) => acc + g, 0) / gaps.length;
  const minGapBars = gaps.reduce((m, g) => (g < m ? g : m), gaps[0] ?? 0);

  let burstClosed = 0;
  let burstWins = 0;
  let steadyClosed = 0;
  let steadyWins = 0;
  for (let i = 0; i < validTrades.length; i++) {
    const tr = validTrades[i];
    if (!tr || !tr.isClosed || tr.profit === null) continue;
    if (inBurst[i]) {
      burstClosed += 1;
      if (tr.profit > 1e-9) burstWins += 1;
    } else {
      steadyClosed += 1;
      if (tr.profit > 1e-9) steadyWins += 1;
    }
  }

  const burstWinRatePct = burstClosed > 0 ? (burstWins / burstClosed) * 100 : null;
  const steadyWinRatePct = steadyClosed > 0 ? (steadyWins / steadyClosed) * 100 : null;
  const effectiveMaxRun = burstTrades > 0 ? maxBurstRun : 0;

  const tier: PineClusterTier =
    burstSharePct >= OVERTRADING_SHARE_PCT || effectiveMaxRun >= OVERTRADING_MAX_RUN
      ? "overtrading"
      : burstTrades >= 2
        ? "clustered"
        : "steady";

  return {
    totalTrades: validTrades.length,
    burstTrades,
    burstSharePct,
    maxBurstRun: effectiveMaxRun,
    avgGapBars,
    minGapBars,
    burstWinRatePct,
    steadyWinRatePct,
    tier,
  };
}
