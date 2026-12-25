export type PayoutTrackTier = "passed" | "close" | "building" | "underwater";

export interface PayoutTrackerInput {
  startingEquity: number;
  currentEquity: number;
  profitTargetPct: number;
  maxHeadroomUsd: number;
  payoutSplitPct?: number;
}

export interface PayoutTrackerResult {
  startingEquity: number;
  currentEquity: number;
  targetUsd: number;
  targetEquity: number;
  netProfitUsd: number;
  progressPct: number;
  barPct: number;
  remainingToTargetUsd: number;
  estimatedPayoutUsd: number;
  bufferToTargetRatio: number;
  passed: boolean;
  tier: PayoutTrackTier;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, v));
}

function safeNum(v: unknown, fallback = 0): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

export function computePayoutTracker(input: PayoutTrackerInput): PayoutTrackerResult {
  const startingEquity = safeNum(input.startingEquity) > 0 ? safeNum(input.startingEquity) : 100_000;
  const currentEquity = safeNum(input.currentEquity, startingEquity);
  const profitTargetPct = safeNum(input.profitTargetPct) > 0 ? clamp(safeNum(input.profitTargetPct), 0.5, 100) : 10;
  const maxHeadroomUsd = Math.max(0, safeNum(input.maxHeadroomUsd));
  const payoutSplitPct = clamp(safeNum(input.payoutSplitPct, 80), 0, 100);

  const targetUsd = startingEquity * (profitTargetPct / 100);
  const targetEquity = startingEquity + targetUsd;
  const netProfitUsd = currentEquity - startingEquity;
  const rawProgress = targetUsd > 0 ? (netProfitUsd / targetUsd) * 100 : 0;
  const progressPct = clamp(rawProgress, -100, 200);
  const barPct = clamp(progressPct, 0, 100);
  const remainingToTargetUsd = Math.max(0, targetUsd - netProfitUsd);
  const passed = targetUsd > 0 && netProfitUsd >= targetUsd - 1e-6;
  const estimatedPayoutUsd = netProfitUsd > 0 ? netProfitUsd * (payoutSplitPct / 100) : 0;
  const bufferToTargetRatio = targetUsd > 0 ? maxHeadroomUsd / targetUsd : 0;

  const tier: PayoutTrackTier = passed
    ? "passed"
    : progressPct >= 60
      ? "close"
      : netProfitUsd >= 0
        ? "building"
        : "underwater";

  return {
    startingEquity,
    currentEquity,
    targetUsd,
    targetEquity,
    netProfitUsd,
    progressPct,
    barPct,
    remainingToTargetUsd,
    estimatedPayoutUsd,
    bufferToTargetRatio,
    passed,
    tier,
  };
}
