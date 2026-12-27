/** Pure pre-trade risk guards extracted from regime-scoring.ts (Cycle 330). */
export * from "./session-guards.js";
export * from "./stop-rr-guard.js";
export * from "./order-admission.js";
export * from "./recovery-guard.js";
export * from "./volatility-liquidity-guard.js";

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

export const DEFAULT_ORDER_RATE_LIMIT_MAX = 3;
export const DEFAULT_ORDER_RATE_WINDOW_MS = 60_000;
export const DEFAULT_DUPLICATE_INTENT_WINDOW_MS = 15_000;
export const DEFAULT_DUPLICATE_PRICE_TOLERANCE_BPS = 0.5;

export interface OrderIntentRecord {
  symbol: string;
  side: string;
  price: number;
  timestampMs: number;
  clientIntentId?: string | null;
}

export type OrderRateLimitRejectReason =
  | "DUPLICATE_CLIENT_INTENT_ID"
  | "DUPLICATE_ORDER_INTENT"
  | "ORDER_RATE_LIMIT_EXCEEDED";

export interface OrderRateLimitResult {
  allowed: boolean;
  reason: OrderRateLimitRejectReason | null;
  normalizedSymbol: string;
  symbolOrdersInWindow: number;
  retryAfterMs: number;
}

function normalizeIntentSymbol(raw: string): string {
  const trimmed = raw.trim().toUpperCase();
  const colonIdx = trimmed.lastIndexOf(":");
  const bare = colonIdx >= 0 ? trimmed.slice(colonIdx + 1) : trimmed;
  return bare.replace(/[/\-_\s]/g, "");
}

function normalizeIntentSide(raw: string): string {
  const s = raw.trim().toLowerCase();
  if (s === "buy" || s === "long") return "buy";
  if (s === "sell" || s === "short") return "sell";
  return s;
}

/**
 * Per-symbol order burst throttle (`max 3 / 60s`) and client-intent deduplication (`15s` same symbol/side/price).
 * Strips exchange prefixes (`BINANCE:BTCUSDT == BTCUSDT`) to block prefix-bypass bursts.
 * Exact parity with Mobile `QuantRiskGuards.evaluateOrderRateLimitAndIdempotency`.
 */
export function evaluateOrderRateLimitAndIdempotency(params: {
  symbol: string;
  side: string;
  price: number;
  nowMs: number;
  recentIntents: readonly OrderIntentRecord[];
  clientIntentId?: string | null;
  maxOrdersPerWindow?: number;
  rateWindowMs?: number;
  dedupeWindowMs?: number;
  priceToleranceBps?: number;
}): OrderRateLimitResult {
  const normSym = normalizeIntentSymbol(params.symbol);
  const normSide = normalizeIntentSide(params.side);
  const safeNow = Number.isFinite(params.nowMs) ? params.nowMs : 0;
  const safeMax =
    typeof params.maxOrdersPerWindow === "number" && Number.isFinite(params.maxOrdersPerWindow) && params.maxOrdersPerWindow > 0
      ? Math.floor(params.maxOrdersPerWindow)
      : DEFAULT_ORDER_RATE_LIMIT_MAX;
  const safeRateWin =
    typeof params.rateWindowMs === "number" && Number.isFinite(params.rateWindowMs) && params.rateWindowMs > 0
      ? params.rateWindowMs
      : DEFAULT_ORDER_RATE_WINDOW_MS;
  const safeDedupeWin =
    typeof params.dedupeWindowMs === "number" && Number.isFinite(params.dedupeWindowMs) && params.dedupeWindowMs > 0
      ? params.dedupeWindowMs
      : DEFAULT_DUPLICATE_INTENT_WINDOW_MS;
  const safeTolRatio =
    typeof params.priceToleranceBps === "number" && Number.isFinite(params.priceToleranceBps) && params.priceToleranceBps >= 0
      ? params.priceToleranceBps / 10_000
      : DEFAULT_DUPLICATE_PRICE_TOLERANCE_BPS / 10_000;
  const cleanIntentId = params.clientIntentId?.trim() || "";

  let symbolOrdersInWindow = 0;
  let oldestSymTs = Number.POSITIVE_INFINITY;

  for (const rec of params.recentIntents) {
    if (!Number.isFinite(rec.timestampMs) || rec.timestampMs > safeNow) continue;
    const elapsed = safeNow - rec.timestampMs;
    const recId = rec.clientIntentId?.trim() || "";
    if (cleanIntentId && recId && cleanIntentId === recId && elapsed < safeDedupeWin) {
      return {
        allowed: false,
        reason: "DUPLICATE_CLIENT_INTENT_ID",
        normalizedSymbol: normSym,
        symbolOrdersInWindow,
        retryAfterMs: Math.max(0, safeDedupeWin - elapsed),
      };
    }
    const recSym = normalizeIntentSymbol(rec.symbol);
    if (recSym !== normSym) continue;
    if (elapsed < safeDedupeWin && normalizeIntentSide(rec.side) === normSide && Number.isFinite(rec.price) && Number.isFinite(params.price) && params.price > 0) {
      const relDiff = Math.abs(rec.price - params.price) / Math.max(1e-9, Math.abs(params.price));
      if (relDiff <= safeTolRatio + 1e-12) {
        return {
          allowed: false,
          reason: "DUPLICATE_ORDER_INTENT",
          normalizedSymbol: normSym,
          symbolOrdersInWindow,
          retryAfterMs: Math.max(0, safeDedupeWin - elapsed),
        };
      }
    }
    if (elapsed < safeRateWin) {
      symbolOrdersInWindow += 1;
      if (rec.timestampMs < oldestSymTs) oldestSymTs = rec.timestampMs;
    }
  }

  if (symbolOrdersInWindow >= safeMax) {
    const retryAfterMs = Number.isFinite(oldestSymTs) ? Math.max(0, oldestSymTs + safeRateWin - safeNow) : safeRateWin;
    return {
      allowed: false,
      reason: "ORDER_RATE_LIMIT_EXCEEDED",
      normalizedSymbol: normSym,
      symbolOrdersInWindow,
      retryAfterMs,
    };
  }
  return {
    allowed: true,
    reason: null,
    normalizedSymbol: normSym,
    symbolOrdersInWindow,
    retryAfterMs: 0,
  };
}

