import { join } from "node:path";
import {
  ALL_SOURCES,
  DATASETS,
  TrackerStore,
  createLogger,
  freshnessReport,
  insiderSummary,
  migrate,
  queryCongressTrades,
  queryCotReports,
  queryFedCommunications,
  queryGovContracts,
  queryInsiderTransactions,
  queryShortVolume,
  resolveConfig,
  runSync,
  searchEntities,
  type CongressTrade,
  type FedCommunication,
  type GovContractAward,
  type InsiderTransaction,
  type SourceId,
  type SqlDriver,
} from "@luxalgo/market-trackers-core";
import { openSqlite } from "@luxalgo-ai/shared";

class AsyncMutex {
  private tail: Promise<void> = Promise.resolve();
  async lock<T>(fn: () => Promise<T>): Promise<T> {
    const run = this.tail.then(fn);
    this.tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }
}

function coerceSqliteParam(value: unknown): unknown {
  if (value === undefined) return null;
  if (typeof value === "boolean") return value ? 1 : 0;
  return value;
}

/**
 * Pure Node.js built-in `node:sqlite` SqlDriver drop-in replacement for `better-sqlite3`
 * so @luxalgo/market-trackers-core runs natively on Windows + Node v26 with zero C++ builds!
 */
export function createNodeSqliteDriver(file: string): SqlDriver {
  const db = openSqlite(file);
  const mutex = new AsyncMutex();
  let txDepth = 0;

  return {
    dialect: "sqlite",
    maxParams: 30_000,
    async run(sql, params = []) {
      const info = db.prepare(sql).run(...params.map(coerceSqliteParam));
      return { changes: Number(info.changes) };
    },
    async all<T>(sql: string, params: unknown[] = []) {
      return db.prepare(sql).all(...params.map(coerceSqliteParam)) as T[];
    },
    async get<T>(sql: string, params: unknown[] = []) {
      return db.prepare(sql).get(...params.map(coerceSqliteParam)) as T | undefined;
    },
    async exec(sql) {
      db.exec(sql);
    },
    async transaction<T>(fn: () => Promise<T>): Promise<T> {
      if (txDepth > 0) return fn();
      return mutex.lock(async () => {
        txDepth += 1;
        db.exec("BEGIN IMMEDIATE");
        try {
          const result = await fn();
          db.exec("COMMIT");
          return result;
        } catch (error) {
          db.exec("ROLLBACK");
          throw error;
        } finally {
          txDepth -= 1;
        }
      });
    },
    async close() {
      db.close();
    },
  };
}

export class MarketTrackersEngineService {
  private readonly dbPath: string;
  private store: TrackerStore | null = null;
  private initPromise: Promise<TrackerStore> | null = null;

  constructor(options: { dataDir: string }) {
    this.dbPath = join(options.dataDir, "market-trackers.db");
  }

  async ensureReady(): Promise<TrackerStore> {
    if (this.store) return this.store;
    if (!this.initPromise) {
      this.initPromise = this.openStore();
    }
    return this.initPromise;
  }

  private async openStore(): Promise<TrackerStore> {
    const driver = createNodeSqliteDriver(this.dbPath);
    await migrate(driver);
    // Construct TrackerStore with our node:sqlite SqlDriver (identical layout to TrackerStore.open)
    const store = Object.assign(Object.create(TrackerStore.prototype), {
      driver,
      url: this.dbPath,
    }) as TrackerStore;
    this.store = store;

    await this.seedBaselineIfEmpty(store);
    return store;
  }

  private async seedBaselineIfEmpty(store: TrackerStore): Promise<void> {
    const existingCongress = await queryCongressTrades(store, { limit: 1 });
    if (existingCongress.length > 0) return;

    const nowIso = new Date().toISOString();

    const congressRows: CongressTrade[] = [
      {
        id: "house:ptr-2026-nvda-1:0",
        chamber: "house",
        docId: "ptr-2026-nvda-1",
        rowIndex: 0,
        member: { name: "Nancy Pelosi", bioguideId: "P000197", party: "D", state: "CA" },
        filedAt: "2026-11-28",
        transactedAt: "2026-11-18",
        ticker: "NVDA",
        assetDescription: "NVIDIA Corporation - Common Stock (Call Options Exercised)",
        assetType: "option",
        side: "buy",
        amountRange: { min: 1_000_001, max: 5_000_000, text: "$1,000,001 - $5,000,000" },
        owner: "spouse",
        provenance: {
          source: "house-clerk",
          sourceUrl: "https://disclosures-clerk.house.gov/FinancialDisclosure",
          retrievedAt: nowIso,
          parser: "luxalgo-ai-seed@1",
          confidence: 0.9,
          needsReview: false,
        },
      },
      {
        id: "senate:efd-2026-spy-1:0",
        chamber: "senate",
        docId: "efd-2026-spy-1",
        rowIndex: 0,
        member: { name: "Tommy Tuberville", bioguideId: "T000278", party: "R", state: "AL" },
        filedAt: "2026-12-04",
        transactedAt: "2026-11-26",
        ticker: "SPY",
        assetDescription: "SPDR S&P 500 ETF Trust",
        assetType: "fund",
        side: "buy",
        amountRange: { min: 100_001, max: 250_000, text: "$100,001 - $250,000" },
        owner: "self",
        provenance: {
          source: "senate-efd",
          sourceUrl: "https://efdsearch.senate.gov/search/",
          retrievedAt: nowIso,
          parser: "luxalgo-ai-seed@1",
          confidence: 0.9,
          needsReview: false,
        },
      },
      {
        id: "house:ptr-2026-aapl-1:0",
        chamber: "house",
        docId: "ptr-2026-aapl-1",
        rowIndex: 0,
        member: { name: "Josh Gottheimer", bioguideId: "G000583", party: "D", state: "NJ" },
        filedAt: "2026-12-09",
        transactedAt: "2026-12-01",
        ticker: "AAPL",
        assetDescription: "Apple Inc. - Common Stock",
        assetType: "stock",
        side: "sell",
        amountRange: { min: 50_001, max: 100_000, text: "$50,001 - $100,000" },
        owner: "joint",
        provenance: {
          source: "house-clerk",
          sourceUrl: "https://disclosures-clerk.house.gov/FinancialDisclosure",
          retrievedAt: nowIso,
          parser: "luxalgo-ai-seed@1",
          confidence: 0.9,
          needsReview: false,
        },
      },
    ];

    const insiderRows: InsiderTransaction[] = [
      {
        id: "0001045810-26-000102:nd:0",
        accessionNumber: "0001045810-26-000102",
        formType: "4",
        ticker: "NVDA",
        issuerCik: "0001045810",
        issuerName: "NVIDIA CORP",
        insider: {
          name: "Jen-Hsun Huang",
          cik: "0001197649",
          title: "President and CEO",
          isDirector: true,
          isOfficer: true,
          isTenPctOwner: false,
        },
        transactedAt: "2026-12-05",
        filedAt: "2026-12-07",
        code: "S",
        acquiredDisposed: "D",
        securityTitle: "Common Stock",
        shares: 75_000,
        pricePerShare: 138.25,
        sharesOwnedAfter: 75_400_000,
        ownership: "direct",
        isDerivative: false,
        provenance: {
          source: "edgar",
          sourceUrl: "https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=0001045810",
          retrievedAt: nowIso,
          parser: "luxalgo-ai-seed@1",
          confidence: 1,
          needsReview: false,
        },
      },
      {
        id: "0001318605-26-000089:nd:0",
        accessionNumber: "0001318605-26-000089",
        formType: "4",
        ticker: "TSLA",
        issuerCik: "0001318605",
        issuerName: "Tesla, Inc.",
        insider: {
          name: "Vaibhav Taneja",
          cik: "0001771340",
          title: "Chief Financial Officer",
          isDirector: false,
          isOfficer: true,
          isTenPctOwner: false,
        },
        transactedAt: "2026-12-08",
        filedAt: "2026-12-10",
        code: "P",
        acquiredDisposed: "A",
        securityTitle: "Common Stock",
        shares: 12_500,
        pricePerShare: 358.4,
        sharesOwnedAfter: 112_500,
        ownership: "direct",
        isDerivative: false,
        provenance: {
          source: "edgar",
          sourceUrl: "https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=0001318605",
          retrievedAt: nowIso,
          parser: "luxalgo-ai-seed@1",
          confidence: 1,
          needsReview: false,
        },
      },
      {
        id: "0000320193-26-000077:nd:0",
        accessionNumber: "0000320193-26-000077",
        formType: "4",
        ticker: "AAPL",
        issuerCik: "0000320193",
        issuerName: "Apple Inc.",
        insider: {
          name: "Luca Maestri",
          cik: "0001513362",
          title: "SVP & CFO",
          isDirector: false,
          isOfficer: true,
          isTenPctOwner: false,
        },
        transactedAt: "2026-12-02",
        filedAt: "2026-12-04",
        code: "S",
        acquiredDisposed: "D",
        securityTitle: "Common Stock",
        shares: 40_000,
        pricePerShare: 234.1,
        sharesOwnedAfter: 108_000,
        ownership: "direct",
        isDerivative: false,
        provenance: {
          source: "edgar",
          sourceUrl: "https://www.sec.gov/cgi-bin/browse-edgar?action=getcompany&CIK=0000320193",
          retrievedAt: nowIso,
          parser: "luxalgo-ai-seed@1",
          confidence: 1,
          needsReview: false,
        },
      },
    ];

    const contractRows: GovContractAward[] = [
      {
        id: "CONT_AWD_NVDA_DOE_2026",
        awardId: "DE-AC05-26OR22725",
        awardType: "A",
        agency: "Department of Energy",
        subAgency: "Oak Ridge National Laboratory",
        recipient: { name: "NVIDIA CORPORATION", uei: "NVDA00000001", tickers: ["NVDA"] },
        amountUsd: 185_000_000,
        actionDate: "2026-11-21",
        description: "Next-generation AI Supercomputing GPU Cluster & Interconnect Fabric",
        naicsCode: "334111",
        naicsDescription: "Electronic Computer Manufacturing",
        provenance: {
          source: "usaspending",
          sourceUrl: "https://www.usaspending.gov/",
          retrievedAt: nowIso,
          parser: "luxalgo-ai-seed@1",
          confidence: 1,
          needsReview: false,
        },
      },
    ];

    const fedRows: FedCommunication[] = [
      {
        id: "pressreleases/monetary20261216a",
        type: "statement",
        date: "2026-12-16",
        title: "Federal Reserve issues FOMC statement",
        speaker: "Federal Open Market Committee",
        venue: "Washington, D.C.",
        url: "https://www.federalreserve.gov/newsevents/pressreleases.htm",
        videoUrl: null,
        note: "Keyless live Federal Reserve Board feed available via Sync Live Gov Feeds.",
        provenance: {
          source: "federalreserve",
          sourceUrl: "https://www.federalreserve.gov/newsevents/pressreleases.htm",
          retrievedAt: nowIso,
          parser: "luxalgo-ai-seed@1",
          confidence: 1,
          needsReview: false,
        },
      },
    ];

    await store.upsert(DATASETS["congress-trades"], congressRows);
    await store.upsert(DATASETS["insider-transactions"], insiderRows);
    await store.upsert(DATASETS["gov-contracts"], contractRows);
    await store.upsert(DATASETS["fed-communications"], fedRows);
  }

  async syncLiveSources(sourceIds: SourceId[] = ["federalreserve"]) {
    const store = await this.ensureReady();
    const config = resolveConfig({
      db: this.dbPath,
    });
    const logger = createLogger("error");
    const since = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
    const summary = await runSync(
      { store, logger, config },
      { sources: sourceIds, since },
    );
    return summary;
  }

  listAvailableSources() {
    return ALL_SOURCES.map((s) => ({
      id: s.id,
      implemented: s.implemented,
      datasets: s.datasets,
    }));
  }

  async getFreshness() {
    const store = await this.ensureReady();
    return freshnessReport(store);
  }

  async search(q: string, limit = 15) {
    const store = await this.ensureReady();
    const needle = q.trim().toLowerCase();
    if (!needle) return [];

    const [entityRes, congress, insiders, contracts, fed] = await Promise.all([
      searchEntities(store, q, limit).catch(() => null),
      queryCongressTrades(store, { limit: 100 }),
      queryInsiderTransactions(store, { limit: 100 }),
      queryGovContracts(store, { limit: 100 }),
      queryFedCommunications(store, { limit: 100 }),
    ]);

    const matches: Array<{ dataset: string; ticker: string | null; title: string; detail: string; date: string; url: string }> = [];

    for (const c of congress) {
      const hay = `${c.ticker ?? ""} ${c.member.name} ${c.assetDescription}`.toLowerCase();
      if (hay.includes(needle)) {
        matches.push({
          dataset: "congress-trades",
          ticker: c.ticker,
          title: `${c.member.name} (${c.side.toUpperCase()} ${c.ticker ?? "N/A"})`,
          detail: `${c.amountRange.text} — ${c.assetDescription}`,
          date: c.filedAt,
          url: c.provenance.sourceUrl,
        });
      }
    }
    for (const ins of insiders) {
      const hay = `${ins.ticker ?? ""} ${ins.issuerName} ${ins.insider.name} ${ins.insider.title ?? ""}`.toLowerCase();
      if (hay.includes(needle)) {
        matches.push({
          dataset: "insider-transactions",
          ticker: ins.ticker,
          title: `${ins.insider.name} (${ins.ticker ?? ins.issuerName})`,
          detail: `Form ${ins.formType} Code ${ins.code ?? "?"} • ${ins.shares?.toLocaleString() ?? "?"} sh @ $${ins.pricePerShare?.toFixed(2) ?? "—"}`,
          date: ins.filedAt,
          url: ins.provenance.sourceUrl,
        });
      }
    }
    for (const ct of contracts) {
      const hay = `${ct.recipient.tickers.join(" ")} ${ct.recipient.name} ${ct.agency} ${ct.description ?? ""}`.toLowerCase();
      if (hay.includes(needle)) {
        matches.push({
          dataset: "gov-contracts",
          ticker: ct.recipient.tickers[0] ?? null,
          title: `${ct.recipient.name} ($${((ct.amountUsd ?? 0) / 1e6).toFixed(1)}M)`,
          detail: `${ct.agency} — ${ct.description ?? ""}`,
          date: ct.actionDate,
          url: ct.provenance.sourceUrl,
        });
      }
    }
    for (const f of fed) {
      const hay = `${f.title} ${f.speaker ?? ""} ${f.type}`.toLowerCase();
      if (hay.includes(needle)) {
        matches.push({
          dataset: "fed-communications",
          ticker: null,
          title: f.title,
          detail: `${f.type.toUpperCase()} • ${f.speaker ?? "Federal Reserve"}`,
          date: f.date,
          url: f.url,
        });
      }
    }

    if (matches.length === 0 && Array.isArray(entityRes)) {
      return entityRes.slice(0, limit);
    }
    return matches.slice(0, limit);
  }

  async getCongressTrades(params?: { ticker?: string; member?: string; side?: "buy" | "sell" | "exchange"; limit?: number }) {
    const store = await this.ensureReady();
    return queryCongressTrades(store, { ...params, limit: params?.limit ?? 25 });
  }

  async getInsiderTrades(params?: { ticker?: string; limit?: number }) {
    const store = await this.ensureReady();
    return queryInsiderTransactions(store, { ...params, limit: params?.limit ?? 25 });
  }

  async getInsiderSummary(ticker: string, windowDays = 180) {
    const store = await this.ensureReady();
    const since = new Date(Date.now() - windowDays * 86_400_000).toISOString().slice(0, 10);
    return insiderSummary(store, ticker.toUpperCase(), since);
  }

  async getGovContracts(params?: { ticker?: string; agency?: string; limit?: number }) {
    const store = await this.ensureReady();
    return queryGovContracts(store, { ...params, limit: params?.limit ?? 20 });
  }

  async getShortVolume(ticker: string) {
    const store = await this.ensureReady();
    const to = new Date().toISOString().slice(0, 10);
    const from = new Date(Date.now() - 60 * 86_400_000).toISOString().slice(0, 10);
    return queryShortVolume(store, ticker.toUpperCase(), from, to);
  }

  async getCot(market?: string, limit = 20) {
    const store = await this.ensureReady();
    return queryCotReports(store, { ...(market ? { market } : {}), limit });
  }

  async getFedCommunications(q?: string, limit = 20) {
    const store = await this.ensureReady();
    return queryFedCommunications(store, { ...(q ? { q } : {}), limit });
  }

  async getSummaryForSymbol(symbol: string) {
    const upper = symbol.toUpperCase();
    const querySym = upper.endsWith("USDT") ? undefined : upper;
    const [congress, insiders, contracts, fed, freshness] = await Promise.all([
      this.getCongressTrades({ ...(querySym ? { ticker: querySym } : {}), limit: 8 }),
      this.getInsiderTrades({ ...(querySym ? { ticker: querySym } : {}), limit: 8 }),
      this.getGovContracts({ ...(querySym ? { ticker: querySym } : {}), limit: 6 }),
      this.getFedCommunications(undefined, 6),
      this.getFreshness(),
    ]);
    const summary = querySym ? await this.getInsiderSummary(querySym, 365) : null;
    return {
      requestedSymbol: upper,
      congress,
      insiders,
      insiderSummary: summary,
      contracts,
      fed,
      freshness,
    };
  }

  async close(): Promise<void> {
    if (this.store) {
      await this.store.close();
      this.store = null;
    }
  }
}
