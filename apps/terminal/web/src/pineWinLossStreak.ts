export type PineStreakKind = "win" | "loss" | "flat" | "none";
export type PineStreakTier = "loss_tilt" | "hot_run" | "balanced" | "no_data";

export const LOSS_TILT_MAX_STREAK = 4;
export const LOSS_TILT_CURRENT_STREAK = 3;
export const HOT_RUN_MAX_STREAK = 4;
export const HOT_RUN_CURRENT_STREAK = 3;

const EPS = 1e-9;

export interface PineStreakTradeLike {
  status?: string | null;
  profit?: number | null;
  entryTime?: number | null;
  exitTime?: number | null;
}

export interface PineWinLossStreakSummary {
  totalClosed: number;
  wins: number;
  losses: number;
  flats: number;
  maxWinStreak: number;
  maxLossStreak: number;
  currentKind: PineStreakKind;
  currentCount: number;
  avgWinStreak: number | null;
  avgLossStreak: number | null;
  reboundSamples: number;
  reboundWins: number;
  reboundWinRatePct: number | null;
  tier: PineStreakTier;
}

function toEpochSec(raw: number | null | undefined): number | null {
  if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) return null;
  return raw > 1e12 ? raw / 1000 : raw;
}

function classifyOutcome(profit: number): "win" | "loss" | "flat" {
  if (profit > EPS) return "win";
  if (profit < -EPS) return "loss";
  return "flat";
}

/**
 * Pure TS PineTS strategy win/loss streak & post-loss rebound analyzer for
 * `TerminalTab`. Distinct from `journalStreaks.ts` (live trade journal ledger).
 * Evaluates closed backtest `res.trades` sorted chronologically by exit time
 * (falling back to entry time) using `1e-9` breakeven parity.
 */
export function computePineWinLossStreak(
  trades: readonly PineStreakTradeLike[] | null | undefined,
): PineWinLossStreakSummary {
  const empty: PineWinLossStreakSummary = {
    totalClosed: 0,
    wins: 0,
    losses: 0,
    flats: 0,
    maxWinStreak: 0,
    maxLossStreak: 0,
    currentKind: "none",
    currentCount: 0,
    avgWinStreak: null,
    avgLossStreak: null,
    reboundSamples: 0,
    reboundWins: 0,
    reboundWinRatePct: null,
    tier: "no_data",
  };

  if (!Array.isArray(trades) || trades.length === 0) return empty;

  const closed = trades
    .map((tr, idx) => {
      if ((tr?.status ?? "").toLowerCase() !== "closed") return null;
      if (typeof tr?.profit !== "number" || !Number.isFinite(tr.profit)) return null;
      const exitSec = toEpochSec(tr.exitTime);
      const entrySec = toEpochSec(tr.entryTime);
      return {
        idx,
        sortSec: exitSec ?? entrySec ?? 0,
        entrySec: entrySec ?? 0,
        kind: classifyOutcome(tr.profit),
      };
    })
    .filter(
      (
        t,
      ): t is {
        idx: number;
        sortSec: number;
        entrySec: number;
        kind: "win" | "loss" | "flat";
      } => t !== null,
    )
    .sort((a, b) => a.sortSec - b.sortSec || a.entrySec - b.entrySec || a.idx - b.idx);

  if (closed.length === 0) return empty;

  let wins = 0;
  let losses = 0;
  let flats = 0;
  let maxWinStreak = 0;
  let maxLossStreak = 0;
  let winRunCount = 0;
  let lossRunCount = 0;
  let winRunTotal = 0;
  let lossRunTotal = 0;
  let reboundSamples = 0;
  let reboundWins = 0;

  let currentKind: PineStreakKind = "none";
  let currentCount = 0;
  let prevKind: "win" | "loss" | "flat" | null = null;

  for (const tr of closed) {
    if (tr.kind === "win") wins += 1;
    else if (tr.kind === "loss") losses += 1;
    else flats += 1;

    if (prevKind === "loss") {
      reboundSamples += 1;
      if (tr.kind === "win") reboundWins += 1;
    }

    if (tr.kind === currentKind) {
      currentCount += 1;
    } else {
      if (currentKind === "win" && currentCount > 0) {
        winRunCount += 1;
        winRunTotal += currentCount;
      } else if (currentKind === "loss" && currentCount > 0) {
        lossRunCount += 1;
        lossRunTotal += currentCount;
      }
      currentKind = tr.kind;
      currentCount = 1;
    }

    if (currentKind === "win" && currentCount > maxWinStreak) {
      maxWinStreak = currentCount;
    } else if (currentKind === "loss" && currentCount > maxLossStreak) {
      maxLossStreak = currentCount;
    }

    prevKind = tr.kind;
  }

  if (currentKind === "win" && currentCount > 0) {
    winRunCount += 1;
    winRunTotal += currentCount;
  } else if (currentKind === "loss" && currentCount > 0) {
    lossRunCount += 1;
    lossRunTotal += currentCount;
  }

  const avgWinStreak = winRunCount > 0 ? winRunTotal / winRunCount : null;
  const avgLossStreak = lossRunCount > 0 ? lossRunTotal / lossRunCount : null;
  const reboundWinRatePct =
    reboundSamples > 0 ? (reboundWins / reboundSamples) * 100 : null;

  const tier: PineStreakTier =
    maxLossStreak >= LOSS_TILT_MAX_STREAK ||
    (currentKind === "loss" && currentCount >= LOSS_TILT_CURRENT_STREAK)
      ? "loss_tilt"
      : maxWinStreak >= HOT_RUN_MAX_STREAK ||
          (currentKind === "win" && currentCount >= HOT_RUN_CURRENT_STREAK)
        ? "hot_run"
        : "balanced";

  return {
    totalClosed: closed.length,
    wins,
    losses,
    flats,
    maxWinStreak,
    maxLossStreak,
    currentKind,
    currentCount,
    avgWinStreak,
    avgLossStreak,
    reboundSamples,
    reboundWins,
    reboundWinRatePct,
    tier,
  };
}
