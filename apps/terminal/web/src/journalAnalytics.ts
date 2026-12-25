export interface JournalEquityPointInput {
  t: string;
  cumNetPnl: number;
}

export interface JournalEquitySvgPoint {
  index: number;
  x: number;
  y: number;
  t: string;
  cumNetPnl: number;
  drawdownUsd: number;
}

export interface JournalEquitySvgModel {
  width: number;
  height: number;
  linePath: string;
  areaPath: string;
  baselineY: number;
  isPositive: boolean;
  minVal: number;
  maxVal: number;
  peakValue: number;
  maxDrawdownUsd: number;
  points: JournalEquitySvgPoint[];
  peakPoint: JournalEquitySvgPoint;
  ddTroughPoint: JournalEquitySvgPoint;
  endPoint: JournalEquitySvgPoint;
  showPeakDot: boolean;
  showDdDot: boolean;
}

export interface JournalTradeLike {
  symbol: string;
  status: "open" | "win" | "loss" | "breakeven";
  netPnl: number;
}

export interface SymbolPerformanceRow {
  symbol: string;
  trades: number;
  wins: number;
  losses: number;
  breakevens: number;
  winRatePct: number;
  netPnl: number;
  grossProfit: number;
  grossLoss: number;
  profitFactor: number | null;
  profitFactorInfinite: boolean;
}

/**
 * Builds finite SVG geometry for the Trade Journal cumulative equity curve
 * with chronological ordering, zero-line baseline, Peak marker, and Max-Drawdown trough marker.
 */
export function buildJournalEquitySvg(
  rawCurve: readonly JournalEquityPointInput[],
  width = 560,
  height = 140,
): JournalEquitySvgModel | null {
  const clean = rawCurve
    .map((pt, idx) => ({
      t: pt.t,
      cumNetPnl: pt.cumNetPnl,
      idx,
      ts: Date.parse(pt.t),
    }))
    .filter((pt) => typeof pt.cumNetPnl === "number" && Number.isFinite(pt.cumNetPnl))
    .sort((a, b) => {
      const aValid = Number.isFinite(a.ts);
      const bValid = Number.isFinite(b.ts);
      if (aValid && bValid && a.ts !== b.ts) return a.ts - b.ts;
      return a.idx - b.idx;
    });

  if (clean.length < 2) return null;

  const padX = 12;
  const padTop = 14;
  const padBottom = 14;
  const plotW = Math.max(1, width - padX * 2);
  const plotH = Math.max(1, height - padTop - padBottom);

  const vals = clean.map((p) => p.cumNetPnl);
  const minVal = Math.min(0, ...vals);
  const maxVal = Math.max(0, ...vals);
  const span = maxVal - minVal || 1;

  const toX = (i: number) => padX + (i / (clean.length - 1)) * plotW;
  const toY = (v: number) => padTop + (1 - (v - minVal) / span) * plotH;

  let runningPeak = clean[0]!.cumNetPnl;
  let globalPeakVal = clean[0]!.cumNetPnl;
  let globalPeakIdx = 0;
  let maxDd = 0;
  let ddTroughIdx = 0;

  const points: JournalEquitySvgPoint[] = clean.map((p, i) => {
    if (p.cumNetPnl > runningPeak) runningPeak = p.cumNetPnl;
    if (p.cumNetPnl >= globalPeakVal) {
      globalPeakVal = p.cumNetPnl;
      globalPeakIdx = i;
    }
    const dd = Math.max(0, runningPeak - p.cumNetPnl);
    if (dd > maxDd) {
      maxDd = dd;
      ddTroughIdx = i;
    }
    return {
      index: i,
      x: Number(toX(i).toFixed(2)),
      y: Number(toY(p.cumNetPnl).toFixed(2)),
      t: p.t,
      cumNetPnl: p.cumNetPnl,
      drawdownUsd: dd,
    };
  });

  const linePath = points
    .map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
    .join(" ");
  const baselineY = Number(toY(0).toFixed(2));
  const last = points[points.length - 1]!;
  const first = points[0]!;
  const areaPath = `${linePath} L${last.x.toFixed(1)},${baselineY.toFixed(1)} L${first.x.toFixed(1)},${baselineY.toFixed(1)} Z`;

  return {
    width,
    height,
    linePath,
    areaPath,
    baselineY,
    isPositive: last.cumNetPnl >= 0,
    minVal,
    maxVal,
    peakValue: globalPeakVal,
    maxDrawdownUsd: maxDd,
    points,
    peakPoint: points[globalPeakIdx]!,
    ddTroughPoint: points[ddTroughIdx]!,
    endPoint: last,
    showPeakDot: globalPeakVal > 0 && globalPeakIdx !== points.length - 1,
    showDdDot: maxDd > 0 && ddTroughIdx !== globalPeakIdx,
  };
}

/**
 * Aggregates closed round-trip trades by normalized uppercase symbol,
 * sorted descending by Net P&L (ties broken alphabetically).
 */
export function computeSymbolBreakdown(
  trades: readonly JournalTradeLike[],
): SymbolPerformanceRow[] {
  const map = new Map<
    string,
    { trades: number; wins: number; losses: number; breakevens: number; netPnl: number; grossProfit: number; grossLoss: number }
  >();

  for (const t of trades) {
    if (t.status === "open") continue;
    if (typeof t.netPnl !== "number" || !Number.isFinite(t.netPnl)) continue;
    const sym = (t.symbol || "UNKNOWN").trim().toUpperCase();
    const cur = map.get(sym) ?? {
      trades: 0,
      wins: 0,
      losses: 0,
      breakevens: 0,
      netPnl: 0,
      grossProfit: 0,
      grossLoss: 0,
    };
    cur.trades += 1;
    cur.netPnl += t.netPnl;
    if (t.status === "win" || (t.status !== "loss" && t.status !== "breakeven" && t.netPnl > 0)) {
      cur.wins += 1;
      cur.grossProfit += Math.max(0, t.netPnl);
    } else if (t.status === "loss" || t.netPnl < 0) {
      cur.losses += 1;
      cur.grossLoss += Math.abs(Math.min(0, t.netPnl));
    } else {
      cur.breakevens += 1;
    }
    map.set(sym, cur);
  }

  return Array.from(map.entries())
    .map(([symbol, acc]) => {
      const pfInf = acc.grossProfit > 0 && acc.grossLoss === 0;
      const pf = acc.grossLoss > 0 ? acc.grossProfit / acc.grossLoss : null;
      return {
        symbol,
        trades: acc.trades,
        wins: acc.wins,
        losses: acc.losses,
        breakevens: acc.breakevens,
        winRatePct: acc.trades > 0 ? (acc.wins / acc.trades) * 100 : 0,
        netPnl: acc.netPnl,
        grossProfit: acc.grossProfit,
        grossLoss: acc.grossLoss,
        profitFactor: pf,
        profitFactorInfinite: pfInf,
      };
    })
    .sort((a, b) => (b.netPnl !== a.netPnl ? b.netPnl - a.netPnl : a.symbol.localeCompare(b.symbol)));
}
