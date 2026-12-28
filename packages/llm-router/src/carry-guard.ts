/**
 * Funding-Rate & Overnight-Swap Carry Guard.
 * Tapers (`0.5x`) or blocks (`0x`) new entries when cumulative perp 8h funding
 * or FX/metals overnight swap (incl. Wednesday `3x` triple swap) erodes expected
 * take-profit edge beyond deterministic thresholds (`15%` taper / `35%` block).
 * Exempts `reduceOnly` exits so open risk can always be closed cleanly.
 * Exact `<= 1e-6` parity with Mobile `state/CarryCostGuard.kt`.
 */

export const CARRY_GUARD_CRYPTO_INTERVAL_HOURS = 8;
export const CARRY_GUARD_FX_NIGHT_HOURS = 24;
export const CARRY_GUARD_DEFAULT_TAPER_EDGE_SHARE = 0.15;
export const CARRY_GUARD_DEFAULT_BLOCK_EDGE_SHARE = 0.35;
export const CARRY_GUARD_DEFAULT_TAPER_MULTIPLIER = 0.5;

export type CarryGuardAssetClass = "crypto" | "fx" | "metals" | "equity";
export type CarryGuardBand =
  | "REDUCE_ONLY_EXEMPT"
  | "CARRY_CREDIT"
  | "NO_CARRY_DRAG"
  | "CARRY_ACCEPTABLE"
  | "CARRY_EDGE_TAPER"
  | "CARRY_EDGE_BLOCK";
export type CarryGuardReason = "CARRY_EROSION_TAPER" | "CARRY_EROSION_BLOCK";

export interface CarryCostGuardInput {
  assetClass: CarryGuardAssetClass;
  side: "buy" | "sell" | "long" | "short";
  expectedHoldHours: number;
  expectedTpBps: number;
  fundingRateBpsPer8h?: number;
  overnightSwapBpsPerNight?: number;
  isTripleSwapDay?: boolean;
  baseRiskMultiplier?: number;
  taperEdgeShare?: number;
  blockEdgeShare?: number;
  taperMultiplier?: number;
  isReduceOnly?: boolean;
}

export interface CarryCostGuardResult {
  assetClass: CarryGuardAssetClass;
  carryEvents: number;
  signedCarryBps: number;
  adverseCarryBps: number;
  edgeErosionRatio: number;
  band: CarryGuardBand;
  taperApplied: boolean;
  exemptedReduceOnly: boolean;
  allowed: boolean;
  riskMultiplier: number;
  reason: CarryGuardReason | null;
}

function clamp01(value: number): number {
  if (!Number.isFinite(value) || value <= 0) return 0;
  if (value >= 1) return 1;
  return value;
}

export function evaluateCarryCostGuard(input: CarryCostGuardInput): CarryCostGuardResult {
  const clsRaw = input.assetClass.trim().toLowerCase();
  const assetClass: CarryGuardAssetClass =
    clsRaw === "crypto" || clsRaw === "fx" || clsRaw === "metals" ? clsRaw : "equity";
  const sideRaw = input.side.trim().toLowerCase();
  const isLong = sideRaw === "buy" || sideRaw === "long";
  const cleanHoldHours =
    Number.isFinite(input.expectedHoldHours) && input.expectedHoldHours > 0
      ? input.expectedHoldHours
      : 0;
  const cleanTpBps =
    Number.isFinite(input.expectedTpBps) && input.expectedTpBps > 0 ? input.expectedTpBps : 0;
  const safeBase =
    input.baseRiskMultiplier !== undefined &&
    Number.isFinite(input.baseRiskMultiplier) &&
    input.baseRiskMultiplier >= 0
      ? input.baseRiskMultiplier
      : 1;
  const safeTaperShare =
    input.taperEdgeShare !== undefined && Number.isFinite(input.taperEdgeShare) && input.taperEdgeShare > 0
      ? clamp01(input.taperEdgeShare)
      : CARRY_GUARD_DEFAULT_TAPER_EDGE_SHARE;
  const safeBlockShare =
    input.blockEdgeShare !== undefined && Number.isFinite(input.blockEdgeShare)
      ? Math.max(safeTaperShare, clamp01(input.blockEdgeShare))
      : Math.max(safeTaperShare, CARRY_GUARD_DEFAULT_BLOCK_EDGE_SHARE);
  const safeTaperMult =
    input.taperMultiplier !== undefined &&
    Number.isFinite(input.taperMultiplier) &&
    input.taperMultiplier > 0 &&
    input.taperMultiplier <= 1
      ? input.taperMultiplier
      : CARRY_GUARD_DEFAULT_TAPER_MULTIPLIER;
  const isReduceOnly = input.isReduceOnly === true;
  const epsilon = 1e-9;

  let carryEvents = 0;
  let signedCarryBps = 0;
  if (assetClass === "crypto") {
    carryEvents = Math.floor(cleanHoldHours / CARRY_GUARD_CRYPTO_INTERVAL_HOURS);
    const rate =
      input.fundingRateBpsPer8h !== undefined && Number.isFinite(input.fundingRateBpsPer8h)
        ? input.fundingRateBpsPer8h
        : 0;
    signedCarryBps = (isLong ? rate : -rate) * carryEvents;
  } else if (assetClass === "fx" || assetClass === "metals") {
    const rawNights = Math.floor(cleanHoldHours / CARRY_GUARD_FX_NIGHT_HOURS);
    carryEvents = rawNights > 0 ? (input.isTripleSwapDay ? rawNights + 2 : rawNights) : 0;
    const rate =
      input.overnightSwapBpsPerNight !== undefined && Number.isFinite(input.overnightSwapBpsPerNight)
        ? input.overnightSwapBpsPerNight
        : 0;
    signedCarryBps = rate * carryEvents;
  }

  const adverseCarryBps = Math.max(0, signedCarryBps);
  const edgeErosionRatio =
    cleanTpBps > 0 ? adverseCarryBps / cleanTpBps : adverseCarryBps > 0 ? 1 : 0;

  if (isReduceOnly) {
    return {
      assetClass,
      carryEvents,
      signedCarryBps,
      adverseCarryBps,
      edgeErosionRatio,
      band: "REDUCE_ONLY_EXEMPT",
      taperApplied: false,
      exemptedReduceOnly: true,
      allowed: true,
      riskMultiplier: 1,
      reason: null,
    };
  }
  if (adverseCarryBps <= epsilon) {
    return {
      assetClass,
      carryEvents,
      signedCarryBps,
      adverseCarryBps,
      edgeErosionRatio,
      band: signedCarryBps < -epsilon ? "CARRY_CREDIT" : "NO_CARRY_DRAG",
      taperApplied: false,
      exemptedReduceOnly: false,
      allowed: true,
      riskMultiplier: safeBase,
      reason: null,
    };
  }
  if (cleanTpBps <= epsilon || edgeErosionRatio + epsilon >= safeBlockShare) {
    return {
      assetClass,
      carryEvents,
      signedCarryBps,
      adverseCarryBps,
      edgeErosionRatio,
      band: "CARRY_EDGE_BLOCK",
      taperApplied: false,
      exemptedReduceOnly: false,
      allowed: false,
      riskMultiplier: 0,
      reason: "CARRY_EROSION_BLOCK",
    };
  }
  if (edgeErosionRatio + epsilon >= safeTaperShare) {
    return {
      assetClass,
      carryEvents,
      signedCarryBps,
      adverseCarryBps,
      edgeErosionRatio,
      band: "CARRY_EDGE_TAPER",
      taperApplied: true,
      exemptedReduceOnly: false,
      allowed: true,
      riskMultiplier: safeBase * safeTaperMult,
      reason: "CARRY_EROSION_TAPER",
    };
  }
  return {
    assetClass,
    carryEvents,
    signedCarryBps,
    adverseCarryBps,
    edgeErosionRatio,
    band: "CARRY_ACCEPTABLE",
    taperApplied: false,
    exemptedReduceOnly: false,
    allowed: true,
    riskMultiplier: safeBase,
    reason: null,
  };
}
