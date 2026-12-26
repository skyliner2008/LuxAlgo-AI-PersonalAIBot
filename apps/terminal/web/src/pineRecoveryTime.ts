export type PineRecoveryTier =
  | "at_high"
  | "fast"
  | "moderate"
  | "prolonged"
  | "recovering"
  | "no_data";

export const RECOV_FAST_MAX_TRADES = 3;
export const RECOV_MODERATE_MAX_TRADES = 8;

export interface PineEquityPointLike {
  equity?: number | null;
  time?: number | null;
  drawdownPct?: number | null;
}

export interface PineRecoveryTimeSummary {
  totalPoints: number;
  episodeCount: number;
  recoveredEpisodes: number;
  maxUnderwaterTrades: number;
  avgRecoveryTrades: number | null;
  currentUnderwaterTrades: number;
  underwaterPct: number;
  tier: PineRecoveryTier;
}

const EPS = 1e-6;

/**
 * Pure TS equity-curve drawdown recovery-time & underwater-duration analyzer
 * for `TerminalTab`'s active PineTS strategy tearsheet.
 */
export function computePineRecoveryTime(
  equityPoints: readonly PineEquityPointLike[] | null | undefined,
): PineRecoveryTimeSummary {
  const pts = (Array.isArray(equityPoints) ? equityPoints : []).filter(
    (p): p is { equity: number; time?: number | null; drawdownPct?: number | null } =>
      !!p && typeof p.equity === "number" && Number.isFinite(p.equity),
  );

  if (pts.length < 2) {
    return {
      totalPoints: pts.length,
      episodeCount: 0,
      recoveredEpisodes: 0,
      maxUnderwaterTrades: 0,
      avgRecoveryTrades: null,
      currentUnderwaterTrades: 0,
      underwaterPct: 0,
      tier: "no_data",
    };
  }

  let peak = pts[0]!.equity;
  let activeLen = 0;
  let episodeCount = 0;
  let recoveredEpisodes = 0;
  let recoveredLenSum = 0;
  let maxUnderwaterTrades = 0;
  let totalUnderwaterPoints = 0;

  for (let i = 1; i < pts.length; i++) {
    const p = pts[i]!;
    const eq = p.equity;
    const isNewPeak = eq >= peak - EPS;
    const ddFlag =
      typeof p.drawdownPct === "number" && Number.isFinite(p.drawdownPct) && p.drawdownPct > EPS;

    if (!isNewPeak || ddFlag) {
      if (activeLen === 0) episodeCount += 1;
      activeLen += 1;
      totalUnderwaterPoints += 1;
      if (activeLen > maxUnderwaterTrades) maxUnderwaterTrades = activeLen;
    } else {
      if (activeLen > 0) {
        recoveredEpisodes += 1;
        recoveredLenSum += activeLen;
        activeLen = 0;
      }
      if (eq > peak) peak = eq;
    }
  }

  const currentUnderwaterTrades = activeLen;
  const avgRecoveryTrades =
    recoveredEpisodes > 0 ? recoveredLenSum / recoveredEpisodes : null;
  const underwaterPct = (totalUnderwaterPoints / (pts.length - 1)) * 100;

  let tier: PineRecoveryTier;
  if (episodeCount === 0) {
    tier = "at_high";
  } else if (currentUnderwaterTrades > 0) {
    tier = "recovering";
  } else if (maxUnderwaterTrades <= RECOV_FAST_MAX_TRADES && underwaterPct < 40) {
    tier = "fast";
  } else if (maxUnderwaterTrades <= RECOV_MODERATE_MAX_TRADES) {
    tier = "moderate";
  } else {
    tier = "prolonged";
  }

  return {
    totalPoints: pts.length,
    episodeCount,
    recoveredEpisodes,
    maxUnderwaterTrades,
    avgRecoveryTrades,
    currentUnderwaterTrades,
    underwaterPct,
    tier,
  };
}
