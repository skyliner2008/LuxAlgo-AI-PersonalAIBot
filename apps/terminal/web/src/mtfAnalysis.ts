import type { MarketBar, Timeframe } from "@luxalgo-ai/shared";

export type MtfTrendDirection = "bull" | "bear" | "neutral";

export interface MtfTrendState {
  timeframe: Timeframe;
  direction: MtfTrendDirection;
  emaSpreadPct: number;
  lastClose: number | null;
  barsCount: number;
}

export interface AtrOrderPreview {
  atr14: number;
  atrPct: number;
  slPct: number;
  tpPct: number;
  riskUsd: number;
  notionalUsd: number;
  quantity: number;
  riskReward: number;
  longSl: number;
  longTp: number;
  shortSl: number;
  shortTp: number;
  priceDecimals: number;
  cappedByLimit: boolean;
}

export const HTF_TIMEFRAMES: readonly Timeframe[] = ["15m", "1h", "4h", "1d"];
export const ATR_RISK_PRESETS: readonly number[] = [0.5, 0.75, 1.0];

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

export function pricePrecision(price: number): number {
  return Math.abs(price) < 10 ? 5 : 2;
}

export function formatMtfPrice(price: number): string {
  if (!Number.isFinite(price)) return "0.00";
  return price.toFixed(pricePrecision(price));
}

export function computeEma(values: readonly number[], period: number): Array<number | null> {
  const n = values.length;
  if (n === 0 || period <= 0) return [];
  const out: Array<number | null> = new Array(n).fill(null);
  if (n < period) return out;

  let seedSum = 0;
  for (let i = 0; i < period; i++) {
    const v = values[i];
    if (typeof v !== "number" || !Number.isFinite(v)) return out;
    seedSum += v;
  }
  let prev = seedSum / period;
  out[period - 1] = prev;
  const k = 2 / (period + 1);
  for (let i = period; i < n; i++) {
    const v = values[i];
    if (typeof v !== "number" || !Number.isFinite(v)) {
      out[i] = prev;
      continue;
    }
    prev = v * k + prev * (1 - k);
    out[i] = prev;
  }
  return out;
}

export function computeWilderAtr(bars: readonly MarketBar[], period = 14): number | null {
  const valid = bars.filter(
    (b) =>
      Number.isFinite(b.high) &&
      Number.isFinite(b.low) &&
      Number.isFinite(b.close) &&
      b.high > 0 &&
      b.low > 0 &&
      b.close > 0,
  );
  if (valid.length < 2) return null;

  const trs: number[] = [Math.max(0, valid[0]!.high - valid[0]!.low)];
  for (let i = 1; i < valid.length; i++) {
    const cur = valid[i]!;
    const prevClose = valid[i - 1]!.close;
    trs.push(Math.max(cur.high - cur.low, Math.abs(cur.high - prevClose), Math.abs(cur.low - prevClose)));
  }

  if (trs.length < period) {
    const slice = trs.slice(-period);
    const avg = slice.reduce((a, b) => a + b, 0) / slice.length;
    return Number.isFinite(avg) && avg > 0 ? avg : null;
  }

  let atr = trs.slice(0, period).reduce((a, b) => a + b, 0) / period;
  for (let i = period; i < trs.length; i++) {
    atr = (trs[i]! + (period - 1) * atr) / period;
  }
  return Number.isFinite(atr) && atr > 0 ? atr : null;
}

export function classifyMtfTrend(timeframe: Timeframe, bars: readonly MarketBar[]): MtfTrendState {
  const closes = bars.map((b) => b.close).filter((c) => Number.isFinite(c) && c > 0);
  if (closes.length < 20) {
    return {
      timeframe,
      direction: "neutral",
      emaSpreadPct: 0,
      lastClose: closes.length > 0 ? closes[closes.length - 1]! : null,
      barsCount: closes.length,
    };
  }
  const lastClose = closes[closes.length - 1]!;
  const ema20Arr = computeEma(closes, 20);
  const ema20 = ema20Arr[ema20Arr.length - 1];
  if (ema20 === null || ema20 === undefined || !Number.isFinite(ema20) || ema20 <= 0) {
    return { timeframe, direction: "neutral", emaSpreadPct: 0, lastClose, barsCount: closes.length };
  }
  const ema50Val =
    closes.length >= 50 ? computeEma(closes, 50)[closes.length - 1] : ema20;
  const ema50 =
    ema50Val !== null && ema50Val !== undefined && Number.isFinite(ema50Val) && ema50Val > 0
      ? ema50Val
      : ema20;

  const spreadPct = ema50 > 0 ? ((ema20 - ema50) / ema50) * 100 : 0;
  let direction: MtfTrendDirection = "neutral";
  if (lastClose > ema20 && ema20 > ema50) {
    direction = "bull";
  } else if (lastClose < ema20 && ema20 < ema50) {
    direction = "bear";
  } else if (closes.length < 50 && lastClose > ema20 * 1.001) {
    direction = "bull";
  } else if (closes.length < 50 && lastClose < ema20 * 0.999) {
    direction = "bear";
  }
  return {
    timeframe,
    direction,
    emaSpreadPct: Number.isFinite(spreadPct) ? spreadPct : 0,
    lastClose,
    barsCount: closes.length,
  };
}

export function summarizeMtfConfluence(trends: readonly MtfTrendState[]): MtfTrendDirection {
  const bull = trends.filter((t) => t.direction === "bull").length;
  const bear = trends.filter((t) => t.direction === "bear").length;
  if (bull >= 3 && bear === 0) return "bull";
  if (bear >= 3 && bull === 0) return "bear";
  return "neutral";
}

export function computeAtrOrderPreview(
  bars: readonly MarketBar[],
  activePrice: number,
  equity: number,
  riskPct = 0.75,
  guardrailNotionalCap?: number,
): AtrOrderPreview {
  const price = Number.isFinite(activePrice) && activePrice > 0 ? activePrice : 1;
  const wilderAtr = computeWilderAtr(bars, 14);
  const atr14 = wilderAtr !== null && wilderAtr > 0 ? wilderAtr : price * 0.01;

  const atrPct = clamp((atr14 / price) * 100, 0.25, 4.0);
  const slPct = clamp(atrPct * 1.5, 0.5, 2.8);
  const tpPct = clamp(slPct * 2.0, 1.0, 5.6);

  const safeEquity = Number.isFinite(equity) && equity > 0 ? Math.max(1_000, equity) : 100_000;
  const safeRiskPct = clamp(Number.isFinite(riskPct) ? riskPct : 0.75, 0.1, 2.5);
  const riskBudget = safeEquity * (safeRiskPct / 100);
  const rawNotional = riskBudget / (slPct / 100);

  const baseCap = Math.min(safeEquity * 0.25, 20_000);
  const effectiveCap =
    typeof guardrailNotionalCap === "number" &&
    Number.isFinite(guardrailNotionalCap) &&
    guardrailNotionalCap > 0
      ? Math.min(baseCap, guardrailNotionalCap)
      : baseCap;
  const maxCap = Math.max(500, effectiveCap);
  const cappedByLimit = rawNotional > maxCap;

  const clampedNotional = clamp(rawNotional, 500, maxCap);
  const notionalUsd = Math.max(500, Math.floor(clampedNotional / 50) * 50);
  const actualRiskUsd = notionalUsd * (slPct / 100);
  const priceDecimals = pricePrecision(price);

  const roundLevel = (val: number) => Number(val.toFixed(priceDecimals));
  const quantity = Number((notionalUsd / price).toFixed(priceDecimals === 5 ? 0 : 4));

  return {
    atr14,
    atrPct,
    slPct,
    tpPct,
    riskUsd: actualRiskUsd,
    notionalUsd,
    quantity: Number.isFinite(quantity) && quantity > 0 ? quantity : 0,
    riskReward: tpPct / slPct,
    longSl: roundLevel(price * (1 - slPct / 100)),
    longTp: roundLevel(price * (1 + tpPct / 100)),
    shortSl: roundLevel(price * (1 + slPct / 100)),
    shortTp: roundLevel(price * (1 - tpPct / 100)),
    priceDecimals,
    cappedByLimit,
  };
}
