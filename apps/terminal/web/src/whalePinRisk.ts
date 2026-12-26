export type WhalePinRiskTier = "high_pin" | "moderate" | "dispersed" | "empty";

export const PIN_HIGH_SHARE_PCT = 40;
export const PIN_MODERATE_SHARE_PCT = 20;
export const NEAR_SPOT_BAND_PCT = 3.0;

export interface WhalePinEventLike {
  expiry?: string | null;
  strike?: number | null;
  contract?: string | null;
  premium?: number | null;
}

export interface WhalePinRiskSummary {
  totalEvents: number;
  totalPremiumUsd: number;
  distinctPairs: number;
  topExpiry: string | null;
  topStrike: number | null;
  topPremiumUsd: number;
  topEventCount: number;
  pinSharePct: number;
  distFromSpotPct: number | null;
  nearSpotPremiumUsd: number;
  nearSpotSharePct: number;
  tier: WhalePinRiskTier;
}

const OCC_STRIKE_REGEX = /(\d{6})([CP])(\d{8})$/i;

function resolveStrike(ev: WhalePinEventLike): number | null {
  if (typeof ev.strike === "number" && Number.isFinite(ev.strike) && ev.strike > 0) {
    return ev.strike;
  }
  const contract = typeof ev.contract === "string" ? ev.contract.trim() : "";
  const m = OCC_STRIKE_REGEX.exec(contract);
  if (m?.[3]) {
    const val = Number(m[3]) / 1000;
    return Number.isFinite(val) && val > 0 ? val : null;
  }
  return null;
}

function resolveExpiry(ev: WhalePinEventLike): string | null {
  if (typeof ev.expiry === "string" && ev.expiry.trim().length > 0) {
    return ev.expiry.trim().slice(0, 10);
  }
  const contract = typeof ev.contract === "string" ? ev.contract.trim() : "";
  const m = OCC_STRIKE_REGEX.exec(contract);
  if (m?.[1]) {
    const raw = m[1];
    return `20${raw.slice(0, 2)}-${raw.slice(2, 4)}-${raw.slice(4, 6)}`;
  }
  return null;
}

/**
 * Pure TS whale strike/expiry gamma-pin concentration & near-spot magnet
 * detector for `IntelligenceTab`. Complements `whaleExpiryCluster` (DTE buckets)
 * by pinpointing the exact top `(expiry, strike)` magnet notional.
 */
export function computeWhalePinRisk(
  events: readonly WhalePinEventLike[] | null | undefined,
  spotPrice?: number | null,
): WhalePinRiskSummary {
  const safeEvents = Array.isArray(events) ? events : [];
  const validSpot =
    typeof spotPrice === "number" && Number.isFinite(spotPrice) && spotPrice > 0
      ? spotPrice
      : null;

  const pairMap = new Map<
    string,
    { expiry: string; strike: number; premium: number; count: number }
  >();
  let totalEvents = 0;
  let totalPremiumUsd = 0;
  let nearSpotPremiumUsd = 0;

  for (const ev of safeEvents) {
    if (!ev) continue;
    const prem =
      typeof ev.premium === "number" && Number.isFinite(ev.premium) && ev.premium > 0
        ? ev.premium
        : 0;
    const strike = resolveStrike(ev);
    const expiry = resolveExpiry(ev);
    if (prem <= 0 || strike === null || expiry === null) continue;

    const key = `${expiry}|${strike}`;
    const slot = pairMap.get(key) ?? { expiry, strike, premium: 0, count: 0 };
    slot.premium += prem;
    slot.count += 1;
    pairMap.set(key, slot);

    totalEvents += 1;
    totalPremiumUsd += prem;
    if (validSpot !== null) {
      const distPct = Math.abs((strike - validSpot) / validSpot) * 100;
      if (distPct <= NEAR_SPOT_BAND_PCT) {
        nearSpotPremiumUsd += prem;
      }
    }
  }

  if (totalEvents === 0 || totalPremiumUsd <= 0 || pairMap.size === 0) {
    return {
      totalEvents: 0,
      totalPremiumUsd: 0,
      distinctPairs: 0,
      topExpiry: null,
      topStrike: null,
      topPremiumUsd: 0,
      topEventCount: 0,
      pinSharePct: 0,
      distFromSpotPct: null,
      nearSpotPremiumUsd: 0,
      nearSpotSharePct: 0,
      tier: "empty",
    };
  }

  let top = Array.from(pairMap.values())[0]!;
  for (const entry of pairMap.values()) {
    if (
      entry.premium > top.premium ||
      (entry.premium === top.premium && entry.expiry < top.expiry)
    ) {
      top = entry;
    }
  }

  const pinSharePct = (top.premium / totalPremiumUsd) * 100;
  const nearSpotSharePct =
    validSpot !== null ? (nearSpotPremiumUsd / totalPremiumUsd) * 100 : 0;
  const distFromSpotPct =
    validSpot !== null ? ((top.strike - validSpot) / validSpot) * 100 : null;

  let tier: WhalePinRiskTier;
  if (pinSharePct >= PIN_HIGH_SHARE_PCT || nearSpotSharePct >= 50) {
    tier = "high_pin";
  } else if (pinSharePct >= PIN_MODERATE_SHARE_PCT || nearSpotSharePct >= 25) {
    tier = "moderate";
  } else {
    tier = "dispersed";
  }

  return {
    totalEvents,
    totalPremiumUsd,
    distinctPairs: pairMap.size,
    topExpiry: top.expiry,
    topStrike: top.strike,
    topPremiumUsd: top.premium,
    topEventCount: top.count,
    pinSharePct,
    distFromSpotPct,
    nearSpotPremiumUsd,
    nearSpotSharePct,
    tier,
  };
}
