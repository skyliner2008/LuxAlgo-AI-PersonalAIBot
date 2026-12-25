import type { PineStrategyMetrics, PineStrategyTrade } from "@luxalgo-ai/shared";

export interface PineEquityPoint {
  index: number;
  time: number;
  equity: number;
  pnl: number;
  drawdownPct: number;
}

export interface PineBacktestTearsheet {
  initialCapital: number;
  finalEquity: number;
  netProfit: number;
  returnPct: number;
  closedTrades: number;
  openTrades: number;
  wins: number;
  losses: number;
  breakevens: number;
  winRatePct: number | null;
  grossProfit: number;
  grossLoss: number;
  profitFactor: number | null;
  profitFactorInfinite: boolean;
  avgWin: number | null;
  avgLoss: number | null;
  expectancy: number | null;
  maxDrawdown: number;
  maxDrawdownPct: number;
  equityPoints: PineEquityPoint[];
  source: "trades" | "metrics";
}

export interface EquitySvgGeometry {
  linePath: string;
  areaPath: string;
  baselineY: number;
  endX: number;
  endY: number;
  peakX: number;
  peakY: number;
  showPeakDot: boolean;
  minEq: number;
  maxEq: number;
}

export function buildPineBacktestTearsheet(
  input: { strategy: PineStrategyMetrics | null; trades?: PineStrategyTrade[] } | null | undefined,
): PineBacktestTearsheet | null {
  if (!input) return null;
  const strategy = input.strategy;
  const allTrades = Array.isArray(input.trades) ? input.trades : [];
  const closedTradesRaw = allTrades.filter(
    (t) => t.status === "closed" && typeof t.profit === "number" && Number.isFinite(t.profit),
  );
  const openTrades = allTrades.filter((t) => t.status === "open").length;

  if (!strategy && closedTradesRaw.length === 0) return null;

  const initialCapital =
    strategy && Number.isFinite(strategy.initialCapital) && strategy.initialCapital > 0
      ? strategy.initialCapital
      : 100_000;

  if (closedTradesRaw.length > 0) {
    const ordered = closedTradesRaw
      .map((trade, idx) => ({ trade, idx, t: Number.isFinite(trade.exitTime) ? trade.exitTime! : trade.entryTime }))
      .sort((a, b) => (a.t !== b.t ? a.t - b.t : a.idx - b.idx));

    let equity = initialCapital;
    let peak = initialCapital;
    let maxDrawdown = 0;
    let maxDrawdownPct = 0;
    let wins = 0;
    let losses = 0;
    let breakevens = 0;
    let grossProfit = 0;
    let grossLoss = 0;

    const equityPoints: PineEquityPoint[] = [
      { index: 0, time: ordered[0]!.trade.entryTime, equity: initialCapital, pnl: 0, drawdownPct: 0 },
    ];

    ordered.forEach(({ trade, t }, idx) => {
      const pnl = trade.profit!;
      equity += pnl;
      if (pnl > 0) {
        wins++;
        grossProfit += pnl;
      } else if (pnl < 0) {
        losses++;
        grossLoss += Math.abs(pnl);
      } else {
        breakevens++;
      }
      if (equity > peak) peak = equity;
      const dd = Math.max(0, peak - equity);
      const ddPct = peak > 0 ? (dd / peak) * 100 : 0;
      if (dd > maxDrawdown) maxDrawdown = dd;
      if (ddPct > maxDrawdownPct) maxDrawdownPct = ddPct;
      equityPoints.push({
        index: idx + 1,
        time: t,
        equity,
        pnl,
        drawdownPct: ddPct,
      });
    });

    const closedTrades = ordered.length;
    const netProfit = equity - initialCapital;
    const returnPct = initialCapital > 0 ? (netProfit / initialCapital) * 100 : 0;
    const winRatePct = (wins / closedTrades) * 100;
    const profitFactorInfinite = grossProfit > 0 && grossLoss === 0;
    const profitFactor = grossLoss > 0 ? grossProfit / grossLoss : grossProfit === 0 ? null : null;
    const avgWin = wins > 0 ? grossProfit / wins : null;
    const avgLoss = losses > 0 ? -(grossLoss / losses) : null;
    const expectancy = netProfit / closedTrades;

    return {
      initialCapital,
      finalEquity: equity,
      netProfit,
      returnPct,
      closedTrades,
      openTrades,
      wins,
      losses,
      breakevens,
      winRatePct,
      grossProfit,
      grossLoss,
      profitFactor,
      profitFactorInfinite,
      avgWin,
      avgLoss,
      expectancy,
      maxDrawdown,
      maxDrawdownPct,
      equityPoints,
      source: "trades",
    };
  }

  // Fallback when strategy metrics exist without granular closed trade rows
  const s = strategy!;
  const netProfit = Number.isFinite(s.netProfit) ? s.netProfit : 0;
  const finalEquity = Number.isFinite(s.equity) ? s.equity : initialCapital + netProfit;
  const returnPct = initialCapital > 0 ? (netProfit / initialCapital) * 100 : 0;
  const profitFactorInfinite = s.grossProfit > 0 && s.grossLoss === 0;
  const closed = Math.max(0, s.totalClosedTrades);
  return {
    initialCapital,
    finalEquity,
    netProfit,
    returnPct,
    closedTrades: closed,
    openTrades,
    wins: s.winTrades,
    losses: s.lossTrades,
    breakevens: s.evenTrades,
    winRatePct: closed > 0 ? s.winRatePct : null,
    grossProfit: s.grossProfit,
    grossLoss: Math.abs(s.grossLoss),
    profitFactor: s.profitFactor,
    profitFactorInfinite,
    avgWin: s.winTrades > 0 ? s.grossProfit / s.winTrades : null,
    avgLoss: s.lossTrades > 0 ? -(Math.abs(s.grossLoss) / s.lossTrades) : null,
    expectancy: closed > 0 ? netProfit / closed : null,
    maxDrawdown: s.maxDrawdown,
    maxDrawdownPct: s.maxDrawdownPct,
    equityPoints: [{ index: 0, time: 0, equity: initialCapital, pnl: 0, drawdownPct: 0 }],
    source: "metrics",
  };
}

export function buildEquitySvgGeometry(
  points: PineEquityPoint[],
  width: number,
  height: number,
  padX = 4,
  padY = 6,
): EquitySvgGeometry {
  const safeW = Math.max(10, width);
  const safeH = Math.max(10, height);
  const usableW = Math.max(1, safeW - padX * 2);
  const usableH = Math.max(1, safeH - padY * 2);

  if (points.length === 0) {
    const midY = safeH / 2;
    return {
      linePath: "",
      areaPath: "",
      baselineY: midY,
      endX: padX,
      endY: midY,
      peakX: padX,
      peakY: midY,
      showPeakDot: false,
      minEq: 0,
      maxEq: 0,
    };
  }

  let minEq = points[0]!.equity;
  let maxEq = points[0]!.equity;
  let peakIdx = 0;
  let peakVal = points[0]!.equity;
  for (let i = 0; i < points.length; i++) {
    const eq = points[i]!.equity;
    if (eq < minEq) minEq = eq;
    if (eq > maxEq) maxEq = eq;
    if (eq >= peakVal) {
      peakVal = eq;
      peakIdx = i;
    }
  }

  const range = maxEq - minEq;
  const yFor = (val: number): number => {
    if (range <= 1e-9) return safeH / 2;
    const norm = Math.min(1, Math.max(0, (val - minEq) / range));
    return padY + usableH * (1 - norm);
  };
  const xFor = (idx: number): number => {
    if (points.length <= 1) return padX;
    return padX + (idx / (points.length - 1)) * usableW;
  };

  const baselineY = Number(yFor(points[0]!.equity).toFixed(2));
  if (points.length === 1) {
    return {
      linePath: "",
      areaPath: "",
      baselineY,
      endX: padX,
      endY: baselineY,
      peakX: padX,
      peakY: baselineY,
      showPeakDot: false,
      minEq,
      maxEq,
    };
  }

  const coords = points.map((p, i) => ({ x: Number(xFor(i).toFixed(2)), y: Number(yFor(p.equity).toFixed(2)) }));
  const linePath = coords.map((c, i) => `${i === 0 ? "M" : "L"}${c.x},${c.y}`).join(" ");
  const last = coords[coords.length - 1]!;
  const areaPath = `M${coords[0]!.x},${baselineY} ${coords.map((c) => `L${c.x},${c.y}`).join(" ")} L${last.x},${baselineY} Z`;
  const peak = coords[peakIdx]!;

  return {
    linePath,
    areaPath,
    baselineY,
    endX: last.x,
    endY: last.y,
    peakX: peak.x,
    peakY: peak.y,
    showPeakDot: peakIdx > 0 && peakIdx < points.length - 1 && peakVal > points[0]!.equity,
    minEq,
    maxEq,
  };
}
