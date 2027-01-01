/**
 * US House Clerk Live Congress Disclosure Tracker ("Pelosi Tracker") + Sector Rotation Map.
 * Inspired by:
 *  - Jakeschincariol/day-trader-skill (`trader-pelosi` — House Clerk public PTR ZIP index)
 *  - heysanjeevv/market-lab (`web/sector.html` — Sector Relative Strength Map)
 * Pure Node built-in `node:zlib` ZIP extraction (zero external dependencies).
 */
import { inflateRawSync } from "node:zlib";

export interface CongressPtrFiling {
  docId: string;
  member: string;
  prefix: string;
  stateDistrict: string;
  filingType: string;
  filingDate: string;
  year: number;
  pdfUrl: string;
}

export interface CongressLiveSnapshot {
  fetchedAt: string;
  year: number;
  source: string;
  totalFilings: number;
  filings: CongressPtrFiling[];
}

export interface SectorQuoteInput {
  symbol: string;
  price: number;
  changePct: number;
  assetClass?: string;
}

export interface SectorGroupSummary {
  sector: string;
  count: number;
  avgChangePct: number;
  relativeStrength: number;
  advancers: number;
  decliners: number;
  leader: { symbol: string; changePct: number } | null;
  laggard: { symbol: string; changePct: number } | null;
  members: Array<{ symbol: string; price: number; changePct: number }>;
}

export interface SectorRotationSnapshot {
  computedAt: string;
  benchmarkAvgPct: number;
  sectors: SectorGroupSummary[];
}

const USER_AGENT = "LuxAlgoAI-PersonalAIBot/1.63 (local-quant-terminal)";
let PTR_CACHE: { expiresAt: number; data: CongressLiveSnapshot } | null = null;

/**
 * Minimal pure-JS ZIP entry extractor (supports STORE=0 and DEFLATE=8) for the official
 * House Clerk `{YEAR}FD.zip` archive containing `{YEAR}FD.xml` / `{YEAR}FD.txt`.
 */
export function extractZipTextEntry(zipBuf: Buffer, extMatch = ".xml"): string | null {
  let offset = 0;
  while (offset + 30 <= zipBuf.length) {
    const sig = zipBuf.readUInt32LE(offset);
    if (sig !== 0x04034b50) break;
    const method = zipBuf.readUInt16LE(offset + 8);
    const compSize = zipBuf.readUInt32LE(offset + 18);
    const nameLen = zipBuf.readUInt16LE(offset + 26);
    const extraLen = zipBuf.readUInt16LE(offset + 28);
    const nameStart = offset + 30;
    const name = zipBuf.subarray(nameStart, nameStart + nameLen).toString("utf8");
    const dataStart = nameStart + nameLen + extraLen;
    if (compSize > 0 && dataStart + compSize <= zipBuf.length) {
      if (name.toLowerCase().endsWith(extMatch)) {
        const rawData = zipBuf.subarray(dataStart, dataStart + compSize);
        if (method === 0) return rawData.toString("utf8");
        if (method === 8) return inflateRawSync(rawData).toString("utf8");
      }
      offset = dataStart + compSize;
    } else {
      break;
    }
  }
  return null;
}

function xmlField(block: string, tag: string): string {
  const m = block.match(new RegExp(`<${tag}>([\\s\\S]*?)<\\/${tag}>`, "i"));
  return (m?.[1] ?? "").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();
}

export function parseHousePtrXml(xml: string, year: number): CongressPtrFiling[] {
  const filings: CongressPtrFiling[] = [];
  const matches = xml.matchAll(/<Member>([\s\S]*?)<\/Member>/gi);
  for (const m of matches) {
    const b = m[1] ?? "";
    const filingType = xmlField(b, "FilingType");
    if (filingType !== "P") continue; // Periodic Transaction Report (stock/options trades)
    const docId = xmlField(b, "DocID");
    if (!docId) continue;
    const first = xmlField(b, "First");
    const last = xmlField(b, "Last");
    const prefix = xmlField(b, "Prefix");
    const stateDst = xmlField(b, "StateDst");
    const filingDate = xmlField(b, "FilingDate");
    filings.push({
      docId,
      member: `${first} ${last}`.trim(),
      prefix,
      stateDistrict: stateDst,
      filingType,
      filingDate,
      year,
      pdfUrl: `https://disclosures-clerk.house.gov/public_disc/ptr-pdfs/${year}/${docId}.pdf`,
    });
  }
  filings.sort((a, b) => Date.parse(b.filingDate) - Date.parse(a.filingDate));
  return filings;
}

export async function fetchLiveCongressPtrs(options?: {
  member?: string;
  limit?: number;
  force?: boolean;
}): Promise<CongressLiveSnapshot> {
  const now = Date.now();
  const limit = Math.max(1, Math.min(100, options?.limit ?? 30));
  let base: CongressLiveSnapshot;

  if (!options?.force && PTR_CACHE && PTR_CACHE.expiresAt > now) {
    base = PTR_CACHE.data;
  } else {
    const currentYear = new Date().getUTCFullYear();
    const candidateYears = [currentYear, currentYear - 1, 2026];
    let filings: CongressPtrFiling[] = [];
    let usedYear = currentYear;
    let source = "HouseClerk-PTR";

    for (const yr of [...new Set(candidateYears)]) {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 8000);
      try {
        const res = await fetch(`https://disclosures-clerk.house.gov/public_disc/financial-pdfs/${yr}FD.zip`, {
          signal: ctrl.signal,
          headers: { "User-Agent": USER_AGENT },
        });
        if (!res.ok) continue;
        const buf = Buffer.from(await res.arrayBuffer());
        const xml = extractZipTextEntry(buf, ".xml");
        if (xml) {
          const parsed = parseHousePtrXml(xml, yr);
          if (parsed.length > 0) {
            filings = parsed;
            usedYear = yr;
            break;
          }
        }
      } catch {
        // try previous year
      } finally {
        clearTimeout(timer);
      }
    }

    if (filings.length === 0) source = "HouseClerk-Unavailable";
    base = {
      fetchedAt: new Date(now).toISOString(),
      year: usedYear,
      source,
      totalFilings: filings.length,
      filings,
    };
    PTR_CACHE = { expiresAt: now + 15 * 60_000, data: base };
  }

  let list = base.filings;
  if (options?.member && options.member.trim()) {
    const q = options.member.trim().toLowerCase();
    list = list.filter(
      (f) => f.member.toLowerCase().includes(q) || f.stateDistrict.toLowerCase().includes(q),
    );
  }
  return {
    ...base,
    filings: list.slice(0, limit),
  };
}

export function classifySector(symbol: string, assetClass?: string): string {
  const s = symbol.trim().toUpperCase();
  const bare = s.includes(":") ? s.slice(s.lastIndexOf(":") + 1) : s;
  if (s.startsWith("SET:")) return "Thailand SET";
  if (/^(XAU|XAG|GOLD|SILVER|GC|SI)/.test(bare)) return "Precious Metals";
  if (/(BTC|ETH|SOL|BNB|XRP|DOGE|ADA|AVAX|LINK|SUI|TON)/.test(bare) || assetClass === "crypto") return "Crypto Majors";
  if (/^(EUR|GBP|USD|JPY|AUD|CAD|CHF|NZD)[A-Z]{3}$/.test(bare) || assetClass === "forex") return "Forex Majors";
  if (/^(NVDA|AMD|TSM|AVGO|INTC|QCOM|MU)$/.test(bare)) return "US Semis & AI";
  if (/^(AAPL|MSFT|GOOGL|GOOG|AMZN|META|TSLA|NFLX)$/.test(bare)) return "US Mega-Tech";
  if (/^(SPY|QQQ|DIA|IWM|SPX|NDX|NAS100|US30)/.test(bare)) return "Global Indices";
  return "Global Equities";
}

export function buildSectorRotationMap(quotes: SectorQuoteInput[]): SectorRotationSnapshot {
  const valid = quotes.filter((q) => q.symbol && Number.isFinite(q.price) && q.price > 0 && Number.isFinite(q.changePct));
  const benchmarkAvgPct =
    valid.length > 0 ? valid.reduce((acc, q) => acc + q.changePct, 0) / valid.length : 0;

  const grouped = new Map<string, SectorQuoteInput[]>();
  for (const q of valid) {
    const sec = classifySector(q.symbol, q.assetClass);
    const list = grouped.get(sec) ?? [];
    list.push(q);
    grouped.set(sec, list);
  }

  const sectors: SectorGroupSummary[] = [];
  for (const [sector, list] of grouped.entries()) {
    const sorted = [...list].sort((a, b) => b.changePct - a.changePct);
    const avg = sorted.reduce((acc, q) => acc + q.changePct, 0) / sorted.length;
    const advancers = sorted.filter((q) => q.changePct > 0.02).length;
    const decliners = sorted.filter((q) => q.changePct < -0.02).length;
    sectors.push({
      sector,
      count: sorted.length,
      avgChangePct: Math.round(avg * 100) / 100,
      relativeStrength: Math.round((avg - benchmarkAvgPct) * 100) / 100,
      advancers,
      decliners,
      leader: sorted[0] ? { symbol: sorted[0].symbol, changePct: Math.round(sorted[0].changePct * 100) / 100 } : null,
      laggard: sorted[sorted.length - 1]
        ? { symbol: sorted[sorted.length - 1]!.symbol, changePct: Math.round(sorted[sorted.length - 1]!.changePct * 100) / 100 }
        : null,
      members: sorted.map((m) => ({
        symbol: m.symbol,
        price: m.price,
        changePct: Math.round(m.changePct * 100) / 100,
      })),
    });
  }

  sectors.sort((a, b) => b.relativeStrength - a.relativeStrength);
  return {
    computedAt: new Date().toISOString(),
    benchmarkAvgPct: Math.round(benchmarkAvgPct * 100) / 100,
    sectors,
  };
}
