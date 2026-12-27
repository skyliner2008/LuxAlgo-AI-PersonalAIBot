/**
 * Deterministic asset-class leverage-cap, maintenance-margin & liquidation-buffer pre-trade guard.
 * Exact `<= 1e-6` parity with Mobile `MarginLiquidationGuard.kt` (`QuantMarginGuard`).
 */

import { resolveLiquidityAssetClass, type LiquidityAssetClass, type PortfolioExposurePosition } from "./risk-guards.js";

export const MAX_LEVERAGE_CRYPTO = 3.0;
export const MAX_LEVERAGE_METALS = 5.0;
export const MAX_LEVERAGE_FX = 10.0;
export const MAX_LEVERAGE_EQUITY = 2.0;
export const DEFAULT_MAINTENANCE_MARGIN_RATIO = 0.5;

export type MarginRejectReason =
  | "INVALID_EQUITY"
  | "LEVERAGE_CAP_EXCEEDED"
  | "MARGIN_CALL_ACTIVE"
  | "INSUFFICIENT_FREE_MARGIN"
  | "LIQUIDATION_BUFFER_BREACH";

export interface MarginPositionInput {
  symbol: string;
  notionalUsd: number;
}

export interface MarginGuardResult {
  allowed: boolean;
  reason: MarginRejectReason | null;
  assetClass: LiquidityAssetClass;
  maxLeverage: number;
  usedInitialMarginUsd: number;
  maintenanceMarginUsd: number;
  requiredInitialMarginUsd: number;
  projectedInitialMarginUsd: number;
  projectedMaintenanceMarginUsd: number;
  freeMarginUsd: number;
  projectedFreeMarginUsd: number;
  liquidationBufferUsd: number;
  liquidationBufferPct: number;
  projectedMarginLevelPct: number | null;
}

/** Resolves asset-class maximum leverage (`crypto 3x`, `metals 5x`, `fx 10x`, `equity 2x`). */
export function resolveMaxLeverage(rawSymbol: string): number {
  switch (resolveLiquidityAssetClass(rawSymbol)) {
    case "crypto":
      return MAX_LEVERAGE_CRYPTO;
    case "metals":
      return MAX_LEVERAGE_METALS;
    case "fx":
      return MAX_LEVERAGE_FX;
    case "equity":
      return MAX_LEVERAGE_EQUITY;
  }
}

/** Evaluates pre-trade leverage cap, maintenance floor (`50%`), free margin, and liquidation buffer. */
export function evaluateMarginLiquidationGuard(params: {
  equity: number;
  symbol: string;
  proposedNotionalUsd: number;
  positions: readonly (MarginPositionInput | PortfolioExposurePosition)[];
  requestedLeverage?: number | null;
  maintenanceMarginRatio?: number;
}): MarginGuardResult {
  const assetClass = resolveLiquidityAssetClass(params.symbol);
  const maxLeverage = resolveMaxLeverage(params.symbol);
  const safeEquity = Number.isFinite(params.equity) && params.equity > 0 ? params.equity : 0;
  const cleanProposed =
    Number.isFinite(params.proposedNotionalUsd) && params.proposedNotionalUsd > 0 ? params.proposedNotionalUsd : 0;
  const safeMaintRatio =
    typeof params.maintenanceMarginRatio === "number" &&
    Number.isFinite(params.maintenanceMarginRatio) &&
    params.maintenanceMarginRatio > 0 &&
    params.maintenanceMarginRatio <= 1
      ? params.maintenanceMarginRatio
      : DEFAULT_MAINTENANCE_MARGIN_RATIO;

  let usedInitialMarginUsd = 0;
  for (const pos of params.positions) {
    if (!Number.isFinite(pos.notionalUsd) || Math.abs(pos.notionalUsd) <= 1e-6) continue;
    usedInitialMarginUsd += Math.abs(pos.notionalUsd) / resolveMaxLeverage(pos.symbol);
  }
  const maintenanceMarginUsd = usedInitialMarginUsd * safeMaintRatio;
  const requiredInitialMarginUsd = cleanProposed / maxLeverage;
  const projectedInitialMarginUsd = usedInitialMarginUsd + requiredInitialMarginUsd;
  const projectedMaintenanceMarginUsd = projectedInitialMarginUsd * safeMaintRatio;
  const freeMarginUsd = safeEquity - usedInitialMarginUsd;
  const projectedFreeMarginUsd = safeEquity - projectedInitialMarginUsd;
  const liquidationBufferUsd = safeEquity - projectedMaintenanceMarginUsd;
  const liquidationBufferPct = safeEquity > 0 ? (liquidationBufferUsd / safeEquity) * 100 : 0;
  const projectedMarginLevelPct =
    projectedInitialMarginUsd > 1e-9 ? (safeEquity / projectedInitialMarginUsd) * 100 : null;

  let reason: MarginRejectReason | null = null;
  if (safeEquity <= 0) {
    reason = "INVALID_EQUITY";
  } else if (
    typeof params.requestedLeverage === "number" &&
    Number.isFinite(params.requestedLeverage) &&
    params.requestedLeverage > maxLeverage + 1e-9
  ) {
    reason = "LEVERAGE_CAP_EXCEEDED";
  } else if (usedInitialMarginUsd > 1e-9 && safeEquity <= maintenanceMarginUsd + 1e-9) {
    reason = "MARGIN_CALL_ACTIVE";
  } else if (cleanProposed > 0 && projectedInitialMarginUsd > safeEquity + 1e-9) {
    reason = "INSUFFICIENT_FREE_MARGIN";
  } else if (cleanProposed > 0 && safeEquity <= projectedMaintenanceMarginUsd + 1e-9) {
    reason = "LIQUIDATION_BUFFER_BREACH";
  }

  return {
    allowed: reason === null,
    reason,
    assetClass,
    maxLeverage,
    usedInitialMarginUsd,
    maintenanceMarginUsd,
    requiredInitialMarginUsd,
    projectedInitialMarginUsd,
    projectedMaintenanceMarginUsd,
    freeMarginUsd,
    projectedFreeMarginUsd,
    liquidationBufferUsd,
    liquidationBufferPct,
    projectedMarginLevelPct,
  };
}
