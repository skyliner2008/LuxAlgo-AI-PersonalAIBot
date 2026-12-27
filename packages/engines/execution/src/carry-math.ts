/**
 * Pure funding-rate & overnight-swap carry cost math extracted from `persistent-simulator.ts`.
 * Exact `<= 1e-6` parity with Mobile `QuantPaperEngine` / `QuantRiskGuards`.
 */

export const CRYPTO_FUNDING_INTERVAL_MS = 28_800_000;
export const CRYPTO_FUNDING_BPS_PER_INTERVAL = 1.0;
export const FX_ROLLOVER_UTC_HOUR = 22;
export const FX_SWAP_BPS_PER_NIGHT = 0.6;
export const METALS_SWAP_BPS_PER_NIGHT = 0.8;
const CARRY_MS_PER_UTC_DAY = 86_400_000;
const CARRY_ROLLOVER_OFFSET_MS = FX_ROLLOVER_UTC_HOUR * 3_600_000;

export type CarryAssetClass = "crypto" | "metals" | "fx" | "equity";

export interface CarryCostResult {
  assetClass: CarryAssetClass;
  events: number;
  carryUnits: number;
  rateBpsApplied: number;
  carryCostUsd: number;
  signedCashDeltaUsd: number;
}

const SIM_CRYPTO_BASES = new Set([
  "BTC", "ETH", "SOL", "BNB", "AVAX", "ADA", "XRP", "DOGE", "MATIC", "POL",
  "DOT", "LINK", "LTC", "BCH", "SUI", "TON", "ARB", "OP", "NEAR", "TRX",
]);
const SIM_METALS_BASES = new Set(["XAU", "XAG", "GOLD", "SILVER", "XPT", "XPD", "GLD", "SLV", "GC", "GC1", "SI", "SI1"]);
const SIM_FX_PAIRS = new Set([
  "EURUSD", "GBPUSD", "AUDUSD", "NZDUSD", "EURUSDT", "GBPUSDT",
  "USDJPY", "USDCHF", "USDCAD", "USDTHB", "USDSGD", "USDCNH",
]);

/** Resolves asset class used for carry/swap schedules, slippage & precision (parity with Mobile `QuantPaperEngine`). */
export function resolveCarryAssetClass(rawSymbol: string): CarryAssetClass {
  const trimmed = rawSymbol.trim().toUpperCase();
  if (!trimmed) return "equity";
  const colonIdx = trimmed.lastIndexOf(":");
  const afterColon = colonIdx >= 0 ? trimmed.slice(colonIdx + 1) : trimmed;
  const compact = afterColon.replace(/\.(BK|BKK)$/, "").replace(/[/\-_!\s]/g, "");
  if (SIM_FX_PAIRS.has(compact)) return "fx";
  let base = compact;
  for (const suffix of ["USDT", "USDC", "BUSD", "PERP", "USD"]) {
    if (base.endsWith(suffix) && base.length - suffix.length >= 2) {
      base = base.slice(0, base.length - suffix.length);
      break;
    }
  }
  if (SIM_CRYPTO_BASES.has(base)) return "crypto";
  if (SIM_METALS_BASES.has(base)) return "metals";
  return "equity";
}

/** Counts 8h UTC funding boundaries (`00:00`, `08:00`, `16:00 UTC`) strictly in `(fromMs, toMs]`. */
export function countCryptoFundingEvents(fromMs: number, toMs: number): number {
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs <= fromMs) return 0;
  const startBucket = Math.floor(fromMs / CRYPTO_FUNDING_INTERVAL_MS);
  const endBucket = Math.floor(toMs / CRYPTO_FUNDING_INTERVAL_MS);
  return Math.max(0, endBucket - startBucket);
}

/** Counts `22:00 UTC` rollover nights strictly in `(fromMs, toMs]` with `3x` triple-Wednesday swap in O(1). */
export function countOvernightRolloverUnits(fromMs: number, toMs: number): number {
  if (!Number.isFinite(fromMs) || !Number.isFinite(toMs) || toMs <= fromMs) return 0;
  const startDay = Math.floor((fromMs - CARRY_ROLLOVER_OFFSET_MS) / CARRY_MS_PER_UTC_DAY) + 1;
  const endDay = Math.floor((toMs - CARRY_ROLLOVER_OFFSET_MS) / CARRY_MS_PER_UTC_DAY);
  if (endDay < startDay) return 0;
  const totalDays = endDay - startDay + 1;
  const fullWeeks = Math.floor(totalDays / 7);
  const rem = totalDays % 7;
  let units = fullWeeks * 9;
  for (let i = 0; i < rem; i++) {
    const d = startDay + fullWeeks * 7 + i;
    const dow = (((d + 4) % 7) + 7) % 7; // 1970-01-01 = Thu(4), Wed = 3
    units += dow === 3 ? 3 : 1;
  }
  return units;
}

/** Computes deterministic carry cost (`carryCostUsd > 0` debits cash; exact parity with Mobile `QuantPaperEngine`). */
export function computeCarryCostUsd(params: {
  symbol: string;
  side: "buy" | "sell" | "long" | "short";
  notionalUsd: number;
  fromMs: number;
  toMs: number;
  cryptoFundingBpsPerInterval?: number;
  fxSwapBpsPerNight?: number;
  metalsSwapBpsPerNight?: number;
}): CarryCostResult {
  const assetClass = resolveCarryAssetClass(params.symbol);
  const notional = Number.isFinite(params.notionalUsd) ? Math.max(0, params.notionalUsd) : 0;
  if (notional <= 0 || !Number.isFinite(params.fromMs) || !Number.isFinite(params.toMs) || params.toMs <= params.fromMs) {
    return { assetClass, events: 0, carryUnits: 0, rateBpsApplied: 0, carryCostUsd: 0, signedCashDeltaUsd: 0 };
  }
  const s = params.side.trim().toLowerCase();
  const isLong = s === "buy" || s === "long";
  if (assetClass === "crypto") {
    const events = countCryptoFundingEvents(params.fromMs, params.toMs);
    const bps =
      typeof params.cryptoFundingBpsPerInterval === "number" && Number.isFinite(params.cryptoFundingBpsPerInterval)
        ? params.cryptoFundingBpsPerInterval
        : CRYPTO_FUNDING_BPS_PER_INTERVAL;
    const rateBpsApplied = isLong ? bps : -bps;
    const carryCostUsd = notional * events * (rateBpsApplied / 10_000);
    return { assetClass, events, carryUnits: events, rateBpsApplied, carryCostUsd, signedCashDeltaUsd: -carryCostUsd };
  }
  if (assetClass === "fx" || assetClass === "metals") {
    const units = countOvernightRolloverUnits(params.fromMs, params.toMs);
    const defaultBps = assetClass === "fx" ? FX_SWAP_BPS_PER_NIGHT : METALS_SWAP_BPS_PER_NIGHT;
    const rawBps = assetClass === "fx" ? params.fxSwapBpsPerNight : params.metalsSwapBpsPerNight;
    const rateBpsApplied = typeof rawBps === "number" && Number.isFinite(rawBps) ? rawBps : defaultBps;
    const carryCostUsd = notional * units * (rateBpsApplied / 10_000);
    return { assetClass, events: units, carryUnits: units, rateBpsApplied, carryCostUsd, signedCashDeltaUsd: -carryCostUsd };
  }
  return { assetClass, events: 0, carryUnits: 0, rateBpsApplied: 0, carryCostUsd: 0, signedCashDeltaUsd: 0 };
}
