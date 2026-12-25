import type { FeedMode } from "@luxalgo-ai/shared";

export interface RecentSymbolEntry {
  symbol: string;
  feedMode: FeedMode;
  pinned?: boolean;
}

export const RECENT_SYMBOLS_STORAGE_KEY = "luxalgo_recent_symbols_v1";
export const MAX_RECENT_SYMBOLS = 6;

export const DEFAULT_RECENT_SYMBOLS: readonly RecentSymbolEntry[] = [
  { symbol: "BTCUSDT", feedMode: "crypto-live" },
  { symbol: "OANDA:XAUUSD", feedMode: "tradingview" },
  { symbol: "FX:EURUSD", feedMode: "tradingview" },
  { symbol: "NASDAQ:NVDA", feedMode: "tradingview" },
];

export function shortSymbolLabel(symbol: string): string {
  const upper = symbol.trim().toUpperCase();
  const idx = upper.lastIndexOf(":");
  return idx >= 0 ? upper.slice(idx + 1) : upper;
}

export function inferFeedMode(symbol: string, fallback: FeedMode = "tradingview"): FeedMode {
  const upper = symbol.trim().toUpperCase();
  if (
    upper.startsWith("BINANCE:") ||
    upper.endsWith("USDT") ||
    upper.endsWith("BUSD") ||
    upper.endsWith("USDC")
  ) {
    return "crypto-live";
  }
  if (
    upper.startsWith("OANDA:") ||
    upper.startsWith("FX:") ||
    upper.startsWith("SET:") ||
    upper.startsWith("NASDAQ:") ||
    upper.startsWith("NYSE:") ||
    upper.startsWith("AMEX:") ||
    upper === "XAUUSD" ||
    upper === "EURUSD"
  ) {
    return "tradingview";
  }
  return fallback;
}

function sortPinnedFirst(entries: readonly RecentSymbolEntry[]): RecentSymbolEntry[] {
  const pinned: RecentSymbolEntry[] = [];
  const regular: RecentSymbolEntry[] = [];
  for (const e of entries) {
    if (e.pinned) pinned.push(e);
    else regular.push(e);
  }
  return [...pinned, ...regular];
}

export function pushRecentSymbol(
  list: readonly RecentSymbolEntry[],
  entry: RecentSymbolEntry,
  max = MAX_RECENT_SYMBOLS,
): RecentSymbolEntry[] {
  const sym = entry.symbol.trim().toUpperCase();
  if (!sym || max <= 0) return list.slice(0, Math.max(0, max));

  const existing = list.find((item) => item.symbol.trim().toUpperCase() === sym);
  const merged: RecentSymbolEntry = {
    symbol: sym,
    feedMode: entry.feedMode,
    ...(existing?.pinned || entry.pinned ? { pinned: true } : {}),
  };

  const withoutTarget = list.filter((item) => item.symbol.trim().toUpperCase() !== sym);
  const ordered = sortPinnedFirst([merged, ...withoutTarget]);
  return ordered.slice(0, max);
}

export function togglePinRecentSymbol(
  list: readonly RecentSymbolEntry[],
  symbol: string,
): RecentSymbolEntry[] {
  const sym = symbol.trim().toUpperCase();
  if (!sym) return [...list];
  const updated = list.map((item) =>
    item.symbol.trim().toUpperCase() === sym
      ? { ...item, pinned: !item.pinned }
      : item,
  );
  return sortPinnedFirst(updated);
}

export function parseStoredRecentSymbols(
  raw: string | null | undefined,
  max = MAX_RECENT_SYMBOLS,
): RecentSymbolEntry[] {
  if (!raw || !raw.trim()) return DEFAULT_RECENT_SYMBOLS.slice(0, max);
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return DEFAULT_RECENT_SYMBOLS.slice(0, max);
    const seen = new Set<string>();
    const valid: RecentSymbolEntry[] = [];
    for (const item of parsed) {
      if (!item || typeof item !== "object") continue;
      const obj = item as Record<string, unknown>;
      if (typeof obj.symbol !== "string") continue;
      const sym = obj.symbol.trim().toUpperCase();
      if (!sym || seen.has(sym)) continue;
      const mode: FeedMode =
        obj.feedMode === "crypto-live" || obj.feedMode === "tradingview" || obj.feedMode === "synthetic-us"
          ? obj.feedMode
          : inferFeedMode(sym);
      seen.add(sym);
      valid.push({
        symbol: sym,
        feedMode: mode,
        ...(obj.pinned === true ? { pinned: true } : {}),
      });
    }
    if (valid.length === 0) return DEFAULT_RECENT_SYMBOLS.slice(0, max);
    return sortPinnedFirst(valid).slice(0, max);
  } catch {
    return DEFAULT_RECENT_SYMBOLS.slice(0, max);
  }
}

export function loadRecentSymbols(): RecentSymbolEntry[] {
  try {
    if (typeof window === "undefined" || !window.localStorage) {
      return [...DEFAULT_RECENT_SYMBOLS];
    }
    return parseStoredRecentSymbols(window.localStorage.getItem(RECENT_SYMBOLS_STORAGE_KEY));
  } catch {
    return [...DEFAULT_RECENT_SYMBOLS];
  }
}

export function saveRecentSymbols(entries: readonly RecentSymbolEntry[]): void {
  try {
    if (typeof window === "undefined" || !window.localStorage) return;
    window.localStorage.setItem(RECENT_SYMBOLS_STORAGE_KEY, JSON.stringify(entries.slice(0, MAX_RECENT_SYMBOLS)));
  } catch {
    // ignore storage quota / privacy mode errors
  }
}
