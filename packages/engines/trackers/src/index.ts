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
  type SourceId,
  type SqlDriver,
} from "@luxalgo/market-trackers-core";
import { openSqlite } from "@luxalgo-ai/shared";
import { buildBaselineTrackerSeed } from "./baseline-seed.js";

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

    const { congressRows, insiderRows, contractRows, fedRows } = buildBaselineTrackerSeed(
      new Date().toISOString(),
    );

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

export * from "./news-macro-feed.js";
export * from "./congress-and-sectors.js";
