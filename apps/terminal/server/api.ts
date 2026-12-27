import { Hono } from "hono";
import { exportWorkspaceBackup, restoreWorkspaceBackup } from "./backup.js";
import { runSafetyChaosSuite } from "./chaos.js";
import type { LuxAlgoKernel } from "./kernel.js";
import { registerAgentRoutes } from "./routes/agents.js";
import { registerExecutionRiskJournalRoutes } from "./routes/execution.js";
import { registerIntelRoutes } from "./routes/intel.js";
import { registerMarketAndPineRoutes } from "./routes/market.js";
import {
  HttpValidationError,
  parseOptionalFiniteNumber,
  readJsonObject,
  validateAutonomyMode,
  validateEntityId,
  validateOptionalSymbol,
  validateSymbol,
} from "./routes/validation.js";

export function createApiApp(kernel: LuxAlgoKernel): Hono {
  const api = new Hono();

  api.onError((err, c) => {
    const status = err instanceof HttpValidationError ? err.status : 400;
    const message = err instanceof Error ? err.message : String(err);
    return c.json({ ok: false, error: message }, status);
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

  // Domain route modules (split Cycle 300 from monolithic 968-line api.ts)
  registerMarketAndPineRoutes(api, kernel);
  registerIntelRoutes(api, kernel);
  registerExecutionRiskJournalRoutes(api, kernel);
  registerAgentRoutes(api, kernel);

  // ── Persistent Price Alerts (SQLite) ────────────────────────────────────────
  api.get("/alerts", (c) => {
    const rawSym = c.req.query("symbol");
    const symbol = rawSym && rawSym.trim() ? validateOptionalSymbol(rawSym, "") : undefined;
    return c.json({ ok: true, alerts: kernel.listAlerts(symbol) });
  });

  api.post("/alerts", async (c) => {
    const body = await readJsonObject(c, { maxBytes: 8_192 });
    const symbol = validateSymbol(body.symbol);
    const targetPrice = parseOptionalFiniteNumber(body.targetPrice, "targetPrice", { positive: true });
    if (targetPrice === undefined) {
      throw new HttpValidationError("targetPrice must be a positive number.");
    }
    if (body.condition !== "above" && body.condition !== "below") {
      throw new HttpValidationError('condition must be "above" or "below".');
    }
    const alert = kernel.createAlert({
      symbol,
      targetPrice,
      condition: body.condition,
      note: typeof body.note === "string" ? body.note.slice(0, 300) : undefined,
    });
    return c.json({ ok: true, alert }, 201);
  });

  api.patch("/alerts/:id", async (c) => {
    const id = validateEntityId(c.req.param("id"), "alert id");
    const body = await readJsonObject(c, { maxBytes: 8_192 });
    const patch: {
      active?: boolean;
      targetPrice?: number;
      condition?: "above" | "below";
      note?: string;
      reset?: boolean;
    } = {};
    if (body.active !== undefined) patch.active = Boolean(body.active);
    const targetPrice = parseOptionalFiniteNumber(body.targetPrice, "targetPrice", { positive: true });
    if (targetPrice !== undefined) patch.targetPrice = targetPrice;
    if (body.condition !== undefined) {
      if (body.condition !== "above" && body.condition !== "below") {
        throw new HttpValidationError('condition must be "above" or "below".');
      }
      patch.condition = body.condition;
    }
    if (body.note !== undefined) patch.note = typeof body.note === "string" ? body.note.slice(0, 300) : "";
    if (body.reset !== undefined) patch.reset = Boolean(body.reset);
    const alert = kernel.updateAlert(id, patch);
    if (!alert) return c.json({ ok: false, error: "Alert not found" }, 404);
    return c.json({ ok: true, alert });
  });

  api.delete("/alerts/:id", (c) => {
    const id = validateEntityId(c.req.param("id"), "alert id");
    const ok = kernel.deleteAlert(id);
    if (!ok) return c.json({ ok: false, error: "Alert not found" }, 404);
    return c.json({ ok: true });
  });

  // ── Autonomy Control ────────────────────────────────────────────────────────
  api.post("/autonomy", async (c) => {
    const body = await readJsonObject(c, { maxBytes: 4_096 });
    const mode = kernel.setAutonomyMode(validateAutonomyMode(body.mode));
    return c.json({ ok: true, autonomyMode: mode });
  });

  // ── Workspace Backup / Restore & Chaos Safety Self-Test ─────────────────────
  api.get("/system/backup", (c) => {
    const bundle = exportWorkspaceBackup(kernel);
    return c.json({ ok: true, backup: bundle });
  });

  api.post("/system/restore", async (c) => {
    const body = await readJsonObject(c, { maxBytes: 12_000_000 });
    const payload = "backup" in body ? body.backup : body;
    const summary = restoreWorkspaceBackup(kernel, payload, {
      replaceJournal: Boolean(body.replaceJournal),
    });
    return c.json({ ok: true, summary });
  });

  api.post("/system/chaos-test", async (c) => {
    const report = await runSafetyChaosSuite(kernel);
    return c.json(report);
  });

  return api;
}
