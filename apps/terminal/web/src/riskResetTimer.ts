export type DailyResetTier = "safe" | "caution" | "locked";

export interface DailyResetBudgetInput {
  nowMs: number;
  dailyHeadroomUsd: number;
  equity: number;
  maxRiskPerTradePct: number;
  plannedTradesRemaining?: number;
}

export interface DailyResetBudgetResult {
  msUntilUtcReset: number;
  hoursRemaining: number;
  minutesRemaining: number;
  secondsRemaining: number;
  formattedCountdown: string;
  oneRBudgetUsd: number;
  remainingTradesAt1R: number;
  perTradeCapUsd: number;
  tier: DailyResetTier;
}

const DAY_MS = 86_400_000;

function pad2(n: number): string {
  return n < 10 ? `0${n}` : String(n);
}

function finiteOr(v: unknown, fallback: number): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

/**
 * Computes deterministic UTC daily-loss reset countdown and remaining per-trade risk budget.
 */
export function computeDailyResetBudget(input: DailyResetBudgetInput): DailyResetBudgetResult {
  const nowMs = Math.max(0, finiteOr(input.nowMs, 0));
  const dailyHeadroomUsd = Math.max(0, finiteOr(input.dailyHeadroomUsd, 0));
  const equity = Math.max(0, finiteOr(input.equity, 0));
  const maxRiskPct = Math.max(0, Math.min(100, finiteOr(input.maxRiskPerTradePct, 0)));
  const planned = Math.max(1, Math.floor(finiteOr(input.plannedTradesRemaining, 3)));

  const d = new Date(nowMs);
  const nextMidnightUtc = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + 1, 0, 0, 0, 0);
  const msUntilUtcReset = Math.max(0, Math.min(DAY_MS, nextMidnightUtc - nowMs));

  const totalSec = Math.floor(msUntilUtcReset / 1000);
  const hoursRemaining = Math.floor(totalSec / 3600);
  const minutesRemaining = Math.floor((totalSec % 3600) / 60);
  const secondsRemaining = totalSec % 60;
  const formattedCountdown = `${pad2(hoursRemaining)}:${pad2(minutesRemaining)}:${pad2(secondsRemaining)}`;

  const oneRBudgetUsd = equity > 0 && maxRiskPct > 0 ? equity * (maxRiskPct / 100) : 0;
  const remainingTradesAt1R =
    dailyHeadroomUsd <= 0
      ? 0
      : oneRBudgetUsd > 0
        ? Math.floor(dailyHeadroomUsd / oneRBudgetUsd)
        : 0;
  const perTradeCapUsd = dailyHeadroomUsd / planned;

  const tier: DailyResetTier =
    dailyHeadroomUsd <= 0
      ? "locked"
      : oneRBudgetUsd > 0 && remainingTradesAt1R <= 2
        ? "caution"
        : "safe";

  return {
    msUntilUtcReset,
    hoursRemaining,
    minutesRemaining,
    secondsRemaining,
    formattedCountdown,
    oneRBudgetUsd,
    remainingTradesAt1R,
    perTradeCapUsd,
    tier,
  };
}
