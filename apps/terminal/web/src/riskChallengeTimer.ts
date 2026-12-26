import type { SessionTradeLike } from "./journalSessions.js";

export type TradingDaysStatus = "ready" | "in_progress" | "not_started";

export interface RiskChallengeDaysInput {
  trades: readonly SessionTradeLike[];
  minTradingDays?: number;
  nowMs?: number;
  profitTargetMet?: boolean;
  consistencyPassed?: boolean;
  includeOpen?: boolean;
}

export interface RiskChallengeDaysResult {
  minTradingDays: number;
  completedDays: number;
  remainingDays: number;
  progressPct: number;
  daysMet: boolean;
  todayActive: boolean;
  lastActiveDayKey: string | null;
  activeDayKeys: string[];
  status: TradingDaysStatus;
  challengeReady: boolean;
}

function parseValidMs(iso: string | undefined): number | null {
  if (typeof iso !== "string" || iso.trim().length === 0) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

function toUtcDayKey(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/**
 * Counts distinct UTC trading days completed from journal trades vs prop-firm
 * minimum trading-day requirements (default 4 days, e.g., FTMO 4d / standard 5d).
 * Closed trades use `closedAt ?? openedAt` to stay aligned with `journalMonthly.ts`;
 * open positions use `openedAt` when `includeOpen` is true.
 */
export function evaluateChallengeTradingDays(
  input: RiskChallengeDaysInput,
): RiskChallengeDaysResult {
  const minDays =
    Number.isFinite(input.minTradingDays) && (input.minTradingDays ?? 0) >= 1
      ? Math.min(90, Math.floor(input.minTradingDays as number))
      : 4;
  const includeOpen = input.includeOpen !== false;
  const daySet = new Set<string>();

  for (const trade of input.trades) {
    const isClosed = (trade.status ?? "").toLowerCase() === "closed";
    const ms = isClosed
      ? (parseValidMs(trade.closedAt) ?? parseValidMs(trade.openedAt))
      : includeOpen
        ? parseValidMs(trade.openedAt)
        : null;
    if (ms === null) continue;
    daySet.add(toUtcDayKey(ms));
  }

  const activeDayKeys = Array.from(daySet).sort();
  const completedDays = activeDayKeys.length;
  const remainingDays = Math.max(0, minDays - completedDays);
  const progressPct = Math.min(100, (completedDays / minDays) * 100);
  const daysMet = completedDays >= minDays;
  const lastActiveDayKey = activeDayKeys[activeDayKeys.length - 1] ?? null;
  const nowKey =
    input.nowMs !== undefined && Number.isFinite(input.nowMs)
      ? toUtcDayKey(input.nowMs)
      : toUtcDayKey(Date.now());
  const todayActive = daySet.has(nowKey);
  const status: TradingDaysStatus = daysMet
    ? "ready"
    : completedDays > 0
      ? "in_progress"
      : "not_started";
  const challengeReady =
    daysMet && input.profitTargetMet === true && input.consistencyPassed === true;

  return {
    minTradingDays: minDays,
    completedDays,
    remainingDays,
    progressPct,
    daysMet,
    todayActive,
    lastActiveDayKey,
    activeDayKeys,
    status,
    challengeReady,
  };
}
