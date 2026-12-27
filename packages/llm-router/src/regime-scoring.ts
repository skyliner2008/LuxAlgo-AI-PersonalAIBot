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

export interface CircuitBreakerResult {
  blocked: boolean;
  reason: "DAILY_LOSS_LIMIT" | "CONSECUTIVE_LOSS_COOLDOWN" | null;
  cooldownRemainingMs: number;
}

export const DEFAULT_MAX_GROSS_EXPOSURE_PCT = 100;
export const DEFAULT_MAX_CLUSTER_EXPOSURE_PCT = 35;
export const DEFAULT_MAX_SAME_SIDE_CLUSTER_POSITIONS = 1;

export interface PortfolioExposurePosition {
  symbol: string;
  side: "long" | "short";
  notionalUsd: number;
}

export type CorrelationGuardReason =
  | "PORTFOLIO_GROSS_EXPOSURE_CAP"
  | "CORRELATED_CLUSTER_CONFLICT"
  | "CORRELATED_EXPOSURE_CAP";

export type LiquidityAssetClass = "crypto" | "fx" | "metals" | "equity";

export const VOL_SCALE_TRIGGER_MULTIPLIER = 2.5;
export const VOL_SCALE_MIN_FACTOR = 0.25;

/**
 * Classifies symbols into liquidity/slippage profiles matching Mobile `QuantPaperEngine`
 * (`crypto 3bp`, `metals 2.5bp`, `fx 1bp`, `equity 2bp`).
 */
export function resolveLiquidityAssetClass(rawSymbol: string): LiquidityAssetClass {
  const cluster = resolveCorrelationCluster(rawSymbol);
  if (cluster === "CRYPTO_MAJOR") return "crypto";
  if (cluster === "METALS") return "metals";
  if (cluster === "FX_ANTI_USD" || cluster === "FX_LONG_USD") return "fx";
  return "equity";
}

export function resolveAssetSlippageBps(rawSymbol: string): number {
  switch (resolveLiquidityAssetClass(rawSymbol)) {
    case "crypto":
      return 3.0;
    case "metals":
      return 2.5;
    case "fx":
      return 1.0;
    case "equity":
      return 2.0;
  }
}

export function resolveBaselineAtrPct(rawSymbol: string): number {
  switch (resolveLiquidityAssetClass(rawSymbol)) {
    case "crypto":
      return 1.8;
    case "metals":
      return 0.9;
    case "fx":
      return 0.5;
    case "equity":
      return 1.2;
  }
}

export function applySlippageToFillPrice(
  price: number,
  side: "buy" | "sell" | "long" | "short",
  slippageBps: number,
): number {
  if (!Number.isFinite(price) || price <= 0 || !Number.isFinite(slippageBps) || slippageBps <= 0) {
    return price;
  }
  const rate = slippageBps / 10_000;
  const isBuy = side === "buy" || side === "long";
  return isBuy ? price * (1 + rate) : price * (1 - rate);
}

/**
 * Volatility-normalized sizing scalar:
 * - Normal volatility (`atrPct / baselineAtrPct <= triggerMultiplier`): `1.0`
 * - Elevated volatility (`> triggerMultiplier`): scales down inversely to ratio, floored at `minScale`.
 */
export function computeVolatilityScaleFactor(params: {
  atrPct: number;
  baselineAtrPct: number;
  triggerMultiplier?: number;
  minScale?: number;
}): number {
  const {
    atrPct,
    baselineAtrPct,
    triggerMultiplier = VOL_SCALE_TRIGGER_MULTIPLIER,
    minScale = VOL_SCALE_MIN_FACTOR,
  } = params;
  if (
    !Number.isFinite(atrPct) ||
    !Number.isFinite(baselineAtrPct) ||
    !Number.isFinite(triggerMultiplier) ||
    !Number.isFinite(minScale) ||
    atrPct <= 0 ||
    baselineAtrPct <= 0 ||
    triggerMultiplier <= 0
  ) {
    return 1.0;
  }
  const ratio = atrPct / baselineAtrPct;
  if (ratio <= triggerMultiplier) return 1.0;
  return Math.max(minScale, Math.min(1.0, triggerMultiplier / ratio));
}

export const MAX_SPREAD_BPS_CRYPTO = 25.0;
export const MAX_SPREAD_BPS_FX = 15.0;
export const MAX_SPREAD_BPS_METALS = 15.0;
export const MAX_SPREAD_BPS_EQUITY = 20.0;

export const MAX_OPEN_GAP_BPS_CRYPTO = 150.0;
export const MAX_OPEN_GAP_BPS_FX = 40.0;
export const MAX_OPEN_GAP_BPS_METALS = 80.0;
export const MAX_OPEN_GAP_BPS_EQUITY = 120.0;

export const DEFAULT_OPEN_GAP_WINDOW_MINUTES = 15.0;

export type SpreadGapGuardReason =
  | "INVALID_QUOTE_SPREAD"
  | "EXCESSIVE_SPREAD_CAP"
  | "MARKET_OPEN_GAP_WIDENING";

export interface SpreadAndGapGuardResult {
  allowed: boolean;
  reason: SpreadGapGuardReason | null;
  assetClass: LiquidityAssetClass;
  spreadBps: number | null;
  maxSpreadBps: number;
  openGapBps: number | null;
  maxOpenGapBps: number;
  inOpenGapWindow: boolean;
}

/**
 * Maximum acceptable bid/ask spread in basis points (exact parity with Mobile `QuantPaperEngine`).
 * Rejects illiquid quotes above `25bp` (crypto), `15bp` (FX & metals), and `20bp` (equities).
 */
export function resolveMaxSpreadBps(rawSymbol: string): number {
  switch (resolveLiquidityAssetClass(rawSymbol)) {
    case "crypto":
      return MAX_SPREAD_BPS_CRYPTO;
    case "fx":
      return MAX_SPREAD_BPS_FX;
    case "metals":
      return MAX_SPREAD_BPS_METALS;
    case "equity":
      return MAX_SPREAD_BPS_EQUITY;
  }
}

/**
 * Maximum acceptable session-open gap in basis points within the post-open cooldown window.
 */
export function resolveMaxOpenGapBps(rawSymbol: string): number {
  switch (resolveLiquidityAssetClass(rawSymbol)) {
    case "crypto":
      return MAX_OPEN_GAP_BPS_CRYPTO;
    case "fx":
      return MAX_OPEN_GAP_BPS_FX;
    case "metals":
      return MAX_OPEN_GAP_BPS_METALS;
    case "equity":
      return MAX_OPEN_GAP_BPS_EQUITY;
  }
}

/**
 * Mid-normalized bid/ask spread in basis points: `((ask - bid) / mid) * 10_000`.
 * Returns `null` when either side is non-positive, non-finite, or crossed (`bid > ask`).
 */
export function computeBidAskSpreadBps(
  bid: number | null | undefined,
  ask: number | null | undefined,
): number | null {
  if (
    typeof bid !== "number" ||
    typeof ask !== "number" ||
    !Number.isFinite(bid) ||
    !Number.isFinite(ask) ||
    bid <= 0 ||
    ask <= 0 ||
    bid > ask
  ) {
    return null;
  }
  const mid = (bid + ask) / 2;
  return ((ask - bid) / mid) * 10_000;
}

/**
 * Absolute session-open gap in basis points: `(|openPrice - prevClose| / prevClose) * 10_000`.
 */
export function computeOpenGapBps(
  prevClose: number | null | undefined,
  openPrice: number | null | undefined,
): number | null {
  if (
    typeof prevClose !== "number" ||
    typeof openPrice !== "number" ||
    !Number.isFinite(prevClose) ||
    !Number.isFinite(openPrice) ||
    prevClose <= 0 ||
    openPrice <= 0
  ) {
    return null;
  }
  return (Math.abs(openPrice - prevClose) / prevClose) * 10_000;
}

/**
 * Deterministic pre-trade liquidity spread-cap & post-open gap-widening guard
 * (exact `<= 1e-6` parity with Mobile `QuantPaperEngine.evaluateSpreadAndGapGuard`).
 */
export function evaluateSpreadAndGapGuard(params: {
  symbol: string;
  bid?: number | null;
  ask?: number | null;
  spreadBps?: number | null;
  prevClose?: number | null;
  openPrice?: number | null;
  minutesSinceOpen?: number | null;
  maxSpreadBpsOverride?: number | null;
  maxOpenGapBpsOverride?: number | null;
  openGapWindowMinutes?: number;
}): SpreadAndGapGuardResult {
  const assetClass = resolveLiquidityAssetClass(params.symbol);
  const maxSpreadBps =
    typeof params.maxSpreadBpsOverride === "number" &&
    Number.isFinite(params.maxSpreadBpsOverride) &&
    params.maxSpreadBpsOverride > 0
      ? params.maxSpreadBpsOverride
      : resolveMaxSpreadBps(params.symbol);
  const maxOpenGapBps =
    typeof params.maxOpenGapBpsOverride === "number" &&
    Number.isFinite(params.maxOpenGapBpsOverride) &&
    params.maxOpenGapBpsOverride > 0
      ? params.maxOpenGapBpsOverride
      : resolveMaxOpenGapBps(params.symbol);
  const windowMinutes =
    typeof params.openGapWindowMinutes === "number" &&
    Number.isFinite(params.openGapWindowMinutes) &&
    params.openGapWindowMinutes >= 0
      ? params.openGapWindowMinutes
      : DEFAULT_OPEN_GAP_WINDOW_MINUTES;

  const hasBidAsk = params.bid !== undefined && params.bid !== null && params.ask !== undefined && params.ask !== null;
  const bidAskSpread = hasBidAsk ? computeBidAskSpreadBps(params.bid, params.ask) : null;
  const explicitSpread =
    typeof params.spreadBps === "number" && Number.isFinite(params.spreadBps) && params.spreadBps >= 0
      ? params.spreadBps
      : null;
  const invalidBook = hasBidAsk && bidAskSpread === null;
  const invalidExplicitSpread =
    params.spreadBps !== undefined && params.spreadBps !== null && explicitSpread === null;
  const spreadBps = bidAskSpread ?? explicitSpread;

  const openGapBps = computeOpenGapBps(params.prevClose, params.openPrice);
  const hasMinutes = typeof params.minutesSinceOpen === "number" && Number.isFinite(params.minutesSinceOpen);
  const inOpenGapWindow =
    openGapBps !== null && (!hasMinutes || (params.minutesSinceOpen! >= 0 && params.minutesSinceOpen! <= windowMinutes));

  let reason: SpreadGapGuardReason | null = null;
  if (invalidBook || invalidExplicitSpread) {
    reason = "INVALID_QUOTE_SPREAD";
  } else if (spreadBps !== null && spreadBps > maxSpreadBps + 1e-9) {
    reason = "EXCESSIVE_SPREAD_CAP";
  } else if (inOpenGapWindow && openGapBps !== null && openGapBps > maxOpenGapBps + 1e-9) {
    reason = "MARKET_OPEN_GAP_WIDENING";
  }

  return {
    allowed: reason === null,
    reason,
    assetClass,
    spreadBps,
    maxSpreadBps,
    openGapBps,
    maxOpenGapBps,
    inOpenGapWindow,
  };
}

export const INTRADAY_THROTTLE_TRIGGER_RATIO = 0.5;
export const INTRADAY_THROTTLE_RISK_MULTIPLIER = 0.5;
export const MS_PER_UTC_DAY = 86_400_000;

export type IntradayThrottleMode = "normal" | "throttled" | "locked";

export interface IntradayHwmThrottleResult {
  sessionUtcDay: number;
  previousSessionUtcDay: number;
  sessionReset: boolean;
  effectiveIntradayHwm: number;
  intradayDrawdownUsd: number;
  dailyLimitUsd: number;
  throttleTriggerUsd: number;
  drawdownPctOfDailyLimit: number;
  riskMultiplier: number;
  effectiveRiskPerTradePct: number;
  mode: IntradayThrottleMode;
  throttled: boolean;
  locked: boolean;
}

/**
 * Deterministic UTC session day index (`floor(timestampMs / 86_400_000)`).
 */
export function resolveUtcSessionDay(timestampMs: number): number {
  if (!Number.isFinite(timestampMs)) return 0;
  return Math.floor(timestampMs / MS_PER_UTC_DAY);
}

/**
 * Intraday High-Water-Mark drawdown throttle & UTC session recovery guard
 * (exact `<= 1e-6` parity with Mobile `QuantPaperEngine.evaluateIntradayHwmThrottle`).
 * - Auto-halves `riskPerTradePct` (`0.5x`) once intraday drawdown from session HWM reaches `50%` of daily limit.
 * - Locks new risk (`0.0x`) once intraday drawdown reaches `100%` of daily limit.
 * - Resets HWM & restores `1.0x` risk cleanly when advancing into a new UTC session day.
 */
export function evaluateIntradayHwmThrottle(params: {
  equity: number;
  intradayHighWaterMark: number;
  dailyLossLimitUsd?: number;
  baseRiskPerTradePct: number;
  sessionStartMs: number;
  nowMs: number;
  triggerRatio?: number;
  throttleRiskMultiplier?: number;
}): IntradayHwmThrottleResult {
  const {
    equity,
    intradayHighWaterMark,
    dailyLossLimitUsd = 5_000,
    baseRiskPerTradePct,
    sessionStartMs,
    nowMs,
    triggerRatio = INTRADAY_THROTTLE_TRIGGER_RATIO,
    throttleRiskMultiplier = INTRADAY_THROTTLE_RISK_MULTIPLIER,
  } = params;

  const safeEquity = Number.isFinite(equity) ? Math.max(0, equity) : 0;
  const safePrevHwm = Number.isFinite(intradayHighWaterMark) ? Math.max(0, intradayHighWaterMark) : safeEquity;
  const safeDailyLimit = Number.isFinite(dailyLossLimitUsd) && dailyLossLimitUsd > 0 ? dailyLossLimitUsd : 0;
  const safeBaseRiskPct = Number.isFinite(baseRiskPerTradePct) && baseRiskPerTradePct > 0 ? baseRiskPerTradePct : 0;
  const safeTriggerRatio =
    Number.isFinite(triggerRatio) && triggerRatio > 0 && triggerRatio <= 1
      ? triggerRatio
      : INTRADAY_THROTTLE_TRIGGER_RATIO;
  const safeThrottleMult =
    Number.isFinite(throttleRiskMultiplier) && throttleRiskMultiplier >= 0 && throttleRiskMultiplier <= 1
      ? throttleRiskMultiplier
      : INTRADAY_THROTTLE_RISK_MULTIPLIER;

  const sessionUtcDay = resolveUtcSessionDay(nowMs);
  const previousSessionUtcDay = resolveUtcSessionDay(sessionStartMs);
  const sessionReset = sessionUtcDay > previousSessionUtcDay;
  const throttleTriggerUsd = safeDailyLimit * safeTriggerRatio;

  if (sessionReset) {
    return {
      sessionUtcDay,
      previousSessionUtcDay,
      sessionReset: true,
      effectiveIntradayHwm: safeEquity,
      intradayDrawdownUsd: 0,
      dailyLimitUsd: safeDailyLimit,
      throttleTriggerUsd,
      drawdownPctOfDailyLimit: 0,
      riskMultiplier: 1.0,
      effectiveRiskPerTradePct: safeBaseRiskPct,
      mode: "normal",
      throttled: false,
      locked: false,
    };
  }

  const effectiveIntradayHwm = Math.max(safeEquity, safePrevHwm);
  const intradayDrawdownUsd = Math.max(0, effectiveIntradayHwm - safeEquity);
  const drawdownPctOfDailyLimit = safeDailyLimit > 0 ? (intradayDrawdownUsd / safeDailyLimit) * 100 : 0;

  let mode: IntradayThrottleMode = "normal";
  let riskMultiplier = 1.0;
  if (safeDailyLimit > 0 && intradayDrawdownUsd >= safeDailyLimit - 1e-9) {
    mode = "locked";
    riskMultiplier = 0.0;
  } else if (safeDailyLimit > 0 && intradayDrawdownUsd >= throttleTriggerUsd - 1e-9) {
    mode = "throttled";
    riskMultiplier = safeThrottleMult;
  }

  return {
    sessionUtcDay,
    previousSessionUtcDay,
    sessionReset: false,
    effectiveIntradayHwm,
    intradayDrawdownUsd,
    dailyLimitUsd: safeDailyLimit,
    throttleTriggerUsd,
    drawdownPctOfDailyLimit,
    riskMultiplier,
    effectiveRiskPerTradePct: safeBaseRiskPct * riskMultiplier,
    mode,
    throttled: mode !== "normal",
    locked: mode === "locked",
  };
}

export const STALE_QUOTE_MAX_AGE_1M_MS = 90_000;
export const STALE_QUOTE_MAX_AGE_15M_MS = 300_000;
export const STALE_QUOTE_MAX_AGE_1H_MS = 900_000;
export const DEFAULT_MAX_FUTURE_QUOTE_SKEW_MS = 30_000;

export type QuoteFreshnessReason =
  | "MISSING_QUOTE_TIMESTAMP"
  | "FUTURE_QUOTE_CLOCK_SKEW"
  | "STALE_QUOTE_REJECTED";

export interface QuoteFreshnessGuardResult {
  allowed: boolean;
  reason: QuoteFreshnessReason | null;
  timeframe: string;
  ageMs: number | null;
  maxAgeMs: number;
}

/**
 * Resolves timeframe-scaled maximum quote freshness age in milliseconds
 * (exact parity with Mobile `QuantPaperEngine.resolveMaxQuoteAgeMs`):
 * `1m -> 90s`, `15m -> 5m`, `1h -> 15m`.
 */
export function resolveMaxQuoteAgeMs(timeframe: string): number {
  switch (timeframe.trim().toLowerCase()) {
    case "1m":
      return STALE_QUOTE_MAX_AGE_1M_MS;
    case "3m":
      return 180_000;
    case "5m":
      return 210_000;
    case "15m":
      return STALE_QUOTE_MAX_AGE_15M_MS;
    case "30m":
      return 600_000;
    case "1h":
    case "60m":
      return STALE_QUOTE_MAX_AGE_1H_MS;
    case "2h":
    case "120m":
      return 1_800_000;
    case "4h":
    case "240m":
      return 3_600_000;
    case "1d":
    case "d":
      return 14_400_000;
    case "1w":
    case "w":
      return 86_400_000;
    default:
      return STALE_QUOTE_MAX_AGE_15M_MS;
  }
}

/**
 * Deterministic stale-quote freshness reject guard before 4-Agent / Auto-Bot signal execution
 * (exact parity with Mobile `QuantPaperEngine.evaluateQuoteFreshnessGuard`).
 */
export function evaluateQuoteFreshnessGuard(params: {
  timeframe: string;
  quoteTimestampMs: number | null | undefined;
  nowMs: number;
  maxFutureSkewMs?: number;
  maxAgeMsOverride?: number | null;
}): QuoteFreshnessGuardResult {
  const timeframe = params.timeframe.trim().toLowerCase();
  const maxAgeMs =
    typeof params.maxAgeMsOverride === "number" &&
    Number.isFinite(params.maxAgeMsOverride) &&
    params.maxAgeMsOverride > 0
      ? params.maxAgeMsOverride
      : resolveMaxQuoteAgeMs(timeframe);
  const skewCap =
    typeof params.maxFutureSkewMs === "number" &&
    Number.isFinite(params.maxFutureSkewMs) &&
    params.maxFutureSkewMs >= 0
      ? params.maxFutureSkewMs
      : DEFAULT_MAX_FUTURE_QUOTE_SKEW_MS;

  const qTs = params.quoteTimestampMs;
  if (
    typeof qTs !== "number" ||
    !Number.isFinite(qTs) ||
    qTs <= 0 ||
    !Number.isFinite(params.nowMs) ||
    params.nowMs <= 0
  ) {
    return { allowed: false, reason: "MISSING_QUOTE_TIMESTAMP", timeframe, ageMs: null, maxAgeMs };
  }

  const ageMs = params.nowMs - qTs;
  if (ageMs < -skewCap) {
    return { allowed: false, reason: "FUTURE_QUOTE_CLOCK_SKEW", timeframe, ageMs, maxAgeMs };
  }
  if (ageMs > maxAgeMs) {
    return { allowed: false, reason: "STALE_QUOTE_REJECTED", timeframe, ageMs, maxAgeMs };
  }
  return { allowed: true, reason: null, timeframe, ageMs, maxAgeMs };
}

export const DEFAULT_MAX_HOLD_1M_MS = 1_800_000;
export const DEFAULT_MAX_HOLD_15M_MS = 14_400_000;
export const DEFAULT_MAX_HOLD_1H_MS = 86_400_000;
export const DEFAULT_MAX_HOLD_4H_MS = 345_600_000;
export const DEFAULT_MAX_HOLD_1D_MS = 1_209_600_000;

export type TimeStopExitReason = "TIME_STOP_EXPIRED";

export interface TimeStopExitResult {
  shouldExit: boolean;
  reason: TimeStopExitReason | null;
  heldMs: number | null;
  maxHoldMs: number | null;
  remainingMs: number | null;
  progressExempt: boolean;
}

/**
 * Resolves default timeframe-scaled max hold window in milliseconds
 * (exact parity with Mobile `QuantPaperEngine.resolveDefaultMaxHoldMs`):
 * `1m->30m`, `15m->4h`, `1h->24h`, `4h->96h`, `1d->14d`.
 */
export function resolveDefaultMaxHoldMs(timeframe: string): number {
  switch (timeframe.trim().toLowerCase()) {
    case "1m":
      return DEFAULT_MAX_HOLD_1M_MS;
    case "3m":
      return 3_600_000;
    case "5m":
      return 5_400_000;
    case "15m":
      return DEFAULT_MAX_HOLD_15M_MS;
    case "30m":
      return 28_800_000;
    case "1h":
    case "60m":
      return DEFAULT_MAX_HOLD_1H_MS;
    case "2h":
    case "120m":
      return 172_800_000;
    case "4h":
    case "240m":
      return DEFAULT_MAX_HOLD_4H_MS;
    case "1d":
    case "d":
      return DEFAULT_MAX_HOLD_1D_MS;
    case "1w":
    case "w":
      return 5_184_000_000;
    default:
      return DEFAULT_MAX_HOLD_15M_MS;
  }
}

/**
 * Opt-in deterministic max-hold-time / time-stop exit rule so stagnant capital
 * exits cleanly without waiting indefinitely for SL/TP
 * (exact parity with Mobile `QuantPaperEngine.evaluateTimeStopExit`).
 */
export function evaluateTimeStopExit(params: {
  openedAtMs: number | null | undefined;
  nowMs: number;
  maxHoldMs: number | null | undefined;
  unrealizedR?: number | null;
  minProgressR?: number | null;
}): TimeStopExitResult {
  const maxHold = params.maxHoldMs;
  if (typeof maxHold !== "number" || !Number.isFinite(maxHold) || maxHold <= 0) {
    return {
      shouldExit: false,
      reason: null,
      heldMs: null,
      maxHoldMs: null,
      remainingMs: null,
      progressExempt: false,
    };
  }
  const opened = params.openedAtMs;
  if (
    typeof opened !== "number" ||
    !Number.isFinite(opened) ||
    opened <= 0 ||
    !Number.isFinite(params.nowMs) ||
    params.nowMs <= 0
  ) {
    return {
      shouldExit: false,
      reason: null,
      heldMs: null,
      maxHoldMs: maxHold,
      remainingMs: null,
      progressExempt: false,
    };
  }
  const heldMs = Math.max(0, params.nowMs - opened);
  const remainingMs = Math.max(0, maxHold - heldMs);
  if (heldMs < maxHold) {
    return {
      shouldExit: false,
      reason: null,
      heldMs,
      maxHoldMs: maxHold,
      remainingMs,
      progressExempt: false,
    };
  }
  const minR = params.minProgressR;
  const curR = params.unrealizedR;
  if (
    typeof minR === "number" &&
    Number.isFinite(minR) &&
    typeof curR === "number" &&
    Number.isFinite(curR) &&
    curR >= minR - 1e-9
  ) {
    return {
      shouldExit: false,
      reason: null,
      heldMs,
      maxHoldMs: maxHold,
      remainingMs: 0,
      progressExempt: true,
    };
  }
  return {
    shouldExit: true,
    reason: "TIME_STOP_EXPIRED",
    heldMs,
    maxHoldMs: maxHold,
    remainingMs: 0,
    progressExempt: false,
  };
}

export interface PortfolioCorrelationGuardResult {
  allowed: boolean;
  reason: CorrelationGuardReason | null;
  targetCluster: string;
  currentGrossExposureUsd: number;
  projectedGrossExposureUsd: number;
  maxGrossExposureUsd: number;
  currentClusterExposureUsd: number;
  projectedClusterExposureUsd: number;
  maxClusterExposureUsd: number;
  sameSideClusterPositions: number;
}

const CLUSTER_FX_ANTI_USD = new Set(["EURUSD", "GBPUSD", "AUDUSD", "NZDUSD", "EURUSDT", "GBPUSDT"]);
const CLUSTER_FX_LONG_USD = new Set(["USDJPY", "USDCHF", "USDCAD", "USDTHB", "USDSGD", "USDCNH"]);
const CLUSTER_CRYPTO_MAJOR = new Set([
  "BTC", "ETH", "SOL", "BNB", "AVAX", "ADA", "XRP", "DOGE", "MATIC", "POL",
  "DOT", "LINK", "LTC", "BCH", "SUI", "TON", "ARB", "OP", "NEAR", "TRX",
]);
const CLUSTER_METALS = new Set([
  "XAU", "XAG", "GOLD", "SILVER", "XPT", "XPD", "GLD", "SLV", "GC", "GC1", "SI", "SI1",
]);
const CLUSTER_US_TECH_MEGA = new Set([
  "NVDA", "AMD", "AVGO", "TSM", "SMCI", "INTC", "MU", "QCOM", "ARM",
  "AAPL", "MSFT", "GOOG", "GOOGL", "META", "AMZN", "TSLA", "NFLX",
  "QQQ", "TQQQ", "SOXL", "XLK", "SMH",
]);
const CLUSTER_US_INDEX = new Set([
  "SPY", "SPX", "SP500", "ES", "ES1", "IVV", "VOO", "DIA", "DJI", "IWM", "RUT", "NQ", "NQ1", "VTI",
]);
const CLUSTER_ENERGY = new Set([
  "WTI", "USO", "CL", "CL1", "USOIL", "UKOIL", "BRENT", "XOM", "CVX", "XLE", "NG", "UNG",
]);
const CLUSTER_THAI_SET = new Set([
  "PTT", "PTTEP", "PTTGC", "AOT", "DELTA", "ADVANC", "KBANK", "SCB", "BBL",
  "CPALL", "GULF", "BDMS", "SCC", "SET", "SET50", "TDEX",
]);
const QUOTE_SUFFIXES = ["USDT", "USDC", "BUSD", "PERP", "USD"] as const;

/**
 * Maps exchange-prefixed / quoted symbols to canonical correlation clusters
 * (exact parity with Mobile `QuantPaperEngine.resolveCorrelationCluster`).
 */
export function resolveCorrelationCluster(rawSymbol: string): string {
  const trimmed = rawSymbol.trim().toUpperCase();
  if (!trimmed) return "";
  const isThaiSet = trimmed.startsWith("SET:") || trimmed.endsWith(".BK") || trimmed.endsWith(".BKK");
  const colonIdx = trimmed.lastIndexOf(":");
  const afterColon = colonIdx >= 0 ? trimmed.slice(colonIdx + 1) : trimmed;
  const noBk = afterColon.replace(/\.(BK|BKK)$/, "");
  const compact = noBk.replace(/[/\-_!\s]/g, "");

  if (CLUSTER_FX_ANTI_USD.has(compact)) return "FX_ANTI_USD";
  if (CLUSTER_FX_LONG_USD.has(compact)) return "FX_LONG_USD";
  if (isThaiSet) return "THAI_SET";

  let base = compact;
  for (const suffix of QUOTE_SUFFIXES) {
    if (base.endsWith(suffix) && base.length - suffix.length >= 2) {
      base = base.slice(0, base.length - suffix.length);
      break;
    }
  }
  if (CLUSTER_CRYPTO_MAJOR.has(base)) return "CRYPTO_MAJOR";
  if (CLUSTER_METALS.has(base)) return "METALS";
  if (CLUSTER_US_TECH_MEGA.has(base)) return "US_TECH_MEGA";
  if (CLUSTER_US_INDEX.has(base)) return "US_INDEX";
  if (CLUSTER_ENERGY.has(base)) return "ENERGY";
  if (CLUSTER_THAI_SET.has(base)) return "THAI_SET";
  return base;
}

/**
 * Prevents stacking correlated same-direction exposure across symbols
 * (e.g., BTCUSDT LONG + ETHUSDT LONG, or XAUUSD LONG + XAGUSD LONG) and
 * enforces a configurable portfolio gross-exposure cap (exact parity with Mobile).
 */
export function evaluatePortfolioCorrelationGuard(params: {
  equity: number;
  symbol: string;
  side: "long" | "short";
  proposedNotionalUsd: number;
  positions: readonly PortfolioExposurePosition[];
  maxGrossExposurePct?: number;
  maxClusterExposurePct?: number;
  maxSameSideClusterPositions?: number;
}): PortfolioCorrelationGuardResult {
  const {
    equity,
    symbol,
    side,
    proposedNotionalUsd,
    positions,
    maxGrossExposurePct = DEFAULT_MAX_GROSS_EXPOSURE_PCT,
    maxClusterExposurePct = DEFAULT_MAX_CLUSTER_EXPOSURE_PCT,
    maxSameSideClusterPositions = DEFAULT_MAX_SAME_SIDE_CLUSTER_POSITIONS,
  } = params;
  const safeEquity = Number.isFinite(equity) && equity > 0 ? equity : 0;
  const cleanProposed = Number.isFinite(proposedNotionalUsd) && proposedNotionalUsd > 0 ? proposedNotionalUsd : 0;
  const targetCluster = resolveCorrelationCluster(symbol);
  const maxGrossExposureUsd =
    Number.isFinite(maxGrossExposurePct) && maxGrossExposurePct > 0
      ? safeEquity * (maxGrossExposurePct / 100)
      : Infinity;
  const maxClusterExposureUsd =
    Number.isFinite(maxClusterExposurePct) && maxClusterExposurePct > 0
      ? safeEquity * (maxClusterExposurePct / 100)
      : Infinity;

  let currentGrossExposureUsd = 0;
  let currentClusterExposureUsd = 0;
  let sameSideClusterPositions = 0;
  for (const pos of positions) {
    if (!Number.isFinite(pos.notionalUsd) || Math.abs(pos.notionalUsd) <= 1e-6) continue;
    const absNotional = Math.abs(pos.notionalUsd);
    currentGrossExposureUsd += absNotional;
    if (targetCluster && resolveCorrelationCluster(pos.symbol) === targetCluster && pos.side === side) {
      sameSideClusterPositions += 1;
      currentClusterExposureUsd += absNotional;
    }
  }

  const projectedGrossExposureUsd = currentGrossExposureUsd + cleanProposed;
  const projectedClusterExposureUsd = currentClusterExposureUsd + cleanProposed;

  let reason: CorrelationGuardReason | null = null;
  if (cleanProposed > 0) {
    if (Number.isFinite(maxGrossExposureUsd) && projectedGrossExposureUsd > maxGrossExposureUsd + 1e-6) {
      reason = "PORTFOLIO_GROSS_EXPOSURE_CAP";
    } else if (Number.isFinite(maxClusterExposureUsd) && projectedClusterExposureUsd > maxClusterExposureUsd + 1e-6) {
      reason = "CORRELATED_EXPOSURE_CAP";
    } else if (maxSameSideClusterPositions > 0 && sameSideClusterPositions >= maxSameSideClusterPositions) {
      reason = "CORRELATED_CLUSTER_CONFLICT";
    }
  }

  return {
    allowed: reason === null,
    reason,
    targetCluster,
    currentGrossExposureUsd,
    projectedGrossExposureUsd,
    maxGrossExposureUsd,
    currentClusterExposureUsd,
    projectedClusterExposureUsd,
    maxClusterExposureUsd,
    sameSideClusterPositions,
  };
}

/**
 * Counts leading consecutive losing round-trip trades (exact `1e-9` breakeven parity with Mobile).
 * Input must be ordered newest-first; stops on the first win (`> 1e-9`) or breakeven.
 */
export function countConsecutiveLosses(recentNetPnlsNewestFirst: readonly number[]): number {
  let streak = 0;
  for (const pnl of recentNetPnlsNewestFirst) {
    if (!Number.isFinite(pnl)) continue;
    if (pnl < -1e-9) streak += 1;
    else break;
  }
  return streak;
}

/**
 * Synchronized Daily-Loss + Consecutive-Loss Cooldown circuit breaker
 * (exact parity with Mobile `QuantPaperEngine.evaluateCircuitBreaker`).
 */
export function evaluateCircuitBreaker(params: {
  equity: number;
  dailyStartEquity: number;
  dailyLossLimitUsd?: number;
  consecutiveLosses: number;
  maxConsecutiveLosses?: number;
  lastLossAtMs?: number;
  nowMs?: number;
  cooldownMs?: number;
}): CircuitBreakerResult {
  const {
    equity,
    dailyStartEquity,
    dailyLossLimitUsd = 5_000,
    consecutiveLosses,
    maxConsecutiveLosses = 3,
    lastLossAtMs = 0,
    nowMs = 0,
    cooldownMs = 30 * 60_000,
  } = params;
  const dailyLoss = Math.max(0, dailyStartEquity - equity);
  if (Number.isFinite(dailyLossLimitUsd) && dailyLossLimitUsd > 0 && dailyLoss >= dailyLossLimitUsd) {
    return { blocked: true, reason: "DAILY_LOSS_LIMIT", cooldownRemainingMs: 0 };
  }
  if (maxConsecutiveLosses > 0 && consecutiveLosses >= maxConsecutiveLosses) {
    if (lastLossAtMs > 0 && cooldownMs > 0) {
      const elapsed = Math.max(0, nowMs - lastLossAtMs);
      if (elapsed < cooldownMs) {
        return {
          blocked: true,
          reason: "CONSECUTIVE_LOSS_COOLDOWN",
          cooldownRemainingMs: cooldownMs - elapsed,
        };
      }
      return { blocked: false, reason: null, cooldownRemainingMs: 0 };
    }
    return {
      blocked: true,
      reason: "CONSECUTIVE_LOSS_COOLDOWN",
      cooldownRemainingMs: Math.max(0, cooldownMs),
    };
  }
  return { blocked: false, reason: null, cooldownRemainingMs: 0 };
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
