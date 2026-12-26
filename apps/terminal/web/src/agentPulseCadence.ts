export type PulseCadenceTier = "healthy" | "slow" | "stalled" | "paused" | "empty";

export interface PulseInsightLike {
  at?: string | null;
}

export interface PulseCadenceSummary {
  sampleCount: number;
  targetIntervalSec: number;
  latestAgeSec: number | null;
  avgGapSec: number | null;
  maxGapSec: number | null;
  cadenceRatio: number | null;
  tier: PulseCadenceTier;
}

export const SLOW_MULTIPLIER = 2.0;
export const STALLED_MULTIPLIER = 4.0;

/**
 * Pure TS Live-Pulse inter-arrival cadence & stall detector comparing
 * real `liveInsights[].at` arrival spacing and age against configured `pulseIntervalSec`.
 */
export function evaluatePulseCadence(
  insights: readonly PulseInsightLike[],
  targetIntervalSec = 15,
  pulseEnabled = true,
  nowMs = Date.now(),
): PulseCadenceSummary {
  const targetSec =
    typeof targetIntervalSec === "number" && Number.isFinite(targetIntervalSec) && targetIntervalSec > 0
      ? targetIntervalSec
      : 15;

  const timestamps: number[] = [];
  for (const ins of insights) {
    if (!ins || typeof ins.at !== "string" || ins.at.trim().length === 0) continue;
    const ms = Date.parse(ins.at.trim());
    if (Number.isFinite(ms)) timestamps.push(ms);
  }
  timestamps.sort((a, b) => a - b);

  const sampleCount = timestamps.length;
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  const latestAgeSec =
    sampleCount > 0 ? Math.max(0, (safeNow - timestamps[sampleCount - 1]!) / 1000) : null;

  let avgGapSec: number | null = null;
  let maxGapSec: number | null = null;
  if (sampleCount >= 2) {
    let gapSum = 0;
    let worst = 0;
    for (let i = 1; i < sampleCount; i += 1) {
      const gapSec = Math.max(0, (timestamps[i]! - timestamps[i - 1]!) / 1000);
      gapSum += gapSec;
      if (gapSec > worst) worst = gapSec;
    }
    avgGapSec = gapSum / (sampleCount - 1);
    maxGapSec = worst;
  }

  const cadenceRatio = avgGapSec !== null ? avgGapSec / targetSec : null;

  let tier: PulseCadenceTier;
  if (!pulseEnabled) {
    tier = "paused";
  } else if (sampleCount === 0 || latestAgeSec === null) {
    tier = "empty";
  } else if (latestAgeSec >= targetSec * STALLED_MULTIPLIER) {
    tier = "stalled";
  } else if (
    latestAgeSec >= targetSec * SLOW_MULTIPLIER ||
    (avgGapSec !== null && avgGapSec >= targetSec * SLOW_MULTIPLIER)
  ) {
    tier = "slow";
  } else {
    tier = "healthy";
  }

  return {
    sampleCount,
    targetIntervalSec: targetSec,
    latestAgeSec,
    avgGapSec,
    maxGapSec,
    cadenceRatio,
    tier,
  };
}

export function formatSecondsCompact(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return "—";
  if (seconds < 1) return "<1s";
  if (seconds < 60) return `${Math.round(seconds)}s`;
  if (seconds < 3600) return `${(seconds / 60).toFixed(1)}m`;
  return `${(seconds / 3600).toFixed(1)}h`;
}
