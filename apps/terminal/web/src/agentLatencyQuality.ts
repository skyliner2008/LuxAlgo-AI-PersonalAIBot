export type LatencyQualityTier =
  | "empty"
  | "fast_decisive"
  | "thorough"
  | "slow_hesitant"
  | "balanced";

export const FAST_RUN_MAX_MS = 10_000;
export const SLOW_RUN_MIN_MS = 15_000;
export const HIGH_CONF_MIN_PCT = 65;
export const LOW_CONF_MAX_PCT = 50;

export interface LatencyQualityRunInput {
  startedAt?: string;
  finishedAt?: string;
  finalAction?: string;
  stages?: ReadonlyArray<{
    role?: string;
    status?: string;
    toolCalls?: ReadonlyArray<{ durationMs?: number }>;
    data?: unknown;
  }>;
}

export interface AgentLatencyQualitySummary {
  measuredRuns: number;
  avgDurationMs: number | null;
  avgConfidencePct: number | null;
  actionableRatePct: number | null;
  fastCount: number;
  slowCount: number;
  fastAvgConfPct: number | null;
  slowAvgConfPct: number | null;
  tier: LatencyQualityTier;
}

function asRec(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : null;
}

function normalizeConfidence(raw: unknown): number | null {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return null;
  const pct = raw > 0 && raw <= 1 ? raw * 100 : raw;
  return Math.max(0, Math.min(100, pct));
}

function resolveRunDurationMs(run: LatencyQualityRunInput): number | null {
  if (typeof run.startedAt === "string" && typeof run.finishedAt === "string") {
    const start = Date.parse(run.startedAt);
    const end = Date.parse(run.finishedAt);
    if (Number.isFinite(start) && Number.isFinite(end) && end >= start) {
      return end - start;
    }
  }
  let toolSum = 0;
  let hasTool = false;
  for (const st of run.stages ?? []) {
    for (const tc of st.toolCalls ?? []) {
      if (
        typeof tc.durationMs === "number" &&
        Number.isFinite(tc.durationMs) &&
        tc.durationMs >= 0
      ) {
        toolSum += tc.durationMs;
        hasTool = true;
      }
    }
  }
  return hasTool ? toolSum : null;
}

function resolveAnalystConfidence(run: LatencyQualityRunInput): number | null {
  for (const st of run.stages ?? []) {
    if (st.role !== "analyst") continue;
    const data = asRec(st.data);
    if (!data) continue;
    const conf = normalizeConfidence(data.confidence);
    if (conf !== null) return conf;
  }
  return null;
}

/**
 * Pure TS correlation audit pairing 4-agent decision latency against final
 * Analyst confidence `%` and actionable (`executed / proposed`) rate:
 * `fast_decisive / thorough / slow_hesitant / balanced / empty`.
 */
export function evaluateLatencyQuality(
  runs: readonly LatencyQualityRunInput[],
): AgentLatencyQualitySummary {
  let measuredRuns = 0;
  let durSum = 0;
  let confSum = 0;
  let confCount = 0;
  let actionableCount = 0;
  let fastCount = 0;
  let fastConfSum = 0;
  let fastConfCount = 0;
  let slowCount = 0;
  let slowConfSum = 0;
  let slowConfCount = 0;

  for (const run of runs) {
    const dur = resolveRunDurationMs(run);
    if (dur === null) continue;
    measuredRuns += 1;
    durSum += dur;

    const action = (run.finalAction ?? "").trim().toLowerCase();
    if (action === "executed" || action === "proposed") {
      actionableCount += 1;
    }

    const conf = resolveAnalystConfidence(run);
    if (conf !== null) {
      confSum += conf;
      confCount += 1;
    }

    if (dur <= FAST_RUN_MAX_MS) {
      fastCount += 1;
      if (conf !== null) {
        fastConfSum += conf;
        fastConfCount += 1;
      }
    } else if (dur >= SLOW_RUN_MIN_MS) {
      slowCount += 1;
      if (conf !== null) {
        slowConfSum += conf;
        slowConfCount += 1;
      }
    }
  }

  if (measuredRuns === 0) {
    return {
      measuredRuns: 0,
      avgDurationMs: null,
      avgConfidencePct: null,
      actionableRatePct: null,
      fastCount: 0,
      slowCount: 0,
      fastAvgConfPct: null,
      slowAvgConfPct: null,
      tier: "empty",
    };
  }

  const avgDurationMs = durSum / measuredRuns;
  const avgConfidencePct = confCount > 0 ? confSum / confCount : null;
  const actionableRatePct = (actionableCount / measuredRuns) * 100;
  const fastAvgConfPct = fastConfCount > 0 ? fastConfSum / fastConfCount : null;
  const slowAvgConfPct = slowConfCount > 0 ? slowConfSum / slowConfCount : null;

  const tier: LatencyQualityTier =
    avgConfidencePct === null
      ? "balanced"
      : avgDurationMs <= FAST_RUN_MAX_MS && avgConfidencePct >= HIGH_CONF_MIN_PCT
        ? "fast_decisive"
        : avgDurationMs >= SLOW_RUN_MIN_MS && avgConfidencePct < LOW_CONF_MAX_PCT
          ? "slow_hesitant"
          : avgDurationMs > FAST_RUN_MAX_MS && avgConfidencePct >= HIGH_CONF_MIN_PCT
            ? "thorough"
            : "balanced";

  return {
    measuredRuns,
    avgDurationMs,
    avgConfidencePct,
    actionableRatePct,
    fastCount,
    slowCount,
    fastAvgConfPct,
    slowAvgConfPct,
    tier,
  };
}
