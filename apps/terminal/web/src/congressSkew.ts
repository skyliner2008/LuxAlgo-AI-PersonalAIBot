export type CongressPartyCode = "D" | "R" | "I" | "U";
export type CongressSkewBias = "buy" | "sell" | "balanced" | "none";

export interface CongressDisclosureLike {
  side?: string | null;
  member?: { party?: string | null; name?: string | null } | null;
}

export interface CongressPartyBucket {
  party: CongressPartyCode;
  count: number;
  buys: number;
  sells: number;
  sharePct: number;
}

export interface CongressSkewSummary {
  total: number;
  buyCount: number;
  sellCount: number;
  otherSideCount: number;
  buySharePct: number;
  sellSharePct: number;
  netSkewPct: number;
  bias: CongressSkewBias;
  isBipartisanBuy: boolean;
  parties: CongressPartyBucket[];
}

const PARTY_ORDER: readonly CongressPartyCode[] = ["D", "R", "I", "U"];
const SKEW_THRESHOLD_PCT = 15;

function normalizeParty(raw: string | null | undefined): CongressPartyCode {
  if (typeof raw !== "string") return "U";
  const clean = raw.trim().toUpperCase();
  if (clean === "D" || clean.startsWith("DEM")) return "D";
  if (clean === "R" || clean.startsWith("REP")) return "R";
  if (clean === "I" || clean.startsWith("IND")) return "I";
  return "U";
}

function normalizeSide(raw: string | null | undefined): "buy" | "sell" | "other" {
  if (typeof raw !== "string") return "other";
  const clean = raw.trim().toLowerCase();
  if (clean.includes("buy") || clean.includes("purchas")) return "buy";
  if (clean.includes("sell") || clean.includes("sale")) return "sell";
  return "other";
}

/**
 * Pure TS aggregator summarizing Congress PTR disclosures by political party (`D / R / I / U`)
 * and directional buy-vs-sell skew (`netSkewPct = buySharePct - sellSharePct`).
 */
export function summarizeCongressSkew(
  disclosures: ReadonlyArray<CongressDisclosureLike>,
): CongressSkewSummary {
  const buckets = new Map<CongressPartyCode, { count: number; buys: number; sells: number }>();
  for (const code of PARTY_ORDER) {
    buckets.set(code, { count: 0, buys: 0, sells: 0 });
  }

  let total = 0;
  let buyCount = 0;
  let sellCount = 0;
  let otherSideCount = 0;

  for (const row of disclosures) {
    if (!row) continue;
    const party = normalizeParty(row.member?.party);
    const side = normalizeSide(row.side);
    const b = buckets.get(party)!;
    total += 1;
    b.count += 1;
    if (side === "buy") {
      buyCount += 1;
      b.buys += 1;
    } else if (side === "sell") {
      sellCount += 1;
      b.sells += 1;
    } else {
      otherSideCount += 1;
    }
  }

  const directionalTotal = buyCount + sellCount;
  const buySharePct = directionalTotal > 0 ? (buyCount / directionalTotal) * 100 : 0;
  const sellSharePct = directionalTotal > 0 ? (sellCount / directionalTotal) * 100 : 0;
  const netSkewPct = directionalTotal > 0 ? buySharePct - sellSharePct : 0;

  const bias: CongressSkewBias =
    directionalTotal === 0
      ? "none"
      : netSkewPct >= SKEW_THRESHOLD_PCT
        ? "buy"
        : netSkewPct <= -SKEW_THRESHOLD_PCT
          ? "sell"
          : "balanced";

  const dBuys = buckets.get("D")!.buys;
  const rBuys = buckets.get("R")!.buys;

  const parties: CongressPartyBucket[] = PARTY_ORDER.map((party) => {
    const b = buckets.get(party)!;
    return {
      party,
      count: b.count,
      buys: b.buys,
      sells: b.sells,
      sharePct: total > 0 ? (b.count / total) * 100 : 0,
    };
  }).filter((p) => p.count > 0);

  return {
    total,
    buyCount,
    sellCount,
    otherSideCount,
    buySharePct,
    sellSharePct,
    netSkewPct,
    bias,
    isBipartisanBuy: dBuys >= 1 && rBuys >= 1,
    parties,
  };
}
