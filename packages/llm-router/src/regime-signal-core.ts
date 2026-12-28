export * from "./risk-guards.js";
export * from "./margin-guard.js";

export type QuantMarketRegime = "trending" | "choppy_range" | "volatility_spike" | "transition";

export interface OhlcBarLike {
  high: number;
  low: number;
  close: number;
}

export interface QuantRegimeSignalInput {
  pineAction: "buy" | "sell" | null;
  tvRating?: string | null;
  tvRsi?: number | null;
  tvAdx?: number | null;
  orbRate?: number | null;
  orbN?: number | null;
  whaleMatchesSymbol: boolean;
  bullWhales: number;
  bearWhales: number;
  bars?: OhlcBarLike[];
  /** Optional higher-timeframe trend direction ("long" | "short" | "neutral"). */
  htfBias?: "long" | "short" | "neutral" | null;
}

export type DynamicStopMode = "unchanged" | "breakeven" | "trailing";

export interface DynamicStopUpdate {
  nextStopLoss: number | null;
  mode: DynamicStopMode;
}

export interface QuantRegimeSignalResult {
  bias: "long" | "short" | "neutral";
  confidence: number;
  regime: QuantMarketRegime;
  efficiencyRatio: number | null;
  atrPct: number | null;
  adx: number | null;
  htfAlignment: "aligned" | "opposed" | "neutral";
  chopDampened: boolean;
  reasons: string[];
}

/**
 * Kaufman Efficiency Ratio ER(period) = |close[t] - close[t-period]| / sum(|close[i] - close[i-1]|).
 * Returns null if fewer than `period + 1` valid bars are provided.
 */
export function computeEfficiencyRatio(closes: readonly number[], period = 20): number | null {
  if (closes.length < period + 1 || period < 1) return null;
  const start = closes.length - 1 - period;
  const end = closes.length - 1;
  const netMove = Math.abs(closes[end]! - closes[start]!);
  let path = 0;
  for (let i = start + 1; i <= end; i += 1) {
    path += Math.abs(closes[i]! - closes[i - 1]!);
  }
  if (!Number.isFinite(path) || path <= 1e-12) return 0;
  return Math.max(0, Math.min(1, netMove / path));
}

function computeSimpleAtrPct(bars: readonly OhlcBarLike[], period = 14): number | null {
  if (bars.length < period + 1) return null;
  const lastClose = bars[bars.length - 1]!.close;
  if (!Number.isFinite(lastClose) || lastClose <= 0) return null;
  let sum = 0;
  for (let i = bars.length - period; i < bars.length; i += 1) {
    const cur = bars[i]!;
    const prev = bars[i - 1]!.close;
    sum += Math.max(cur.high - cur.low, Math.abs(cur.high - prev), Math.abs(cur.low - prev));
  }
  return (sum / period / lastClose) * 100;
}

export function computeHtfBiasFromEmas(
  price: number | null | undefined,
  emaFast: number | null | undefined,
  emaSlow: number | null | undefined,
): "long" | "short" | "neutral" | null {
  if (
    typeof price !== "number" ||
    typeof emaFast !== "number" ||
    typeof emaSlow !== "number" ||
    !Number.isFinite(price) ||
    !Number.isFinite(emaFast) ||
    !Number.isFinite(emaSlow) ||
    price <= 0 ||
    emaFast <= 0 ||
    emaSlow <= 0
  ) {
    return null;
  }
  if (price > emaFast && emaFast > emaSlow) return "long";
  if (price < emaFast && emaFast < emaSlow) return "short";
  return "neutral";
}

/**
 * Dynamic ATR-based breakeven & trailing-stop ratchet (exact parity with Mobile `QuantPaperEngine`).
 * - Once favorable excursion reaches `breakevenTriggerAtr * ATR`, locks fee-covered breakeven (`feeBufferPct`).
 * - Once favorable excursion reaches `trailTriggerAtr * ATR`, trails `trailDistanceAtr * ATR` behind `currentPrice`.
 * - Strictly monotonic: stops NEVER loosen or cross `currentPrice`.
 */
export function computeDynamicStopUpdate(params: {
  side: "long" | "short";
  entryPrice: number;
  currentPrice: number;
  currentStopLoss: number | null;
  atrValue: number;
  feeBufferPct?: number;
  breakevenTriggerAtr?: number;
  trailTriggerAtr?: number;
  trailDistanceAtr?: number;
}): DynamicStopUpdate {
  const {
    side,
    entryPrice,
    currentPrice,
    currentStopLoss,
    atrValue,
    feeBufferPct = 0.0008,
    breakevenTriggerAtr = 1.0,
    trailTriggerAtr = 1.5,
    trailDistanceAtr = 1.2,
  } = params;
  if (
    currentStopLoss === null ||
    !Number.isFinite(currentStopLoss) ||
    !Number.isFinite(entryPrice) ||
    !Number.isFinite(currentPrice) ||
    !Number.isFinite(atrValue) ||
    entryPrice <= 0 ||
    currentPrice <= 0 ||
    atrValue <= 0
  ) {
    return { nextStopLoss: currentStopLoss, mode: "unchanged" };
  }
  const isLong = side === "long";
  const move = isLong ? currentPrice - entryPrice : entryPrice - currentPrice;
  const beStop = isLong ? entryPrice * (1 + feeBufferPct) : entryPrice * (1 - feeBufferPct);

  let candidate: number;
  let mode: DynamicStopMode;
  if (move >= trailTriggerAtr * atrValue) {
    const trailCandidate = isLong
      ? currentPrice - trailDistanceAtr * atrValue
      : currentPrice + trailDistanceAtr * atrValue;
    candidate = isLong ? Math.max(beStop, trailCandidate) : Math.min(beStop, trailCandidate);
    mode = "trailing";
  } else if (move >= breakevenTriggerAtr * atrValue) {
    candidate = beStop;
    mode = "breakeven";
  } else {
    return { nextStopLoss: currentStopLoss, mode: "unchanged" };
  }

  if (isLong) {
    if (candidate > currentStopLoss + 1e-12 && candidate < currentPrice - 1e-12) {
      return { nextStopLoss: candidate, mode };
    }
  } else {
    if (candidate < currentStopLoss - 1e-12 && candidate > currentPrice + 1e-12) {
      return { nextStopLoss: candidate, mode };
    }
  }
  return { nextStopLoss: currentStopLoss, mode: "unchanged" };
}

export function classifyQuantRegime(params: {
  adx: number | null;
  efficiencyRatio: number | null;
  atrPct: number | null;
}): QuantMarketRegime {
  const { adx, efficiencyRatio, atrPct } = params;
  if (atrPct !== null && atrPct >= 2.8 && efficiencyRatio !== null && efficiencyRatio < 0.28) {
    return "volatility_spike";
  }
  if (
    (adx !== null && adx < 18 && (efficiencyRatio === null || efficiencyRatio < 0.25)) ||
    (efficiencyRatio !== null && efficiencyRatio < 0.18)
  ) {
    return "choppy_range";
  }
  if (adx !== null && adx >= 22) return "trending";
  if (efficiencyRatio !== null && efficiencyRatio >= 0.35) return "trending";
  return "transition";
}

export const DEFAULT_REGIME_CONFIRM_BARS = 2;

export interface RegimeHysteresisStepResult {
  confirmedRegime: QuantMarketRegime;
  candidateRegime: QuantMarketRegime;
  candidateStreak: number;
  transitioned: boolean;
  whipsawSuppressed: boolean;
}

export interface RegimeHysteresisSequenceResult {
  regimes: QuantMarketRegime[];
  transitionsCount: number;
  whipsawSuppressedCount: number;
  finalRegime: QuantMarketRegime | null;
}

/**
 * Deterministic 2-bar regime-transition hysteresis so borderline ADX/ER readings
 * never whipsaw Auto-Bot decisions (exact parity with Mobile `QuantPaperEngine.stepRegimeHysteresis`).
 * Emergency `volatility_spike` enters immediately (1 bar); exiting requires `confirmBars` calm bars.
 */
export function stepRegimeHysteresis(params: {
  confirmedRegime: QuantMarketRegime;
  candidateRegime: QuantMarketRegime;
  candidateStreak: number;
  observedRegime: QuantMarketRegime;
  confirmBars?: number;
}): RegimeHysteresisStepResult {
  const requiredBars = Math.max(
    1,
    typeof params.confirmBars === "number" && Number.isFinite(params.confirmBars)
      ? Math.floor(params.confirmBars)
      : DEFAULT_REGIME_CONFIRM_BARS,
  );
  const { confirmedRegime, observedRegime } = params;

  if (observedRegime === confirmedRegime) {
    return {
      confirmedRegime,
      candidateRegime: observedRegime,
      candidateStreak: 0,
      transitioned: false,
      whipsawSuppressed: false,
    };
  }
  if (observedRegime === "volatility_spike") {
    return {
      confirmedRegime: "volatility_spike",
      candidateRegime: "volatility_spike",
      candidateStreak: 0,
      transitioned: true,
      whipsawSuppressed: false,
    };
  }
  const prevStreak = Number.isFinite(params.candidateStreak) ? Math.max(0, Math.floor(params.candidateStreak)) : 0;
  const nextStreak = observedRegime === params.candidateRegime ? prevStreak + 1 : 1;
  if (nextStreak >= requiredBars) {
    return {
      confirmedRegime: observedRegime,
      candidateRegime: observedRegime,
      candidateStreak: 0,
      transitioned: true,
      whipsawSuppressed: false,
    };
  }
  return {
    confirmedRegime,
    candidateRegime: observedRegime,
    candidateStreak: nextStreak,
    transitioned: false,
    whipsawSuppressed: true,
  };
}

/** Applies `stepRegimeHysteresis` across an ordered bar sequence of raw regimes. */
export function resolveRegimeSequenceWithHysteresis(
  observedRegimes: readonly QuantMarketRegime[],
  confirmBars = DEFAULT_REGIME_CONFIRM_BARS,
): RegimeHysteresisSequenceResult {
  if (observedRegimes.length === 0) {
    return { regimes: [], transitionsCount: 0, whipsawSuppressedCount: 0, finalRegime: null };
  }
  let confirmed = observedRegimes[0]!;
  let candidate = confirmed;
  let streak = 0;
  let transitionsCount = 0;
  let whipsawSuppressedCount = 0;
  const regimes: QuantMarketRegime[] = [confirmed];

  for (let i = 1; i < observedRegimes.length; i++) {
    const step = stepRegimeHysteresis({
      confirmedRegime: confirmed,
      candidateRegime: candidate,
      candidateStreak: streak,
      observedRegime: observedRegimes[i]!,
      confirmBars,
    });
    confirmed = step.confirmedRegime;
    candidate = step.candidateRegime;
    streak = step.candidateStreak;
    if (step.transitioned) transitionsCount += 1;
    if (step.whipsawSuppressed) whipsawSuppressedCount += 1;
    regimes.push(confirmed);
  }
  return { regimes, transitionsCount, whipsawSuppressedCount, finalRegime: confirmed };
}

/**
 * Deterministic 4-Agent Analyst confluence & regime/chop filter shared in spirit
 * with Mobile `QuantPaperEngine.computeConfluence`.
 */
export function evaluateQuantRegimeSignal(
  input: QuantRegimeSignalInput,
  enableRegimeFilter = true,
): QuantRegimeSignalResult {
  const bias: "long" | "short" | "neutral" =
    input.pineAction === "buy" ? "long" : input.pineAction === "sell" ? "short" : "neutral";
  let confidence = bias === "neutral" ? 42 : 66;
  const reasons: string[] = [];

  if (input.orbRate !== null && input.orbRate !== undefined && (input.orbN ?? 0) >= 20) {
    if (bias === "long" && input.orbRate >= 0.52) confidence += 8;
    if (bias === "short" && input.orbRate <= 0.48) confidence += 8;
  }
  if (input.whaleMatchesSymbol) {
    if (bias === "long" && input.bullWhales > input.bearWhales) confidence += 6;
    if (bias === "short" && input.bearWhales > input.bullWhales) confidence += 6;
    if (enableRegimeFilter && bias === "long" && input.bearWhales > input.bullWhales) {
      confidence -= 6;
      reasons.push("whale-opposed");
    }
    if (enableRegimeFilter && bias === "short" && input.bullWhales > input.bearWhales) {
      confidence -= 6;
      reasons.push("whale-opposed");
    }
  }

  const rating = (input.tvRating ?? "").toUpperCase();
  if (bias === "long" && (rating === "STRONG_BUY" || rating === "BUY")) confidence += 5;
  if (bias === "short" && (rating === "STRONG_SELL" || rating === "SELL")) confidence += 5;

  const closes = input.bars ? input.bars.map((b) => b.close) : null;
  const er20 = closes ? computeEfficiencyRatio(closes, 20) : null;
  const er28 = closes ? computeEfficiencyRatio(closes, 28) : null;
  const er = er20 !== null && er28 !== null ? Math.min(er20, er28) : er20;
  const atrPct = input.bars ? computeSimpleAtrPct(input.bars, 14) : null;
  const adx = typeof input.tvAdx === "number" && Number.isFinite(input.tvAdx) ? input.tvAdx : null;
  const regime = classifyQuantRegime({ adx, efficiencyRatio: er, atrPct });
  let chopDampened = false;
  let htfAlignment: "aligned" | "opposed" | "neutral" = "neutral";

  if (enableRegimeFilter && bias !== "neutral") {
    // Multi-timeframe HTF trend alignment weighting: opposed penalty ALWAYS applies;
    // lagging HTF bonus must NEVER override choppy_range or volatility_spike dampening.
    if (input.htfBias === "long" || input.htfBias === "short") {
      if (input.htfBias === bias) {
        htfAlignment = "aligned";
        if (regime !== "choppy_range" && regime !== "volatility_spike") {
          confidence += 8;
          reasons.push("htf-aligned");
        }
      } else {
        confidence -= 18;
        htfAlignment = "opposed";
        reasons.push("htf-opposed");
      }
    }

    // Counter-trend TradingView TA penalty
    if (bias === "long" && rating === "STRONG_SELL") {
      confidence -= 20;
      reasons.push("ta-strong-opposed");
    } else if (bias === "long" && rating === "SELL") {
      confidence -= 12;
      reasons.push("ta-opposed");
    } else if (bias === "short" && rating === "STRONG_BUY") {
      confidence -= 20;
      reasons.push("ta-strong-opposed");
    } else if (bias === "short" && rating === "BUY") {
      confidence -= 12;
      reasons.push("ta-opposed");
    }

    // Extreme RSI exhaustion guard
    if (typeof input.tvRsi === "number" && Number.isFinite(input.tvRsi)) {
      if (bias === "long" && input.tvRsi >= 78) {
        confidence -= 10;
        reasons.push("rsi-overbought");
      } else if (bias === "short" && input.tvRsi <= 22) {
        confidence -= 10;
        reasons.push("rsi-oversold");
      }
    }

    // Choppy range & blow-off volatility spike filter
    if (regime === "choppy_range" && rating !== "STRONG_BUY" && rating !== "STRONG_SELL") {
      confidence -= 16;
      chopDampened = true;
      reasons.push("chop-dampened");
    } else if (regime === "volatility_spike") {
      confidence -= 14;
      chopDampened = true;
      reasons.push("vol-spike-dampened");
    }
  }

  return {
    bias,
    confidence: Math.min(95, Math.max(15, confidence)),
    regime,
    efficiencyRatio: er,
    atrPct,
    adx,
    htfAlignment,
    chopDampened,
    reasons,
  };
}
