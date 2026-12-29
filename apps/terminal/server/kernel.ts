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
import {
  createKernelAlert,
  deleteKernelAlert,
  evaluateKernelAlerts,
  initAndLoadKernelMeta,
  persistAutonomyMode,
  persistDecisionMark,
  updateKernelAlert,
} from "./kernel-meta-store.js";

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
    const meta = initAndLoadKernelMeta(this.metaDb);
    this.autonomyMode = meta.autonomyMode;
    this.decisionMarks.push(...meta.decisionMarks);
    this.priceAlerts.push(...meta.priceAlerts);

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
    persistDecisionMark(this.metaDb, this.decisionMarks, mark);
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
    persistAutonomyMode(this.metaDb, mode);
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
    const alert = createKernelAlert(this.metaDb, this.priceAlerts, input);
    this.emitAlertsUpdated();
    return alert;
  }

  updateAlert(
    id: string,
    patch: { active?: boolean; targetPrice?: number; condition?: PriceAlertCondition; note?: string; reset?: boolean },
  ): PriceAlert | null {
    const alert = updateKernelAlert(this.metaDb, this.priceAlerts, id, patch);
    if (alert) this.emitAlertsUpdated();
    return alert;
  }

  deleteAlert(id: string): boolean {
    const deleted = deleteKernelAlert(this.metaDb, this.priceAlerts, id);
    if (deleted) this.emitAlertsUpdated();
    return deleted;
  }

  evaluatePriceAlerts(symbol: string, price: number, timeMs: number = Date.now()): PriceAlert[] {
    const fired = evaluateKernelAlerts(this.metaDb, this.priceAlerts, symbol, price, timeMs, (copy) => {
      this.bus.emit("alertTriggered", copy);
    });
    if (fired.length > 0) this.emitAlertsUpdated();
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
