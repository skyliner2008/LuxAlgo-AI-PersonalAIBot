import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { EdgeStatsEngineService } from "@luxalgo-ai/engine-edge-stats";
import {
  ExecutionEngineService,
  LIVE_TRADING_ACKNOWLEDGEMENT,
  type SubmitOrderInput,
} from "@luxalgo-ai/engine-execution";
import { JournalEngineService } from "@luxalgo-ai/engine-journal";
import { MarketFeedHub } from "@luxalgo-ai/engine-market-feed";
import { PineEngineService } from "@luxalgo-ai/engine-pine";
import { RiskEngineService } from "@luxalgo-ai/engine-risk";
import { MarketTrackersEngineService } from "@luxalgo-ai/engine-trackers";
import { WhaleOptionsEngineService } from "@luxalgo-ai/engine-whale";
import { MultiAgentOrchestrator, type ToolSpec } from "@luxalgo-ai/llm-router";
import {
  KernelEventBus,
  checkpointAllSqliteWal,
  checkpointSqliteWal,
  openSqlite,
  type AgentDecisionMark,
  type AutonomyMode,
  type FeedMode,
  type NodeSqliteDatabase,
  type PriceAlert,
  type PriceAlertCondition,
  type Timeframe,
} from "@luxalgo-ai/shared";
import { buildUnifiedTools } from "./tools.js";

export interface KernelConfig {
  rootDir: string;
  dataDir: string;
  strategiesDir: string;
  defaultFeedMode: FeedMode;
  defaultSymbol: string;
  defaultTimeframe: Timeframe;
  startingEquity: number;
}

export class LuxAlgoKernel {
  readonly bus: KernelEventBus;
  readonly market: MarketFeedHub;
  readonly pine: PineEngineService;
  readonly execution: ExecutionEngineService;
  readonly risk: RiskEngineService;
  readonly journal: JournalEngineService;
  readonly edgeStats: EdgeStatsEngineService;
  readonly whale: WhaleOptionsEngineService;
  readonly trackers: MarketTrackersEngineService;
  readonly agents: MultiAgentOrchestrator;

  private readonly metaDb: NodeSqliteDatabase;
  private autonomyMode: AutonomyMode = "co-pilot";
  private readonly decisionMarks: AgentDecisionMark[] = [];
  private readonly priceAlerts: PriceAlert[] = [];
  private toolsCache: ToolSpec[] | null = null;
  private lastClosedTradeCount = 0;
  private walCheckpointTimer: ReturnType<typeof setInterval> | null = null;
  private stopped = false;

  constructor(config: KernelConfig) {
    if (!existsSync(config.dataDir)) {
      mkdirSync(config.dataDir, { recursive: true });
    }

    this.bus = new KernelEventBus();
    this.metaDb = openSqlite(join(config.dataDir, "terminal-meta.db"));
    this.metaDb.exec(`
      CREATE TABLE IF NOT EXISTS kv (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS decision_marks (
        id TEXT PRIMARY KEY,
        time INTEGER NOT NULL,
        symbol TEXT NOT NULL,
        price REAL NOT NULL,
        action TEXT NOT NULL,
        title TEXT NOT NULL,
        summary TEXT NOT NULL,
        source TEXT NOT NULL,
        signal_id TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_marks_time ON decision_marks(time DESC);
      CREATE TABLE IF NOT EXISTS price_alerts (
        id TEXT PRIMARY KEY,
        symbol TEXT NOT NULL,
        target_price REAL NOT NULL,
        condition TEXT NOT NULL CHECK(condition IN ('above', 'below')),
        note TEXT NOT NULL DEFAULT '',
        active INTEGER NOT NULL DEFAULT 1,
        triggered INTEGER NOT NULL DEFAULT 0,
        triggered_at TEXT,
        triggered_price REAL,
        created_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_price_alerts_active ON price_alerts(active, triggered, symbol);
    `);

    const savedMode = this.metaDb.prepare("SELECT value FROM kv WHERE key = ?").get<{ value: string }>("autonomyMode");
    if (savedMode?.value === "full-auto" || savedMode?.value === "co-pilot" || savedMode?.value === "paused") {
      this.autonomyMode = savedMode.value;
    }

    const savedMarks = this.metaDb
      .prepare("SELECT * FROM decision_marks ORDER BY time DESC LIMIT 120")
      .all<{
        id: string;
        time: number;
        symbol: string;
        price: number;
        action: AgentDecisionMark["action"];
        title: string;
        summary: string;
        source: AgentDecisionMark["source"];
        signal_id: string | null;
      }>();

    for (const row of savedMarks.reverse()) {
      this.decisionMarks.push({
        id: row.id,
        time: row.time,
        symbol: row.symbol,
        price: row.price,
        action: row.action,
        title: row.title,
        summary: row.summary,
        source: row.source,
        ...(row.signal_id ? { signalId: row.signal_id } : {}),
      });
    }

    const savedAlerts = this.metaDb
      .prepare("SELECT * FROM price_alerts ORDER BY created_at DESC LIMIT 200")
      .all<{
        id: string;
        symbol: string;
        target_price: number;
        condition: PriceAlertCondition;
        note: string;
        active: number;
        triggered: number;
        triggered_at: string | null;
        triggered_price: number | null;
        created_at: string;
      }>();

    for (const row of savedAlerts) {
      this.priceAlerts.push({
        id: row.id,
        symbol: row.symbol,
        targetPrice: row.target_price,
        condition: row.condition,
        note: row.note,
        active: Boolean(row.active),
        triggered: Boolean(row.triggered),
        triggeredAt: row.triggered_at,
        triggeredPrice: row.triggered_price,
        createdAt: row.created_at,
      });
    }

    // All 9 LuxAlgo Engines unified in ONE process
    this.market = new MarketFeedHub({
      bus: this.bus,
      initialMode: config.defaultFeedMode,
      initialSymbol: config.defaultSymbol,
      initialTimeframe: config.defaultTimeframe,
    });

    this.execution = new ExecutionEngineService({
      dataDir: config.dataDir,
      bus: this.bus,
      startingEquity: config.startingEquity,
    });

    this.risk = new RiskEngineService({
      bus: this.bus,
      initialConfig: { accountSize: config.startingEquity },
    });

    this.journal = new JournalEngineService({
      dataDir: config.dataDir,
      bus: this.bus,
      initialBalance: config.startingEquity,
    });

    this.pine = new PineEngineService({
      strategiesDir: config.strategiesDir,
      bus: this.bus,
    });

    this.edgeStats = new EdgeStatsEngineService({
      dataDir: config.dataDir,
      repoRoot: config.rootDir,
    });

    this.whale = new WhaleOptionsEngineService({
      dataDir: config.dataDir,
      bus: this.bus,
    });

    this.trackers = new MarketTrackersEngineService({
      dataDir: config.dataDir,
    });

    this.agents = new MultiAgentOrchestrator({
      dbPath: join(config.dataDir, "agents.db"),
      ctx: {
        getTools: () => this.getTools(),
        getActiveSymbol: () => this.market.getState().activeSymbol,
        getAutonomyMode: () => this.autonomyMode,
        isKillSwitchOn: () => this.execution.listSignals(1).length >= 0 && this.getKillSwitchSync(),
        onDecisionMark: (m) => {
          this.bus.emit("decisionMark", {
            id: randomUUID(),
            time: Date.now(),
            ...m,
          });
        },
        onRunComplete: () => {
          this.bus.emit("executionUpdated", { reason: "agent_run_complete" });
        },
        onLiveInsight: (insight) => {
          this.bus.emit("liveInsight", insight);
        },
        onLiveStatusChange: (status) => {
          this.bus.emit("liveStatus", status);
        },
      },
    });

    this.lastClosedTradeCount = this.journal.getOverview().metrics.closedTrades;
    this.wireCrossEngineLoops();
    this.walCheckpointTimer = setInterval(() => {
      checkpointAllSqliteWal("PASSIVE");
    }, 5 * 60_000);
    this.walCheckpointTimer.unref();
  }

  private getKillSwitchSync(): boolean {
    return Boolean(this.execution.getGuardrails() && this.killSwitchCached);
  }

  private killSwitchCached = false;

  getTools(): ToolSpec[] {
    if (!this.toolsCache) {
      this.toolsCache = buildUnifiedTools(this);
    }
    return this.toolsCache;
  }

  private wireCrossEngineLoops(): void {
    this.bus.on("decisionMark", (mark) => {
      this.recordMark(mark);
    });

    this.bus.on("killSwitch", (ks) => {
      this.killSwitchCached = ks.on;
    });

    let lastRiskSyncAt = 0;
    this.bus.on("tick", (tick) => {
      this.evaluatePriceAlerts(tick.symbol, tick.price, tick.time);
      const now = Date.now();
      if (now - lastRiskSyncAt < 2500) return;
      lastRiskSyncAt = now;
      void this.syncRiskEquity();
    });
    this.bus.on("executionUpdated", () => {
      void this.syncRiskEquity();
    });

    // Closed-Loop PineTS -> 4-Agent Orchestrator -> Risk Gate -> trade-relay Pipeline
    this.bus.on("pineSignal", (sig) => {
      void this.handlePineSignal(sig);
    });

    // Auto-Reflection Coach when a round-trip trade closes
    this.bus.on("journalUpdated", () => {
      const ov = this.journal.getOverview();
      if (ov.metrics.closedTrades > this.lastClosedTradeCount) {
        this.lastClosedTradeCount = ov.metrics.closedTrades;
        if (this.agents.getSettings(false).autoReflectOnClose) {
          const latestSym = ov.trades[0]?.symbol;
          void this.agents.runReflection(latestSym);
        }
      }
    });
  }

  private recordMark(mark: AgentDecisionMark): void {
    this.decisionMarks.push(mark);
    if (this.decisionMarks.length > 200) {
      this.decisionMarks.shift();
    }
    this.metaDb
      .prepare(
        `INSERT OR REPLACE INTO decision_marks (id, time, symbol, price, action, title, summary, source, signal_id)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        mark.id,
        mark.time,
        mark.symbol,
        mark.price,
        mark.action,
        mark.title,
        mark.summary,
        mark.source,
        mark.signalId ?? null,
      );
  }

  async syncRiskEquity(): Promise<void> {
    try {
      const snap = await this.execution.getSnapshot();
      this.killSwitchCached = snap.status.killSwitch.on;
      this.risk.syncEquity(snap.equity.equity);
    } catch {
      // ignore transient sync error
    }
  }

  async handlePineSignal(sig: {
    strategyId: string;
    symbol: string;
    action: "buy" | "sell";
    price: number;
    time: number;
    message: string;
  }): Promise<{ status: string; detail: string; agentRunId?: string }> {
    const run = await this.agents.runCycle({
      symbol: sig.symbol,
      trigger: `pine:${sig.strategyId}:${sig.action}`,
    });
    return {
      status: run.finalAction,
      detail: run.orderSummary ?? run.stages[1]?.summary ?? run.stages[0]?.summary ?? run.finalAction,
      agentRunId: run.id,
    };
  }

  async placeOrderWithRiskGate(input: SubmitOrderInput & { bypassRiskGate?: boolean }): Promise<{
    riskCheck: ReturnType<RiskEngineService["checkPreTrade"]>;
    signalRecord: Awaited<ReturnType<ExecutionEngineService["submitOrder"]>> | null;
  }> {
    const symbol = input.symbol.toUpperCase();
    const refPrice = input.price ?? this.market.getLastPrice(symbol) ?? 100;
    const isReduceOnly = input.action === "close";

    let estRiskUsd = 0;
    if (!isReduceOnly) {
      const qty = input.quantity ?? (input.notional ? input.notional / refPrice : 0);
      const stopDist = input.stopLoss ? Math.abs(refPrice - input.stopLoss) : refPrice * 0.02;
      estRiskUsd = Number((qty * stopDist).toFixed(2));
    }

    const riskCheck = this.risk.checkPreTrade({ estimatedStopLossUsd: estRiskUsd, isReduceOnly });
    if (!riskCheck.approved && !input.bypassRiskGate) {
      this.bus.emit("decisionMark", {
        id: randomUUID(),
        time: Date.now(),
        symbol,
        price: refPrice,
        action: "blocked",
        title: `PROP RISK GATE BLOCKED ${input.action.toUpperCase()} ${symbol}`,
        summary: riskCheck.reasons.join(" | "),
        source: "agent",
      });
      return { riskCheck, signalRecord: null };
    }

    const signalRecord = await this.execution.submitOrder({ ...input, symbol, price: refPrice });
    return { riskCheck, signalRecord };
  }

  getAutonomyMode(): AutonomyMode {
    return this.autonomyMode;
  }

  setAutonomyMode(mode: AutonomyMode): AutonomyMode {
    this.autonomyMode = mode;
    this.metaDb
      .prepare("INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .run("autonomyMode", mode);
    this.bus.emit("executionUpdated", { reason: `autonomy_${mode}` });
    return this.autonomyMode;
  }

  getDecisionMarks(symbol?: string): AgentDecisionMark[] {
    if (!symbol) return this.decisionMarks.slice(-80);
    const upper = symbol.toUpperCase();
    return this.decisionMarks.filter((m) => m.symbol === upper).slice(-80);
  }

  private emitAlertsUpdated(): void {
    const activeCount = this.priceAlerts.filter((a) => a.active && !a.triggered).length;
    this.bus.emit("alertsUpdated", { count: this.priceAlerts.length, activeCount });
  }

  listAlerts(symbol?: string): PriceAlert[] {
    const filter = symbol?.trim().toUpperCase();
    const list = filter ? this.priceAlerts.filter((a) => a.symbol.toUpperCase() === filter) : this.priceAlerts;
    return list.map((a) => ({ ...a }));
  }

  createAlert(input: { symbol: string; targetPrice: number; condition: PriceAlertCondition; note?: string }): PriceAlert {
    const symbol = typeof input.symbol === "string" ? input.symbol.trim().toUpperCase() : "";
    if (!symbol || symbol.length > 40) {
      throw new Error("symbol must be a non-empty string (<= 40 chars)");
    }
    const targetPrice = Number(input.targetPrice);
    if (!Number.isFinite(targetPrice) || targetPrice <= 0) {
      throw new Error("targetPrice must be a positive finite number");
    }
    if (input.condition !== "above" && input.condition !== "below") {
      throw new Error("condition must be 'above' or 'below'");
    }
    const note = typeof input.note === "string" ? input.note.trim().slice(0, 200) : "";
    const alert: PriceAlert = {
      id: randomUUID(),
      symbol,
      targetPrice,
      condition: input.condition,
      note,
      active: true,
      triggered: false,
      triggeredAt: null,
      triggeredPrice: null,
      createdAt: new Date().toISOString(),
    };
    this.metaDb
      .prepare(
        `INSERT INTO price_alerts (id, symbol, target_price, condition, note, active, triggered, triggered_at, triggered_price, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        alert.id,
        alert.symbol,
        alert.targetPrice,
        alert.condition,
        alert.note,
        1,
        0,
        null,
        null,
        alert.createdAt,
      );
    this.priceAlerts.unshift(alert);
    this.emitAlertsUpdated();
    return { ...alert };
  }

  updateAlert(
    id: string,
    patch: { active?: boolean; targetPrice?: number; condition?: PriceAlertCondition; note?: string; reset?: boolean },
  ): PriceAlert | null {
    const alert = this.priceAlerts.find((a) => a.id === id);
    if (!alert) return null;

    if (patch.targetPrice !== undefined) {
      const targetPrice = Number(patch.targetPrice);
      if (!Number.isFinite(targetPrice) || targetPrice <= 0) {
        throw new Error("targetPrice must be a positive finite number");
      }
      alert.targetPrice = targetPrice;
    }
    if (patch.condition !== undefined) {
      if (patch.condition !== "above" && patch.condition !== "below") {
        throw new Error("condition must be 'above' or 'below'");
      }
      alert.condition = patch.condition;
    }
    if (patch.note !== undefined) {
      alert.note = typeof patch.note === "string" ? patch.note.trim().slice(0, 200) : "";
    }
    if (patch.reset || (patch.active === true && alert.triggered)) {
      alert.triggered = false;
      alert.triggeredAt = null;
      alert.triggeredPrice = null;
      alert.active = patch.active ?? true;
    } else if (patch.active !== undefined) {
      alert.active = Boolean(patch.active);
    }

    this.metaDb
      .prepare(
        `UPDATE price_alerts
         SET target_price = ?, condition = ?, note = ?, active = ?, triggered = ?, triggered_at = ?, triggered_price = ?
         WHERE id = ?`,
      )
      .run(
        alert.targetPrice,
        alert.condition,
        alert.note,
        alert.active ? 1 : 0,
        alert.triggered ? 1 : 0,
        alert.triggeredAt,
        alert.triggeredPrice,
        alert.id,
      );
    this.emitAlertsUpdated();
    return { ...alert };
  }

  deleteAlert(id: string): boolean {
    const idx = this.priceAlerts.findIndex((a) => a.id === id);
    if (idx === -1) return false;
    this.priceAlerts.splice(idx, 1);
    this.metaDb.prepare("DELETE FROM price_alerts WHERE id = ?").run(id);
    this.emitAlertsUpdated();
    return true;
  }

  evaluatePriceAlerts(symbol: string, price: number, timeMs: number = Date.now()): PriceAlert[] {
    if (!Number.isFinite(price) || price <= 0) return [];
    const upper = symbol.trim().toUpperCase();
    const fired: PriceAlert[] = [];
    const stmt = this.metaDb.prepare(
      `UPDATE price_alerts SET active = 0, triggered = 1, triggered_at = ?, triggered_price = ? WHERE id = ?`,
    );
    const iso = new Date(Number.isFinite(timeMs) && timeMs > 0 ? timeMs : Date.now()).toISOString();

    for (const alert of this.priceAlerts) {
      if (!alert.active || alert.triggered) continue;
      if (alert.symbol.toUpperCase() !== upper) continue;
      const crossed =
        alert.condition === "above" ? price >= alert.targetPrice : price <= alert.targetPrice;
      if (!crossed) continue;

      alert.active = false;
      alert.triggered = true;
      alert.triggeredAt = iso;
      alert.triggeredPrice = price;
      stmt.run(iso, price, alert.id);
      const copy = { ...alert };
      fired.push(copy);
      this.bus.emit("alertTriggered", copy);
    }

    if (fired.length > 0) {
      this.emitAlertsUpdated();
    }
    return fired;
  }

  async start(): Promise<void> {
    await Promise.all([
      this.market.start(),
      this.whale.start(),
      this.trackers.ensureReady(),
    ]);
    // Warm up DuckDB edge-stats in background so server boots in <1s while DuckDB derives sessions!
    this.edgeStats.warmInBackground();

    const state = this.market.getState();
    const bars = await this.market.getBars(state.activeSymbol, state.activeTimeframe, 250);
    const defaultStrat = this.pine.listStrategies().find((s) => s.enabledForLiveScan) ?? this.pine.listStrategies()[0];
    if (defaultStrat && bars.length >= 20) {
      try {
        await this.pine.run({
          strategyId: defaultStrat.id,
          symbol: state.activeSymbol,
          timeframe: state.activeTimeframe,
          bars,
        });
      } catch {
        // non-fatal warm-up
      }
    }
    await this.syncRiskEquity();
  }

  async getGlobalState() {
    const marketState = this.market.getState();
    const [bars, executionSnapshot] = await Promise.all([
      this.market.getBars(marketState.activeSymbol, marketState.activeTimeframe, 250),
      this.execution.getSnapshot(),
    ]);
    this.killSwitchCached = executionSnapshot.status.killSwitch.on;
    const riskHud = this.risk.syncEquity(executionSnapshot.equity.equity);
    const journalOverview = this.journal.getOverview();

    return {
      app: {
        name: "LuxAlgo-AI Terminal",
        version: "1.0.0",
        milestone: 4,
        autonomyMode: this.autonomyMode,
      },
      market: {
        ...marketState,
        symbols: this.market.listSymbols(),
        ticks: this.market.getAllTicks(),
        bars,
      },
      pine: {
        liveScannerEnabled: this.pine.isLiveScannerEnabled(),
        strategies: this.pine.listStrategies(),
        lastResult: this.pine.getLastResult(),
      },
      execution: {
        ...executionSnapshot,
        signals: this.execution.listSignals(30),
        brokers: this.execution.listBrokerCatalog(),
        liveAcknowledgementSentence: LIVE_TRADING_ACKNOWLEDGEMENT,
      },
      risk: {
        hud: riskHud,
        config: this.risk.getConfig(),
      },
      journal: journalOverview,
      intel: {
        edgeStats: this.edgeStats.getStatus(),
        whale: this.whale.getStatus(),
      },
      agents: {
        settings: this.agents.getSettings(true),
        runs: this.agents.listRuns().slice(0, 15),
        memory: this.agents.listMemory(),
        chat: this.agents.getChatHistory(),
        toolCount: this.getTools().length,
        liveStatus: this.agents.getLiveStatus(),
        liveInsights: this.agents.listLiveInsights().slice(0, 15),
      },
      decisionMarks: this.getDecisionMarks(marketState.activeSymbol),
      alerts: this.listAlerts(),
    };
  }

  hasActiveWalTimer(): boolean {
    return this.walCheckpointTimer !== null;
  }

  async stop(): Promise<void> {
    if (this.stopped) return;
    this.stopped = true;
    if (this.walCheckpointTimer) {
      clearInterval(this.walCheckpointTimer);
      this.walCheckpointTimer = null;
    }
    let firstErr: unknown = null;
    const runSafe = async (fn: () => unknown | Promise<unknown>) => {
      try {
        await fn();
      } catch (err) {
        if (firstErr === null) firstErr = err;
      }
    };
    await runSafe(() => this.market.stop());
    await runSafe(() => this.whale.stop());
    await runSafe(() => this.edgeStats.close());
    await runSafe(() => this.trackers.close());
    await runSafe(() => this.execution.close());
    await runSafe(() => this.journal.close());
    await runSafe(() => this.agents.close());
    await runSafe(() => checkpointSqliteWal(this.metaDb, "TRUNCATE"));
    await runSafe(() => this.metaDb.close());
    if (firstErr !== null) throw firstErr;
  }
}

export function resolveDefaultKernelConfig(): KernelConfig {
  const rootDir = resolve(import.meta.dirname, "../../..");
  const dataDir = process.env.LUXALGO_AI_DATA_DIR
    ? resolve(rootDir, process.env.LUXALGO_AI_DATA_DIR)
    : join(rootDir, "data");
  const defaultFeedMode: FeedMode =
    process.env.DEFAULT_FEED_MODE === "synthetic-us"
      ? "synthetic-us"
      : process.env.DEFAULT_FEED_MODE === "tradingview"
        ? "tradingview"
        : "crypto-live";
  const defaultSymbol =
    process.env.DEFAULT_SYMBOL ??
    (defaultFeedMode === "crypto-live" ? "BTCUSDT" : defaultFeedMode === "tradingview" ? "NASDAQ:NVDA" : "NVDA");
  const defaultTimeframe = (process.env.DEFAULT_TIMEFRAME as Timeframe | undefined) ?? "1m";
  const startingEquity = Number(process.env.SIM_STARTING_EQUITY ?? 100_000) || 100_000;

  return {
    rootDir,
    dataDir,
    strategiesDir: join(rootDir, "strategies"),
    defaultFeedMode,
    defaultSymbol,
    defaultTimeframe,
    startingEquity,
  };
}
