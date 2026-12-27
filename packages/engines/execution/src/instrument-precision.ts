/**
 * Deterministic asset-class tick-size, lot-step, and minimum-notional rounding guard.
 * Exact `<= 1e-6` parity with Mobile `InstrumentPrecisionGuard.kt` (`QuantInstrumentPrecision`).
 */

export type PrecisionAssetClass = "crypto" | "metals" | "fx" | "equity";

export interface InstrumentPrecisionSpec {
  assetClass: PrecisionAssetClass;
  tickSize: number;
  priceDecimals: number;
  lotStep: number;
  qtyDecimals: number;
  minNotionalUsd: number;
}

export type PrecisionRejectReason = "INVALID_ORDER_PARAMS" | "LOT_STEP_BELOW_MIN" | "MIN_NOTIONAL_VIOLATION";

export interface OrderPrecisionResult {
  allowed: boolean;
  reason: PrecisionRejectReason | null;
  spec: InstrumentPrecisionSpec;
  roundedPrice: number;
  roundedQuantity: number;
  notionalUsd: number;
}

export const DEFAULT_MIN_NOTIONAL_USD = 10.0;

const PRECISION_SPECS: Record<PrecisionAssetClass, InstrumentPrecisionSpec> = {
  crypto: {
    assetClass: "crypto",
    tickSize: 0.01,
    priceDecimals: 2,
    lotStep: 0.0001,
    qtyDecimals: 4,
    minNotionalUsd: DEFAULT_MIN_NOTIONAL_USD,
  },
  fx: {
    assetClass: "fx",
    tickSize: 0.00001,
    priceDecimals: 5,
    lotStep: 100.0,
    qtyDecimals: 0,
    minNotionalUsd: DEFAULT_MIN_NOTIONAL_USD,
  },
  metals: {
    assetClass: "metals",
    tickSize: 0.01,
    priceDecimals: 2,
    lotStep: 0.01,
    qtyDecimals: 2,
    minNotionalUsd: DEFAULT_MIN_NOTIONAL_USD,
  },
  equity: {
    assetClass: "equity",
    tickSize: 0.01,
    priceDecimals: 2,
    lotStep: 1.0,
    qtyDecimals: 0,
    minNotionalUsd: DEFAULT_MIN_NOTIONAL_USD,
  },
};

export function getInstrumentPrecisionSpec(assetClass: PrecisionAssetClass): InstrumentPrecisionSpec {
  return { ...PRECISION_SPECS[assetClass] };
}

/**
 * Half-up rounding to the nearest tick size (matches Kotlin `floor(x + 0.5 + 1e-9)` identically,
 * avoiding JS `Math.round` vs Kotlin banker's `round` mismatch on exact `.5` midpoints).
 */
export function roundPriceToTickSize(price: number, spec: InstrumentPrecisionSpec): number {
  if (!Number.isFinite(price) || price <= 0 || spec.tickSize <= 0) return 0;
  const ticks = Math.floor(price / spec.tickSize + 0.5 + 1e-9);
  const scale = Math.pow(10, spec.priceDecimals);
  return Math.floor(ticks * spec.tickSize * scale + 0.5 + 1e-9) / scale;
}

/**
 * Floor-to-lot-step quantity rounding so order sizing never rounds UP above risk or notional caps.
 * Uses `+ 1e-9` epsilon so exact IEEE-754 multiples (e.g. `0.0003 / 0.0001 = 2.9999999999999996`)
 * never drop a valid lot.
 */
export function roundQuantityToLotStep(quantity: number, spec: InstrumentPrecisionSpec): number {
  if (!Number.isFinite(quantity) || quantity <= 0 || spec.lotStep <= 0) return 0;
  const steps = Math.floor(quantity / spec.lotStep + 1e-9);
  if (steps <= 0) return 0;
  const scale = Math.pow(10, spec.qtyDecimals);
  return Math.floor(steps * spec.lotStep * scale + 0.5 + 1e-9) / scale;
}

/** Validates and normalizes price, quantity, and minimum notional before order admission. */
export function normalizeOrderPrecisionWithSpec(
  spec: InstrumentPrecisionSpec,
  rawQuantity: number,
  rawPrice: number,
): OrderPrecisionResult {
  if (!Number.isFinite(rawQuantity) || !Number.isFinite(rawPrice) || rawQuantity <= 0 || rawPrice <= 0) {
    return {
      allowed: false,
      reason: "INVALID_ORDER_PARAMS",
      spec: { ...spec },
      roundedPrice: 0,
      roundedQuantity: 0,
      notionalUsd: 0,
    };
  }
  const roundedPrice = roundPriceToTickSize(rawPrice, spec);
  const roundedQuantity = roundQuantityToLotStep(rawQuantity, spec);
  const notionalUsd = roundedQuantity * roundedPrice;
  if (roundedQuantity <= 0) {
    return {
      allowed: false,
      reason: "LOT_STEP_BELOW_MIN",
      spec: { ...spec },
      roundedPrice,
      roundedQuantity: 0,
      notionalUsd: 0,
    };
  }
  if (notionalUsd + 1e-9 < spec.minNotionalUsd) {
    return {
      allowed: false,
      reason: "MIN_NOTIONAL_VIOLATION",
      spec: { ...spec },
      roundedPrice,
      roundedQuantity,
      notionalUsd,
    };
  }
  return {
    allowed: true,
    reason: null,
    spec: { ...spec },
    roundedPrice,
    roundedQuantity,
    notionalUsd,
  };
}
