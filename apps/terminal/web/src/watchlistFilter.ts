export type WatchlistCategory = "all" | "crypto" | "fx" | "metals" | "us";
export type WatchlistAssetCategory = Exclude<WatchlistCategory, "all">;
export type WatchlistSortMode = "default" | "gainers" | "losers";

export interface WatchlistRowInput {
  symbol: string;
  assetClass?: string;
  feedMode?: string;
  exchange?: string;
  name?: string;
  price?: number | null;
  change24hPct?: number | null;
  high?: number | null;
  low?: number | null;
  pinned?: boolean;
}

export interface WatchlistRowView {
  symbol: string;
  category: WatchlistAssetCategory;
  feedMode?: string;
  price: number | null;
  change24hPct: number | null;
  rangePosPct: number | null;
  pinned: boolean;
}

const METAL_TOKENS = ["XAU", "XAG", "XPT", "XPD", "GOLD", "SILVER"];
const FX_EXACT = new Set(["EURUSD", "GBPUSD", "USDJPY", "AUDUSD", "USDCAD", "USDCHF", "NZDUSD"]);

export function classifyWatchlistCategory(row: {
  symbol: string;
  assetClass?: string;
  exchange?: string;
}): WatchlistAssetCategory {
  const sym = row.symbol.trim().toUpperCase();
  const bare = sym.includes(":") ? sym.slice(sym.lastIndexOf(":") + 1) : sym;
  const ac = (row.assetClass ?? "").trim().toLowerCase();

  if (ac === "commodity" || METAL_TOKENS.some((tok) => bare.includes(tok))) {
    return "metals";
  }
  if (
    ac === "crypto" ||
    sym.startsWith("BINANCE:") ||
    bare.endsWith("USDT") ||
    bare.endsWith("BUSD") ||
    bare.endsWith("USDC")
  ) {
    return "crypto";
  }
  if (ac === "forex" || sym.startsWith("FX:") || FX_EXACT.has(bare)) {
    return "fx";
  }
  return "us";
}

export function computeRangePositionPct(
  price: number | null | undefined,
  low: number | null | undefined,
  high: number | null | undefined,
): number | null {
  if (
    typeof price !== "number" ||
    typeof low !== "number" ||
    typeof high !== "number" ||
    !Number.isFinite(price) ||
    !Number.isFinite(low) ||
    !Number.isFinite(high) ||
    high <= low
  ) {
    return null;
  }
  const pct = ((price - low) / (high - low)) * 100;
  return Math.max(0, Math.min(100, pct));
}

function toView(row: WatchlistRowInput): WatchlistRowView {
  const price = typeof row.price === "number" && Number.isFinite(row.price) && row.price > 0 ? row.price : null;
  const change24hPct =
    typeof row.change24hPct === "number" && Number.isFinite(row.change24hPct) ? row.change24hPct : null;
  return {
    symbol: row.symbol.trim().toUpperCase(),
    category: classifyWatchlistCategory(row),
    ...(row.feedMode ? { feedMode: row.feedMode } : {}),
    price,
    change24hPct,
    rangePosPct: computeRangePositionPct(price, row.low, row.high),
    pinned: Boolean(row.pinned),
  };
}

export function countWatchlistByCategory(
  rows: readonly WatchlistRowInput[],
): Record<WatchlistCategory, number> {
  const counts: Record<WatchlistCategory, number> = {
    all: 0,
    crypto: 0,
    fx: 0,
    metals: 0,
    us: 0,
  };
  for (const raw of rows) {
    if (!raw || !raw.symbol?.trim()) continue;
    counts.all += 1;
    counts[classifyWatchlistCategory(raw)] += 1;
  }
  return counts;
}

export function filterAndSortWatchlist(
  rows: readonly WatchlistRowInput[],
  category: WatchlistCategory,
  sortMode: WatchlistSortMode,
): WatchlistRowView[] {
  const mapped = rows
    .filter((r) => Boolean(r && r.symbol?.trim()))
    .map(toView)
    .filter((r) => category === "all" || r.category === category);

  if (sortMode === "default") {
    const pinned: WatchlistRowView[] = [];
    const regular: WatchlistRowView[] = [];
    for (const item of mapped) {
      if (item.pinned) pinned.push(item);
      else regular.push(item);
    }
    return [...pinned, ...regular];
  }

  return mapped.slice().sort((a, b) => {
    const av = a.change24hPct;
    const bv = b.change24hPct;
    if (av === null && bv === null) return a.symbol.localeCompare(b.symbol);
    if (av === null) return 1;
    if (bv === null) return -1;
    if (av !== bv) {
      return sortMode === "gainers" ? bv - av : av - bv;
    }
    return a.symbol.localeCompare(b.symbol);
  });
}
