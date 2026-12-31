/**
 * Liquidity-Tier Orderbook Depth Impact Guard (`TIER_1` / `TIER_2` / `TIER_3`).
 * Estimates temporary market-impact bps against top-of-book depth using a
 * deterministic square-root impact model (`halfSpread + coeff * sqrt(order / depth)`),
 * tapering (`0.5x`), auto-capping (exact inverse curve), or blocking oversized
 * market orders. Passive limit orders and `reduceOnly` exits are exempt.
 * Exact `<= 1e-6` parity with Mobile `state/DepthImpactGuard.kt`.
 */

export const DEPTH_IMPACT_DEFAULT_TAPER_MULTIPLIER = 0.5;

export type LiquidityTier = "TIER_1" | "TIER_2" | "TIER_3";
export type DepthOrderType = "market" | "limit";
export type DepthImpactBand =
  | "ZERO_ORDER"
  | "PASSIVE_LIMIT"
  | "REDUCE_ONLY_EXEMPT"
  | "NO_LIQUIDITY_BLOCK"
  | "DEPTH_ACCEPTABLE"
  | "DEPTH_IMPACT_TAPER"
  | "DEPTH_CAPPED"
  | "DEPTH_IMPACT_BLOCK";
export type DepthImpactReason =
  | "EMPTY_ORDERBOOK_DEPTH"
  | "IMPACT_BPS_EXCEEDED"
  | "TOP_OF_BOOK_SHARE_EXCEEDED"
  | "DEPTH_IMPACT_CAPPED"
  | "IMPACT_BPS_TAPER";

export interface LiquidityTierProfile {
  tier: LiquidityTier;
  halfSpreadBps: number;
  impactCoeffBps: number;
  maxDepthShare: number;
  taperImpactBps: number;
  blockImpactBps: number;
}

export interface DepthImpactGuardInput {
  tier: LiquidityTier | string;
  orderNotionalUsd: number;
  topOfBookDepthUsd: number;
  orderType?: DepthOrderType | string;
  halfSpreadBps?: number;
  maxDepthShare?: number;
  taperImpactBps?: number;
  blockImpactBps?: number;
  baseRiskMultiplier?: number;
  taperMultiplier?: number;
  autoCapToMaxDepth?: boolean;
  isReduceOnly?: boolean;
}

export interface DepthImpactGuardResult {
  tier: LiquidityTier;
  allowed: boolean;
  band: DepthImpactBand;
  reason: DepthImpactReason | null;
  orderNotionalUsd: number;
  finalNotionalUsd: number;
  maxAllowedByDepthUsd: number;
  depthRatio: number;
  estimatedImpactBps: number;
  finalImpactBps: number;
  taperApplied: boolean;
  clampedToDepthCap: boolean;
  exemptedReduceOnly: boolean;
  riskMultiplier: number;
}

const DEPTH_HIDDEN_CHARS_RE = /[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;

function normalizeTier(raw: string): LiquidityTier {
  const t = (typeof raw === "string" ? raw : "").replace(DEPTH_HIDDEN_CHARS_RE, "").trim().toUpperCase();
  if (t === "TIER_1" || t === "TIER_2" || t === "TIER_3") return t;
  return "TIER_2";
}

export function resolveLiquidityTierProfile(tier: LiquidityTier): LiquidityTierProfile {
  switch (tier) {
    case "TIER_1":
      return {
        tier,
        halfSpreadBps: 1.0,
        impactCoeffBps: 8.0,
        maxDepthShare: 0.25,
        taperImpactBps: 6.0,
        blockImpactBps: 15.0,
      };
    case "TIER_3":
      return {
        tier,
        halfSpreadBps: 5.0,
        impactCoeffBps: 35.0,
        maxDepthShare: 0.15,
        taperImpactBps: 15.0,
        blockImpactBps: 40.0,
      };
    default:
      return {
        tier: "TIER_2",
        halfSpreadBps: 2.5,
        impactCoeffBps: 18.0,
        maxDepthShare: 0.2,
        taperImpactBps: 10.0,
        blockImpactBps: 25.0,
      };
  }
}

export function evaluateDepthImpactGuard(input: DepthImpactGuardInput): DepthImpactGuardResult {
  const tier = normalizeTier(input.tier);
  const profile = resolveLiquidityTierProfile(tier);
  const cleanOrder =
    Number.isFinite(input.orderNotionalUsd) && input.orderNotionalUsd > 0 ? input.orderNotionalUsd : 0;
  const cleanDepth =
    Number.isFinite(input.topOfBookDepthUsd) && input.topOfBookDepthUsd > 0 ? input.topOfBookDepthUsd : 0;
  const isLimit =
    (typeof input.orderType === "string" ? input.orderType : "market")
      .replace(DEPTH_HIDDEN_CHARS_RE, "")
      .trim()
      .toLowerCase() === "limit";
  const isReduceOnly = input.isReduceOnly === true;
  const autoCap = input.autoCapToMaxDepth === true;

  const halfSpreadBps =
    input.halfSpreadBps !== undefined && Number.isFinite(input.halfSpreadBps) && input.halfSpreadBps >= 0
      ? input.halfSpreadBps
      : profile.halfSpreadBps;
  const maxDepthShare =
    input.maxDepthShare !== undefined &&
    Number.isFinite(input.maxDepthShare) &&
    input.maxDepthShare > 0 &&
    input.maxDepthShare <= 1
      ? input.maxDepthShare
      : profile.maxDepthShare;
  const taperImpactBps =
    input.taperImpactBps !== undefined && Number.isFinite(input.taperImpactBps) && input.taperImpactBps > 0
      ? input.taperImpactBps
      : profile.taperImpactBps;
  const blockImpactBps =
    input.blockImpactBps !== undefined && Number.isFinite(input.blockImpactBps)
      ? Math.max(taperImpactBps, input.blockImpactBps)
      : Math.max(taperImpactBps, profile.blockImpactBps);
  const safeBase =
    input.baseRiskMultiplier !== undefined &&
    Number.isFinite(input.baseRiskMultiplier) &&
    input.baseRiskMultiplier >= 0
      ? input.baseRiskMultiplier
      : 1;
  const safeTaperMult =
    input.taperMultiplier !== undefined &&
    Number.isFinite(input.taperMultiplier) &&
    input.taperMultiplier > 0 &&
    input.taperMultiplier <= 1
      ? input.taperMultiplier
      : DEPTH_IMPACT_DEFAULT_TAPER_MULTIPLIER;

  const maxAllowedByDepthUsd = cleanDepth * maxDepthShare;
  const depthRatio = cleanDepth > 0 && cleanOrder > 0 ? cleanOrder / cleanDepth : 0;
  const rawImpactBps =
    cleanDepth > 0 && cleanOrder > 0 ? halfSpreadBps + profile.impactCoeffBps * Math.sqrt(depthRatio) : 0;

  if (cleanOrder <= 1e-9) {
    return {
      tier,
      allowed: true,
      band: "ZERO_ORDER",
      reason: null,
      orderNotionalUsd: 0,
      finalNotionalUsd: 0,
      maxAllowedByDepthUsd,
      depthRatio: 0,
      estimatedImpactBps: 0,
      finalImpactBps: 0,
      taperApplied: false,
      clampedToDepthCap: false,
      exemptedReduceOnly: false,
      riskMultiplier: safeBase,
    };
  }

  if (isReduceOnly) {
    return {
      tier,
      allowed: true,
      band: "REDUCE_ONLY_EXEMPT",
      reason: null,
      orderNotionalUsd: cleanOrder,
      finalNotionalUsd: cleanOrder,
      maxAllowedByDepthUsd,
      depthRatio,
      estimatedImpactBps: isLimit ? 0 : rawImpactBps,
      finalImpactBps: isLimit ? 0 : rawImpactBps,
      taperApplied: false,
      clampedToDepthCap: false,
      exemptedReduceOnly: true,
      riskMultiplier: 1,
    };
  }

  if (isLimit) {
    return {
      tier,
      allowed: true,
      band: "PASSIVE_LIMIT",
      reason: null,
      orderNotionalUsd: cleanOrder,
      finalNotionalUsd: cleanOrder,
      maxAllowedByDepthUsd,
      depthRatio,
      estimatedImpactBps: 0,
      finalImpactBps: 0,
      taperApplied: false,
      clampedToDepthCap: false,
      exemptedReduceOnly: false,
      riskMultiplier: safeBase,
    };
  }

  if (cleanDepth <= 1e-9) {
    return {
      tier,
      allowed: false,
      band: "NO_LIQUIDITY_BLOCK",
      reason: "EMPTY_ORDERBOOK_DEPTH",
      orderNotionalUsd: cleanOrder,
      finalNotionalUsd: 0,
      maxAllowedByDepthUsd: 0,
      depthRatio: 0,
      estimatedImpactBps: 0,
      finalImpactBps: 0,
      taperApplied: false,
      clampedToDepthCap: false,
      exemptedReduceOnly: false,
      riskMultiplier: 0,
    };
  }

  const exceedsImpactBlock = rawImpactBps + 1e-9 >= blockImpactBps;
  const exceedsDepthShare = cleanOrder > maxAllowedByDepthUsd + 1e-6;
  if (exceedsImpactBlock || exceedsDepthShare) {
    const impactHeadroom = Math.max(0, blockImpactBps - halfSpreadBps);
    const maxRatioForImpact =
      profile.impactCoeffBps > 0 ? Math.pow(impactHeadroom / profile.impactCoeffBps, 2) : 0;
    const capUsd = Math.min(maxAllowedByDepthUsd, cleanDepth * maxRatioForImpact);
    if (autoCap && capUsd > 1e-6) {
      const cappedImpact = halfSpreadBps + profile.impactCoeffBps * Math.sqrt(capUsd / cleanDepth);
      return {
        tier,
        allowed: true,
        band: "DEPTH_CAPPED",
        reason: "DEPTH_IMPACT_CAPPED",
        orderNotionalUsd: cleanOrder,
        finalNotionalUsd: capUsd,
        maxAllowedByDepthUsd,
        depthRatio,
        estimatedImpactBps: rawImpactBps,
        finalImpactBps: cappedImpact,
        taperApplied: false,
        clampedToDepthCap: true,
        exemptedReduceOnly: false,
        riskMultiplier: safeBase * (capUsd / cleanOrder),
      };
    }
    return {
      tier,
      allowed: false,
      band: "DEPTH_IMPACT_BLOCK",
      reason: exceedsImpactBlock ? "IMPACT_BPS_EXCEEDED" : "TOP_OF_BOOK_SHARE_EXCEEDED",
      orderNotionalUsd: cleanOrder,
      finalNotionalUsd: 0,
      maxAllowedByDepthUsd,
      depthRatio,
      estimatedImpactBps: rawImpactBps,
      finalImpactBps: 0,
      taperApplied: false,
      clampedToDepthCap: false,
      exemptedReduceOnly: false,
      riskMultiplier: 0,
    };
  }

  if (rawImpactBps + 1e-9 >= taperImpactBps) {
    const taperedNotional = cleanOrder * safeTaperMult;
    const taperedImpact = halfSpreadBps + profile.impactCoeffBps * Math.sqrt(taperedNotional / cleanDepth);
    return {
      tier,
      allowed: true,
      band: "DEPTH_IMPACT_TAPER",
      reason: "IMPACT_BPS_TAPER",
      orderNotionalUsd: cleanOrder,
      finalNotionalUsd: taperedNotional,
      maxAllowedByDepthUsd,
      depthRatio,
      estimatedImpactBps: rawImpactBps,
      finalImpactBps: taperedImpact,
      taperApplied: true,
      clampedToDepthCap: false,
      exemptedReduceOnly: false,
      riskMultiplier: safeBase * safeTaperMult,
    };
  }

  return {
    tier,
    allowed: true,
    band: "DEPTH_ACCEPTABLE",
    reason: null,
    orderNotionalUsd: cleanOrder,
    finalNotionalUsd: cleanOrder,
    maxAllowedByDepthUsd,
    depthRatio,
    estimatedImpactBps: rawImpactBps,
    finalImpactBps: rawImpactBps,
    taperApplied: false,
    clampedToDepthCap: false,
    exemptedReduceOnly: false,
    riskMultiplier: safeBase,
  };
}
