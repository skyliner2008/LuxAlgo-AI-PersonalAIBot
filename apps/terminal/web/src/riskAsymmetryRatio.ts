export type RiskAsymmetryTier = "passed" | "favorable" | "balanced" | "tight" | "breached";
export type RiskAsymmetryBasis = "daily" | "max" | "tie";

export interface RiskAsymmetryInput {
  remainingTargetUsd: number;
  dailyHeadroomUsd: number;
  maxHeadroomUsd: number;
  breached?: string | null;
}

export interface RiskAsymmetryResult {
  remainingTargetUsd: number;
  dailyHeadroomUsd: number;
  maxHeadroomUsd: number;
  bindingHeadroomUsd: number;
  bindingBasis: RiskAsymmetryBasis;
  dailyRequiredRR: number | null;
  maxRequiredRR: number | null;
  requiredRR: number | null;
  tier: RiskAsymmetryTier;
}

function safeNonNeg(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, value) : 0;
}

/**
 * Pure TS live asymmetry ratio comparing remaining profit target ($) against
 * effective daily and max drawdown headroom ($) to express the required
 * reward:risk multiple before hitting the tightest breach floor.
 */
export function computeRiskAsymmetryRatio(input: RiskAsymmetryInput): RiskAsymmetryResult {
  const remainingTargetUsd = safeNonNeg(input.remainingTargetUsd);
  const dailyHeadroomUsd = safeNonNeg(input.dailyHeadroomUsd);
  const maxHeadroomUsd = safeNonNeg(input.maxHeadroomUsd);
  const bindingHeadroomUsd = Math.min(dailyHeadroomUsd, maxHeadroomUsd);

  const bindingBasis: RiskAsymmetryBasis =
    Math.abs(dailyHeadroomUsd - maxHeadroomUsd) <= 1e-6
      ? "tie"
      : dailyHeadroomUsd < maxHeadroomUsd
        ? "daily"
        : "max";

  const targetMet = remainingTargetUsd <= 1e-6;
  const dailyRequiredRR = targetMet ? 0 : dailyHeadroomUsd > 0 ? remainingTargetUsd / dailyHeadroomUsd : null;
  const maxRequiredRR = targetMet ? 0 : maxHeadroomUsd > 0 ? remainingTargetUsd / maxHeadroomUsd : null;
  const requiredRR = targetMet ? 0 : bindingHeadroomUsd > 0 ? remainingTargetUsd / bindingHeadroomUsd : null;

  const isBreached = typeof input.breached === "string" && input.breached.trim().length > 0;
  let tier: RiskAsymmetryTier;
  if (targetMet) {
    tier = "passed";
  } else if (isBreached || requiredRR === null) {
    tier = "breached";
  } else if (requiredRR <= 1.0) {
    tier = "favorable";
  } else if (requiredRR <= 2.5) {
    tier = "balanced";
  } else {
    tier = "tight";
  }

  return {
    remainingTargetUsd,
    dailyHeadroomUsd,
    maxHeadroomUsd,
    bindingHeadroomUsd,
    bindingBasis,
    dailyRequiredRR,
    maxRequiredRR,
    requiredRR,
    tier,
  };
}

export function formatAsymmetryRatio(ratio: number | null): string {
  if (ratio === null || !Number.isFinite(ratio)) return "—";
  return `${ratio.toFixed(2)}:1`;
}
