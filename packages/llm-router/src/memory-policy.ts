import type { AgentMemoryNote } from "./types.js";

export const MARKET_VIEW_HALF_LIFE_DAYS = 7.0;
const MS_PER_DAY = 86_400_000.0;

export type MemoryDirectionalBias = "LONG" | "SHORT";

export interface MemoryBiasSignature {
  symbol: string;
  timeframe: string;
  key: string;
  bias: MemoryDirectionalBias;
}

const KNOWN_SYMBOL_PATTERN =
  /\b(?:[A-Za-z]{2,8}:)?(BTCUSDT|ETHUSDT|SOLUSDT|BNBUSDT|XRPUSDT|ADAUSDT|DOGEUSDT|AVAXUSDT|LINKUSDT|XAUUSD|XAGUSD|EURUSD|GBPUSD|USDJPY|AUDUSD|USDCAD|USDCHF|NZDUSD|WTICOUSD|USOIL|UKOIL|SPX500|NAS100|US30|SQQQ|SOXS|QQQ|SPY|AAPL|NVDA|MSFT|TSLA|AMZN|META|GOOGL|AMD|GOLD|BTC|ETH|SOL|XAU|XAG)\b/i;

const TIMEFRAME_PATTERN = /\b(1m|3m|5m|15m|30m|45m|1h|2h|4h|6h|8h|12h|1d|1w|m5|m15|h1|h4|d1)\b/i;

const BULLISH_EN_PATTERN = /\b(long|bullish|bull|buy|uptrend|breakout\s+up)\b/i;
const BEARISH_EN_PATTERN = /\b(short|bearish|bear|sell|downtrend|breakdown)\b/i;
const BULLISH_TH_PATTERN = /ขาขึ้น|ซื้อ|เปิด\s*long|บูลลิช/i;
const BEARISH_TH_PATTERN = /ขาลง|ขาย|เปิด\s*short|แบร์ริช/i;

const META_NEGATION_PATTERN = /\b(avoid|never|don't|do\s+not)\b|หลีกเลี่ยง|ห้าม|อย่า/i;

const SYMBOL_ALIASES: Record<string, string> = {
  GOLD: "XAUUSD",
  XAU: "XAUUSD",
  XAG: "XAGUSD",
  BTC: "BTCUSDT",
  ETH: "ETHUSDT",
  SOL: "SOLUSDT",
};

const TIMEFRAME_ALIASES: Record<string, string> = {
  m5: "5m",
  m15: "15m",
  h1: "1h",
  h4: "4h",
  d1: "1d",
};

export function normalizeMemorySymbol(raw: string): string {
  const stripped = raw
    .trim()
    .toUpperCase()
    .replace(/^[^:]+:/, "")
    .replace(/[\/\-_\s]/g, "");
  return SYMBOL_ALIASES[stripped] ?? stripped;
}

export function isCoreExemptMemoryCategory(category: AgentMemoryNote["category"]): boolean {
  return category === "playbook";
}

/**
 * Exponential time-decay recency weight (exact parity with Mobile `MemoryCurationHelper.computeRecencyWeight`):
 *  - Returns 1.0 when exempt (Layer 1 Core Identity / Playbook rules), invalid timestamp, or future/now timestamp.
 *  - Otherwise returns `0.5^(ageDays / halfLifeDays)` clamped to `[0.0, 1.0]`.
 */
export function computeRecencyWeight(
  timestampMs: number,
  nowMs: number,
  halfLifeDays = MARKET_VIEW_HALF_LIFE_DAYS,
  exemptFromDecay = false,
): number {
  if (exemptFromDecay || !Number.isFinite(timestampMs) || !Number.isFinite(nowMs)) return 1.0;
  if (timestampMs <= 0 || nowMs <= timestampMs || halfLifeDays <= 0) return 1.0;
  const ageDays = (nowMs - timestampMs) / MS_PER_DAY;
  const weight = Math.pow(0.5, ageDays / halfLifeDays);
  return Math.max(0.0, Math.min(1.0, weight));
}

function extractSymbolFromText(text: string): string | null {
  const slashNormalized = text.replace(/([A-Za-z]{3,5})\/([A-Za-z]{3,4})/g, "$1$2");
  const match = KNOWN_SYMBOL_PATTERN.exec(slashNormalized);
  if (match && match[1]) {
    return normalizeMemorySymbol(match[1]);
  }
  if (text.includes("ทองคำ") || text.includes("ทอง")) {
    return "XAUUSD";
  }
  return null;
}

function extractTimeframeFromText(text: string): string {
  const match = TIMEFRAME_PATTERN.exec(text);
  if (!match || !match[1]) return "ANY";
  const raw = match[1].toLowerCase();
  return TIMEFRAME_ALIASES[raw] ?? raw;
}

/**
 * Extracts canonical `(symbol, timeframe, bias)` signature from EN/TH market-view memory text.
 * Returns null for ambiguous, mixed (both bull & bear), negated meta-rules, or symbol-less notes.
 */
export function extractBiasSignature(text: string, fallbackSymbol = ""): MemoryBiasSignature | null {
  const clean = text.trim();
  if (!clean || META_NEGATION_PATTERN.test(clean)) return null;

  const isBull = BULLISH_EN_PATTERN.test(clean) || BULLISH_TH_PATTERN.test(clean);
  const isBear = BEARISH_EN_PATTERN.test(clean) || BEARISH_TH_PATTERN.test(clean);
  if (isBull === isBear) return null;

  const explicitSymbol = extractSymbolFromText(clean);
  const fallback = fallbackSymbol.trim() ? normalizeMemorySymbol(fallbackSymbol) : "";
  const symbol = explicitSymbol ?? fallback;
  if (!symbol) return null;

  const timeframe = extractTimeframeFromText(clean);
  const bias: MemoryDirectionalBias = isBull ? "LONG" : "SHORT";
  return {
    symbol,
    timeframe,
    key: `${symbol}|${timeframe}`,
    bias,
  };
}

/**
 * Identifies existing mutable memory notes (`regime` / `reflection`) whose directional bias
 * directly contradicts `candidate` for the same `(symbol, timeframe)` key.
 * Playbook and mistake rules are never auto-superseded.
 */
export function findSupersededMemoryIds(
  candidate: Pick<AgentMemoryNote, "category" | "symbol" | "content">,
  existing: AgentMemoryNote[],
): string[] {
  if (candidate.category !== "regime" && candidate.category !== "reflection") {
    return [];
  }
  const candSig = extractBiasSignature(candidate.content, candidate.symbol ?? "");
  if (!candSig) return [];

  const superseded: string[] = [];
  for (const row of existing) {
    if (row.category !== "regime" && row.category !== "reflection") continue;
    const rowSig = extractBiasSignature(row.content, row.symbol ?? "");
    if (rowSig && rowSig.key === candSig.key && rowSig.bias !== candSig.bias) {
      superseded.push(row.id);
    }
  }
  return superseded;
}

export interface RankedAgentMemory {
  note: AgentMemoryNote;
  score: number;
  recencyWeight: number;
}

/**
 * Ranks AgentMemoryNote entries with recency weighting (`7d` half-life for market views;
 * zero decay for `playbook` rules) and a modest bonus for matching the active symbol.
 */
export function rankAgentMemories(
  notes: AgentMemoryNote[],
  options?: { symbol?: string; nowMs?: number; limit?: number },
): RankedAgentMemory[] {
  const nowMs = options?.nowMs ?? Date.now();
  const limit = options?.limit ?? 6;
  const activeSymbol = options?.symbol?.trim() ? normalizeMemorySymbol(options.symbol) : "";

  return notes
    .map((note) => {
      const parsedMs = Date.parse(note.createdAt);
      const timestampMs = Number.isFinite(parsedMs) ? parsedMs : 0;
      const exempt = isCoreExemptMemoryCategory(note.category);
      const recencyWeight = computeRecencyWeight(timestampMs, nowMs, MARKET_VIEW_HALF_LIFE_DAYS, exempt);
      const baseWeight = note.category === "playbook" ? 1.0 : note.category === "mistake" ? 0.9 : 0.8;
      const noteSym = note.symbol?.trim() ? normalizeMemorySymbol(note.symbol) : "";
      const symBoost = activeSymbol && noteSym === activeSymbol ? 1.15 : 1.0;
      return {
        note,
        score: baseWeight * recencyWeight * symBoost,
        recencyWeight,
        timestampMs,
      };
    })
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : b.timestampMs - a.timestampMs))
    .slice(0, Math.max(0, limit))
    .map(({ note, score, recencyWeight }) => ({ note, score, recencyWeight }));
}
