import { cpSync, existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  Store,
  configSchema,
  describeRegistry,
  freshness,
  loadPresets,
  runPreset,
  runQuery,
  syncSymbols,
  type EdgeStatsConfig,
  type Preset,
  type PresetRunResult,
  type QueryResult,
} from "@luxalgo/edge-stats";

export interface EdgeStatsEngineOptions {
  dataDir: string;
  repoRoot?: string;
}

export class EdgeStatsEngineService {
  private readonly storeDir: string;
  private readonly upstreamDir: string;
  private readonly config: EdgeStatsConfig;
  private store: Store | null = null;
  private presets: Preset[] = [];
  private initPromise: Promise<void> | null = null;
  private ready = false;
  private initError: string | null = null;

  constructor(options: EdgeStatsEngineOptions) {
    this.storeDir = join(options.dataDir, "edge-stats");
    this.upstreamDir = options.repoRoot
      ? join(options.repoRoot, "repos", "edge-stats")
      : resolve(import.meta.dirname, "../../../../repos/edge-stats");

    // 4 ready-to-query symbols spanning Equities & Crypto (zero API keys!)
    // Uses fast deterministic 1m sessions (2024-01-02 -> 2024-09-30 ~190 sessions) so boot stays snappy
    // while exceeding minN.warn (30) across all 42 presets!
    this.config = configSchema.parse({
      dataDir: this.storeDir,
      minN: { warn: 30, refuse: 10 },
      recencyWindow: 120,
      symbols: [
        {
          symbol: "NVDA",
          adapter: "synthetic",
          assetClass: "equity",
          exchange: "NYSE",
          defaultSession: "rth",
          adapterOptions: { profile: "equity", seed: 101, from: "2024-01-02", to: "2024-09-30", startPrice: 135 },
        },
        {
          symbol: "SPY",
          adapter: "synthetic",
          assetClass: "equity",
          exchange: "NYSE",
          defaultSession: "rth",
          adapterOptions: { profile: "equity", seed: 202, from: "2024-01-02", to: "2024-09-30", startPrice: 590 },
        },
        {
          symbol: "BTCUSDT",
          adapter: "synthetic",
          assetClass: "equity",
          exchange: "NYSE",
          defaultSession: "rth",
          adapterOptions: { profile: "equity", seed: 303, from: "2024-01-02", to: "2024-09-30", startPrice: 46000 },
        },
        {
          symbol: "ETHUSDT",
          adapter: "synthetic",
          assetClass: "equity",
          exchange: "NYSE",
          defaultSession: "rth",
          adapterOptions: { profile: "equity", seed: 404, from: "2024-01-02", to: "2024-09-30", startPrice: 3400 },
        },
      ],
    });
  }

  private copyStaticAssets(): void {
    mkdirSync(this.storeDir, { recursive: true });
    const srcCalendar = join(this.upstreamDir, "data", "holidays");
    const dstCalendar = join(this.storeDir, "calendar");
    if (existsSync(srcCalendar) && !existsSync(dstCalendar)) {
      cpSync(srcCalendar, dstCalendar, { recursive: true });
    }
    const srcEvents = join(this.upstreamDir, "data", "events");
    const dstEvents = join(this.storeDir, "events");
    if (existsSync(srcEvents) && !existsSync(dstEvents)) {
      cpSync(srcEvents, dstEvents, { recursive: true });
    }
    const srcPresets = join(this.upstreamDir, "presets");
    const dstPresets = join(this.storeDir, "presets");
    if (existsSync(srcPresets) && !existsSync(dstPresets)) {
      cpSync(srcPresets, dstPresets, { recursive: true });
    }
    this.presets = loadPresets(dstPresets);
  }

  async ensureReady(): Promise<Store> {
    if (this.store && this.ready) return this.store;
    if (!this.initPromise) {
      this.initPromise = this.initialize().catch((err) => {
        this.initError = err instanceof Error ? err.message : String(err);
        this.initPromise = null;
        throw err;
      });
    }
    await this.initPromise;
    return this.store!;
  }

  private async initialize(): Promise<void> {
    this.copyStaticAssets();
    const store = await Store.open(this.storeDir);
    this.store = store;

    const report = await freshness(store, this.config);
    const needsSync = report.symbols.some((s) => s.lastBarMs === null);
    if (needsSync) {
      await syncSymbols(store, this.config, { log: () => {} });
    }
    this.ready = true;
    this.initError = null;
  }

  /** Starts background initialization without blocking HTTP boot. */
  warmInBackground(): void {
    void this.ensureReady().catch(() => {
      // Captured in initError for status inspection
    });
  }

  getStatus(): {
    ready: boolean;
    error: string | null;
    presetCount: number;
    symbols: string[];
  } {
    if (this.presets.length === 0) {
      try {
        this.copyStaticAssets();
      } catch {
        // ignore
      }
    }
    return {
      ready: this.ready,
      error: this.initError,
      presetCount: this.presets.length,
      symbols: this.config.symbols.map((s) => s.symbol),
    };
  }

  listPresets(category?: string): Preset[] {
    if (this.presets.length === 0) {
      this.copyStaticAssets();
    }
    if (!category) return this.presets;
    return this.presets.filter((p) => p.category.toLowerCase() === category.toLowerCase());
  }

  getRegistry() {
    return describeRegistry();
  }

  resolveConfiguredSymbol(symbol: string): string {
    const upper = symbol.toUpperCase();
    if (this.config.symbols.some((s) => s.symbol === upper)) return upper;
    return upper.endsWith("USDT") ? "BTCUSDT" : "NVDA";
  }

  async getFreshness() {
    const store = await this.ensureReady();
    return freshness(store, this.config);
  }

  async runQueryDsl(params: {
    symbol: string;
    dsl: string;
    groupBy?: string;
    since?: string;
    until?: string;
    sessionsLimit?: number;
    force?: boolean;
  }): Promise<QueryResult> {
    const store = await this.ensureReady();
    const symbol = this.resolveConfiguredSymbol(params.symbol);
    return runQuery(store, this.config, {
      symbol,
      dsl: params.dsl,
      ...(params.groupBy ? { groupBy: params.groupBy } : {}),
      ...(params.since ? { since: params.since } : {}),
      ...(params.until ? { until: params.until } : {}),
      sessionsLimit: params.sessionsLimit ?? 15,
      force: params.force ?? false,
    });
  }

  async runPresetById(params: {
    presetId: string;
    symbol: string;
    params?: Record<string, number | string>;
    groupBy?: string;
    force?: boolean;
  }): Promise<PresetRunResult> {
    const store = await this.ensureReady();
    const symbol = this.resolveConfiguredSymbol(params.symbol);
    return runPreset(store, this.config, this.presets, {
      presetId: params.presetId,
      symbol,
      params: params.params ?? {},
      ...(params.groupBy ? { groupBy: params.groupBy } : {}),
      sessionsLimit: 10,
      force: params.force ?? false,
    });
  }

  async sync(symbols?: string[]) {
    const store = await this.ensureReady();
    return syncSymbols(store, this.config, {
      ...(symbols && symbols.length > 0 ? { symbols } : {}),
      full: false,
      log: () => {},
    });
  }

  /** Fast 3-preset statistical edge snapshot for Ticker 360 & Analyst Agent. */
  async getSymbolEdgeSnapshot(symbol: string): Promise<{
    requestedSymbol: string;
    resolvedSymbol: string;
    edges: Array<{
      id: string;
      title: string;
      dsl: string;
      n: number;
      rate: number | null;
      ci95: [number, number] | null;
      status: string;
    }>;
  }> {
    const resolvedSymbol = this.resolveConfiguredSymbol(symbol);
    const probes = [
      { id: "orb-15m-break", title: "15m ORB Up → Close Green", dsl: "closeGreen WHERE orbBroke(15m, 'up')" },
      { id: "gap-up-fill", title: "Gap Up → Same-Day Gap Fill", dsl: "gapFill WHERE gapUp" },
      { id: "gap-down-fill", title: "Gap Down → Same-Day Gap Fill", dsl: "gapFill WHERE gapDown" },
      { id: "prev-high-touch", title: "Touch Prior Session High", dsl: "touchPrevHigh" },
    ];

    const edges: Array<{
      id: string;
      title: string;
      dsl: string;
      n: number;
      rate: number | null;
      ci95: [number, number] | null;
      status: string;
    }> = [];

    for (const p of probes) {
      try {
        const res = await this.runQueryDsl({ symbol: resolvedSymbol, dsl: p.dsl, sessionsLimit: 0, force: true });
        edges.push({
          id: p.id,
          title: p.title,
          dsl: p.dsl,
          n: res.n,
          rate: res.estimate,
          ci95: res.ci95,
          status: res.guards.refused ? "refused" : res.guards.lowSample ? "low-sample" : "ok",
        });
      } catch {
        // skip unsupported probe
      }
    }

    return { requestedSymbol: symbol.toUpperCase(), resolvedSymbol, edges };
  }

  async close(): Promise<void> {
    if (this.store) {
      await this.store.close();
      this.store = null;
      this.ready = false;
    }
  }
}
