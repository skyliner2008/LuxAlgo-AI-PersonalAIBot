import { countConsecutiveLosses, evaluateCircuitBreaker } from "./risk-guards.js";
import {
  computeDynamicStopUpdate,
  evaluateQuantRegimeSignal,
  type OhlcBarLike,
  type QuantMarketRegime,
} from "./regime-signal-core.js";
export * from "./regime-signal-core.js";

export interface RegimeReplayMetrics {
  regime: QuantMarketRegime | "mixed_all";
  trades: number;
  wins: number;
  losses: number;
  winRatePct: number;
  profitFactor: number;
  netPnlUsd: number;
  maxDrawdownUsd: number;
}

function makeBars(kind: QuantMarketRegime, count = 120): OhlcBarLike[] {
  const out: OhlcBarLike[] = [];
  let px = 100;
  for (let i = 0; i < count; i += 1) {
    let delta = 0;
    let wick = 0.4;
    if (kind === "trending") {
      delta = i % 6 === 0 ? -0.35 : 0.72;
      wick = 0.35;
    } else if (kind === "choppy_range") {
      delta = Math.sin(i * 1.45) * 1.15;
      px = 100 + Math.sin(i * 1.35) * 1.2;
      out.push({ high: px + 0.55, low: px - 0.55, close: px });
      continue;
    } else if (kind === "volatility_spike") {
      const sign = i % 2 === 0 ? 1 : -1;
      delta = sign * 3.4;
      wick = 1.6;
    } else {
      delta = i < count / 2 ? 0.55 : -0.55;
    }
    px = Math.max(5, px + delta);
    out.push({ high: px + wick, low: Math.max(1, px - wick), close: px });
  }
  return out;
}

/**
 * Deterministic multi-regime replay comparing legacy unfiltered 4-Agent
 * Analyst scoring against the upgraded regime/chop/counter-trend filter.
 */
export function runMultiRegimeReplayBenchmark(): {
  baselineChopTrades: number;
  filteredChopTrades: number;
  baselineChopPnl: number;
  filteredChopPnl: number;
  baselineTotalPnl: number;
  filteredTotalPnl: number;
  baselineMaxDd: number;
  filteredMaxDd: number;
  trendKept: boolean;
} {
  const feeRate = 0.0004;
  const minConf = 60;
  const replay = (
    bars: OhlcBarLike[],
    adx: number,
    signalFor: (i: number) => "buy" | "sell" | null,
    ratingFor: (i: number) => string,
    rsiFor: (i: number) => number,
    enableFilter: boolean,
  ): { trades: number; netPnl: number; maxDd: number } => {
    let trades = 0;
    let equity = 100_000;
    let peak = equity;
    let maxDd = 0;
    let pos: { side: "long" | "short"; entry: number; qty: number } | null = null;
    for (let i = 30; i < bars.length; i += 1) {
      const px = bars[i]!.close;
      if (pos) {
        const ret = pos.side === "long" ? (px - pos.entry) / pos.entry : (pos.entry - px) / pos.entry;
        if (ret >= 0.03 || ret <= -0.015 || i === bars.length - 1) {
          const pnl = ret * pos.entry * pos.qty - pos.entry * pos.qty * feeRate * 2;
          equity += pnl;
          peak = Math.max(peak, equity);
          maxDd = Math.max(maxDd, peak - equity);
          pos = null;
        }
        continue;
      }
      const sig = evaluateQuantRegimeSignal(
        {
          pineAction: signalFor(i),
          tvRating: ratingFor(i),
          tvRsi: rsiFor(i),
          tvAdx: adx,
          whaleMatchesSymbol: false,
          bullWhales: 0,
          bearWhales: 0,
          bars: bars.slice(0, i + 1),
        },
        enableFilter,
      );
      if (sig.bias !== "neutral" && sig.confidence >= minConf) {
        pos = { side: sig.bias, entry: px, qty: 10_000 / px };
        trades += 1;
      }
    }
    return { trades, netPnl: Number((equity - 100_000).toFixed(2)), maxDd: Number(maxDd.toFixed(2)) };
  };

  const bullBars = makeBars("trending", 120);
  const chopBars = makeBars("choppy_range", 120);
  const spikeBars = makeBars("volatility_spike", 120);

  const bullBase = replay(bullBars, 31, (i) => (i % 8 === 0 ? "buy" : null), () => "STRONG_BUY", () => 62, false);
  const bullFilt = replay(bullBars, 31, (i) => (i % 8 === 0 ? "buy" : null), () => "STRONG_BUY", () => 62, true);
  const chopBase = replay(chopBars, 13, (i) => (i % 2 === 0 ? "buy" : "sell"), () => "NEUTRAL", () => 50, false);
  const chopFilt = replay(chopBars, 13, (i) => (i % 2 === 0 ? "buy" : "sell"), () => "NEUTRAL", () => 50, true);
  const spikeBase = replay(spikeBars, 17, (i) => (i % 2 === 0 ? "buy" : "sell"), () => "SELL", () => 48, false);
  const spikeFilt = replay(spikeBars, 17, (i) => (i % 2 === 0 ? "buy" : "sell"), () => "SELL", () => 48, true);

  return {
    baselineChopTrades: chopBase.trades + spikeBase.trades,
    filteredChopTrades: chopFilt.trades + spikeFilt.trades,
    baselineChopPnl: Number((chopBase.netPnl + spikeBase.netPnl).toFixed(2)),
    filteredChopPnl: Number((chopFilt.netPnl + spikeFilt.netPnl).toFixed(2)),
    baselineTotalPnl: Number((bullBase.netPnl + chopBase.netPnl + spikeBase.netPnl).toFixed(2)),
    filteredTotalPnl: Number((bullFilt.netPnl + chopFilt.netPnl + spikeFilt.netPnl).toFixed(2)),
    baselineMaxDd: Number(Math.max(bullBase.maxDd, chopBase.maxDd, spikeBase.maxDd).toFixed(2)),
    filteredMaxDd: Number(Math.max(bullFilt.maxDd, chopFilt.maxDd, spikeFilt.maxDd).toFixed(2)),
    trendKept: bullFilt.trades > 0 && bullFilt.netPnl >= bullBase.netPnl - 1e-6,
  };
}

export interface WalkForwardFoldResult {
  fold: number;
  selectedConfidence: number;
  oosBaselineTrades: number;
  oosFilteredTrades: number;
  oosBaselinePnl: number;
  oosFilteredPnl: number;
  oosBaselineMaxDd: number;
  oosFilteredMaxDd: number;
  breakerTrips: number;
}

export interface WalkForwardValidationSummary {
  folds: WalkForwardFoldResult[];
  selectedThresholds: number[];
  thresholdSpread: number;
  oosBaselinePnl: number;
  oosFilteredPnl: number;
  oosBaselineMaxDd: number;
  oosFilteredMaxDd: number;
  totalBreakerTrips: number;
}

/**
 * Rolling 3-fold Walk-Forward Out-of-Sample validation across concatenated
 * trend -> chop -> reversal -> gap regimes (zero look-ahead to test windows).
 */
export function runWalkForwardValidation(): WalkForwardValidationSummary {
  const bars: OhlcBarLike[] = [];
  const meta: Array<{ adx: number; signal: "buy" | "sell" | null; rating: string; rsi: number; htf: "long" | "short" | "neutral" }> = [];
  let px = 100;
  const push = (delta: number, wick: number, adx: number, signal: "buy" | "sell" | null, rating: string, rsi: number, htf: "long" | "short" | "neutral") => {
    px = Math.max(15, px + delta);
    bars.push({ high: px + wick, low: Math.max(1, px - wick), close: px });
    meta.push({ adx, signal, rating, rsi, htf });
  };
  // 1) Uptrend (0..89)
  for (let i = 0; i < 90; i += 1) push(i % 6 === 0 ? -0.3 : 0.65, 0.35, 30, i % 5 === 0 ? "buy" : null, "STRONG_BUY", 62, "long");
  // 2) Choppy range (90..179)
  for (let i = 0; i < 90; i += 1) {
    const target = px - (px - 150) * 0.25 + Math.sin(i * 0.55) * 3.4 + Math.sin(i * 1.6) * 0.9;
    push(target - px, 0.9, 13, i % 2 === 0 ? "buy" : "sell", "NEUTRAL", 50, "neutral");
  }
  // 3) Reversal downtrend (180..269)
  for (let i = 0; i < 90; i += 1) push(i % 6 === 0 ? 0.35 : -0.7, 0.4, 29, i % 4 === 0 ? "buy" : "sell", i < 20 ? "BUY" : "STRONG_SELL", 38, "short");
  // 4) Gap shocks (270..359)
  for (let i = 0; i < 90; i += 1) {
    const gap = i % 10 === 0 ? (i % 20 === 0 ? -6.5 : 5.5) : (i % 2 === 0 ? 2.2 : -2.6);
    push(gap, 1.5, 16, i % 2 === 0 ? "buy" : "sell", "NEUTRAL", 49, "neutral");
  }

  const feeRate = 0.0004;
  const runSlice = (start: number, end: number, minConf: number, enableProtections: boolean) => {
    let equity = 100_000;
    let peak = equity;
    let maxDd = 0;
    let trades = 0;
    let breakerTrips = 0;
    const recentPnls: number[] = [];
    let lastLossBar = -999;
    let pos: { side: "long" | "short"; entry: number; qty: number; sl: number; tp: number } | null = null;
    for (let i = start; i < end; i += 1) {
      const cur = bars[i]!;
      const m = meta[i]!;
      const atr = i >= 14 ? Math.max(0.5, cur.close * 0.015) : 1.5;
      if (pos) {
        if (enableProtections) {
          pos.sl = computeDynamicStopUpdate({ side: pos.side, entryPrice: pos.entry, currentPrice: cur.close, currentStopLoss: pos.sl, atrValue: atr }).nextStopLoss ?? pos.sl;
        }
        const hitTp = pos.side === "long" ? cur.close >= pos.tp : cur.close <= pos.tp;
        const hitSl = pos.side === "long" ? cur.close <= pos.sl : cur.close >= pos.sl;
        if (hitTp || hitSl || i === end - 1) {
          const ret = pos.side === "long" ? (cur.close - pos.entry) / pos.entry : (pos.entry - cur.close) / pos.entry;
          const pnl = ret * pos.entry * pos.qty - pos.entry * pos.qty * feeRate * 2;
          equity += pnl;
          peak = Math.max(peak, equity);
          maxDd = Math.max(maxDd, peak - equity);
          recentPnls.unshift(pnl);
          if (pnl < -1e-9) lastLossBar = i;
          pos = null;
        }
        continue;
      }
      if (enableProtections) {
        const cb = evaluateCircuitBreaker({
          equity,
          dailyStartEquity: 100_000,
          dailyLossLimitUsd: 5_000,
          consecutiveLosses: countConsecutiveLosses(recentPnls),
          maxConsecutiveLosses: 3,
          lastLossAtMs: lastLossBar >= 0 ? lastLossBar * 900_000 : 0,
          nowMs: i * 900_000,
          cooldownMs: 3 * 900_000,
        });
        if (cb.blocked) {
          breakerTrips += 1;
          continue;
        }
      }
      const sig = evaluateQuantRegimeSignal(
        {
          pineAction: m.signal,
          tvRating: m.rating,
          tvRsi: m.rsi,
          tvAdx: m.adx,
          whaleMatchesSymbol: false,
          bullWhales: 0,
          bearWhales: 0,
          bars: bars.slice(Math.max(0, i - 35), i + 1),
          htfBias: enableProtections ? m.htf : null,
        },
        enableProtections,
      );
      if (sig.bias !== "neutral" && sig.confidence >= minConf) {
        const sl = sig.bias === "long" ? cur.close * 0.985 : cur.close * 1.015;
        const tp = sig.bias === "long" ? cur.close * 1.03 : cur.close * 0.97;
        pos = { side: sig.bias, entry: cur.close, qty: 10_000 / cur.close, sl, tp };
        trades += 1;
      }
    }
    return { trades, netPnl: Number((equity - 100_000).toFixed(2)), maxDd: Number(maxDd.toFixed(2)), breakerTrips };
  };

  const candidates = [55, 60, 65];
  const folds: WalkForwardFoldResult[] = [];
  for (let f = 0; f < 3; f += 1) {
    const trainStart = 35 + f * 60;
    const trainEnd = trainStart + 90;
    const testStart = trainEnd;
    const testEnd = Math.min(bars.length, testStart + 60);
    let bestThr = 60;
    let bestObj = -Infinity;
    for (const c of candidates) {
      const tr = runSlice(trainStart, trainEnd, c, true);
      const obj = tr.netPnl - 0.5 * tr.maxDd;
      if (obj > bestObj) {
        bestObj = obj;
        bestThr = c;
      }
    }
    const oosBase = runSlice(testStart, testEnd, bestThr, false);
    const oosFilt = runSlice(testStart, testEnd, bestThr, true);
    folds.push({
      fold: f + 1,
      selectedConfidence: bestThr,
      oosBaselineTrades: oosBase.trades,
      oosFilteredTrades: oosFilt.trades,
      oosBaselinePnl: oosBase.netPnl,
      oosFilteredPnl: oosFilt.netPnl,
      oosBaselineMaxDd: oosBase.maxDd,
      oosFilteredMaxDd: oosFilt.maxDd,
      breakerTrips: oosFilt.breakerTrips,
    });
  }

  const selectedThresholds = folds.map((x) => x.selectedConfidence);
  return {
    folds,
    selectedThresholds,
    thresholdSpread: Math.max(...selectedThresholds) - Math.min(...selectedThresholds),
    oosBaselinePnl: Number(folds.reduce((a, b) => a + b.oosBaselinePnl, 0).toFixed(2)),
    oosFilteredPnl: Number(folds.reduce((a, b) => a + b.oosFilteredPnl, 0).toFixed(2)),
    oosBaselineMaxDd: Number(Math.max(...folds.map((x) => x.oosBaselineMaxDd)).toFixed(2)),
    oosFilteredMaxDd: Number(Math.max(...folds.map((x) => x.oosFilteredMaxDd)).toFixed(2)),
    totalBreakerTrips: folds.reduce((a, b) => a + b.breakerTrips, 0),
  };
}
