import { Hono } from "hono";
import type { BrokerId } from "@luxalgo/broker-sdk";
import {
  GEMINI_LIVE_MODELS,
  GEMINI_LIVE_VOICES,
  GEMINI_MODELS,
  type LlmSettings,
  type MultimodalTurnInput,
} from "@luxalgo-ai/llm-router";
import type { AutonomyMode, FeedMode, Timeframe } from "@luxalgo-ai/shared";
import {
  LIVE_TRADING_ACKNOWLEDGEMENT,
  type ExecutionVenueId,
  type GuardrailsUpdate,
  type SubmitOrderInput,
} from "@luxalgo-ai/engine-execution";
import type { TradingViewMarket } from "@luxalgo-ai/engine-market-feed";
import type { RiskProfileConfig } from "@luxalgo-ai/engine-risk";
import { exportWorkspaceBackup, restoreWorkspaceBackup } from "./backup.js";
import { runSafetyChaosSuite } from "./chaos.js";
import type { LuxAlgoKernel } from "./kernel.js";

export function createApiApp(kernel: LuxAlgoKernel): Hono {
  const api = new Hono();

  api.onError((err, c) => {
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ ok: false, error: message }, 400);
  });

  api.get("/health", (c) =>
    c.json({
      ok: true,
      app: "LuxAlgo-AI Terminal",
      version: "1.0.0",
      milestone: 4,
      engines: 9,
      mcpEndpoint: "/mcp",
      toolCount: kernel.getTools().length,
      activeExecutionVenue: kernel.execution.getActiveVenueId(),
      watchAccountsCount: kernel.execution.listWatchAccounts().length,
      uptimeSec: Math.round(process.uptime()),
      time: new Date().toISOString(),
      market: kernel.market.getState(),
      autonomyMode: kernel.getAutonomyMode(),
    }),
  );

  // ── Loop Engineering Real-Time Diagnostics (All 9 Engines + Live TPM + Risk) ─
  api.get("/system/diagnostics", async (c) => {
    const mkt = kernel.market.getState();
    const execSnap = await kernel.execution.getSnapshot();
    const riskHud = kernel.risk.syncEquity(execSnap.equity.equity);
    const liveStatus = kernel.agents.getLiveStatus();
    const strategies = kernel.pine.listStrategies();
    const journal = kernel.journal.getOverview();
    return c.json({
      ok: true,
      timestamp: new Date().toISOString(),
      uptimeSec: Math.round(process.uptime()),
      engines: {
        velaMarket: { ok: Boolean(mkt.activeSymbol), activeSymbol: mkt.activeSymbol, timeframe: mkt.activeTimeframe, source: mkt.source },
        pineTs: { ok: strategies.length > 0, strategiesCount: strategies.length, liveScannerEnabled: kernel.pine.isLiveScannerEnabled() },
        edgeStats: kernel.edgeStats.getStatus(),
        whaleOptions: { ok: true, eventsCount: kernel.whale.getSummaryForSymbol(mkt.activeSymbol).topEvents.length },
        marketTrackers: { ok: true },
        propRiskGate: { ok: !riskHud.breached, dailyHeadroom: riskHud.dailyHeadroom, maxHeadroom: riskHud.maxHeadroom },
        executionRelay: { ok: true, venue: kernel.execution.getActiveVenueId(), killSwitchOn: execSnap.status.killSwitch.on, equity: execSnap.equity.equity },
        tradeJournal: { ok: true, totalTrades: journal.metrics.totalTrades, edgeScore: journal.edgeScore.score },
        geminiLive: {
          ok: true,
          connected: liveStatus.connected,
          model: liveStatus.model,
          transport: liveStatus.transport,
          tpmUsed: liveStatus.tpm.usedTpm,
          tpmLimit: liveStatus.tpm.limitTpm,
          tpmUtilizationPct: liveStatus.tpm.utilizationPct,
        },
      },
      mcpToolsCount: kernel.getTools().length,
    });
  });

  api.get("/state", async (c) => {
    const state = await kernel.getGlobalState();
    return c.json({ ok: true, ...state });
  });

  // ── Market Feed ─────────────────────────────────────────────────────────────
  api.get("/market/bars", async (c) => {
    const state = kernel.market.getState();
    const symbol = (c.req.query("symbol") ?? state.activeSymbol).toUpperCase();
    const timeframe = (c.req.query("timeframe") as Timeframe | undefined) ?? state.activeTimeframe;
    const limit = Math.min(500, Math.max(10, Number(c.req.query("limit") ?? 250) || 250));
    const bars = await kernel.market.getBars(symbol, timeframe, limit);
    return c.json({ ok: true, symbol, timeframe, bars });
  });

  api.post("/market/select", async (c) => {
    const body = (await c.req.json()) as {
      feedMode?: FeedMode;
      symbol?: string;
      timeframe?: Timeframe;
    };
    const selection = await kernel.market.setSelection(body);
    const activeStrat =
      kernel.pine.listStrategies().find((s) => s.enabledForLiveScan) ?? kernel.pine.listStrategies()[0];
    let pineResult = kernel.pine.getLastResult();
    if (activeStrat && selection.bars.length >= 20) {
      try {
        pineResult = await kernel.pine.run({
          strategyId: activeStrat.id,
          symbol: selection.activeSymbol,
          timeframe: selection.activeTimeframe,
          bars: selection.bars,
        });
      } catch {
        // ignore pine run failure during symbol switch
      }
    }
    return c.json({
      ok: true,
      ...selection,
      pineResult,
      decisionMarks: kernel.getDecisionMarks(selection.activeSymbol),
    });
  });

  // ── TradingView Live Search, Technical Analysis & Multi-Market Screener ────
  api.get("/market/tradingview/search", async (c) => {
    const q = c.req.query("q") ?? "";
    const market = (c.req.query("market") ?? "all") as TradingViewMarket | "all";
    const limit = Math.min(30, Math.max(1, Number(c.req.query("limit") ?? 15) || 15));
    const results = await kernel.market.searchTradingView(q, market, limit);
    return c.json({ ok: true, q, market, results });
  });

  api.get("/market/tradingview/ta", async (c) => {
    const symbol = (c.req.query("symbol") ?? kernel.market.getState().activeSymbol).toUpperCase();
    const quote = await kernel.market.getTradingViewTa(symbol);
    return c.json({ ok: Boolean(quote), symbol, quote });
  });

  api.get("/market/tradingview/screener", async (c) => {
    const market = (c.req.query("market") ?? "america") as Exclude<TradingViewMarket, "global">;
    const results = await kernel.market.getTradingViewScreener(market);
    return c.json({ ok: true, market, results });
  });

  // ── TradingView Alert Webhook Receiver (JSON, TradersPost, or Plain Text) ──
  api.post("/webhooks/tradingview", async (c) => {
    const rawBody = await c.req.text();
    const sourceIp = c.req.header("x-forwarded-for") ?? "tradingview-webhook";
    const signalRecord = await kernel.execution.ingestTradingViewWebhook(rawBody, sourceIp);
    const snapshot = await kernel.execution.getSnapshot();
    const riskHud = kernel.risk.syncEquity(snapshot.equity.equity);
    return c.json({
      ok: signalRecord.status === "executed",
      signalRecord,
      snapshot,
      riskHud,
      journal: kernel.journal.getOverview(),
    });
  });

  // ── PineTS Studio ───────────────────────────────────────────────────────────
  api.get("/pine/strategies", (c) =>
    c.json({
      ok: true,
      liveScannerEnabled: kernel.pine.isLiveScannerEnabled(),
      strategies: kernel.pine.listStrategies(),
      lastResult: kernel.pine.getLastResult(),
    }),
  );

  api.post("/pine/strategies", async (c) => {
    const body = (await c.req.json()) as { id: string; source: string; enabledForLiveScan?: boolean };
    const saved = kernel.pine.saveStrategy(body.id, body.source, body.enabledForLiveScan);
    return c.json({ ok: true, strategy: saved, strategies: kernel.pine.listStrategies() });
  });

  api.post("/pine/run", async (c) => {
    const body = (await c.req.json()) as {
      strategyId?: string;
      source?: string;
      symbol?: string;
      timeframe?: Timeframe;
    };
    const mkt = kernel.market.getState();
    const symbol = (body.symbol ?? mkt.activeSymbol).toUpperCase();
    const timeframe = body.timeframe ?? mkt.activeTimeframe;
    const bars = await kernel.market.getBars(symbol, timeframe, 250);
    const result = await kernel.pine.run({
      strategyId: body.strategyId,
      source: body.source,
      symbol,
      timeframe,
      bars,
      alertMode: "all",
    });
    return c.json({ ok: true, result });
  });

  api.post("/pine/scanner", async (c) => {
    const body = (await c.req.json()) as { enabled: boolean };
    return c.json({ ok: true, ...kernel.pine.setLiveScanner(Boolean(body.enabled)) });
  });

  api.post("/pine/trigger-signal", async (c) => {
    const body = (await c.req.json()) as {
      action: "buy" | "sell";
      symbol?: string;
      strategyId?: string;
      message?: string;
    };
    const mkt = kernel.market.getState();
    const symbol = (body.symbol ?? mkt.activeSymbol).toUpperCase();
    const price = kernel.market.getLastPrice(symbol) ?? 100;
    const outcome = await kernel.handlePineSignal({
      strategyId: body.strategyId ?? "manual-pine-trigger",
      symbol,
      action: body.action,
      price,
      time: Date.now(),
      message: body.message ?? `PineTS Signal ${body.action.toUpperCase()} ${symbol} @ ${price}`,
    });
    return c.json({ ok: true, outcome });
  });

  // ── Market Intelligence 360° (edge-stats + whale-options + market-trackers + TradingView TA) ─
  api.get("/intel/summary", async (c) => {
    const symbol = (c.req.query("symbol") ?? kernel.market.getState().activeSymbol).toUpperCase();
    const bareSymbol = symbol.includes(":") ? symbol.slice(symbol.lastIndexOf(":") + 1) : symbol;
    const fetchedAt = new Date().toISOString();

    const health: {
      edgeStats: { ok: boolean; error?: string };
      whale: { ok: boolean; error?: string };
      trackers: { ok: boolean; error?: string };
      tradingviewTa: { ok: boolean; error?: string };
    } = {
      edgeStats: { ok: true },
      whale: { ok: true },
      trackers: { ok: true },
      tradingviewTa: { ok: true },
    };

    const [edgeSnapshot, trackersSummary, tradingviewTa] = await Promise.all([
      kernel.edgeStats.getSymbolEdgeSnapshot(bareSymbol).catch((e) => {
        const msg = e instanceof Error ? e.message : String(e);
        health.edgeStats = { ok: false, error: msg };
        return {
          requestedSymbol: bareSymbol,
          resolvedSymbol: bareSymbol,
          edges: [],
          error: msg,
        };
      }),
      kernel.trackers.getSummaryForSymbol(bareSymbol).catch((e) => {
        health.trackers = { ok: false, error: e instanceof Error ? e.message : String(e) };
        return {
          requestedSymbol: bareSymbol,
          congress: [],
          insiders: [],
          contracts: [],
          fed: [],
        };
      }),
      kernel.market.getTradingViewTa(symbol).catch((e) => {
        health.tradingviewTa = { ok: false, error: e instanceof Error ? e.message : String(e) };
        return null;
      }),
    ]);

    if ("error" in edgeSnapshot && edgeSnapshot.error) {
      health.edgeStats = { ok: false, error: String(edgeSnapshot.error) };
    }
    if (!tradingviewTa && health.tradingviewTa.ok) {
      health.tradingviewTa = { ok: false, error: "No TradingView TA snapshot returned" };
    }

    let whaleSummary: ReturnType<typeof kernel.whale.getSummaryForSymbol>;
    try {
      whaleSummary = kernel.whale.getSummaryForSymbol(bareSymbol);
    } catch (e) {
      health.whale = { ok: false, error: e instanceof Error ? e.message : String(e) };
      whaleSummary = {
        requestedSymbol: bareSymbol,
        resolvedUnderlying: bareSymbol,
        topEvents: [],
        gex: null,
        heatmap: null,
        maxPain: null,
        netFlow: [],
        status: { underlyings: [], ticksStored: 0, eventsStored: 0 },
      } as unknown as ReturnType<typeof kernel.whale.getSummaryForSymbol>;
    }

    let presets: ReturnType<typeof kernel.edgeStats.listPresets> = [];
    try {
      presets = kernel.edgeStats.listPresets();
    } catch (e) {
      health.edgeStats = { ok: false, error: e instanceof Error ? e.message : String(e) };
    }

    return c.json({
      ok: true,
      symbol,
      fetchedAt,
      health,
      tradingviewTa,
      edgeStats: {
        status: kernel.edgeStats.getStatus(),
        snapshot: edgeSnapshot,
        presets: presets.map((p) => ({
          id: p.id,
          title: p.title,
          category: p.category,
          summary: p.summary,
          outcome: p.outcome,
          where: p.where,
        })),
      },
      whale: whaleSummary,
      trackers: trackersSummary,
    });
  });

  api.post("/intel/edge/query", async (c) => {
    try {
      const body = (await c.req.json()) as { symbol?: string; dsl?: string; groupBy?: string; force?: boolean };
      const dsl = typeof body?.dsl === "string" ? body.dsl.trim() : "";
      if (!dsl) {
        return c.json({ ok: false, error: "dsl must be a non-empty string" }, 400);
      }
      const symbol = (body.symbol ?? kernel.market.getState().activeSymbol).toUpperCase();
      const result = await kernel.edgeStats.runQueryDsl({
        symbol,
        dsl,
        ...(body.groupBy ? { groupBy: body.groupBy } : {}),
        force: body.force ?? true,
      });
      return c.json({ ok: true, result });
    } catch (e) {
      return c.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, 400);
    }
  });

  api.post("/intel/edge/preset", async (c) => {
    try {
      const body = (await c.req.json()) as { presetId?: string; symbol?: string; params?: Record<string, number | string> };
      const presetId = typeof body?.presetId === "string" ? body.presetId.trim() : "";
      if (!presetId) {
        return c.json({ ok: false, error: "presetId must be a non-empty string" }, 400);
      }
      const symbol = (body.symbol ?? kernel.market.getState().activeSymbol).toUpperCase();
      const result = await kernel.edgeStats.runPresetById({
        presetId,
        symbol,
        params: body.params ?? {},
        force: true,
      });
      return c.json({ ok: true, result });
    } catch (e) {
      return c.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, 400);
    }
  });

  api.get("/intel/whale/summary", (c) => {
    const symbol = (c.req.query("symbol") ?? kernel.market.getState().activeSymbol).toUpperCase();
    return c.json({ ok: true, ...kernel.whale.getSummaryForSymbol(symbol) });
  });

  api.get("/intel/whale/recent", (c) => {
    const ticker = c.req.query("ticker") || undefined;
    const limit = Math.min(100, Number(c.req.query("limit") ?? 25) || 25);
    return c.json({ ok: true, events: kernel.whale.getRecentEvents({ ticker, limit }) });
  });

  api.get("/intel/trackers/search", async (c) => {
    const q = c.req.query("q") ?? "";
    const results = q.trim() ? await kernel.trackers.search(q.trim(), 20) : [];
    return c.json({ ok: true, q, results });
  });

  api.post("/intel/trackers/sync", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { sources?: string[] };
    const sources = (body.sources?.length ? body.sources : ["federalreserve"]) as Array<"federalreserve" | "cftc" | "finra" | "usaspending">;
    const summary = await kernel.trackers.syncLiveSources(sources);
    return c.json({ ok: summary.ok || summary.partialOk, summary });
  });

  // ── Execution, Guardrails, Simulator & Broker SDK ───────────────────────────
  api.get("/execution/snapshot", async (c) => {
    const snapshot = await kernel.execution.getSnapshot();
    return c.json({
      ok: true,
      ...snapshot,
      signals: kernel.execution.listSignals(40),
      brokers: kernel.execution.listBrokerCatalog(),
    });
  });

  api.post("/execution/order", async (c) => {
    const body = (await c.req.json()) as SubmitOrderInput & { bypassRiskGate?: boolean };
    const { riskCheck, signalRecord } = await kernel.placeOrderWithRiskGate(body);
    const snapshot = await kernel.execution.getSnapshot();
    const riskHud = kernel.risk.syncEquity(snapshot.equity.equity);
    return c.json({
      ok: riskCheck.approved && signalRecord?.status === "executed",
      riskCheck,
      signalRecord,
      snapshot,
      riskHud,
      journal: kernel.journal.getOverview(),
    });
  });

  api.delete("/execution/orders/:id", async (c) => {
    await kernel.execution.cancelOrder(c.req.param("id"));
    return c.json({ ok: true, snapshot: await kernel.execution.getSnapshot() });
  });

  api.patch("/execution/orders/:id", async (c) => {
    try {
      const body = (await c.req.json()) as {
        limitPrice?: number;
        stopPrice?: number;
        quantity?: number;
      };
      const patch: { limitPrice?: number; stopPrice?: number; quantity?: number } = {};
      if (body.limitPrice !== undefined) patch.limitPrice = Number(body.limitPrice);
      if (body.stopPrice !== undefined) patch.stopPrice = Number(body.stopPrice);
      if (body.quantity !== undefined) patch.quantity = Number(body.quantity);
      const order = await kernel.execution.modifyOrder(c.req.param("id"), patch);
      return c.json({ ok: true, order, snapshot: await kernel.execution.getSnapshot() });
    } catch (e) {
      return c.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, 400);
    }
  });

  api.post("/execution/flatten", async (c) => {
    const result = await kernel.execution.flattenAll();
    const snapshot = await kernel.execution.getSnapshot();
    return c.json({ ok: true, result, snapshot, journal: kernel.journal.getOverview() });
  });

  api.post("/execution/kill", async (c) => {
    const body = (await c.req.json()) as { on: boolean; reason?: string };
    const killSwitch = kernel.execution.setKillSwitch(Boolean(body.on), body.reason ?? "Terminal Kill Switch");
    if (killSwitch.on) {
      kernel.setAutonomyMode("paused");
    }
    return c.json({ ok: true, killSwitch, autonomyMode: kernel.getAutonomyMode() });
  });

  api.post("/execution/pause", async (c) => {
    const body = (await c.req.json()) as { paused: boolean };
    return c.json({ ok: true, ...kernel.execution.setPaused(Boolean(body.paused)) });
  });

  api.patch("/execution/guardrails", async (c) => {
    const body = (await c.req.json()) as GuardrailsUpdate;
    const guardrails = kernel.execution.updateGuardrails(body);
    return c.json({ ok: true, guardrails });
  });

  api.get("/execution/signals", (c) => {
    const limit = Math.min(200, Math.max(1, Number(c.req.query("limit") ?? 40) || 40));
    return c.json({ ok: true, signals: kernel.execution.listSignals(limit) });
  });

  api.post("/execution/signals/:id/replay", async (c) => {
    const record = await kernel.execution.replaySignal(c.req.param("id"));
    return c.json({ ok: true, record, snapshot: await kernel.execution.getSnapshot() });
  });

  api.post("/execution/simulator/reset", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { startingEquity?: number; clearJournal?: boolean };
    const eq = body.startingEquity && body.startingEquity > 0 ? body.startingEquity : 100_000;
    kernel.execution.resetSimulator(eq);
    const riskHud = kernel.risk.reset(eq);
    kernel.journal.setInitialBalance(eq);
    if (body.clearJournal) {
      kernel.journal.clearAll();
    }
    return c.json({
      ok: true,
      snapshot: await kernel.execution.getSnapshot(),
      riskHud,
      journal: kernel.journal.getOverview(),
    });
  });

  api.get("/execution/brokers", (c) => c.json({ ok: true, brokers: kernel.execution.listBrokerCatalog() }));

  // ── Milestone 4: Broker Graduation (Execution Venues) ──────────────────────
  api.get("/execution/venues", (c) =>
    c.json({
      ok: true,
      activeVenueId: kernel.execution.getActiveVenueId(),
      liveAcknowledgementSentence: LIVE_TRADING_ACKNOWLEDGEMENT,
      venues: kernel.execution.listExecutionVenues(),
    }),
  );

  api.post("/execution/venues/configure", async (c) => {
    const body = (await c.req.json()) as {
      venueId: Exclude<ExecutionVenueId, "simulator">;
      credentials: Record<string, string>;
      acknowledgeLiveTrading?: string;
      activate?: boolean;
    };
    const venue = kernel.execution.configureExecutionVenue({
      venueId: body.venueId,
      credentials: body.credentials ?? {},
      ...(body.acknowledgeLiveTrading ? { acknowledgeLiveTrading: body.acknowledgeLiveTrading } : {}),
      activate: Boolean(body.activate),
    });
    return c.json({
      ok: true,
      venue,
      activeVenueId: kernel.execution.getActiveVenueId(),
      venues: kernel.execution.listExecutionVenues(),
    });
  });

  api.post("/execution/venues/active", async (c) => {
    const body = (await c.req.json()) as { venueId: ExecutionVenueId };
    const venue = kernel.execution.setActiveVenue(body.venueId);
    return c.json({
      ok: true,
      venue,
      activeVenueId: kernel.execution.getActiveVenueId(),
      venues: kernel.execution.listExecutionVenues(),
    });
  });

  api.post("/execution/venues/:id/test", async (c) => {
    const venueId = c.req.param("id") as ExecutionVenueId;
    const result = await kernel.execution.testExecutionVenue(venueId);
    return c.json({ ...result, venues: kernel.execution.listExecutionVenues() });
  });

  api.delete("/execution/venues/:id", (c) => {
    const venueId = c.req.param("id") as Exclude<ExecutionVenueId, "simulator">;
    kernel.execution.removeExecutionVenue(venueId);
    return c.json({
      ok: true,
      activeVenueId: kernel.execution.getActiveVenueId(),
      venues: kernel.execution.listExecutionVenues(),
    });
  });

  // ── Milestone 4: Watch-Only Portfolio Hub (22 Brokers via broker-sdk) ──────
  api.get("/execution/watch", (c) =>
    c.json({ ok: true, accounts: kernel.execution.listWatchAccounts() }),
  );

  api.post("/execution/watch/validate", async (c) => {
    const body = (await c.req.json()) as { broker: BrokerId; credentials: Record<string, string> };
    const snapshot = await kernel.execution.validateWatchCredentials(body.broker, body.credentials ?? {});
    return c.json({
      ok: true,
      broker: snapshot.broker,
      accountCount: snapshot.accounts.length,
      totalEquity: Number(snapshot.accounts.reduce((s, a) => s + a.equity, 0).toFixed(2)),
    });
  });

  api.post("/execution/watch", async (c) => {
    const body = (await c.req.json()) as {
      broker: BrokerId;
      label?: string;
      credentials: Record<string, string>;
      skipValidation?: boolean;
    };
    const account = await kernel.execution.addWatchAccount({
      broker: body.broker,
      label: body.label,
      credentials: body.credentials ?? {},
      skipValidation: Boolean(body.skipValidation),
    });
    return c.json({ ok: true, account, accounts: kernel.execution.listWatchAccounts() });
  });

  api.post("/execution/watch/sync-all", async (c) => {
    const result = await kernel.execution.syncAllWatchAccounts();
    return c.json({ ok: true, ...result });
  });

  api.post("/execution/watch/:id/sync", async (c) => {
    const result = await kernel.execution.syncWatchAccount(c.req.param("id"));
    return c.json({ ...result, accounts: kernel.execution.listWatchAccounts() });
  });

  api.post("/execution/watch/:id/import-journal", (c) => {
    const fills = kernel.execution.getWatchAccountFills(c.req.param("id"));
    let inserted = 0;
    for (const f of fills) {
      if (kernel.journal.recordFill(f).inserted) inserted += 1;
    }
    return c.json({
      ok: true,
      totalFills: fills.length,
      inserted,
      journal: kernel.journal.getOverview(),
    });
  });

  api.delete("/execution/watch/:id", (c) => {
    const removed = kernel.execution.removeWatchAccount(c.req.param("id"));
    return c.json({ ok: removed, accounts: kernel.execution.listWatchAccounts() });
  });

  // ── Risk Engine (prop-firm-sim-core) ────────────────────────────────────────
  api.get("/risk/state", (c) =>
    c.json({ ok: true, hud: kernel.risk.getHudState(), config: kernel.risk.getConfig() }),
  );

  api.patch("/risk/config", async (c) => {
    const body = (await c.req.json()) as Partial<RiskProfileConfig>;
    const hud = kernel.risk.updateConfig(body);
    return c.json({ ok: true, hud, config: kernel.risk.getConfig() });
  });

  api.post("/risk/simulate", async (c) => {
    const body = (await c.req.json()) as {
      winRate?: number;
      avgWinR?: number;
      avgLossR?: number;
      tradesPerDay?: number;
      riskPct?: number;
      paths?: number;
    };
    const result = kernel.risk.runMonteCarlo({
      winRate: body.winRate ?? 0.52,
      avgWinR: body.avgWinR ?? 1.8,
      avgLossR: body.avgLossR ?? 1.0,
      tradesPerDay: body.tradesPerDay ?? 3,
      riskPct: body.riskPct ?? 1.0,
      paths: body.paths ?? 3000,
    });
    return c.json({ ok: true, result });
  });

  api.post("/risk/optimal-risk", async (c) => {
    const body = (await c.req.json()) as {
      winRate?: number;
      avgWinR?: number;
      avgLossR?: number;
      tradesPerDay?: number;
      paths?: number;
    };
    const result = kernel.risk.runOptimalRiskSweep({
      winRate: body.winRate ?? 0.52,
      avgWinR: body.avgWinR ?? 1.8,
      avgLossR: body.avgLossR ?? 1.0,
      tradesPerDay: body.tradesPerDay ?? 3,
      paths: body.paths ?? 1500,
    });
    return c.json({ ok: true, result });
  });

  // ── Journal (journal-core + importers) ──────────────────────────────────────
  api.get("/journal/overview", (c) => c.json({ ok: true, ...kernel.journal.getOverview() }));

  api.get("/journal/calendar", (c) => {
    const now = new Date();
    const year = Number(c.req.query("year") ?? now.getUTCFullYear());
    const month = Number(c.req.query("month") ?? now.getUTCMonth() + 1);
    return c.json({ ok: true, year, month, days: kernel.journal.getCalendar(year, month) });
  });

  api.post("/journal/import", async (c) => {
    const body = (await c.req.json()) as { csv: string; accountId?: string };
    const report = kernel.journal.importStatement(body.csv ?? "", body.accountId ?? "imported");
    return c.json({ ok: report.insertedCount > 0 || report.formatId !== null, report, overview: kernel.journal.getOverview() });
  });

  api.get("/journal/export.csv", (c) => {
    const csv = kernel.journal.exportCsv();
    return c.body(csv, 200, {
      "content-type": "text/csv; charset=utf-8",
      "content-disposition": 'attachment; filename="luxalgo-journal-executions.csv"',
      "cache-control": "no-store",
    });
  });

  api.post("/journal/annotations", async (c) => {
    const body = (await c.req.json()) as {
      tradeKey: string;
      note?: string;
      tags?: string[];
      mistakes?: string[];
      playbook?: string;
      rating?: number;
      stopLoss?: number;
      profitTarget?: number;
      reviewed?: boolean;
    };
    kernel.journal.saveTradeAnnotation(body.tradeKey, body);
    return c.json({ ok: true, overview: kernel.journal.getOverview() });
  });

  // ── Multi-Agent Studio, Gemini Live Multimodal Router & Unified MCP Registry ──
  api.get("/agents/state", (c) =>
    c.json({
      ok: true,
      settings: kernel.agents.getSettings(true),
      geminiModels: GEMINI_MODELS,
      geminiLiveModels: GEMINI_LIVE_MODELS,
      geminiLiveVoices: GEMINI_LIVE_VOICES,
      liveStatus: kernel.agents.getLiveStatus(),
      liveInsights: kernel.agents.listLiveInsights(),
      runs: kernel.agents.listRuns(),
      memory: kernel.agents.listMemory(),
      chat: kernel.agents.getChatHistory(),
      tools: kernel.getTools().map((t) => ({
        name: t.name,
        category: t.category,
        readOnly: t.readOnly,
        description: t.description,
      })),
    }),
  );

  api.patch("/agents/settings", async (c) => {
    const body = (await c.req.json()) as Partial<LlmSettings>;
    const settings = kernel.agents.updateSettings(body);
    return c.json({ ok: true, settings, liveStatus: kernel.agents.getLiveStatus() });
  });

  api.get("/agents/live/status", (c) =>
    c.json({
      ok: true,
      liveStatus: kernel.agents.getLiveStatus(),
      liveInsights: kernel.agents.listLiveInsights(),
    }),
  );

  api.post("/agents/live/connect", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { lang?: "en" | "th" };
    const liveStatus = await kernel.agents.connectLive(body.lang ?? "en");
    return c.json({ ok: true, liveStatus });
  });

  api.post("/agents/live/disconnect", async (c) => {
    const liveStatus = await kernel.agents.disconnectLive();
    return c.json({ ok: true, liveStatus });
  });

  api.post("/agents/live/token", async (c) => {
    try {
      const body = (await c.req.json().catch(() => ({}))) as { lang?: "en" | "th"; model?: string };
      const session = await kernel.agents.createBrowserWebRtcSession({
        lang: body.lang ?? "en",
        ...(body.model ? { modelOverride: body.model } : {}),
      });
      return c.json({ ok: true, ...session });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      const isRateLimited = /(429|RESOURCE_EXHAUSTED|Rate limit|quota)/i.test(message);
      return c.json({ ok: false, error: message, rateLimited: isRateLimited }, isRateLimited ? 429 : 400);
    }
  });

  api.post("/agents/live/tool-exec", async (c) => {
    const body = (await c.req.json()) as { name: string; args?: Record<string, unknown> };
    const result = await kernel.agents.executeToolByName(body.name, body.args ?? {});
    return c.json({ ok: result.trace.ok, trace: result.trace, data: result.data });
  });

  api.post("/agents/live/pulse", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      enabled?: boolean;
      intervalSec?: number;
      triggerNow?: boolean;
      symbol?: string;
      lang?: "en" | "th";
      chartImageBase64?: string;
      includeAudioOutput?: boolean;
    };
    if (body.enabled !== undefined || body.intervalSec !== undefined) {
      kernel.agents.setRealtimePulse({
        ...(body.enabled !== undefined ? { enabled: body.enabled } : {}),
        ...(body.intervalSec !== undefined ? { intervalSec: body.intervalSec } : {}),
      });
    }
    let insight = null;
    if (body.triggerNow) {
      insight = await kernel.agents.runRealtimePulse({
        symbol: body.symbol,
        trigger: "manual-pulse-readonly",
        lang: body.lang,
        chartImageBase64: body.chartImageBase64,
        includeAudioOutput: body.includeAudioOutput,
      });
    }
    return c.json({
      ok: true,
      liveStatus: kernel.agents.getLiveStatus(),
      liveInsights: kernel.agents.listLiveInsights(),
      ...(insight ? { insight } : {}),
    });
  });

  api.post("/agents/run-cycle", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as {
      symbol?: string;
      trigger?: string;
      forceExecuteInCoPilot?: boolean;
      chartImageBase64?: string;
    };
    const run = await kernel.agents.runCycle(body);
    return c.json({ ok: true, run, liveStatus: kernel.agents.getLiveStatus() });
  });

  api.post("/agents/reflect", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { symbol?: string };
    const note = await kernel.agents.runReflection(body.symbol);
    return c.json({ ok: true, note, memory: kernel.agents.listMemory() });
  });

  api.post("/agents/memory", async (c) => {
    const body = (await c.req.json()) as {
      category?: "playbook" | "mistake" | "regime" | "reflection";
      symbol?: string;
      content: string;
    };
    const note = kernel.agents.addMemory({
      category: body.category ?? "playbook",
      ...(body.symbol ? { symbol: body.symbol.toUpperCase() } : {}),
      content: body.content,
      source: "user",
    });
    return c.json({ ok: true, note, memory: kernel.agents.listMemory() });
  });

  api.delete("/agents/memory/:id", (c) => {
    kernel.agents.deleteMemory(c.req.param("id"));
    return c.json({ ok: true, memory: kernel.agents.listMemory() });
  });

  api.post("/agents/chat", async (c) => {
    const body = (await c.req.json()) as {
      message?: string;
      lang?: "en" | "th";
      images?: MultimodalTurnInput["images"];
      audioBase64?: string;
      audioMimeType?: string;
      videoFrameBase64?: string;
      mode?: "queue" | "immediate";
      includeAudioOutput?: boolean;
    };
    const multimodal: MultimodalTurnInput = {
      ...(body.images?.length ? { images: body.images } : {}),
      ...(body.audioBase64 ? { audioBase64: body.audioBase64, audioMimeType: body.audioMimeType } : {}),
      ...(body.videoFrameBase64 ? { videoFrameBase64: body.videoFrameBase64 } : {}),
      ...(body.mode ? { mode: body.mode } : {}),
      ...(body.includeAudioOutput !== undefined ? { includeAudioOutput: body.includeAudioOutput } : {}),
      ...(body.lang ? { lang: body.lang } : {}),
    };
    const reply = await kernel.agents.chat(body.message ?? "", body.lang, multimodal);
    return c.json({
      ok: true,
      reply,
      chat: kernel.agents.getChatHistory(),
      liveStatus: kernel.agents.getLiveStatus(),
    });
  });

  api.delete("/agents/chat", (c) => {
    kernel.agents.clearChat();
    return c.json({ ok: true });
  });

  // ── Persistent Price Alerts (SQLite) ────────────────────────────────────────
  api.get("/alerts", (c) => {
    const symbol = c.req.query("symbol");
    return c.json({ ok: true, alerts: kernel.listAlerts(symbol) });
  });

  api.post("/alerts", async (c) => {
    try {
      const body = (await c.req.json()) as {
        symbol?: string;
        targetPrice?: number;
        condition?: "above" | "below";
        note?: string;
      };
      const alert = kernel.createAlert({
        symbol: body?.symbol ?? "",
        targetPrice: Number(body?.targetPrice),
        condition: body?.condition as "above" | "below",
        note: body?.note,
      });
      return c.json({ ok: true, alert }, 201);
    } catch (e) {
      return c.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, 400);
    }
  });

  api.patch("/alerts/:id", async (c) => {
    try {
      const id = c.req.param("id");
      const body = (await c.req.json()) as {
        active?: boolean;
        targetPrice?: number;
        condition?: "above" | "below";
        note?: string;
        reset?: boolean;
      };
      const patch: {
        active?: boolean;
        targetPrice?: number;
        condition?: "above" | "below";
        note?: string;
        reset?: boolean;
      } = {};
      if (body.active !== undefined) patch.active = Boolean(body.active);
      if (body.targetPrice !== undefined) patch.targetPrice = Number(body.targetPrice);
      if (body.condition !== undefined) patch.condition = body.condition;
      if (body.note !== undefined) patch.note = body.note;
      if (body.reset !== undefined) patch.reset = Boolean(body.reset);
      const alert = kernel.updateAlert(id, patch);
      if (!alert) return c.json({ ok: false, error: "Alert not found" }, 404);
      return c.json({ ok: true, alert });
    } catch (e) {
      return c.json({ ok: false, error: e instanceof Error ? e.message : String(e) }, 400);
    }
  });

  api.delete("/alerts/:id", (c) => {
    const ok = kernel.deleteAlert(c.req.param("id"));
    if (!ok) return c.json({ ok: false, error: "Alert not found" }, 404);
    return c.json({ ok: true });
  });

  // ── Autonomy Control ────────────────────────────────────────────────────────
  api.post("/autonomy", async (c) => {
    const body = (await c.req.json()) as { mode: AutonomyMode };
    const mode = kernel.setAutonomyMode(body.mode);
    return c.json({ ok: true, autonomyMode: mode });
  });

  // ── Milestone 4: Workspace Backup / Restore & Chaos Safety Self-Test ───────
  api.get("/system/backup", (c) => {
    const bundle = exportWorkspaceBackup(kernel);
    return c.json({ ok: true, backup: bundle });
  });

  api.post("/system/restore", async (c) => {
    const body = (await c.req.json()) as { backup?: unknown; replaceJournal?: boolean };
    const payload = body && typeof body === "object" && "backup" in body ? body.backup : body;
    const summary = restoreWorkspaceBackup(kernel, payload, {
      replaceJournal: Boolean(body?.replaceJournal),
    });
    return c.json({ ok: true, summary });
  });

  api.post("/system/chaos-test", async (c) => {
    const report = await runSafetyChaosSuite(kernel);
    return c.json(report);
  });

  return api;
}
