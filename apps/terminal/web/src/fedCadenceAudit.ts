import { evaluateRecency, type RecencyTier } from "./trackerRecency.js";

export type FedCommKind = "speech" | "minutes" | "statement" | "other";

export interface FedCommLike {
  type?: string | null;
  date?: string | null;
  speaker?: string | null;
}

export interface FedCadenceSummary {
  total: number;
  speechCount: number;
  minutesCount: number;
  statementCount: number;
  otherCount: number;
  uniqueSpeakers: number;
  topSpeaker: string | null;
  latestAgeDays: number | null;
  latestTier: RecencyTier;
  avgCadenceDays: number | null;
  last7dCount: number;
  activeWeek: boolean;
}

const MS_PER_DAY = 86_400_000;

function classifyFedType(raw: string | null | undefined): FedCommKind {
  if (typeof raw !== "string") return "other";
  const clean = raw.trim().toLowerCase();
  if (clean.includes("speech") || clean.includes("remark") || clean.includes("testimon")) return "speech";
  if (clean.includes("minute")) return "minutes";
  if (clean.includes("statement") || clean.includes("decision") || clean.includes("press")) return "statement";
  return "other";
}

/**
 * Pure TS cadence & recency audit for Federal Reserve / FOMC communications.
 * Reuses `evaluateRecency` from `trackerRecency.ts` for consistent freshness tiers.
 */
export function auditFedCadence(
  items: readonly FedCommLike[],
  nowMs = Date.now(),
): FedCadenceSummary {
  let total = 0;
  let speechCount = 0;
  let minutesCount = 0;
  let statementCount = 0;
  let otherCount = 0;
  let last7dCount = 0;

  let latestAgeDays: number | null = null;
  let latestTier: RecencyTier = "unknown";
  const speakerCounts = new Map<string, number>();
  const timestamps: number[] = [];

  for (const item of items) {
    if (!item) continue;
    total += 1;

    const kind = classifyFedType(item.type);
    if (kind === "speech") speechCount += 1;
    else if (kind === "minutes") minutesCount += 1;
    else if (kind === "statement") statementCount += 1;
    else otherCount += 1;

    const speaker = typeof item.speaker === "string" ? item.speaker.trim() : "";
    if (speaker.length > 0) {
      speakerCounts.set(speaker, (speakerCounts.get(speaker) ?? 0) + 1);
    }

    const dateStr = typeof item.date === "string" ? item.date.trim() : "";
    if (dateStr.length > 0) {
      const parsed = Date.parse(dateStr);
      if (Number.isFinite(parsed)) {
        timestamps.push(parsed);
      }
      const evalAge = evaluateRecency(dateStr, nowMs);
      if (evalAge.tier === "fresh" || evalAge.tier === "recent") {
        last7dCount += 1;
      }
      if (evalAge.ageDays !== null && (latestAgeDays === null || evalAge.ageDays < latestAgeDays)) {
        latestAgeDays = evalAge.ageDays;
        latestTier = evalAge.tier;
      }
    }
  }

  let avgCadenceDays: number | null = null;
  if (timestamps.length >= 2) {
    timestamps.sort((a, b) => a - b);
    let gapSum = 0;
    for (let i = 1; i < timestamps.length; i += 1) {
      gapSum += Math.max(0, (timestamps[i]! - timestamps[i - 1]!) / MS_PER_DAY);
    }
    avgCadenceDays = gapSum / (timestamps.length - 1);
  }

  const topSpeakerEntry = Array.from(speakerCounts.entries()).sort(
    (a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0]),
  )[0];

  return {
    total,
    speechCount,
    minutesCount,
    statementCount,
    otherCount,
    uniqueSpeakers: speakerCounts.size,
    topSpeaker: topSpeakerEntry?.[0] ?? null,
    latestAgeDays,
    latestTier,
    avgCadenceDays,
    last7dCount,
    activeWeek: last7dCount >= 2,
  };
}
