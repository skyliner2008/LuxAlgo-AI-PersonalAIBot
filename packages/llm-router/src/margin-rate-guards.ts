/**
 * Order burst rate-limit, client-intent idempotency, and daily/consecutive-loss
 * circuit-breaker guards extracted from `risk-guards.ts` (Cycle 364).
 * Exact parity with Mobile `QuantRiskGuards.kt` & `MarginLiquidationGuard.kt`.
 */

import { DEFAULT_MAINTENANCE_MARGIN_RATIO, resolveMaxLeverage } from "./margin-guard.js";

export interface CircuitBreakerResult {
  blocked: boolean;
  reason: "DAILY_LOSS_LIMIT" | "CONSECUTIVE_LOSS_COOLDOWN" | null;
  cooldownRemainingMs: number;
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

export type DeleverageStatus =
  | "HEALTHY"
  | "MARGIN_CALL_WARNING"
  | "DELEVERAGE_REQUIRED"
  | "FULL_LIQUIDATION";

export interface DeleveragePositionInput {
  id: string;
  symbol: string;
  side: "long" | "short" | "buy" | "sell";
  notionalUsd: number;
  unrealizedPnlUsd: number;
}

export interface DeleverageAction {
  positionId: string;
  symbol: string;
  side: string;
  notionalUsd: number;
  unrealizedPnlUsd: number;
  initialMarginUsd: number;
  maintenanceMarginUsd: number;
  reason: "LARGEST_UNREALIZED_LOSS" | "HIGHEST_MARGIN_RELEASE";
}

export interface DeleverageWaterfallResult {
  status: DeleverageStatus;
  equity: number;
  usedInitialMarginUsd: number;
  maintenanceMarginUsd: number;
  marginRatioPct: number | null;
  maintenanceThresholdPct: number;
  warningThresholdPct: number;
  actions: DeleverageAction[];
  remainingPositionsCount: number;
  postDeleverageInitialMarginUsd: number;
  postDeleverageMaintenanceMarginUsd: number;
  postDeleverageMarginRatioPct: number | null;
  releasedInitialMarginUsd: number;
}

/**
 * Deterministic margin-maintenance auto-deleverage & forced-liquidation waterfall:
 * - Monitors equity vs maintenance threshold (`50%` of initial margin) & warning (`65%`).
 * - When breached, orders forced closes by largest unrealized loss first, then highest initial margin
 *   release, then lexicographic `positionId`, stopping as soon as equity clears remaining maintenance.
 * Exact `<= 1e-6` parity with Mobile `MarginLiquidationGuard.kt`.
 */
export function evaluateForcedDeleverageWaterfall(params: {
  equity: number;
  positions: readonly DeleveragePositionInput[];
  maintenanceMarginRatio?: number;
  warningMarginRatio?: number;
}): DeleverageWaterfallResult {
  const safeEquity = Number.isFinite(params.equity) && params.equity > 0 ? params.equity : 0;
  const safeMaintRatio =
    typeof params.maintenanceMarginRatio === "number" &&
    Number.isFinite(params.maintenanceMarginRatio) &&
    params.maintenanceMarginRatio > 0 &&
    params.maintenanceMarginRatio <= 1
      ? params.maintenanceMarginRatio
      : DEFAULT_MAINTENANCE_MARGIN_RATIO;
  const safeWarnRatio =
    typeof params.warningMarginRatio === "number" &&
    Number.isFinite(params.warningMarginRatio) &&
    params.warningMarginRatio >= safeMaintRatio
      ? params.warningMarginRatio
      : safeMaintRatio * 1.3;

  const active = params.positions
    .filter((p) => Number.isFinite(p.notionalUsd) && Math.abs(p.notionalUsd) > 1e-6)
    .map((p) => {
      const absNotional = Math.abs(p.notionalUsd);
      const pnl = Number.isFinite(p.unrealizedPnlUsd) ? p.unrealizedPnlUsd : 0;
      const init = absNotional / resolveMaxLeverage(p.symbol);
      return {
        positionId: p.id,
        symbol: p.symbol,
        side: p.side.trim().toLowerCase(),
        notionalUsd: absNotional,
        unrealizedPnlUsd: pnl,
        initialMarginUsd: init,
        maintenanceMarginUsd: init * safeMaintRatio,
      };
    });

  const usedInitialMarginUsd = active.reduce((acc, p) => acc + p.initialMarginUsd, 0);
  const maintenanceMarginUsd = usedInitialMarginUsd * safeMaintRatio;
  const maintenanceThresholdPct = safeMaintRatio * 100;
  const warningThresholdPct = safeWarnRatio * 100;

  if (usedInitialMarginUsd <= 1e-9) {
    return {
      status: "HEALTHY",
      equity: safeEquity,
      usedInitialMarginUsd: 0,
      maintenanceMarginUsd: 0,
      marginRatioPct: null,
      maintenanceThresholdPct,
      warningThresholdPct,
      actions: [],
      remainingPositionsCount: 0,
      postDeleverageInitialMarginUsd: 0,
      postDeleverageMaintenanceMarginUsd: 0,
      postDeleverageMarginRatioPct: null,
      releasedInitialMarginUsd: 0,
    };
  }

  const marginRatioPct = (safeEquity / usedInitialMarginUsd) * 100;
  if (safeEquity > maintenanceMarginUsd + 1e-9) {
    const warn = safeEquity <= usedInitialMarginUsd * safeWarnRatio + 1e-9;
    return {
      status: warn ? "MARGIN_CALL_WARNING" : "HEALTHY",
      equity: safeEquity,
      usedInitialMarginUsd,
      maintenanceMarginUsd,
      marginRatioPct,
      maintenanceThresholdPct,
      warningThresholdPct,
      actions: [],
      remainingPositionsCount: active.length,
      postDeleverageInitialMarginUsd: usedInitialMarginUsd,
      postDeleverageMaintenanceMarginUsd: maintenanceMarginUsd,
      postDeleverageMarginRatioPct: marginRatioPct,
      releasedInitialMarginUsd: 0,
    };
  }

  const sorted = [...active].sort((a, b) => {
    if (Math.abs(a.unrealizedPnlUsd - b.unrealizedPnlUsd) > 1e-9) {
      return a.unrealizedPnlUsd - b.unrealizedPnlUsd;
    }
    if (Math.abs(b.initialMarginUsd - a.initialMarginUsd) > 1e-9) {
      return b.initialMarginUsd - a.initialMarginUsd;
    }
    return a.positionId.localeCompare(b.positionId);
  });

  const actions: DeleverageAction[] = [];
  let remainingInit = usedInitialMarginUsd;
  let releasedInit = 0;
  for (const pos of sorted) {
    actions.push({
      positionId: pos.positionId,
      symbol: pos.symbol,
      side: pos.side,
      notionalUsd: pos.notionalUsd,
      unrealizedPnlUsd: pos.unrealizedPnlUsd,
      initialMarginUsd: pos.initialMarginUsd,
      maintenanceMarginUsd: pos.maintenanceMarginUsd,
      reason: pos.unrealizedPnlUsd < -1e-6 ? "LARGEST_UNREALIZED_LOSS" : "HIGHEST_MARGIN_RELEASE",
    });
    remainingInit = Math.max(0, remainingInit - pos.initialMarginUsd);
    releasedInit += pos.initialMarginUsd;
    const remainingMaint = remainingInit * safeMaintRatio;
    if (remainingInit <= 1e-9 || safeEquity > remainingMaint + 1e-9) {
      break;
    }
  }

  const remainingPositionsCount = Math.max(0, active.length - actions.length);
  const postMaint = remainingInit * safeMaintRatio;
  const postRatio = remainingInit > 1e-9 ? (safeEquity / remainingInit) * 100 : null;
  return {
    status: remainingPositionsCount === 0 ? "FULL_LIQUIDATION" : "DELEVERAGE_REQUIRED",
    equity: safeEquity,
    usedInitialMarginUsd,
    maintenanceMarginUsd,
    marginRatioPct,
    maintenanceThresholdPct,
    warningThresholdPct,
    actions,
    remainingPositionsCount,
    postDeleverageInitialMarginUsd: remainingInit,
    postDeleverageMaintenanceMarginUsd: postMaint,
    postDeleverageMarginRatioPct: postRatio,
    releasedInitialMarginUsd: releasedInit,
  };
}
