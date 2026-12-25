export type TradingSessionId = "asia" | "london" | "ny";
export type WeekdayIndex = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export type WeekdayKey = "sun" | "mon" | "tue" | "wed" | "thu" | "fri" | "sat";

export interface SessionTradeLike {
  status: string;
  openedAt?: string;
  closedAt?: string;
  netPnl: number;
}

export interface SessionPerfBucket {
  session: TradingSessionId;
  hoursLabel: string;
  trades: number;
  wins: number;
  losses: number;
  breakevens: number;
  winRatePct: number | null;
  netPnl: number;
  grossProfit: number;
  grossLoss: number;
  profitFactor: number | null;
  profitFactorInfinite: boolean;
}

export interface WeekdayPerfBucket {
  weekday: WeekdayIndex;
  key: WeekdayKey;
  trades: number;
  wins: number;
  losses: number;
  breakevens: number;
  winRatePct: number | null;
  netPnl: number;
  grossProfit: number;
  grossLoss: number;
  profitFactor: number | null;
  profitFactorInfinite: boolean;
}

export interface JournalSessionsSummary {
  closedTrades: number;
  sessions: SessionPerfBucket[];
  weekdays: WeekdayPerfBucket[];
  bestSession: SessionPerfBucket | null;
  worstSession: SessionPerfBucket | null;
  bestWeekday: WeekdayPerfBucket | null;
  worstWeekday: WeekdayPerfBucket | null;
  maxAbsSessionPnl: number;
  maxAbsWeekdayPnl: number;
}

const EPS = 1e-9;

const SESSION_META: ReadonlyArray<{ session: TradingSessionId; hoursLabel: string }> = [
  { session: "asia", hoursLabel: "00–08 UTC" },
  { session: "london", hoursLabel: "08–13 UTC" },
  { session: "ny", hoursLabel: "13–24 UTC" },
];

const WEEKDAY_ORDER: ReadonlyArray<{ weekday: WeekdayIndex; key: WeekdayKey }> = [
  { weekday: 1, key: "mon" },
  { weekday: 2, key: "tue" },
  { weekday: 3, key: "wed" },
  { weekday: 4, key: "thu" },
  { weekday: 5, key: "fri" },
  { weekday: 6, key: "sat" },
  { weekday: 0, key: "sun" },
];

function parseValidMs(iso: string | undefined): number | null {
  if (typeof iso !== "string" || iso.trim().length === 0) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

export function resolveTradeEntryMs(trade: Pick<SessionTradeLike, "openedAt" | "closedAt">): number | null {
  return parseValidMs(trade.openedAt) ?? parseValidMs(trade.closedAt);
}

/**
 * Classifies a UTC timestamp into Asia (00-07:59), London (08-12:59), or New York (13-23:59).
 */
export function classifyUtcSession(iso: string | undefined): TradingSessionId | null {
  const ms = parseValidMs(iso);
  if (ms === null) return null;
  const hour = new Date(ms).getUTCHours();
  if (hour < 8) return "asia";
  if (hour < 13) return "london";
  return "ny";
}

export function classifyUtcWeekday(iso: string | undefined): WeekdayIndex | null {
  const ms = parseValidMs(iso);
  if (ms === null) return null;
  return new Date(ms).getUTCDay() as WeekdayIndex;
}

interface MutableAcc {
  trades: number;
  wins: number;
  losses: number;
  breakevens: number;
  netPnl: number;
  grossProfit: number;
  grossLoss: number;
}

function createAcc(): MutableAcc {
  return { trades: 0, wins: 0, losses: 0, breakevens: 0, netPnl: 0, grossProfit: 0, grossLoss: 0 };
}

function pushPnl(acc: MutableAcc, netPnl: number): void {
  acc.trades += 1;
  acc.netPnl += netPnl;
  if (netPnl > EPS) {
    acc.wins += 1;
    acc.grossProfit += netPnl;
  } else if (netPnl < -EPS) {
    acc.losses += 1;
    acc.grossLoss += Math.abs(netPnl);
  } else {
    acc.breakevens += 1;
  }
}

function finalizeAcc(acc: MutableAcc) {
  const profitFactorInfinite = acc.grossProfit > EPS && acc.grossLoss <= EPS;
  const profitFactor = acc.grossLoss > EPS ? acc.grossProfit / acc.grossLoss : null;
  return {
    trades: acc.trades,
    wins: acc.wins,
    losses: acc.losses,
    breakevens: acc.breakevens,
    winRatePct: acc.trades > 0 ? (acc.wins / acc.trades) * 100 : null,
    netPnl: acc.netPnl,
    grossProfit: acc.grossProfit,
    grossLoss: acc.grossLoss,
    profitFactor,
    profitFactorInfinite,
  };
}

export function computeJournalSessions(
  trades: readonly SessionTradeLike[],
): JournalSessionsSummary {
  const sessionMap = new Map<TradingSessionId, MutableAcc>();
  for (const meta of SESSION_META) sessionMap.set(meta.session, createAcc());
  const weekdayMap = new Map<WeekdayIndex, MutableAcc>();
  for (const meta of WEEKDAY_ORDER) weekdayMap.set(meta.weekday, createAcc());

  let closedTrades = 0;
  for (const tr of trades) {
    if (!tr || tr.status === "open") continue;
    if (typeof tr.netPnl !== "number" || !Number.isFinite(tr.netPnl)) continue;
    const ms = resolveTradeEntryMs(tr);
    if (ms === null) continue;

    const d = new Date(ms);
    const hour = d.getUTCHours();
    const session: TradingSessionId = hour < 8 ? "asia" : hour < 13 ? "london" : "ny";
    const weekday = d.getUTCDay() as WeekdayIndex;

    pushPnl(sessionMap.get(session)!, tr.netPnl);
    pushPnl(weekdayMap.get(weekday)!, tr.netPnl);
    closedTrades += 1;
  }

  const sessions: SessionPerfBucket[] = SESSION_META.map((meta) => ({
    session: meta.session,
    hoursLabel: meta.hoursLabel,
    ...finalizeAcc(sessionMap.get(meta.session)!),
  }));

  const weekdays: WeekdayPerfBucket[] = WEEKDAY_ORDER.map((meta) => ({
    weekday: meta.weekday,
    key: meta.key,
    ...finalizeAcc(weekdayMap.get(meta.weekday)!),
  }));

  const activeSessions = sessions.filter((s) => s.trades > 0);
  const activeWeekdays = weekdays.filter((w) => w.trades > 0);

  const pickBest = <T extends { netPnl: number }>(rows: readonly T[]): T | null =>
    rows.length === 0 ? null : rows.reduce((best, r) => (r.netPnl > best.netPnl ? r : best));
  const pickWorst = <T extends { netPnl: number }>(rows: readonly T[]): T | null =>
    rows.length === 0 ? null : rows.reduce((worst, r) => (r.netPnl < worst.netPnl ? r : worst));

  return {
    closedTrades,
    sessions,
    weekdays,
    bestSession: pickBest(activeSessions),
    worstSession: pickWorst(activeSessions),
    bestWeekday: pickBest(activeWeekdays),
    worstWeekday: pickWorst(activeWeekdays),
    maxAbsSessionPnl: Math.max(0, ...sessions.map((s) => Math.abs(s.netPnl))),
    maxAbsWeekdayPnl: Math.max(0, ...weekdays.map((w) => Math.abs(w.netPnl))),
  };
}

export function filterTradesBySessionAndWeekday<T extends SessionTradeLike>(
  trades: readonly T[],
  sessionFilter: TradingSessionId | null,
  weekdayFilter: WeekdayIndex | null,
): T[] {
  if (sessionFilter === null && weekdayFilter === null) return trades.slice();
  return trades.filter((tr) => {
    if (!tr || tr.status === "open") return false;
    const ms = resolveTradeEntryMs(tr);
    if (ms === null) return false;
    const d = new Date(ms);
    if (sessionFilter !== null) {
      const hour = d.getUTCHours();
      const s: TradingSessionId = hour < 8 ? "asia" : hour < 13 ? "london" : "ny";
      if (s !== sessionFilter) return false;
    }
    if (weekdayFilter !== null && (d.getUTCDay() as WeekdayIndex) !== weekdayFilter) {
      return false;
    }
    return true;
  });
}
