export const CLUSTER_BUY_MIN_INSIDERS = 2;

export interface InsiderFilingLike {
  ticker?: string | null;
  issuerName?: string | null;
  code?: string | null;
  shares?: number | null;
  pricePerShare?: number | null;
  filedAt?: string | null;
  insider?: { name?: string | null; title?: string | null } | null;
}

export interface InsiderClusterRow {
  ticker: string;
  buyCount: number;
  sellCount: number;
  distinctBuyers: number;
  distinctSellers: number;
  totalBuyUsd: number;
  totalSellUsd: number;
  netUsd: number;
  isClusterBuy: boolean;
  latestFiledAt: string | null;
}

export interface InsiderClusterSummary {
  rows: InsiderClusterRow[];
  clusterBuyCount: number;
  totalBuyFilings: number;
  totalSellFilings: number;
  skippedTickers: number;
}

function normalizeTicker(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim().toUpperCase();
  if (trimmed.length === 0) return null;
  const colonIdx = trimmed.lastIndexOf(":");
  const bare = colonIdx >= 0 ? trimmed.slice(colonIdx + 1).trim() : trimmed;
  return bare.length > 0 ? bare : null;
}

function normalizePersonName(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim().toLowerCase().replace(/\s+/g, " ");
  return cleaned.length > 0 ? cleaned : null;
}

function computeNotionalUsd(shares: number | null | undefined, price: number | null | undefined): number {
  if (typeof shares !== "number" || typeof price !== "number") return 0;
  if (!Number.isFinite(shares) || !Number.isFinite(price) || shares <= 0 || price <= 0) return 0;
  return shares * price;
}

export function formatClusterUsdCompact(value: number): string {
  if (!Number.isFinite(value)) return "$0";
  const abs = Math.abs(value);
  const sign = value < 0 ? "-" : "";
  if (abs >= 1_000_000_000) return `${sign}$${(abs / 1_000_000_000).toFixed(2)}B`;
  if (abs >= 1_000_000) return `${sign}$${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 1_000) return `${sign}$${(abs / 1_000).toFixed(abs >= 100_000 ? 0 : 1)}K`;
  return `${sign}$${abs.toFixed(0)}`;
}

/**
 * Groups SEC Form 4 insider filings by normalized ticker to surface >=2 distinct-insider
 * cluster buys (`code === "P"`) alongside net open-market dollar activity.
 */
export function summarizeInsiderClusters(
  filings: ReadonlyArray<InsiderFilingLike>,
  minInsiders: number = CLUSTER_BUY_MIN_INSIDERS,
): InsiderClusterSummary {
  const threshold = Number.isFinite(minInsiders) && minInsiders >= 2 ? Math.floor(minInsiders) : CLUSTER_BUY_MIN_INSIDERS;
  const buckets = new Map<
    string,
    {
      buyCount: number;
      sellCount: number;
      buyers: Set<string>;
      sellers: Set<string>;
      totalBuyUsd: number;
      totalSellUsd: number;
      latestFiledAt: string | null;
      latestMs: number;
    }
  >();

  let totalBuyFilings = 0;
  let totalSellFilings = 0;
  let skippedTickers = 0;

  for (const row of filings) {
    const ticker = normalizeTicker(row?.ticker);
    if (!ticker) {
      skippedTickers += 1;
      continue;
    }
    const code = (row?.code ?? "").trim().toUpperCase();
    const isBuy = code === "P";
    const isSell = code === "S";
    if (!isBuy && !isSell) continue;

    let bucket = buckets.get(ticker);
    if (!bucket) {
      bucket = {
        buyCount: 0,
        sellCount: 0,
        buyers: new Set<string>(),
        sellers: new Set<string>(),
        totalBuyUsd: 0,
        totalSellUsd: 0,
        latestFiledAt: null,
        latestMs: Number.NEGATIVE_INFINITY,
      };
      buckets.set(ticker, bucket);
    }

    const notional = computeNotionalUsd(row?.shares, row?.pricePerShare);
    const person = normalizePersonName(row?.insider?.name);

    if (isBuy) {
      bucket.buyCount += 1;
      totalBuyFilings += 1;
      bucket.totalBuyUsd += notional;
      if (person) bucket.buyers.add(person);
    } else if (isSell) {
      bucket.sellCount += 1;
      totalSellFilings += 1;
      bucket.totalSellUsd += notional;
      if (person) bucket.sellers.add(person);
    }

    if (typeof row?.filedAt === "string" && row.filedAt.trim().length > 0) {
      const filedTrim = row.filedAt.trim();
      const ms = Date.parse(filedTrim);
      if (Number.isFinite(ms) && ms > bucket.latestMs) {
        bucket.latestMs = ms;
        bucket.latestFiledAt = filedTrim;
      } else if (bucket.latestFiledAt === null) {
        bucket.latestFiledAt = filedTrim;
      }
    }
  }

  const rows: InsiderClusterRow[] = Array.from(buckets.entries()).map(([ticker, b]) => {
    const distinctBuyers = b.buyers.size;
    return {
      ticker,
      buyCount: b.buyCount,
      sellCount: b.sellCount,
      distinctBuyers,
      distinctSellers: b.sellers.size,
      totalBuyUsd: b.totalBuyUsd,
      totalSellUsd: b.totalSellUsd,
      netUsd: b.totalBuyUsd - b.totalSellUsd,
      isClusterBuy: distinctBuyers >= threshold,
      latestFiledAt: b.latestFiledAt,
    };
  });

  rows.sort((a, b) => {
    if (a.isClusterBuy !== b.isClusterBuy) return a.isClusterBuy ? -1 : 1;
    if (b.distinctBuyers !== a.distinctBuyers) return b.distinctBuyers - a.distinctBuyers;
    if (b.totalBuyUsd !== a.totalBuyUsd) return b.totalBuyUsd - a.totalBuyUsd;
    if (b.netUsd !== a.netUsd) return b.netUsd - a.netUsd;
    return a.ticker.localeCompare(b.ticker);
  });

  return {
    rows,
    clusterBuyCount: rows.filter((r) => r.isClusterBuy).length,
    totalBuyFilings,
    totalSellFilings,
    skippedTickers,
  };
}
