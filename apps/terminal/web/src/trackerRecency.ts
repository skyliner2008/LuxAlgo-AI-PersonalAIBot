export type RecencyTier = "fresh" | "recent" | "aged" | "unknown";

export const FRESH_MAX_DAYS = 2;
export const RECENT_MAX_DAYS = 7;
const MS_PER_DAY = 86_400_000;

export interface TrackerAgeEval {
  ageDays: number | null;
  tier: RecencyTier;
}

export interface TrackerRecencySummary {
  freshCount: number;
  recentCount: number;
  agedCount: number;
  unknownCount: number;
  avgDisclosureLagDays: number | null;
  maxDisclosureLagDays: number | null;
  lagSampleCount: number;
}

function parseDateMs(raw: string | undefined): number | null {
  if (typeof raw !== "string" || raw.trim().length === 0) return null;
  const ms = Date.parse(raw.trim());
  return Number.isFinite(ms) ? ms : null;
}

export function evaluateRecency(dateStr: string | undefined, nowMs: number): TrackerAgeEval {
  if (!Number.isFinite(nowMs) || nowMs <= 0) return { ageDays: null, tier: "unknown" };
  const ms = parseDateMs(dateStr);
  if (ms === null) return { ageDays: null, tier: "unknown" };
  const ageDays = Math.max(0, (nowMs - ms) / MS_PER_DAY);
  if (ageDays <= FRESH_MAX_DAYS) return { ageDays, tier: "fresh" };
  if (ageDays <= RECENT_MAX_DAYS) return { ageDays, tier: "recent" };
  return { ageDays, tier: "aged" };
}

export function computeDisclosureLagDays(
  filedAt: string | undefined,
  transactedAt: string | undefined,
): number | null {
  const filedMs = parseDateMs(filedAt);
  const txMs = parseDateMs(transactedAt);
  if (filedMs === null || txMs === null || filedMs < txMs) return null;
  return (filedMs - txMs) / MS_PER_DAY;
}

export function summarizeTrackerRecency(input: {
  congress: ReadonlyArray<{ filedAt?: string; transactedAt?: string }>;
  insiders: ReadonlyArray<{ filedAt?: string }>;
  nowMs: number;
}): TrackerRecencySummary {
  let freshCount = 0;
  let recentCount = 0;
  let agedCount = 0;
  let unknownCount = 0;
  let lagSum = 0;
  let lagCount = 0;
  let maxLag: number | null = null;

  const tally = (ev: TrackerAgeEval) => {
    if (ev.tier === "fresh") freshCount += 1;
    else if (ev.tier === "recent") recentCount += 1;
    else if (ev.tier === "aged") agedCount += 1;
    else unknownCount += 1;
  };

  for (const row of input.congress) {
    tally(evaluateRecency(row?.filedAt, input.nowMs));
    const lag = computeDisclosureLagDays(row?.filedAt, row?.transactedAt);
    if (lag !== null) {
      lagSum += lag;
      lagCount += 1;
      maxLag = maxLag === null ? lag : Math.max(maxLag, lag);
    }
  }
  for (const row of input.insiders) {
    tally(evaluateRecency(row?.filedAt, input.nowMs));
  }

  return {
    freshCount,
    recentCount,
    agedCount,
    unknownCount,
    avgDisclosureLagDays: lagCount > 0 ? lagSum / lagCount : null,
    maxDisclosureLagDays: maxLag,
    lagSampleCount: lagCount,
  };
}

export function formatAgeBadge(ageDays: number | null): string {
  if (ageDays === null || !Number.isFinite(ageDays)) return "—";
  return `${Math.floor(ageDays)}d`;
}
