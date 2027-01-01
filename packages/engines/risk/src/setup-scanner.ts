/**
 * Setup Scanner, Confirmed-Close Entry Timer & Market Regime Filter.
 * Combines ideas from:
 *  - Jakeschincariol/day-trader-skill (`trader-scanner` + `trader-entry`)
 *  - heysanjeevv/market-lab (`lab/regime.py` — Kaufman Efficiency Ratio + EMA trend + range)
 */
import type { TimeMachineBar } from "./time-machine.js";

export type MarketRegimeId = "TRENDING_UP" | "TRENDING_DOWN" | "RANGE_CHOP" | "HIGH_VOL_BREAKOUT";

export interface MarketRegimeSnapshot {
  regime: MarketRegimeId;
  efficiencyRatio10: number;
  range5Pct: number;
  atrPct: number;
  ema20: number;
  ema50: number;
  trendBias: "BULL" | "BEAR" | "NEUTRAL";
  recommendedFamily: "TREND_BREAKOUT" | "MEAN_REVERSION" | "CAUTION_VOLATILITY";
}

export type SetupPatternId =
  | "ORB_15M_BREAKOUT"
  | "BREAKOUT_20_HIGH"
  | "BREAKDOWN_20_LOW"
  | "BULL_FLAG"
  | "EMA20_RECLAIM"
  | "RSI_OVERSOLD_BOUNCE"
  | "BB_SQUEEZE_EXPANSION";

export type EntryTimerStatus = "TRIGGERED" | "WAITING" | "EXPIRED";

export interface DetectedSetup {
  symbol: string;
  timeframe: string;
  pattern: SetupPatternId;
  side: "LONG" | "SHORT";
  entryStatus: EntryTimerStatus;
  triggerLevel: number;
  lastClose: number;
  distancePct: number;
  suggestedEntry: number;
  suggestedStopLoss: number;
  suggestedTakeProfit: number;
  rewardRisk: number;
  confidence: number;
  volumeRatio: number;
  rationale: string;
  regime: MarketRegimeSnapshot;
}

function round2(n: number): number {
  return Number.isFinite(n) ? Math.round(n * 100) / 100 : 0;
}

function round4(n: number): number {
  return Number.isFinite(n) ? Math.round(n * 10_000) / 10_000 : 0;
}

function computeEma(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const k = 2 / (period + 1);
  const out = new Array<number>(values.length);
  out[0] = values[0]!;
  for (let i = 1; i < values.length; i++) {
    out[i] = values[i]! * k + out[i - 1]! * (1 - k);
  }
  return out;
}

function computeAtr14(bars: TimeMachineBar[]): number {
  if (bars.length < 2) return 0;
  const start = Math.max(1, bars.length - 14);
  let sum = 0;
  let cnt = 0;
  for (let i = start; i < bars.length; i++) {
    const cur = bars[i]!;
    const prev = bars[i - 1]!;
    const tr = Math.max(cur.high - cur.low, Math.abs(cur.high - prev.close), Math.abs(cur.low - prev.close));
    if (Number.isFinite(tr) && tr >= 0) {
      sum += tr;
      cnt++;
    }
  }
  return cnt > 0 ? sum / cnt : 0;
}

function computeRsi14(closes: number[]): number {
  if (closes.length < 15) return 50;
  let gain = 0;
  let loss = 0;
  for (let i = closes.length - 14; i < closes.length; i++) {
    const diff = closes[i]! - closes[i - 1]!;
    if (diff > 0) gain += diff;
    else loss += -diff;
  }
  if (loss <= 1e-12) return gain > 0 ? 100 : 50;
  const rs = gain / loss;
  return 100 - 100 / (1 + rs);
}

export function computeMarketRegime(bars: TimeMachineBar[]): MarketRegimeSnapshot {
  const clean = bars.filter((b) => Number.isFinite(b.close) && b.close > 0 && Number.isFinite(b.high) && Number.isFinite(b.low));
  if (clean.length < 12) {
    const c = clean[clean.length - 1]?.close ?? 0;
    return {
      regime: "RANGE_CHOP",
      efficiencyRatio10: 0,
      range5Pct: 0,
      atrPct: 0,
      ema20: round4(c),
      ema50: round4(c),
      trendBias: "NEUTRAL",
      recommendedFamily: "MEAN_REVERSION",
    };
  }
  const closes = clean.map((b) => b.close);
  const ema20Arr = computeEma(closes, 20);
  const ema50Arr = computeEma(closes, 50);
  const last = clean[clean.length - 1]!;
  const ema20 = ema20Arr[ema20Arr.length - 1]!;
  const ema50 = ema50Arr[ema50Arr.length - 1]!;

  // Kaufman Efficiency Ratio (10 bars): |close[n] - close[n-10]| / sum(|delta|)
  const netMove = Math.abs(closes[closes.length - 1]! - closes[closes.length - 11]!);
  let pathMove = 0;
  for (let i = closes.length - 10; i < closes.length; i++) {
    pathMove += Math.abs(closes[i]! - closes[i - 1]!);
  }
  const er10 = pathMove > 1e-12 ? netMove / pathMove : 0;

  // 5-bar average candle range %
  const recent5 = clean.slice(-5);
  const range5Pct =
    recent5.reduce((acc, b) => acc + ((b.high - b.low) / Math.max(b.close, 1e-9)) * 100, 0) / recent5.length;
  const atr = computeAtr14(clean);
  const atrPct = last.close > 0 ? (atr / last.close) * 100 : 0;

  const trendBias: "BULL" | "BEAR" | "NEUTRAL" =
    last.close > ema20 && ema20 > ema50 ? "BULL" : last.close < ema20 && ema20 < ema50 ? "BEAR" : "NEUTRAL";

  let regime: MarketRegimeId;
  let recommendedFamily: MarketRegimeSnapshot["recommendedFamily"];
  if (atrPct >= 2.2 && er10 >= 0.45) {
    regime = "HIGH_VOL_BREAKOUT";
    recommendedFamily = "CAUTION_VOLATILITY";
  } else if (er10 >= 0.36 && trendBias === "BULL") {
    regime = "TRENDING_UP";
    recommendedFamily = "TREND_BREAKOUT";
  } else if (er10 >= 0.36 && trendBias === "BEAR") {
    regime = "TRENDING_DOWN";
    recommendedFamily = "TREND_BREAKOUT";
  } else {
    regime = "RANGE_CHOP";
    recommendedFamily = "MEAN_REVERSION";
  }

  return {
    regime,
    efficiencyRatio10: round2(er10),
    range5Pct: round2(range5Pct),
    atrPct: round2(atrPct),
    ema20: round4(ema20),
    ema50: round4(ema50),
    trendBias,
    recommendedFamily,
  };
}

export function scanBarsForSetups(symbol: string, timeframe: string, rawBars: TimeMachineBar[]): DetectedSetup[] {
  const bars = rawBars.filter(
    (b) => Number.isFinite(b.open) && Number.isFinite(b.high) && Number.isFinite(b.low) && Number.isFinite(b.close) && b.close > 0,
  );
  if (bars.length < 25) return [];

  const regime = computeMarketRegime(bars);
  const closes = bars.map((b) => b.close);
  const ema20Arr = computeEma(closes, 20);
  const last = bars[bars.length - 1]!;
  const prev = bars[bars.length - 2]!;
  const atr = Math.max(computeAtr14(bars), last.close * 0.002);
  const rsi14 = computeRsi14(closes);

  const vols = bars.slice(-21, -1).map((b) => (Number.isFinite(b.volume) ? Math.max(0, b.volume!) : 0));
  const avgVol = vols.reduce((a, b) => a + b, 0) / Math.max(1, vols.length);
  const lastVol = Number.isFinite(last.volume) ? Math.max(0, last.volume!) : 0;
  const volumeRatio = avgVol > 0 ? lastVol / avgVol : 1;

  const setups: DetectedSetup[] = [];

  const pushSetup = (
    pattern: SetupPatternId,
    side: "LONG" | "SHORT",
    triggerLevel: number,
    triggered: boolean,
    stopLoss: number,
    rrTarget: number,
    baseConfidence: number,
    rationale: string,
  ) => {
    const risk = Math.max(Math.abs(last.close - stopLoss), atr * 0.5);
    const sl = side === "LONG" ? last.close - risk : last.close + risk;
    const tp = side === "LONG" ? last.close + risk * rrTarget : last.close - risk * rrTarget;
    const distPct = ((last.close - triggerLevel) / Math.max(triggerLevel, 1e-9)) * 100;
    const volBoost = volumeRatio >= 1.3 ? 6 : volumeRatio < 0.7 ? -5 : 0;
    const regimeBoost =
      (side === "LONG" && regime.trendBias === "BULL") || (side === "SHORT" && regime.trendBias === "BEAR") ? 7 : 0;
    setups.push({
      symbol: symbol.toUpperCase(),
      timeframe,
      pattern,
      side,
      entryStatus: triggered ? "TRIGGERED" : "WAITING",
      triggerLevel: round4(triggerLevel),
      lastClose: round4(last.close),
      distancePct: round2(distPct),
      suggestedEntry: round4(last.close),
      suggestedStopLoss: round4(sl),
      suggestedTakeProfit: round4(tp),
      rewardRisk: round2(rrTarget),
      confidence: Math.max(35, Math.min(92, Math.round(baseConfidence + volBoost + regimeBoost))),
      volumeRatio: round2(volumeRatio),
      rationale,
      regime,
    });
  };

  // 1. Opening-Range Breakout (first 3 bars of latest 16-bar session window — strict close confirmation)
  const orbSlice = bars.slice(-16, -13);
  if (orbSlice.length === 3) {
    const orbHigh = Math.max(...orbSlice.map((b) => b.high));
    const orbLow = Math.min(...orbSlice.map((b) => b.low));
    const orbMid = (orbHigh + orbLow) / 2;
    if (last.close > orbHigh && prev.close <= orbHigh * 1.003) {
      pushSetup("ORB_15M_BREAKOUT", "LONG", orbHigh, true, orbMid, 1.8, 72, `Confirmed candle close above ORB high (${round4(orbHigh)})`);
    } else if (last.close >= orbHigh * 0.996 && last.close <= orbHigh) {
      pushSetup("ORB_15M_BREAKOUT", "LONG", orbHigh, false, orbMid, 1.8, 60, `Approaching ORB high (${round4(orbHigh)}) — waiting for close`);
    }
  }

  // 2. 20-Bar High Breakout / Low Breakdown (confirmed close)
  const lookback20 = bars.slice(-21, -1);
  const high20 = Math.max(...lookback20.map((b) => b.high));
  const low20 = Math.min(...lookback20.map((b) => b.low));
  if (last.close > high20) {
    pushSetup("BREAKOUT_20_HIGH", "LONG", high20, true, last.close - atr * 1.4, 2.0, 74, `Closed above 20-bar high (${round4(high20)})`);
  } else if (last.close >= high20 * 0.995) {
    pushSetup("BREAKOUT_20_HIGH", "LONG", high20, false, last.close - atr * 1.4, 2.0, 62, `Within 0.5% of 20-bar high (${round4(high20)}) — waiting for close`);
  }
  if (last.close < low20) {
    pushSetup("BREAKDOWN_20_LOW", "SHORT", low20, true, last.close + atr * 1.4, 2.0, 72, `Closed below 20-bar low (${round4(low20)})`);
  }

  // 3. EMA20 Reclaim
  const ema20Now = ema20Arr[ema20Arr.length - 1]!;
  const ema20Prev = ema20Arr[ema20Arr.length - 2]!;
  if (prev.close < ema20Prev && last.close > ema20Now) {
    pushSetup("EMA20_RECLAIM", "LONG", ema20Now, true, Math.min(last.low, prev.low) - atr * 0.3, 1.7, 66, `Confirmed close reclaiming EMA20 (${round4(ema20Now)})`);
  }

  // 4. RSI Oversold Bounce
  if (rsi14 <= 34 && last.close > last.open) {
    pushSetup("RSI_OVERSOLD_BOUNCE", "LONG", prev.high, last.close > prev.high, last.low - atr * 0.6, 1.8, 65, `Oversold RSI(${round2(rsi14)}) bullish reversal candle`);
  }

  // 5. Bull Flag (prior impulse + tight 4-bar pullback)
  const impulseStart = bars[bars.length - 11]!.close;
  const impulsePeak = Math.max(...bars.slice(-10, -4).map((b) => b.high));
  const flagHigh = Math.max(...bars.slice(-5, -1).map((b) => b.high));
  const flagLow = Math.min(...bars.slice(-5, -1).map((b) => b.low));
  const impulseGainPct = ((impulsePeak - impulseStart) / Math.max(impulseStart, 1e-9)) * 100;
  const flagRangePct = ((flagHigh - flagLow) / Math.max(flagHigh, 1e-9)) * 100;
  if (impulseGainPct >= 1.5 && flagRangePct <= impulseGainPct * 0.55 && last.close >= flagHigh * 0.996) {
    pushSetup("BULL_FLAG", "LONG", flagHigh, last.close > flagHigh, flagLow - atr * 0.3, 2.1, 71, `Tight flag (${round2(flagRangePct)}%) after +${round2(impulseGainPct)}% impulse`);
  }

  // 6. Bollinger Squeeze Expansion
  const slice20 = closes.slice(-20);
  const mean20 = slice20.reduce((a, b) => a + b, 0) / 20;
  const std20 = Math.sqrt(slice20.reduce((a, c) => a + (c - mean20) ** 2, 0) / 20);
  const bbWidthPct = mean20 > 0 ? ((4 * std20) / mean20) * 100 : 0;
  if (bbWidthPct > 0 && bbWidthPct < 1.8 && Math.abs(last.close - mean20) > std20 * 1.1) {
    const side: "LONG" | "SHORT" = last.close > mean20 ? "LONG" : "SHORT";
    const trig = side === "LONG" ? mean20 + std20 * 1.5 : mean20 - std20 * 1.5;
    pushSetup(
      "BB_SQUEEZE_EXPANSION",
      side,
      trig,
      side === "LONG" ? last.close > trig : last.close < trig,
      side === "LONG" ? mean20 - atr * 0.8 : mean20 + atr * 0.8,
      2.0,
      68,
      `Volatility squeeze (${round2(bbWidthPct)}% BBW) expanding ${side}`,
    );
  }

  return setups.sort((a, b) => b.confidence - a.confidence);
}
