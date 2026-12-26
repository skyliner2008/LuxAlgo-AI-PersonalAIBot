import { computeAgentProviderAudit } from "./agentProviderAudit.js";
import type { AgentRunLike } from "./agentTrace.js";

export type TokenEfficiencyTier = "healthy" | "watch" | "compact" | "throttled";
export type TokenMetricSource = "runs" | "pulse" | "lifetime" | "none";

export interface AgentRunTokenInput extends AgentRunLike {
  tokensUsed?: number;
}

export interface LiveInsightTokenInput {
  tokensUsed?: number;
  tpmUtilizationPct?: number;
  bias?: string;
  triggeredAgentAction?: string;
}

export interface TpmHeadroomInput {
  limitTpm?: number;
  usedTpm?: number;
  remainingTpm?: number;
  softLimitTpm?: number;
  hardLimitTpm?: number;
  totalTokensLifetime?: number;
  totalTurnsLifetime?: number;
}

export interface AgentTokenEfficiencySummary {
  limitTpm: number;
  usedTpm: number;
  remainingTpm: number;
  usedPct: number;
  headroomPct: number;
  softLimitTpm: number;
  hardLimitTpm: number;
  softHeadroomTokens: number;
  hardHeadroomTokens: number;
  tokenSource: TokenMetricSource;
  totalTrackedTokens: number;
  avgTokensPerRun: number | null;
  tokensPerExecutedSignal: number | null;
  tokensPerActionableDecision: number | null;
  executedCount: number;
  actionableRunCount: number;
  pulseExecutedCount: number;
  actionablePulseCount: number;
  actionablePulsePct: number | null;
  estTurnsBeforeCompact: number | null;
  estTurnsBeforeThrottle: number | null;
  estCapacityPerMin: number | null;
  localZeroTokenRuns: number;
  localZeroTokenPct: number;
  tier: TokenEfficiencyTier;
}

const DEFAULT_TPM_LIMIT = 65_000;

function finitePositive(v: number | undefined): number | null {
  return typeof v === "number" && Number.isFinite(v) && v > 0 ? v : null;
}

function finiteNonNeg(v: number | undefined): number | null {
  return typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;
}

export function formatTokensCompact(tokens: number | null): string {
  if (tokens === null || !Number.isFinite(tokens) || tokens < 0) return "—";
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(2)}M`;
  if (tokens >= 1_000) return `${(tokens / 1_000).toFixed(1)}K`;
  return `${Math.round(tokens)}`;
}

/**
 * Pure TS audit calculating token efficiency (`tokens / run`, `tokens / executed signal`),
 * estimated Free-Tier 65K TPM headroom before Compact (75%) / Throttle (90%), and
 * zero-token local-quant fallback savings. Never invents synthetic token numbers.
 */
export function computeAgentTokenEfficiency(
  runs: readonly AgentRunTokenInput[],
  insights: readonly LiveInsightTokenInput[],
  tpm?: TpmHeadroomInput | null,
): AgentTokenEfficiencySummary {
  const limitTpm = finitePositive(tpm?.limitTpm) ?? DEFAULT_TPM_LIMIT;
  const usedTpm = finiteNonNeg(tpm?.usedTpm) ?? 0;
  const rawRemaining = finiteNonNeg(tpm?.remainingTpm);
  const remainingTpm =
    rawRemaining !== null
      ? Math.max(0, Math.min(limitTpm, rawRemaining))
      : Math.max(0, limitTpm - usedTpm);

  const usedPct = Math.max(0, Math.min(100, (usedTpm / limitTpm) * 100));
  const headroomPct = Math.max(0, Math.min(100, (remainingTpm / limitTpm) * 100));
  const softLimitTpm = finitePositive(tpm?.softLimitTpm) ?? Math.floor(limitTpm * 0.75);
  const hardLimitTpm = finitePositive(tpm?.hardLimitTpm) ?? Math.floor(limitTpm * 0.9);
  const softHeadroomTokens = Math.max(0, softLimitTpm - usedTpm);
  const hardHeadroomTokens = Math.max(0, hardLimitTpm - usedTpm);

  let runTokenSum = 0;
  let runTokenCount = 0;
  let executedCount = 0;
  let actionableRunCount = 0;
  for (const r of runs) {
    const act = (r.finalAction ?? "").trim().toLowerCase();
    if (act === "executed") {
      executedCount += 1;
      actionableRunCount += 1;
    } else if (act === "proposed" || act === "blocked") {
      actionableRunCount += 1;
    }
    const tok = finitePositive(r.tokensUsed);
    if (tok !== null) {
      runTokenSum += tok;
      runTokenCount += 1;
    }
  }

  let pulseTokenSum = 0;
  let pulseTokenCount = 0;
  let pulseExecutedCount = 0;
  let actionablePulseCount = 0;
  for (const ins of insights) {
    const b = (ins.bias ?? "").trim().toLowerCase();
    if (b === "long" || b === "short") actionablePulseCount += 1;
    if ((ins.triggeredAgentAction ?? "").trim().toLowerCase() === "executed") {
      pulseExecutedCount += 1;
    }
    const tok = finitePositive(ins.tokensUsed);
    if (tok !== null) {
      pulseTokenSum += tok;
      pulseTokenCount += 1;
    }
  }

  const actionablePulsePct =
    insights.length > 0 ? (actionablePulseCount / insights.length) * 100 : null;

  const lifetimeTokens = finitePositive(tpm?.totalTokensLifetime);
  const lifetimeTurns = finitePositive(tpm?.totalTurnsLifetime);

  let tokenSource: TokenMetricSource = "none";
  let totalTrackedTokens = 0;
  let avgTokensPerRun: number | null = null;
  let tokensPerExecutedSignal: number | null = null;
  let tokensPerActionableDecision: number | null = null;

  if (runTokenCount > 0) {
    tokenSource = "runs";
    totalTrackedTokens = runTokenSum;
    avgTokensPerRun = runTokenSum / runTokenCount;
    tokensPerExecutedSignal = executedCount > 0 ? runTokenSum / executedCount : null;
    tokensPerActionableDecision =
      actionableRunCount > 0 ? runTokenSum / actionableRunCount : null;
  } else if (pulseTokenCount > 0) {
    tokenSource = "pulse";
    totalTrackedTokens = pulseTokenSum;
    avgTokensPerRun = pulseTokenSum / pulseTokenCount;
    tokensPerExecutedSignal =
      pulseExecutedCount > 0 ? pulseTokenSum / pulseExecutedCount : null;
    tokensPerActionableDecision =
      actionablePulseCount > 0 ? pulseTokenSum / actionablePulseCount : null;
  } else if (lifetimeTokens !== null && lifetimeTurns !== null) {
    tokenSource = "lifetime";
    totalTrackedTokens = lifetimeTokens;
    avgTokensPerRun = lifetimeTokens / lifetimeTurns;
    tokensPerExecutedSignal = null;
    tokensPerActionableDecision = null;
  }

  const estTurnsBeforeCompact =
    avgTokensPerRun !== null && avgTokensPerRun > 0
      ? Math.floor(softHeadroomTokens / avgTokensPerRun)
      : null;
  const estTurnsBeforeThrottle =
    avgTokensPerRun !== null && avgTokensPerRun > 0
      ? Math.floor(hardHeadroomTokens / avgTokensPerRun)
      : null;
  const estCapacityPerMin =
    avgTokensPerRun !== null && avgTokensPerRun > 0
      ? Math.floor(hardLimitTpm / avgTokensPerRun)
      : null;

  const provAudit = computeAgentProviderAudit(runs, 1);
  const localZeroTokenRuns = provAudit.fallbackRuns;
  const localZeroTokenPct = provAudit.fallbackRatePct;

  const tier: TokenEfficiencyTier =
    usedTpm >= hardLimitTpm
      ? "throttled"
      : usedTpm >= softLimitTpm
        ? "compact"
        : usedPct >= 55
          ? "watch"
          : "healthy";

  return {
    limitTpm,
    usedTpm,
    remainingTpm,
    usedPct,
    headroomPct,
    softLimitTpm,
    hardLimitTpm,
    softHeadroomTokens,
    hardHeadroomTokens,
    tokenSource,
    totalTrackedTokens,
    avgTokensPerRun,
    tokensPerExecutedSignal,
    tokensPerActionableDecision,
    executedCount,
    actionableRunCount,
    pulseExecutedCount,
    actionablePulseCount,
    actionablePulsePct,
    estTurnsBeforeCompact,
    estTurnsBeforeThrottle,
    estCapacityPerMin,
    localZeroTokenRuns,
    localZeroTokenPct,
    tier,
  };
}
