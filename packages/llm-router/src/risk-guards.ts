/** Pure pre-trade risk guards extracted from regime-scoring.ts (Cycle 330). */
export * from "./session-guards.js";
export * from "./stop-rr-guard.js";
export * from "./order-admission.js";
export * from "./recovery-guard.js";
export * from "./volatility-liquidity-guard.js";
export * from "./margin-rate-guards.js";
export * from "./exposure-guard.js";
export * from "./trailing-dd-guard.js";
export * from "./walkforward-guard.js";
export * from "./confidence-calibration.js";
export * from "./calibrated-risk.js";
export * from "./carry-guard.js";
export * from "./event-blackout-guard.js";
export * from "./depth-impact-guard.js";
export * from "./rollover-guard.js";
export * from "./spread-velocity-guard.js";
export * from "./regime-flip-guard.js";
export * from "./vol-target-scaler.js";
export * from "./session-drawdown-guards.js";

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

