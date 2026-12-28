import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import {
  type BrokerId,
  type BrokerInfo,
  type BrokerSnapshot,
} from "@luxalgo/broker-sdk";
import { LIVE_TRADING_ACKNOWLEDGEMENT, LiveTradingBlockedError } from "@luxalgo/broker-sdk/orders";
import {
  createEngine,
  createNotifier,
  createSqliteStorage,
  tradeStatsForPort,
  type BrokerPort,
  type Engine,
  type PortEquity,
  type PortOrder,
  type PortPosition,
  type RelayConfig,
  type RiskConfig,
  type SignalRecord,
  type StorageDriver,
} from "@luxalgo/trade-relay";
import { openSqlite, type ExecutionFillEvent, type KernelEventBus, type NodeSqliteDatabase } from "@luxalgo-ai/shared";
import {
  buildBlockedDecisionSummary,
  buildBrokerCatalog,
  buildExecutionVenueViews,
  buildOrderSubmitPayload,
  buildRelayConfig,
  computeMarkedPositions,
  ENDPOINT_ID,
  mergeGuardrailsConfig,
  type VenueRow,
} from "./execution-helpers.js";
import { createPersistentSimulator, type PersistentSimulatorPort } from "./persistent-simulator.js";
export { createPersistentSimulator, type PersistentSimulatorPort };
export {
  TRAILING_RATCHET_DEFAULT_ATR_MULT,
  TRAILING_RATCHET_DEFAULT_BE_TRIGGER_R,
  TRAILING_RATCHET_DEFAULT_FEE_BUFFER_BPS,
  TRAILING_RATCHET_DEFAULT_STEP_ATR_FRACTION,
  evaluateTrailingStopRatchet,
  type TrailingRatchetAction,
  type TrailingStopRatchetInput,
  type TrailingStopRatchetResult,
} from "./trailing-ratchet.js";
import { LocalSecretVault } from "./vault.js";
import { WatchAccountsService, type WatchAccountView } from "./watch-accounts.js";

import {
  buildVenuePortFromVault,
  emitOrderFillEvents,
  ensureExecutionVaultSchema,
  seedExecutionVenuesFromEnv,
  testVenueConnection,
  upsertConfiguredVenue,
  type ExecutionEngineOptions,
  type ExecutionVenueId,
  type ExecutionVenueView,
  type GuardrailsUpdate,
  type SubmitOrderInput,
} from "./execution-venue-ops.js";
export type {
  ExecutionEngineOptions,
  ExecutionVenueId,
  ExecutionVenueView,
  GuardrailsUpdate,
  SubmitOrderInput,
} from "./execution-venue-ops.js";
export { LIVE_TRADING_ACKNOWLEDGEMENT, LiveTradingBlockedError };
export { createBinanceTestnetPort } from "./binance-port.js";
export { LocalSecretVault, maskCredentialRecord, maskSecret } from "./vault.js";
export type { WatchAccountView } from "./watch-accounts.js";


export class ExecutionEngineService {
  private readonly bus: KernelEventBus;
  private readonly storage: StorageDriver;
  private readonly vaultDb: NodeSqliteDatabase;
  private readonly vault: LocalSecretVault;
  private readonly simulator: PersistentSimulatorPort;
  private readonly watchAccounts: WatchAccountsService;
  private activeVenueId: ExecutionVenueId = "simulator";
  private activePort: BrokerPort;
  private config: RelayConfig;
  private engine: Engine;
  private readonly startingEquityDefault: number;
  private readonly currencyDefault: string;

  constructor(options: ExecutionEngineOptions) {
    this.bus = options.bus;
    this.startingEquityDefault = options.startingEquity ?? 100_000;
    this.currencyDefault = options.currency ?? "USD";
    mkdirSync(options.dataDir, { recursive: true });

    const relayDbPath = join(options.dataDir, "trade-relay.db");
    const simDbPath = join(options.dataDir, "simulator-state.db");
    const vaultDbPath = join(options.dataDir, "broker-vault.db");

    this.storage = createSqliteStorage(relayDbPath);
    this.vault = new LocalSecretVault(options.dataDir);
    this.vaultDb = openSqlite(vaultDbPath);
    this.watchAccounts = new WatchAccountsService(this.vaultDb, this.vault, this.bus);
    ensureExecutionVaultSchema(this.vaultDb);

    this.simulator = createPersistentSimulator({
      id: "simulator",
      dbPath: simDbPath,
      startingEquity: this.startingEquityDefault,
      defaultFillPrice: 100,
      currency: this.currencyDefault,
      onFill: (order) => {
        this.handleOrderFill(order, "simulator");
      },
    });

    this.seedVenuesFromEnv();
    this.activePort = this.simulator;

    const savedVenue = this.vaultDb
      .prepare("SELECT value FROM kv WHERE key = ?")
      .get<{ value: string }>("active_venue_id")?.value as ExecutionVenueId | undefined;
    if (savedVenue && savedVenue !== "simulator") {
      try {
        this.activePort = this.buildPortForVenue(savedVenue);
        this.activeVenueId = savedVenue;
      } catch {
        this.activeVenueId = "simulator";
        this.activePort = this.simulator;
      }
    }

    this.config = this.loadOrBuildConfig(this.startingEquityDefault, this.currencyDefault);
    this.engine = this.buildEngine();

    // Feed EVERY live/synthetic/TradingView market tick directly into the Persistent Simulator
    // (mirroring both full EXCHANGE:SYMBOL and stripped SYMBOL so trade-relay normalized positions trigger OCO!)
    this.bus.on("tick", (tick) => {
      const filled = this.simulator.updatePrice(tick.symbol, tick.price);
      let extraFilled = 0;
      if (tick.symbol.includes(":")) {
        const bare = tick.symbol.slice(tick.symbol.lastIndexOf(":") + 1);
        extraFilled = this.simulator.updatePrice(bare, tick.price).length;
      }
      if (filled.length > 0 || extraFilled > 0) {
        this.bus.emit("executionUpdated", { reason: "resting_order_filled", symbol: tick.symbol });
      }
    });
  }

  private seedVenuesFromEnv(): void {
    seedExecutionVenuesFromEnv(this.vaultDb, this.vault);
  }

  private buildPortForVenue(venueId: ExecutionVenueId): BrokerPort {
    if (venueId === "simulator") return this.simulator;
    return buildVenuePortFromVault(venueId, this.vaultDb, this.vault, (sym) => this.simulator.lastPrice(sym));
  }

  private loadOrBuildConfig(startingEquity: number, currency: string): RelayConfig {
    return buildRelayConfig({
      savedRiskJson: this.storage.kvGet("luxalgo_ai:guardrails"),
      activeVenueId: this.activeVenueId,
      startingEquity,
      currency,
    });
  }

  private buildEngine(): Engine {
    const ports = new Map<string, BrokerPort>([["simulator", this.simulator]]);
    if (this.activeVenueId !== "simulator") {
      ports.set(this.activeVenueId, this.activePort);
    }
    const notifier = createNotifier(this.config.notifications ?? []);
    return createEngine({
      config: this.config,
      storage: this.storage,
      ports,
      notifier,
    });
  }

  private rebuildEngine(): void {
    this.config = this.loadOrBuildConfig(this.simulator.getStartingEquity(), this.currencyDefault);
    this.engine = this.buildEngine();
  }

  private handleOrderFill(order: PortOrder, venueId: ExecutionVenueId): void {
    emitOrderFillEvents(this.bus, order, venueId);
  }

  // ── Broker Graduation (Execution Venues) ────────────────────────────────────

  getActiveVenueId(): ExecutionVenueId {
    return this.activeVenueId;
  }

  configureExecutionVenue(input: {
    venueId: Exclude<ExecutionVenueId, "simulator">;
    credentials: Record<string, string>;
    acknowledgeLiveTrading?: string;
    activate?: boolean;
  }): ExecutionVenueView {
    const port = upsertConfiguredVenue(this.vaultDb, this.vault, input, (sym) => this.simulator.lastPrice(sym));
    if (input.activate) {
      this.activeVenueId = input.venueId;
      this.activePort = port;
      this.rebuildEngine();
    }
    this.bus.emit("executionUpdated", { reason: `venue_configured_${input.venueId}` });
    return this.listExecutionVenues().find((v) => v.id === input.venueId)!;
  }

  setActiveVenue(venueId: ExecutionVenueId): ExecutionVenueView {
    const port = this.buildPortForVenue(venueId);
    this.activeVenueId = venueId;
    this.activePort = port;
    this.vaultDb
      .prepare("INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .run("active_venue_id", venueId);
    this.rebuildEngine();
    this.bus.emit("executionUpdated", { reason: `venue_switched_${venueId}` });
    return this.listExecutionVenues().find((v) => v.id === venueId)!;
  }

  removeExecutionVenue(venueId: Exclude<ExecutionVenueId, "simulator">): void {
    this.vaultDb.prepare("DELETE FROM execution_venues WHERE venue_id = ?").run(venueId);
    if (this.activeVenueId === venueId) {
      this.setActiveVenue("simulator");
    } else {
      this.bus.emit("executionUpdated", { reason: `venue_removed_${venueId}` });
    }
  }

  async testExecutionVenue(venueId: ExecutionVenueId): Promise<{
    ok: boolean;
    venueId: ExecutionVenueId;
    environment?: string;
    equity?: PortEquity;
    openOrdersCount?: number;
    latencyMs: number;
    error?: string;
  }> {
    return testVenueConnection(venueId, this.vaultDb, (id) => this.buildPortForVenue(id));
  }

  listExecutionVenues(): ExecutionVenueView[] {
    const savedRows = this.vaultDb.prepare("SELECT * FROM execution_venues").all<VenueRow>();
    return buildExecutionVenueViews({
      activeVenueId: this.activeVenueId,
      simulatorCapabilities: this.simulator.capabilities(),
      savedRows,
      decryptCredentials: (enc) => this.vault.decryptJson(enc),
    });
  }

  // ── 22-Broker Watch-Only Portfolio Hub (@luxalgo/broker-sdk) ───────────────

  async validateWatchCredentials(brokerId: BrokerId, credentials: Record<string, string>): Promise<BrokerSnapshot> {
    return this.watchAccounts.validateWatchCredentials(brokerId, credentials);
  }
  async addWatchAccount(input: { broker: BrokerId; label?: string; credentials: Record<string, string>; skipValidation?: boolean }): Promise<WatchAccountView> {
    return this.watchAccounts.addWatchAccount(input);
  }
  removeWatchAccount(id: string): boolean {
    return this.watchAccounts.removeWatchAccount(id);
  }
  async syncWatchAccount(id: string): Promise<{ ok: boolean; account?: WatchAccountView; error?: string }> {
    return this.watchAccounts.syncWatchAccount(id);
  }
  async syncAllWatchAccounts(): Promise<{ synced: number; failures: Array<{ id: string; broker: string; error: string }>; accounts: WatchAccountView[] }> {
    return this.watchAccounts.syncAllWatchAccounts();
  }
  listWatchAccounts(): WatchAccountView[] {
    return this.watchAccounts.listWatchAccounts();
  }
  getWatchAccountFills(id: string): ExecutionFillEvent[] {
    return this.watchAccounts.getWatchAccountFills(id);
  }


  // ── Core Order Execution & 9 Guardrails ────────────────────────────────────

  async submitOrder(input: SubmitOrderInput): Promise<SignalRecord> {
    const symbol = input.symbol.toUpperCase();
    const refPrice = input.price ?? this.simulator.lastPrice(symbol);
    const payload = buildOrderSubmitPayload(input, symbol, refPrice, `sig-${randomUUID().slice(0, 8)}`);

    const record = await this.engine.ingest(ENDPOINT_ID, JSON.stringify(payload), {
      sourceIp: input.source ?? "luxalgo-ai-terminal",
    });

    // If executing on a real broker venue (Alpaca / Binance Testnet / Tradier Sandbox),
    // mirror completed fills into the unified Journal EventBus automatically!
    if (this.activeVenueId !== "simulator" && record.status === "executed" && record.order) {
      this.handleOrderFill(record.order, this.activeVenueId);
    }

    if (record.status === "rejected" && refPrice !== undefined) {
      this.bus.emit("decisionMark", {
        id: randomUUID(),
        time: Date.now(),
        symbol,
        price: refPrice,
        action: "blocked",
        title: `GUARDRAIL BLOCKED ${input.action.toUpperCase()} ${symbol}`,
        summary: buildBlockedDecisionSummary(record),
        source: "relay",
        signalId: record.id,
      });
    }

    this.bus.emit("executionUpdated", { reason: `signal_${record.status}`, symbol });
    return record;
  }

  /**
   * Direct TradingView Alert Webhook receiver supporting trade-relay JSON,
   * TradersPost JSON, and plain text alerts (via trade-relay `parser: "auto"`).
   */
  async ingestTradingViewWebhook(rawBody: string, sourceIp = "tradingview-webhook"): Promise<SignalRecord> {
    const record = await this.engine.ingest(ENDPOINT_ID, rawBody, { sourceIp });
    const symbol = record.signal?.symbol ?? "UNKNOWN";
    const refPrice = record.signal?.referencePrice ?? (symbol !== "UNKNOWN" ? this.simulator.lastPrice(symbol) : undefined);

    if (this.activeVenueId !== "simulator" && record.status === "executed" && record.order) {
      this.handleOrderFill(record.order, this.activeVenueId);
    }

    if (record.status === "rejected" && refPrice !== undefined) {
      this.bus.emit("decisionMark", {
        id: randomUUID(),
        time: Date.now(),
        symbol,
        price: refPrice,
        action: "blocked",
        title: `TV WEBHOOK BLOCKED ${symbol}`,
        summary: buildBlockedDecisionSummary(record),
        source: "relay",
        signalId: record.id,
      });
    }

    this.bus.emit("executionUpdated", { reason: `tv_webhook_${record.status}`, symbol });
    return record;
  }

  async cancelOrder(orderId: string): Promise<void> {
    await this.activePort.cancelOrder(orderId);
    this.bus.emit("executionUpdated", { reason: "order_canceled" });
  }

  async modifyOrder(
    orderId: string,
    patch: { limitPrice?: number; stopPrice?: number; quantity?: number },
  ): Promise<PortOrder> {
    if (this.activeVenueId !== "simulator") {
      throw new Error(`Order modification is currently supported only on simulator venue (active: ${this.activeVenueId})`);
    }
    const updated = this.simulator.modifyOrder(orderId, patch);
    this.bus.emit("executionUpdated", { reason: "order_modified", symbol: updated.symbol });
    return updated;
  }

  async flattenAll(): Promise<{ canceled: number; orders: PortOrder[] }> {
    const result = await this.engine.flattenAll(this.activeVenueId);
    this.bus.emit("executionUpdated", { reason: "flatten_all" });
    return result;
  }

  setKillSwitch(on: boolean, reason: string): { on: boolean; reason?: string } {
    this.engine.setKillSwitch(on, reason);
    const ks = this.engine.status().killSwitch;
    this.bus.emit("killSwitch", ks);
    this.bus.emit("executionUpdated", { reason: on ? "kill_switch_on" : "kill_switch_off" });
    return ks;
  }

  setPaused(paused: boolean): { paused: boolean } {
    this.engine.setPaused(ENDPOINT_ID, paused);
    this.bus.emit("executionUpdated", { reason: paused ? "paused" : "resumed" });
    return { paused };
  }

  getGuardrails(): RiskConfig {
    return structuredClone(this.config.endpoints[0]!.risk);
  }

  updateGuardrails(update: GuardrailsUpdate): RiskConfig {
    const next = mergeGuardrailsConfig(this.getGuardrails(), update);
    this.storage.kvSet("luxalgo_ai:guardrails", JSON.stringify(next));
    this.rebuildEngine();
    this.bus.emit("executionUpdated", { reason: "guardrails_updated" });
    return this.getGuardrails();
  }

  resetSimulator(startingEquity?: number): void {
    this.simulator.reset(startingEquity);
    this.bus.emit("executionUpdated", { reason: "simulator_reset" });
  }

  async getSnapshot(): Promise<{
    activeVenueId: ExecutionVenueId;
    activeEnvironment: string;
    brokerError: string | null;
    status: ReturnType<Engine["status"]>;
    equity: PortEquity;
    startingEquity: number;
    unrealizedPnl: number;
    positions: Array<PortPosition & { currentPrice: number; unrealizedPnl: number; unrealizedPnlPct: number }>;
    openOrders: PortOrder[];
    recentOrders: PortOrder[];
    guardrails: RiskConfig;
    accountStats: Awaited<ReturnType<typeof tradeStatsForPort>> | null;
    venues: ExecutionVenueView[];
    watchAccounts: WatchAccountView[];
  }> {
    let brokerError: string | null = null;
    let equity: PortEquity = { equity: this.simulator.getStartingEquity(), cash: this.simulator.getStartingEquity(), currency: "USD" };
    let rawPositions: PortPosition[] = [];
    let openOrders: PortOrder[] = [];
    let recentOrders: PortOrder[] = [];
    let accountStats: Awaited<ReturnType<typeof tradeStatsForPort>> | null = null;

    try {
      const [eq, pos, open, recent, stats] = await Promise.all([
        this.activePort.getEquity(),
        this.activePort.getPositions(),
        this.activePort.listOrders({ status: "open", limit: 100 }),
        this.activePort.listOrders({ status: "all", limit: 50 }).catch(() => []),
        tradeStatsForPort(this.activePort).catch(() => null),
      ]);
      equity = eq;
      rawPositions = pos;
      openOrders = open;
      recentOrders = recent;
      accountStats = stats;
    } catch (e) {
      brokerError = e instanceof Error ? e.message : String(e);
      if (this.activeVenueId !== "simulator") {
        // Still attempt to fetch open orders for read-limited sandboxes like Tradier
        openOrders = await this.activePort.listOrders({ status: "open", limit: 50 }).catch(() => []);
      }
    }

    const { positions, totalUnrealized } = computeMarkedPositions(
      rawPositions,
      (sym) => this.simulator.lastPrice(sym),
    );

    return {
      activeVenueId: this.activeVenueId,
      activeEnvironment: this.activePort.environment,
      brokerError,
      status: this.engine.status(),
      equity,
      startingEquity: this.activeVenueId === "simulator" ? this.simulator.getStartingEquity() : equity.equity,
      unrealizedPnl: totalUnrealized,
      positions,
      openOrders,
      recentOrders,
      guardrails: this.getGuardrails(),
      accountStats,
      venues: this.listExecutionVenues(),
      watchAccounts: this.listWatchAccounts(),
    };
  }

  listSignals(limit = 40): SignalRecord[] {
    return this.storage.listSignals({ limit });
  }

  getSignal(id: string): SignalRecord | undefined {
    return this.storage.getSignal(id);
  }

  async replaySignal(id: string): Promise<SignalRecord> {
    const rec = await this.engine.replay(id);
    this.bus.emit("executionUpdated", { reason: "signal_replayed" });
    return rec;
  }

  listBrokerCatalog(): Array<BrokerInfo & { executionSupported: boolean; mode: "simulator" | "execute-ready" | "watch-only" }> {
    return buildBrokerCatalog();
  }

  close(): void {
    this.simulator.closeDb();
    this.storage.close();
    this.vaultDb.close();
  }
}
