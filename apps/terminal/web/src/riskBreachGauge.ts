export type BreachProximityTier = "safe" | "caution" | "critical" | "breached";
export type BindingLimitKind = "daily" | "max" | "tie";

export const CAUTION_PCT_THRESHOLD = 50;
export const CRITICAL_PCT_THRESHOLD = 80;

export interface RiskBreachGaugeInput {
  currentEquity: number;
  dailyFloor: number;
  dailyHeadroom: number;
  dailyLossLimit: number;
  dailyLossPctUsed: number;
  maxFloor: number;
  maxHeadroom: number;
  maxLossLimit: number;
  maxLossPctUsed: number;
  breached: string | null;
}

export interface RiskBreachGaugeResult {
  dailyPctUsed: number;
  maxPctUsed: number;
  dailyBufferUsd: number;
  maxBufferUsd: number;
  dailyDropToBreachPct: number | null;
  maxDropToBreachPct: number | null;
  bindingConstraint: BindingLimitKind;
  tightestBufferUsd: number;
  tightestDropPct: number | null;
  dailyTier: BreachProximityTier;
  maxTier: BreachProximityTier;
  tier: BreachProximityTier;
}

function clampPct(raw: number, headroom: number, limit: number): number {
  if (Number.isFinite(raw)) {
    return Math.min(100, Math.max(0, raw));
  }
  if (Number.isFinite(limit) && limit > 0 && Number.isFinite(headroom)) {
    return Math.min(100, Math.max(0, ((limit - headroom) / limit) * 100));
  }
  return 0;
}

function clampNonNeg(raw: number): number {
  return Number.isFinite(raw) ? Math.max(0, raw) : 0;
}

function classifySingleTier(pctUsed: number, bufferUsd: number, limit: number): BreachProximityTier {
  if ((Number.isFinite(limit) && limit > 0 && bufferUsd <= 0) || pctUsed >= 100) {
    return "breached";
  }
  if (pctUsed >= CRITICAL_PCT_THRESHOLD) return "critical";
  if (pctUsed >= CAUTION_PCT_THRESHOLD) return "caution";
  return "safe";
}

function tierRank(t: BreachProximityTier): number {
  switch (t) {
    case "breached":
      return 3;
    case "critical":
      return 2;
    case "caution":
      return 1;
    default:
      return 0;
  }
}

/**
 * Unifies live Daily & Max-DD utilization, remaining dollar buffers, equity drop % to breach,
 * and tightest binding constraint into SAFE / CAUTION / CRITICAL / BREACHED tiers.
 */
export function evaluateRiskBreachGauge(input: RiskBreachGaugeInput): RiskBreachGaugeResult {
  const dailyPctUsed = clampPct(input.dailyLossPctUsed, input.dailyHeadroom, input.dailyLossLimit);
  const maxPctUsed = clampPct(input.maxLossPctUsed, input.maxHeadroom, input.maxLossLimit);
  const dailyBufferUsd = clampNonNeg(input.dailyHeadroom);
  const maxBufferUsd = clampNonNeg(input.maxHeadroom);

  const equity = Number.isFinite(input.currentEquity) && input.currentEquity > 0 ? input.currentEquity : null;
  const dailyDropToBreachPct = equity !== null ? (dailyBufferUsd / equity) * 100 : null;
  const maxDropToBreachPct = equity !== null ? (maxBufferUsd / equity) * 100 : null;

  let bindingConstraint: BindingLimitKind = "tie";
  if (Math.abs(dailyBufferUsd - maxBufferUsd) > 1e-6) {
    bindingConstraint = dailyBufferUsd < maxBufferUsd ? "daily" : "max";
  } else if (Math.abs(dailyPctUsed - maxPctUsed) > 1e-6) {
    bindingConstraint = dailyPctUsed > maxPctUsed ? "daily" : "max";
  }

  const tightestBufferUsd = bindingConstraint === "max" ? maxBufferUsd : dailyBufferUsd;
  const tightestDropPct = bindingConstraint === "max" ? maxDropToBreachPct : dailyDropToBreachPct;

  const dailyTier = classifySingleTier(dailyPctUsed, dailyBufferUsd, input.dailyLossLimit);
  const maxTier = classifySingleTier(maxPctUsed, maxBufferUsd, input.maxLossLimit);
  const hasBreachText = typeof input.breached === "string" && input.breached.trim().length > 0;

  let tier: BreachProximityTier = tierRank(dailyTier) >= tierRank(maxTier) ? dailyTier : maxTier;
  if (hasBreachText) tier = "breached";

  return {
    dailyPctUsed,
    maxPctUsed,
    dailyBufferUsd,
    maxBufferUsd,
    dailyDropToBreachPct,
    maxDropToBreachPct,
    bindingConstraint,
    tightestBufferUsd,
    tightestDropPct,
    dailyTier,
    maxTier,
    tier,
  };
}
