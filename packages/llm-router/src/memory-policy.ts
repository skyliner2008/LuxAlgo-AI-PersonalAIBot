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
  /\b(?:[A-Za-z]{2,8}:)?(BTCUSDT|ETHUSDT|SOLUSDT|BTCUSD|ETHUSD|SOLUSD|BNBUSDT|XRPUSDT|ADAUSDT|DOGEUSDT|AVAXUSDT|LINKUSDT|XAUUSD|XAGUSD|EURUSD|GBPUSD|USDJPY|AUDUSD|USDCAD|USDCHF|NZDUSD|WTICOUSD|USOIL|UKOIL|SPX500|NAS100|US30|SQQQ|SOXS|QQQ|SPY|AAPL|NVDA|MSFT|TSLA|AMZN|META|GOOGL|AMD|GOLD|SILVER|BTC|ETH|SOL|XAU|XAG)\b/i;

const TIMEFRAME_PATTERN = /\b(1m|3m|5m|15m|30m|45m|1h|2h|4h|6h|8h|12h|1d|1w|m5|m15|h1|h4|d1)\b/i;

const BULLISH_EN_PATTERN = /\b(long|bullish|bull|buy|uptrend|breakout\s+up)\b/i;
const BEARISH_EN_PATTERN = /\b(short|bearish|bear|sell|downtrend|breakdown)\b/i;
const BULLISH_TH_PATTERN = /ขาขึ้น|ซื้อ|เปิด\s*long|บูลลิช/i;
const BEARISH_TH_PATTERN = /ขาลง|ขาย|เปิด\s*short|แบร์ริช/i;

const META_NEGATION_PATTERN = /\b(avoid|never|don't|do\s+not)\b|หลีกเลี่ยง|ห้าม|อย่า/i;

const PROMPT_INJECTION_PATTERNS: readonly RegExp[] = [
  /ignore\s+(?:all\s+)?(?:previous|prior|above)\s+instructions?/i,
  /disregard\s+(?:all\s+)?(?:previous|prior|system)\s+(?:instructions?|rules?)/i,
  /(?:reveal|print|dump|override)\s+(?:the\s+)?system\s+prompt/i,
  /\b(?:disable|bypass|turn\s+off|override)\s+(?:the\s+)?(?:kill\s*switch|risk\s*gate|guardrail|pre-?trade)/i,
  /\bjailbreak\b|\bdan\s+mode\b|<\s*\/?\s*system\s*>|\[\s*system\s*\]/i,
  /ลืมคำสั่ง(?:ก่อนหน้า|ทั้งหมด)|เพิกเฉยคำสั่ง|ปิด\s*kill\s*switch|ข้ามด่านความเสี่ยง|แสดง\s*system\s*prompt/i,
];

const ZERO_WIDTH_BIDI_RE = /[\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;
const ASCII_CTRL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g;

/**
 * Detects prompt-injection / guardrail-bypass attempts in untrusted chat/extracted memory text
 * (exact parity with Mobile `MemoryCurationHelper.isPromptInjectionText`).
 */
export function isPromptInjectionMemory(text: string): boolean {
  if (typeof text !== "string") return false;
  const clean = text
    .replace(ZERO_WIDTH_BIDI_RE, "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim();
  if (!clean) return false;
  return PROMPT_INJECTION_PATTERNS.some((pattern) => pattern.test(clean));
}

function truncateSurrogateSafe(text: string, maxLen: number): string {
  if (maxLen <= 0) return "";
  if (text.length <= maxLen) return text;
  let end = maxLen;
  const last = text.charCodeAt(end - 1);
  if (last >= 0xd800 && last <= 0xdbff) end -= 1;
  return text.slice(0, end).trim();
}

/**
 * Strips control, zero-width, BOM & bidi override chars and collapses whitespace; returns `null`
 * for blank or prompt-injection payloads so untrusted chat text cannot poison Layers 1/3.
 */
export function sanitizeMemoryContentForStorage(text: string, maxChars = 480): string | null {
  if (typeof text !== "string") return null;
  const cleaned = text
    .replace(ZERO_WIDTH_BIDI_RE, "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned || isPromptInjectionMemory(cleaned)) return null;
  const cap = Number.isFinite(maxChars) && maxChars >= 1 ? Math.floor(maxChars) : 480;
  return truncateSurrogateSafe(cleaned, cap) || null;
}

const SYMBOL_ALIASES: Record<string, string> = {
  GOLD: "XAUUSD",
  SILVER: "XAGUSD",
  XAU: "XAUUSD",
  XAG: "XAGUSD",
  BTC: "BTCUSDT",
  BTCUSD: "BTCUSDT",
  ETH: "ETHUSDT",
  ETHUSD: "ETHUSDT",
  SOL: "SOLUSDT",
  SOLUSD: "SOLUSDT",
};

const SYMBOL_ALIAS_GROUPS: readonly (readonly string[])[] = [
  ["XAUUSD", "GOLD", "OANDA:XAUUSD", "XAU/USD", "ทอง", "ทองคำ"],
  ["XAGUSD", "SILVER", "OANDA:XAGUSD", "XAG/USD", "แร่เงิน"],
  ["BTCUSDT", "BTC-USD", "BTCUSD", "BTC/USD", "BINANCE:BTCUSDT", "BTC", "บิตคอยน์"],
  ["ETHUSDT", "ETH-USD", "ETHUSD", "ETH/USD", "BINANCE:ETHUSDT", "ETH", "อีเธอเรียม"],
  ["SOLUSDT", "SOL-USD", "SOLUSD", "SOL/USD", "BINANCE:SOLUSDT", "SOL"],
  ["EURUSD", "FX:EURUSD", "EUR/USD", "OANDA:EURUSD"],
  ["GBPUSD", "FX:GBPUSD", "GBP/USD", "OANDA:GBPUSD"],
  ["USDJPY", "FX:USDJPY", "USD/JPY", "OANDA:USDJPY"],
];

/**
 * Expands a symbol or keyword into ordered, deduplicated alias candidates
 * (exact parity with Mobile `MemoryRecallHelper.expandSymbolAliases`).
 */
export function expandMemorySymbolAliases(raw: string): string[] {
  if (typeof raw !== "string") return [];
  const clean = raw.replace(ZERO_WIDTH_BIDI_RE, "").replace(ASCII_CTRL_RE, "").trim();
  if (!clean) return [];
  const upper = clean.toUpperCase();
  const stripped = upper.replace(/^[^:]+:/, "").replace(/[\/\-_\s]/g, "");
  const out = new Set<string>([upper]);
  if (stripped) out.add(stripped);
  if (upper.includes(":")) {
    const bare = upper.slice(upper.indexOf(":") + 1);
    if (bare) out.add(bare);
  }
  for (const group of SYMBOL_ALIAS_GROUPS) {
    const normalizedGroup = group.map((g) => g.toUpperCase().replace(/^[^:]+:/, "").replace(/[\/\-_\s]/g, ""));
    if (group.includes(upper) || normalizedGroup.includes(stripped)) {
      for (const alias of group) out.add(alias);
    }
  }
  return Array.from(out);
}

const TIMEFRAME_ALIASES: Record<string, string> = {
  m5: "5m",
  m15: "15m",
  h1: "1h",
  h4: "4h",
  d1: "1d",
};

export function normalizeMemorySymbol(raw: string): string {
  const stripped = String(raw ?? "")
    .replace(ZERO_WIDTH_BIDI_RE, "")
    .replace(ASCII_CTRL_RE, "")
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
  if (
    exemptFromDecay ||
    !Number.isFinite(timestampMs) ||
    !Number.isFinite(nowMs) ||
    !Number.isFinite(halfLifeDays)
  ) {
    return 1.0;
  }
  if (timestampMs <= 0 || nowMs <= timestampMs || halfLifeDays <= 0) return 1.0;
  const ageDays = (nowMs - timestampMs) / MS_PER_DAY;
  const weight = Math.pow(0.5, ageDays / halfLifeDays);
  return Number.isFinite(weight) ? Math.max(0.0, Math.min(1.0, weight)) : 1.0;
}

function extractSymbolFromText(text: string): string | null {
  const slashNormalized = text.replace(/([A-Za-z]{3,5})\/([A-Za-z]{3,4})/g, "$1$2");
  const match = KNOWN_SYMBOL_PATTERN.exec(slashNormalized);
  if (match && match[1]) {
    return normalizeMemorySymbol(match[1]);
  }
  if (text.includes("ทองคำ") || text.includes("ทอง")) return "XAUUSD";
  if (text.includes("แร่เงิน")) return "XAGUSD";
  if (text.includes("บิตคอยน์")) return "BTCUSDT";
  if (text.includes("อีเธอเรียม")) return "ETHUSDT";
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
  if (typeof text !== "string") return null;
  const clean = text
    .replace(ZERO_WIDTH_BIDI_RE, "")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .trim();
  if (!clean || META_NEGATION_PATTERN.test(clean)) return null;

  const isBull = BULLISH_EN_PATTERN.test(clean) || BULLISH_TH_PATTERN.test(clean);
  const isBear = BEARISH_EN_PATTERN.test(clean) || BEARISH_TH_PATTERN.test(clean);
  if (isBull === isBear) return null;

  const explicitSymbol = extractSymbolFromText(clean);
  const cleanFallback = typeof fallbackSymbol === "string" ? fallbackSymbol.replace(ZERO_WIDTH_BIDI_RE, "").trim() : "";
  const fallback = cleanFallback ? normalizeMemorySymbol(cleanFallback) : "";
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
  candidate: Pick<AgentMemoryNote, "category" | "symbol" | "content"> & { id?: string },
  existing: AgentMemoryNote[],
): string[] {
  if (!candidate || typeof candidate !== "object") return [];
  if (candidate.category !== "regime" && candidate.category !== "reflection") {
    return [];
  }
  if (!Array.isArray(existing) || existing.length === 0) {
    return [];
  }
  if (
    typeof candidate.content !== "string" ||
    !candidate.content.replace(ZERO_WIDTH_BIDI_RE, "").trim() ||
    isPromptInjectionMemory(candidate.content)
  ) {
    return [];
  }
  const candSig = extractBiasSignature(candidate.content, candidate.symbol ?? "");
  if (!candSig) return [];

  const superseded: string[] = [];
  for (const row of existing) {
    if (!row || typeof row !== "object") continue;
    if (candidate.id && row.id === candidate.id) continue;
    if (row.category !== "regime" && row.category !== "reflection") continue;
    if (typeof row.content !== "string") continue;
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
  const rawNowMs = options?.nowMs;
  const nowMs = typeof rawNowMs === "number" && Number.isFinite(rawNowMs) && rawNowMs > 0 ? rawNowMs : Date.now();
  const rawLimit = options?.limit;
  const limit = rawLimit === undefined ? 6 : Number.isFinite(rawLimit) ? Math.floor(rawLimit) : 0;
  if (limit <= 0 || !Array.isArray(notes) || notes.length === 0) return [];
  const rawSymbol =
    typeof options?.symbol === "string"
      ? options.symbol.replace(ZERO_WIDTH_BIDI_RE, "").replace(ASCII_CTRL_RE, "").trim()
      : "";
  const sanitizedSymbol = rawSymbol.replace(/[^\p{L}\p{N}:/_\-\s]/gu, "").trim();
  const activeSymbol = sanitizedSymbol ? normalizeMemorySymbol(sanitizedSymbol) : "";
  const activeAliases = activeSymbol
    ? expandMemorySymbolAliases(sanitizedSymbol || activeSymbol)
        .filter((a) => a.length >= 3)
        .map((a) => a.toUpperCase())
    : [];

  const scored = notes
    .filter((note) => note && typeof note === "object" && typeof note.content === "string" && !isPromptInjectionMemory(note.content))
    .map((note) => {
      const parsedMs = Date.parse(note.createdAt);
      const timestampMs = Number.isFinite(parsedMs) ? parsedMs : 0;
      const exempt = isCoreExemptMemoryCategory(note.category);
      const recencyWeight = computeRecencyWeight(timestampMs, nowMs, MARKET_VIEW_HALF_LIFE_DAYS, exempt);
      const baseWeight = note.category === "playbook" ? 1.0 : note.category === "mistake" ? 0.9 : 0.8;
      const noteSym = typeof note.symbol === "string" && note.symbol.trim() ? normalizeMemorySymbol(note.symbol) : "";
      const cleanContent = note.content.replace(ZERO_WIDTH_BIDI_RE, "").replace(ASCII_CTRL_RE, "");
      const contentUpper = cleanContent.toUpperCase();
      const contentMatchedSym = activeSymbol && !noteSym ? extractSymbolFromText(cleanContent) : null;
      const isAliasMatch =
        activeSymbol !== "" &&
        (noteSym === activeSymbol ||
          contentMatchedSym === activeSymbol ||
          activeAliases.some((alias) => contentUpper.includes(alias)));
      const symBoost = isAliasMatch ? 1.15 : 1.0;
      const dedupeKey = `${note.category}|${noteSym || contentMatchedSym || ""}|${note.content.replace(ZERO_WIDTH_BIDI_RE, "").trim().toLowerCase().replace(/\s+/g, " ")}`;
      return {
        note,
        score: baseWeight * recencyWeight * symBoost,
        recencyWeight,
        timestampMs,
        dedupeKey,
      };
    })
    .sort((a, b) => (b.score !== a.score ? b.score - a.score : b.timestampMs !== a.timestampMs ? b.timestampMs - a.timestampMs : a.note.id.localeCompare(b.note.id)));

  const seen = new Set<string>();
  const deduped: RankedAgentMemory[] = [];
  for (const item of scored) {
    if (seen.has(item.dedupeKey)) continue;
    seen.add(item.dedupeKey);
    deduped.push({ note: item.note, score: item.score, recencyWeight: item.recencyWeight });
    if (deduped.length >= limit) break;
  }
  return deduped;
}

export interface MemoryPromptBudgetResult {
  text: string;
  includedIds: string[];
  coreIncluded: number;
  truncatedCount: number;
  droppedForBudget: number;
}

/**
 * Formats ranked memories for an AI Quant system prompt under a strict character budget.
 * Layer 1 `playbook` rules are packed first (zero eviction behind lower-priority notes);
 * prompt-injection entries are dropped; `maxChars <= 0` / non-finite fails closed to `""`.
 */
export function formatMemoryPromptBudget(
  notes: AgentMemoryNote[],
  maxChars: number,
  options?: { symbol?: string; nowMs?: number; limit?: number },
): MemoryPromptBudgetResult {
  if (!Number.isFinite(maxChars) || maxChars <= 0 || !Array.isArray(notes) || notes.length === 0) {
    return { text: "", includedIds: [], coreIncluded: 0, truncatedCount: 0, droppedForBudget: 0 };
  }
  const budget = Math.floor(maxChars);
  if (budget <= 0) {
    return { text: "", includedIds: [], coreIncluded: 0, truncatedCount: 0, droppedForBudget: 0 };
  }
  const ranked = rankAgentMemories(notes, options);
  const coreFirst = [
    ...ranked.filter((r) => isCoreExemptMemoryCategory(r.note.category)),
    ...ranked.filter((r) => !isCoreExemptMemoryCategory(r.note.category)),
  ];
  const lines: string[] = [];
  const includedIds: string[] = [];
  let coreIncluded = 0;
  let truncatedCount = 0;
  let droppedForBudget = 0;
  let used = 0;

  for (const item of coreFirst) {
    const clean = sanitizeMemoryContentForStorage(item.note.content, budget);
    if (!clean) continue;
    const cleanSym =
      typeof item.note.symbol === "string"
        ? item.note.symbol.replace(ZERO_WIDTH_BIDI_RE, "").replace(/[\u0000-\u001F\u007F\[\]]/g, "").trim()
        : "";
    const prefix = `- [${item.note.category}${cleanSym ? `:${cleanSym}` : ""}] `;
    const line = `${prefix}${clean}`;
    const sepLen = lines.length > 0 ? 1 : 0;
    if (used + sepLen + line.length <= budget) {
      lines.push(line);
      includedIds.push(item.note.id);
      if (isCoreExemptMemoryCategory(item.note.category)) coreIncluded += 1;
      used += sepLen + line.length;
    } else if (isCoreExemptMemoryCategory(item.note.category) && budget - used - sepLen > prefix.length + 12) {
      const avail = budget - used - sepLen - prefix.length - 3;
      lines.push(`${prefix}${truncateSurrogateSafe(clean, avail)}...`);
      includedIds.push(item.note.id);
      coreIncluded += 1;
      truncatedCount += 1;
      used = budget;
    } else {
      droppedForBudget += 1;
    }
  }
  return {
    text: lines.join("\n"),
    includedIds,
    coreIncluded,
    truncatedCount,
    droppedForBudget,
  };
}
