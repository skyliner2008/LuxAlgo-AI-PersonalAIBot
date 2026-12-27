export type WhaleSizeTierId = "mega" | "block" | "sweep";
export type WhaleSizeSkew = "mega_led" | "block_led" | "sweep_led" | "mixed" | "empty";
export type WhaleTierBias = "call" | "put" | "balanced";

export const MEGA_PREMIUM_MIN_USD = 1_000_000;
export const BLOCK_PREMIUM_MIN_USD = 250_000;

export interface WhaleTierEventLike {
  right?: string | null;
  contract?: string | null;
  premium?: number | null;
}

export interface WhaleSizeTierBucket {
  id: WhaleSizeTierId;
  count: number;
  totalPremiumUsd: number;
  callPremiumUsd: number;
  putPremiumUsd: number;
  sharePct: number;
  bias: WhaleTierBias;
}

export interface WhaleSizeTierSummary {
  totalEvents: number;
  totalPremiumUsd: number;
  dominantTier: WhaleSizeTierId | null;
  megaSharePct: number;
  buckets: WhaleSizeTierBucket[];
  skew: WhaleSizeSkew;
}

const OCC_RIGHT_REGEX = /\d{6}([CP])\d{6,}/i;

function resolveRight(ev: WhaleTierEventLike): "call" | "put" | null {
  const r = typeof ev.right === "string" ? ev.right.trim().toLowerCase() : "";
  if (r === "c" || r === "call" || r === "calls") return "call";
  if (r === "p" || r === "put" || r === "puts") return "put";
  const m = OCC_RIGHT_REGEX.exec(typeof ev.contract === "string" ? ev.contract.trim() : "");
  if (m?.[1]) {
    return m[1].toUpperCase() === "C" ? "call" : "put";
  }
  return null;
}

function classifyTier(premiumUsd: number): WhaleSizeTierId {
  if (premiumUsd >= MEGA_PREMIUM_MIN_USD) return "mega";
  if (premiumUsd >= BLOCK_PREMIUM_MIN_USD) return "block";
  return "sweep";
}

function biasOf(callUsd: number, putUsd: number): WhaleTierBias {
  const sum = callUsd + putUsd;
  if (sum <= 0) return "balanced";
  const callShare = callUsd / sum;
  if (callShare >= 0.6) return "call";
  if (callShare <= 0.4) return "put";
  return "balanced";
}

/**
 * Pure TS institutional order-size tier & directional conviction summary for
 * `IntelligenceTab`'s whale options flow (`mega >=$1M`, `block $250K-$1M`,
 * `sweep <$250K`) with OCC contract fallback parsing for call/put skew.
 */
export function computeWhaleSizeTiers(
  events: readonly WhaleTierEventLike[] | null | undefined,
): WhaleSizeTierSummary {
  const order: WhaleSizeTierId[] = ["mega", "block", "sweep"];
  const safeEvents = Array.isArray(events) ? events : [];
  const acc = new Map<
    WhaleSizeTierId,
    { count: number; total: number; call: number; put: number }
  >(order.map((id) => [id, { count: 0, total: 0, call: 0, put: 0 }]));

  let totalEvents = 0;
  let totalPremiumUsd = 0;

  for (const ev of safeEvents) {
    if (!ev) continue;
    const prem =
      typeof ev.premium === "number" && Number.isFinite(ev.premium) && ev.premium > 0
        ? ev.premium
        : 0;
    if (prem <= 0) continue;

    const id = classifyTier(prem);
    const slot = acc.get(id)!;
    slot.count += 1;
    slot.total += prem;
    const right = resolveRight(ev);
    if (right === "call") slot.call += prem;
    else if (right === "put") slot.put += prem;

    totalEvents += 1;
    totalPremiumUsd += prem;
  }

  if (totalEvents === 0 || totalPremiumUsd <= 0) {
    return {
      totalEvents: 0,
      totalPremiumUsd: 0,
      dominantTier: null,
      megaSharePct: 0,
      buckets: order.map((id) => ({
        id,
        count: 0,
        totalPremiumUsd: 0,
        callPremiumUsd: 0,
        putPremiumUsd: 0,
        sharePct: 0,
        bias: "balanced",
      })),
      skew: "empty",
    };
  }

  const buckets: WhaleSizeTierBucket[] = order.map((id) => {
    const slot = acc.get(id)!;
    return {
      id,
      count: slot.count,
      totalPremiumUsd: slot.total,
      callPremiumUsd: slot.call,
      putPremiumUsd: slot.put,
      sharePct: (slot.total / totalPremiumUsd) * 100,
      bias: biasOf(slot.call, slot.put),
    };
  });

  const sortedByShare = [...buckets].sort((a, b) => b.sharePct - a.sharePct);
  const topBucket = sortedByShare[0];
  const megaSharePct = buckets[0]?.sharePct ?? 0;
  const blockSharePct = buckets[1]?.sharePct ?? 0;
  const sweepSharePct = buckets[2]?.sharePct ?? 0;

  const skew: WhaleSizeSkew =
    megaSharePct >= 50
      ? "mega_led"
      : blockSharePct >= 50
        ? "block_led"
        : sweepSharePct >= 50
          ? "sweep_led"
          : "mixed";

  return {
    totalEvents,
    totalPremiumUsd,
    dominantTier: topBucket && topBucket.count > 0 ? topBucket.id : null,
    megaSharePct,
    buckets,
    skew,
  };
}
