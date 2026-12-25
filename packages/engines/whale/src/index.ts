import { join } from "node:path";
import { openSqlite, type KernelEventBus, type NodeSqliteDatabase } from "@luxalgo-ai/shared";
// Direct source imports from @luxalgo/whale-core bypassing store/sqlite.ts (better-sqlite3)
// so Whale Options runs 100% natively on Windows + Node v26 using MemoryFlightRecorder + node:sqlite!
import { resolveConfig } from "../../../../repos/whale-options/packages/core/src/config.js";
import { DEFAULT_UNDERLYINGS, SyntheticFeed } from "../../../../repos/whale-options/packages/core/src/feeds/synthetic.js";
import { computeGex } from "../../../../repos/whale-options/packages/core/src/greeks/gex.js";
import { computeGexHeatmap } from "../../../../repos/whale-options/packages/core/src/greeks/gex-heatmap.js";
import { ivRank, maxPain, netFlowReport, oiDeltas } from "../../../../repos/whale-options/packages/core/src/market/index.js";
import { runEngine } from "../../../../repos/whale-options/packages/core/src/runner.js";
import { MemoryFlightRecorder } from "../../../../repos/whale-options/packages/core/src/store/memory.js";
import type { FlowEvent } from "../../../../repos/whale-options/packages/core/src/types.js";

export interface WhaleEngineOptions {
  dataDir: string;
  bus: KernelEventBus;
}

export class WhaleOptionsEngineService {
  private readonly db: NodeSqliteDatabase;
  private readonly store = new MemoryFlightRecorder();
  private readonly cfg = resolveConfig({
    feed: { id: "synthetic" },
    universe: { underlyings: DEFAULT_UNDERLYINGS.map((u) => u.symbol) },
  });
  private liveTimer: ReturnType<typeof setInterval> | null = null;
  private warmed = false;

  constructor(options: WhaleEngineOptions) {
    this.db = openSqlite(join(options.dataDir, "whale-options.db"));
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS whale_events (
        id TEXT PRIMARY KEY,
        ts INTEGER NOT NULL,
        underlying TEXT NOT NULL,
        kind TEXT NOT NULL,
        side TEXT NOT NULL,
        premium REAL NOT NULL,
        score REAL NOT NULL,
        json TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_whale_ts ON whale_events(ts DESC);
    `);
  }

  async start(): Promise<void> {
    if (this.warmed) return;
    this.warmed = true;

    const adapter = new SyntheticFeed({
      seed: 2026,
      regime: "sweep-clusters",
      eventsPerMinute: 45,
      pace: "asap",
      maxEvents: 420,
      startTs: Date.now() - 45 * 60_000,
    });

    await runEngine({
      config: this.cfg,
      adapter,
      store: this.store,
      onEvent: (ev) => this.persistEvent(ev),
    });

    // Periodic live synthetic flow pulse every 6s so new sweeps/blocks continue streaming
    let liveSeed = 9001;
    this.liveTimer = setInterval(() => {
      void this.pulseLiveBatch(liveSeed++);
    }, 6000);
  }

  private async pulseLiveBatch(seed: number): Promise<void> {
    try {
      const adapter = new SyntheticFeed({
        seed,
        regime: "sweep-clusters",
        eventsPerMinute: 60,
        pace: "asap",
        maxEvents: 12,
        startTs: Date.now() - 2000,
      });
      await runEngine({
        config: this.cfg,
        adapter,
        store: this.store,
        onEvent: (ev) => this.persistEvent(ev),
      });
    } catch {
      // non-fatal background pulse
    }
  }

  private persistEvent(ev: FlowEvent): void {
    this.db
      .prepare(
        `INSERT OR REPLACE INTO whale_events (id, ts, underlying, kind, side, premium, score, json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(ev.id, ev.ts, ev.underlying, ev.kind, ev.side, ev.premium, ev.score.total, JSON.stringify(ev));
  }

  private gexOptions(expiry?: string) {
    return {
      r: this.cfg.greeks.r,
      q: this.cfg.greeks.q,
      convention: this.cfg.greeks.gexConvention,
      ...(expiry ? { expiry } : {}),
    };
  }

  resolveUnderlying(symbol: string): string {
    const upper = symbol.toUpperCase();
    const available = this.store.listChainSnapshots().map((c) => c.underlying);
    if (available.includes(upper)) return upper;
    return available[0] ?? "NVDA";
  }

  getStatus() {
    const snaps = this.store.listChainSnapshots();
    return {
      ...this.store.status(),
      underlyings: snaps.map((s) => s.underlying),
      feed: "synthetic-opra-sim",
    };
  }

  getRecentEvents(params?: {
    ticker?: string;
    kind?: "sweep" | "block" | "split" | "print";
    side?: "buy" | "sell" | "mid" | "unknown";
    minPremium?: number;
    limit?: number;
  }): FlowEvent[] {
    return this.store.queryEvents({
      ...(params?.ticker ? { underlying: params.ticker.toUpperCase() } : {}),
      ...(params?.kind ? { kind: params.kind } : {}),
      ...(params?.side ? { side: params.side } : {}),
      ...(params?.minPremium !== undefined ? { minPremium: params.minPremium } : {}),
      limit: params?.limit ?? 30,
      orderBy: "ts",
    });
  }

  getTopEvents(params?: { ticker?: string; minScore?: number; limit?: number }): FlowEvent[] {
    return this.store.queryEvents({
      ...(params?.ticker ? { underlying: params.ticker.toUpperCase() } : {}),
      minScore: params?.minScore ?? 30,
      limit: params?.limit ?? 15,
      orderBy: "score",
    });
  }

  getGex(underlying: string, expiry?: string) {
    const sym = this.resolveUnderlying(underlying);
    const chain = this.store.getChainSnapshot(sym);
    if (!chain) return null;
    return computeGex(chain, this.gexOptions(expiry));
  }

  getGexHeatmap(underlying: string, rows = 12) {
    const sym = this.resolveUnderlying(underlying);
    const chain = this.store.getChainSnapshot(sym);
    if (!chain) return null;
    return computeGexHeatmap(chain, { ...this.gexOptions(), rows });
  }

  getMaxPain(underlying: string) {
    const sym = this.resolveUnderlying(underlying);
    return maxPain(this.store, sym);
  }

  getIvRank(underlying: string) {
    const sym = this.resolveUnderlying(underlying);
    return ivRank(this.store, sym);
  }

  getOiDeltas(underlying: string) {
    const sym = this.resolveUnderlying(underlying);
    return oiDeltas(this.store, sym, { sessions: 2, top: 15 });
  }

  getNetFlow(windowMinutes = 1440, top = 10) {
    const to = Date.now() + 60_000;
    const from = to - windowMinutes * 60_000;
    return netFlowReport(this.store, from, to, { top });
  }

  getSummaryForSymbol(symbol: string) {
    const resolved = this.resolveUnderlying(symbol);
    const topEvents = this.getTopEvents({ ticker: resolved, minScore: 20, limit: 10 });
    const gex = this.getGex(resolved);
    const heatmap = this.getGexHeatmap(resolved, 12);
    const mp = this.getMaxPain(resolved);
    const nf = this.getNetFlow(1440, 10);
    return {
      requestedSymbol: symbol.toUpperCase(),
      resolvedUnderlying: resolved,
      topEvents,
      gex,
      heatmap,
      maxPain: mp,
      netFlow: nf.rows,
      status: this.getStatus(),
    };
  }

  stop(): void {
    if (this.liveTimer) {
      clearInterval(this.liveTimer);
      this.liveTimer = null;
    }
    this.db.close();
  }
}
