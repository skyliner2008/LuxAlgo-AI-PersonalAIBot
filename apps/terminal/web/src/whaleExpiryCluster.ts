export type ExpiryBucketId = "0-7d" | "8-30d" | "31d+";
export type ExpirySkew = "call" | "put" | "balanced" | "none";

export interface WhaleExpiryEventLike {
  expiry?: string;
  contract?: string;
  right?: string;
  premium?: number;
}

export interface WhaleExpiryBucketRow {
  bucket: ExpiryBucketId;
  label: string;
  eventCount: number;
  totalPremiumUsd: number;
  callPremiumUsd: number;
  putPremiumUsd: number;
  callSharePct: number;
  putSharePct: number;
  shareOfFlowPct: number;
  skew: ExpirySkew;
}

export interface WhaleExpiryClusterSummary {
  buckets: WhaleExpiryBucketRow[];
  totalEvents: number;
  totalPremiumUsd: number;
  unknownCount: number;
  dominantBucket: ExpiryBucketId | null;
  nearTermSharePct: number;
  nearTermSkew: ExpirySkew;
}

const DAY_MS = 86_400_000;
const BUCKET_ORDER: readonly ExpiryBucketId[] = ["0-7d", "8-30d", "31d+"];
const BUCKET_LABELS: Record<ExpiryBucketId, string> = {
  "0-7d": "0-7D",
  "8-30d": "8-30D",
  "31d+": "31D+",
};

function toUtcMidnightMs(ms: number): number {
  const d = new Date(ms);
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

function parseExpiryMidnightMs(raw: string | undefined): number | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const isoMatch = /^(\d{4})-(\d{2})-(\d{2})/.exec(trimmed);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]);
    const day = Number(isoMatch[3]);
    if (Number.isInteger(y) && Number.isInteger(m) && Number.isInteger(day) && m >= 1 && m <= 12 && day >= 1 && day <= 31) {
      return Date.UTC(y, m - 1, day);
    }
  }
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? toUtcMidnightMs(parsed) : null;
}

function resolveOptionSide(ev: WhaleExpiryEventLike): "call" | "put" | null {
  const right = (ev.right ?? "").trim().toLowerCase();
  if (right === "c" || right === "call" || right === "calls") return "call";
  if (right === "p" || right === "put" || right === "puts") return "put";
  const occMatch = /\d{6}([CP])\d{6,}/i.exec((ev.contract ?? "").trim());
  if (occMatch?.[1]) {
    return occMatch[1].toUpperCase() === "C" ? "call" : "put";
  }
  return null;
}

function classifySkew(callPremium: number, putPremium: number): ExpirySkew {
  const total = callPremium + putPremium;
  if (total <= 0) return "none";
  const callPct = (callPremium / total) * 100;
  if (callPct >= 58) return "call";
  if (callPct <= 42) return "put";
  return "balanced";
}

/**
 * Buckets unusual options whale events by UTC days-to-expiry (`0-7D / 8-30D / 31D+`)
 * and summarizes premium share + Call/Put skew per bucket.
 */
export function clusterWhaleExpiries(
  events: readonly WhaleExpiryEventLike[],
  nowMs = Date.now(),
): WhaleExpiryClusterSummary {
  const baseMs = Number.isFinite(nowMs) ? toUtcMidnightMs(nowMs) : toUtcMidnightMs(Date.now());
  const acc = new Map<
    ExpiryBucketId,
    { eventCount: number; totalPremium: number; callPremium: number; putPremium: number }
  >();
  for (const id of BUCKET_ORDER) {
    acc.set(id, { eventCount: 0, totalPremium: 0, callPremium: 0, putPremium: 0 });
  }

  let unknownCount = 0;
  let totalEvents = 0;
  let totalPremiumUsd = 0;

  for (const ev of events) {
    const prem = typeof ev.premium === "number" && Number.isFinite(ev.premium) && ev.premium > 0 ? ev.premium : 0;
    const expMs = parseExpiryMidnightMs(ev.expiry);
    if (expMs === null) {
      unknownCount += 1;
      continue;
    }
    const dte = Math.floor((expMs - baseMs) / DAY_MS);
    if (dte < 0) {
      unknownCount += 1;
      continue;
    }
    const bucket: ExpiryBucketId = dte <= 7 ? "0-7d" : dte <= 30 ? "8-30d" : "31d+";
    const row = acc.get(bucket);
    if (!row) continue;
    row.eventCount += 1;
    row.totalPremium += prem;
    const side = resolveOptionSide(ev);
    if (side === "call") row.callPremium += prem;
    else if (side === "put") row.putPremium += prem;
    totalEvents += 1;
    totalPremiumUsd += prem;
  }

  let dominantBucket: ExpiryBucketId | null = null;
  let maxPrem = 0;
  const buckets: WhaleExpiryBucketRow[] = BUCKET_ORDER.map((id) => {
    const row = acc.get(id)!;
    if (row.totalPremium > maxPrem) {
      maxPrem = row.totalPremium;
      dominantBucket = id;
    }
    const cpTotal = row.callPremium + row.putPremium;
    const callSharePct = cpTotal > 0 ? (row.callPremium / cpTotal) * 100 : 0;
    const putSharePct = cpTotal > 0 ? (row.putPremium / cpTotal) * 100 : 0;
    return {
      bucket: id,
      label: BUCKET_LABELS[id],
      eventCount: row.eventCount,
      totalPremiumUsd: row.totalPremium,
      callPremiumUsd: row.callPremium,
      putPremiumUsd: row.putPremium,
      callSharePct,
      putSharePct,
      shareOfFlowPct: totalPremiumUsd > 0 ? (row.totalPremium / totalPremiumUsd) * 100 : 0,
      skew: classifySkew(row.callPremium, row.putPremium),
    };
  });

  const near = buckets[0];
  return {
    buckets,
    totalEvents,
    totalPremiumUsd,
    unknownCount,
    dominantBucket,
    nearTermSharePct: near?.shareOfFlowPct ?? 0,
    nearTermSkew: near?.skew ?? "none",
  };
}

export function formatPremiumCompact(usd: number): string {
  if (!Number.isFinite(usd) || usd <= 0) return "$0";
  if (usd >= 1e6) return `$${(usd / 1e6).toFixed(2)}M`;
  if (usd >= 1e3) return `$${(usd / 1e3).toFixed(0)}K`;
  return `$${Math.round(usd)}`;
}
