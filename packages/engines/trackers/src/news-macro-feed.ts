/**
 * Multi-Source Zero-API-Key Breaking News Aggregator + Forex Factory Economic Calendar.
 * Free live sources (all verified HTTP 200, zero paid API keys required):
 *  1. Forex Factory Economic Calendar (`nfs.faireconomy.media/ff_calendar_thisweek.json` + XML fallback)
 *  2. Yahoo Finance RSS (per-symbol headlines)
 *  3. Google News RSS (symbol/macro search)
 *  4. FXStreet RSS (Forex, Gold/XAUUSD, Central Banks)
 *  5. CoinTelegraph RSS & CoinDesk RSS (Crypto breaking news)
 *  6. CNBC Markets RSS (US Equities & Macro)
 *  7. SEC EDGAR 8-K/10-Q/10-K Submissions (US Stocks)
 */

export interface LiveNewsItem {
  id: string;
  title: string;
  link: string;
  source: string;
  publishedAt: string;
  publishedMs: number;
  tags: string[];
  symbols: string[];
  summary?: string;
}

export interface EconomicCalendarEvent {
  id: string;
  title: string;
  country: string;
  date: string;
  timestampMs: number;
  impact: "High" | "Medium" | "Low" | "Holiday";
  forecast: string;
  previous: string;
  actual: string;
  minutesUntil: number;
  isUpcomingSoon: boolean;
}

export interface EconomicCalendarSnapshot {
  fetchedAt: string;
  source: string;
  events: EconomicCalendarEvent[];
  highImpactCount: number;
  upcomingBlackout: EconomicCalendarEvent | null;
}

export interface NewsFeedSnapshot {
  fetchedAt: string;
  symbol: string;
  sourcesQueried: string[];
  sourcesOk: string[];
  items: LiveNewsItem[];
}

const USER_AGENT = "LuxAlgoAI-PersonalAIBot/1.63 (local-quant-terminal)";
const NEWS_CACHE = new Map<string, { expiresAt: number; data: NewsFeedSnapshot }>();
let CALENDAR_CACHE: { expiresAt: number; data: EconomicCalendarSnapshot } | null = null;

const CATALYST_RULES: Array<{ tag: string; re: RegExp }> = [
  { tag: "FOMC/Fed", re: /\b(fomc|fed|powell|federal reserve|rate cut|rate hike|interest rate|ecb|boj|boe)\b/i },
  { tag: "CPI/Inflation", re: /\b(cpi|pce|inflation|ppi|deflation)\b/i },
  { tag: "NFP/Jobs", re: /\b(nfp|non-?farm|payroll|unemployment|jobless|labor market)\b/i },
  { tag: "GDP/Macro", re: /\b(gdp|pmi|ism|retail sales|recession|treasury|yield|tariff)\b/i },
  { tag: "Earnings", re: /\b(earnings|eps|revenue|guidance|quarter|q[1-4]|10-q|10-k|8-k|beat|miss)\b/i },
  { tag: "ETF/SEC", re: /\b(sec|etf|spot bitcoin|approval|lawsuit|regulation|cftc)\b/i },
  { tag: "Deal/M&A", re: /\b(merger|acquir|acquisition|buyout|partnership|contract|deal)\b/i },
  { tag: "Halt/Risk", re: /\b(halt|bankrupt|hack|exploit|liquidation|crash|flash|default|warning)\b/i },
  { tag: "Gold/FX", re: /\b(gold|xau|silver|xag|dollar|dxy|eurusd|usdjpy|gbpusd|forex)\b/i },
  { tag: "Crypto", re: /\b(bitcoin|btc|ethereum|eth|solana|sol|crypto|binance|stablecoin|whale)\b/i },
];

const US_TICKER_CIK: Record<string, string> = {
  AAPL: "0000320193",
  NVDA: "0001045810",
  MSFT: "0000789019",
  TSLA: "0001318605",
  AMZN: "0001018724",
  META: "0001326801",
  GOOGL: "0001652044",
  AMD: "0000002488",
  SPY: "0000884394",
};

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function extractTag(xml: string, tag: string): string {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "i");
  const m = xml.match(re);
  return m?.[1] ? decodeXmlEntities(m[1]) : "";
}

export function classifyNewsTags(title: string, summary = ""): string[] {
  const hay = `${title} ${summary}`;
  const out: string[] = [];
  for (const rule of CATALYST_RULES) {
    if (rule.re.test(hay)) out.push(rule.tag);
  }
  return out.length > 0 ? out.slice(0, 4) : ["Market"];
}

export function parseRssItems(xml: string, source: string, relatedSymbols: string[]): LiveNewsItem[] {
  const items: LiveNewsItem[] = [];
  const matches = xml.matchAll(/<item\b[^>]*>([\s\S]*?)<\/item>/gi);
  for (const m of matches) {
    const block = m[1] ?? "";
    const title = extractTag(block, "title");
    if (!title || title.length < 6) continue;
    const link = extractTag(block, "link");
    const pubDate = extractTag(block, "pubDate") || extractTag(block, "dc:date");
    const desc = extractTag(block, "description").slice(0, 220);
    const parsedMs = pubDate ? Date.parse(pubDate) : Date.now();
    const publishedMs = Number.isFinite(parsedMs) ? parsedMs : Date.now();
    const normKey = title.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 48);
    items.push({
      id: `${source.toLowerCase()}-${normKey}`,
      title,
      link,
      source,
      publishedAt: new Date(publishedMs).toISOString(),
      publishedMs,
      tags: classifyNewsTags(title, desc),
      symbols: relatedSymbols,
      ...(desc ? { summary: desc } : {}),
    });
    if (items.length >= 15) break;
  }
  return items;
}

async function fetchTextWithTimeout(url: string, timeoutMs = 7000): Promise<string> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { "User-Agent": USER_AGENT, Accept: "application/json, application/xml, text/xml, */*" },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

function mapSymbolToFeeds(rawSymbol: string): {
  bare: string;
  yahooTicker: string;
  googleQuery: string;
  isCrypto: boolean;
  isFxOrMetal: boolean;
  usStockTicker: string | null;
} {
  const clean = rawSymbol.trim().toUpperCase();
  const bare = clean.includes(":") ? clean.slice(clean.lastIndexOf(":") + 1) : clean;
  if (bare.includes("XAU") || bare.includes("GOLD")) {
    return { bare, yahooTicker: "GC=F", googleQuery: "XAUUSD+OR+gold+price+federal+reserve", isCrypto: false, isFxOrMetal: true, usStockTicker: null };
  }
  if (bare.includes("XAG") || bare.includes("SILVER")) {
    return { bare, yahooTicker: "SI=F", googleQuery: "XAGUSD+OR+silver+price", isCrypto: false, isFxOrMetal: true, usStockTicker: null };
  }
  if (bare.endsWith("USDT") || bare.endsWith("USD") && /^(BTC|ETH|SOL|BNB|XRP|DOGE|ADA|AVAX|LINK)/.test(bare)) {
    const base = bare.replace(/USDT$|USD$/, "");
    return { bare, yahooTicker: `${base}-USD`, googleQuery: `${base}+crypto+market`, isCrypto: true, isFxOrMetal: false, usStockTicker: null };
  }
  if (/^[A-Z]{6}$/.test(bare) && /(USD|EUR|GBP|JPY|AUD|CAD|CHF|NZD)/.test(bare)) {
    return { bare, yahooTicker: `${bare}=X`, googleQuery: `${bare}+forex+central+bank`, isCrypto: false, isFxOrMetal: true, usStockTicker: null };
  }
  const usStockTicker = US_TICKER_CIK[bare] ? bare : null;
  return { bare, yahooTicker: bare, googleQuery: `${bare}+stock+earnings+news`, isCrypto: false, isFxOrMetal: false, usStockTicker };
}

export async function fetchMultiSourceNews(rawSymbol = "BTCUSDT", limit = 25, force = false): Promise<NewsFeedSnapshot> {
  const info = mapSymbolToFeeds(rawSymbol || "BTCUSDT");
  const cacheKey = info.bare;
  const now = Date.now();
  const cached = NEWS_CACHE.get(cacheKey);
  if (!force && cached && cached.expiresAt > now) {
    return { ...cached.data, items: cached.data.items.slice(0, limit) };
  }

  const tasks: Array<{ name: string; run: () => Promise<LiveNewsItem[]> }> = [
    {
      name: "YahooFinance",
      run: async () =>
        parseRssItems(
          await fetchTextWithTimeout(`https://feeds.finance.yahoo.com/rss/2.0/headline?s=${encodeURIComponent(info.yahooTicker)}&region=US&lang=en-US`),
          "YahooFinance",
          [info.bare],
        ),
    },
    {
      name: "GoogleNews",
      run: async () =>
        parseRssItems(
          await fetchTextWithTimeout(`https://news.google.com/rss/search?q=${info.googleQuery}&hl=en-US&gl=US&ceid=US:en`),
          "GoogleNews",
          [info.bare],
        ),
    },
    {
      name: "CNBC",
      run: async () =>
        parseRssItems(
          await fetchTextWithTimeout("https://search.cnbc.com/rs/search/combinedcms/view.xml?partnerId=wrss01&id=10000664"),
          "CNBC",
          ["MACRO"],
        ),
    },
  ];

  if (info.isCrypto) {
    tasks.push(
      {
        name: "CoinDesk",
        run: async () => parseRssItems(await fetchTextWithTimeout("https://www.coindesk.com/arc/outboundfeeds/rss/"), "CoinDesk", [info.bare]),
      },
      {
        name: "CoinTelegraph",
        run: async () => parseRssItems(await fetchTextWithTimeout("https://cointelegraph.com/rss"), "CoinTelegraph", [info.bare]),
      },
    );
  } else if (info.isFxOrMetal) {
    tasks.push({
      name: "FXStreet",
      run: async () => parseRssItems(await fetchTextWithTimeout("https://www.fxstreet.com/rss/news"), "FXStreet", [info.bare]),
    });
  } else {
    tasks.push({
      name: "FXStreet",
      run: async () => parseRssItems(await fetchTextWithTimeout("https://www.fxstreet.com/rss/news"), "FXStreet", ["MACRO"]),
    });
  }

  if (info.usStockTicker && US_TICKER_CIK[info.usStockTicker]) {
    const cik = US_TICKER_CIK[info.usStockTicker]!;
    tasks.push({
      name: "SEC-EDGAR",
      run: async () => {
        const raw = await fetchTextWithTimeout(`https://data.sec.gov/submissions/CIK${cik}.json`);
        const json = JSON.parse(raw) as {
          filings?: { recent?: { form?: string[]; filingDate?: string[]; accessionNumber?: string[]; primaryDocDescription?: string[] } };
        };
        const recent = json.filings?.recent;
        const forms = recent?.form ?? [];
        const dates = recent?.filingDate ?? [];
        const accs = recent?.accessionNumber ?? [];
        const descs = recent?.primaryDocDescription ?? [];
        const out: LiveNewsItem[] = [];
        for (let i = 0; i < forms.length && out.length < 6; i++) {
          const form = forms[i] ?? "";
          if (!/^(8-K|10-Q|10-K)$/i.test(form)) continue;
          const fDate = dates[i] ?? "";
          const ms = Date.parse(fDate) || Date.now();
          const accClean = (accs[i] ?? "").replace(/-/g, "");
          const title = `[SEC ${form}] ${info.usStockTicker}: ${descs[i] || `Form ${form} filed ${fDate}`}`;
          out.push({
            id: `sec-${info.usStockTicker}-${accs[i] ?? i}`,
            title,
            link: accClean ? `https://www.sec.gov/Archives/edgar/data/${Number(cik)}/${accClean}/` : "https://www.sec.gov/edgar",
            source: "SEC-EDGAR",
            publishedAt: new Date(ms).toISOString(),
            publishedMs: ms,
            tags: ["Earnings", "ETF/SEC"],
            symbols: [info.usStockTicker!],
          });
        }
        return out;
      },
    });
  }

  const settled = await Promise.allSettled(tasks.map((t) => t.run()));
  const sourcesQueried = tasks.map((t) => t.name);
  const sourcesOk: string[] = [];
  const merged: LiveNewsItem[] = [];
  const seen = new Set<string>();

  settled.forEach((res, idx) => {
    const name = tasks[idx]!.name;
    if (res.status === "fulfilled" && res.value.length > 0) {
      sourcesOk.push(name);
      for (const item of res.value) {
        const key = item.title.toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 44);
        if (seen.has(key)) continue;
        seen.add(key);
        merged.push(item);
      }
    }
  });

  merged.sort((a, b) => b.publishedMs - a.publishedMs);
  const snapshot: NewsFeedSnapshot = {
    fetchedAt: new Date(now).toISOString(),
    symbol: info.bare,
    sourcesQueried,
    sourcesOk,
    items: merged.slice(0, 60),
  };
  NEWS_CACHE.set(cacheKey, { expiresAt: now + 5 * 60_000, data: snapshot });
  return { ...snapshot, items: snapshot.items.slice(0, limit) };
}

function normalizeImpact(raw: string): EconomicCalendarEvent["impact"] {
  const s = raw.trim().toLowerCase();
  if (s === "high") return "High";
  if (s === "medium") return "Medium";
  if (s === "holiday") return "Holiday";
  return "Low";
}

export function parseForexFactoryXml(xml: string, nowMs = Date.now()): EconomicCalendarEvent[] {
  const events: EconomicCalendarEvent[] = [];
  const matches = xml.matchAll(/<event\b[^>]*>([\s\S]*?)<\/event>/gi);
  let idx = 0;
  for (const m of matches) {
    const block = m[1] ?? "";
    const title = extractTag(block, "title");
    if (!title) continue;
    const country = extractTag(block, "country").toUpperCase();
    const dateStr = extractTag(block, "date");
    const timeStr = extractTag(block, "time");
    const impact = normalizeImpact(extractTag(block, "impact"));
    const forecast = extractTag(block, "forecast");
    const previous = extractTag(block, "previous");
    const actual = extractTag(block, "actual");
    const parsedMs = Date.parse(`${dateStr} ${timeStr}`.trim());
    const tsMs = Number.isFinite(parsedMs) ? parsedMs : nowMs;
    const minutesUntil = Math.round((tsMs - nowMs) / 60_000);
    events.push({
      id: `ff-xml-${idx++}-${country}-${title.slice(0, 20)}`,
      title,
      country,
      date: new Date(tsMs).toISOString(),
      timestampMs: tsMs,
      impact,
      forecast,
      previous,
      actual,
      minutesUntil,
      isUpcomingSoon: impact === "High" && minutesUntil >= -15 && minutesUntil <= 60,
    });
  }
  return events;
}

export async function fetchForexFactoryCalendar(options?: {
  currency?: string;
  impacts?: string[];
  force?: boolean;
}): Promise<EconomicCalendarSnapshot> {
  const nowMs = Date.now();
  let base: EconomicCalendarSnapshot;

  if (!options?.force && CALENDAR_CACHE && CALENDAR_CACHE.expiresAt > nowMs) {
    base = CALENDAR_CACHE.data;
  } else {
    let events: EconomicCalendarEvent[] = [];
    let source = "ForexFactory-JSON";
    try {
      const raw = await fetchTextWithTimeout("https://nfs.faireconomy.media/ff_calendar_thisweek.json", 7000);
      const arr = JSON.parse(raw) as Array<Record<string, unknown>>;
      if (Array.isArray(arr)) {
        events = arr.map((row, idx) => {
          const title = String(row.title ?? "").trim();
          const country = String(row.country ?? "").trim().toUpperCase();
          const date = String(row.date ?? "").trim();
          const parsedMs = Date.parse(date);
          const tsMs = Number.isFinite(parsedMs) ? parsedMs : nowMs;
          const impact = normalizeImpact(String(row.impact ?? "Low"));
          const minutesUntil = Math.round((tsMs - nowMs) / 60_000);
          return {
            id: `ff-${idx}-${country}-${title.slice(0, 20)}`,
            title,
            country,
            date: new Date(tsMs).toISOString(),
            timestampMs: tsMs,
            impact,
            forecast: String(row.forecast ?? "").trim(),
            previous: String(row.previous ?? "").trim(),
            actual: String(row.actual ?? "").trim(),
            minutesUntil,
            isUpcomingSoon: impact === "High" && minutesUntil >= -15 && minutesUntil <= 60,
          };
        }).filter((e) => e.title.length > 0);
      }
    } catch {
      source = "ForexFactory-XML";
      try {
        const xml = await fetchTextWithTimeout("https://nfs.faireconomy.media/ff_calendar_thisweek.xml", 7000);
        events = parseForexFactoryXml(xml, nowMs);
      } catch {
        source = "ForexFactory-Offline";
        events = [];
      }
    }

    events.sort((a, b) => a.timestampMs - b.timestampMs);
    const upcomingBlackout =
      events.find((e) => e.impact === "High" && e.minutesUntil >= -15 && e.minutesUntil <= 60) ?? null;
    base = {
      fetchedAt: new Date(nowMs).toISOString(),
      source,
      events,
      highImpactCount: events.filter((e) => e.impact === "High").length,
      upcomingBlackout,
    };
    CALENDAR_CACHE = { expiresAt: nowMs + 10 * 60_000, data: base };
  }

  let filtered = base.events.map((e) => {
    const minutesUntil = Math.round((e.timestampMs - nowMs) / 60_000);
    return { ...e, minutesUntil, isUpcomingSoon: e.impact === "High" && minutesUntil >= -15 && minutesUntil <= 60 };
  });

  if (options?.currency && options.currency.trim() && options.currency.toUpperCase() !== "ALL") {
    const cur = options.currency.trim().toUpperCase();
    filtered = filtered.filter((e) => e.country === cur);
  }
  if (options?.impacts && options.impacts.length > 0) {
    const allowed = new Set(options.impacts.map((s) => s.trim().toLowerCase()));
    filtered = filtered.filter((e) => allowed.has(e.impact.toLowerCase()));
  }

  return {
    fetchedAt: base.fetchedAt,
    source: base.source,
    events: filtered,
    highImpactCount: filtered.filter((e) => e.impact === "High").length,
    upcomingBlackout: filtered.find((e) => e.isUpcomingSoon) ?? null,
  };
}
