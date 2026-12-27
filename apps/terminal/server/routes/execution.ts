import type { Hono } from "hono";
import type { BrokerId } from "@luxalgo/broker-sdk";
import {
  LIVE_TRADING_ACKNOWLEDGEMENT,
  type ExecutionVenueId,
  type GuardrailsUpdate,
  type SubmitOrderInput,
} from "@luxalgo-ai/engine-execution";
import type { RiskProfileConfig } from "@luxalgo-ai/engine-risk";
import type { LuxAlgoKernel } from "../kernel.js";
import {
  HttpValidationError,
  parseBoundedInt,
  parseOptionalFiniteNumber,
  readJsonObject,
  validateEntityId,
  validateSymbol,
} from "./validation.js";

const VALID_ORDER_ACTIONS = new Set(["buy", "sell", "close"]);

export function registerExecutionRiskJournalRoutes(api: Hono, kernel: LuxAlgoKernel): void {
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
    const body = await readJsonObject(c, { maxBytes: 64_000 });
    if (body.symbol !== undefined) validateSymbol(body.symbol);
    if (body.action !== undefined && (typeof body.action !== "string" || !VALID_ORDER_ACTIONS.has(body.action))) {
      throw new HttpValidationError(`Invalid order action: "${String(body.action)}".`);
    }
    parseOptionalFiniteNumber(body.quantity, "quantity", { min: 0 });
    parseOptionalFiniteNumber(body.notional, "notional", { min: 0 });
    parseOptionalFiniteNumber(body.limitPrice, "limitPrice", { positive: true });
    parseOptionalFiniteNumber(body.stopPrice, "stopPrice", { positive: true });
    parseOptionalFiniteNumber(body.stopLoss, "stopLoss", { positive: true });
    parseOptionalFiniteNumber(body.takeProfit, "takeProfit", { positive: true });
    parseOptionalFiniteNumber(body.price, "price", { positive: true });

    const { riskCheck, signalRecord } = await kernel.placeOrderWithRiskGate(
      body as unknown as SubmitOrderInput & { bypassRiskGate?: boolean },
    );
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
    const id = validateEntityId(c.req.param("id"), "order id");
    await kernel.execution.cancelOrder(id);
    return c.json({ ok: true, snapshot: await kernel.execution.getSnapshot() });
  });

  api.patch("/execution/orders/:id", async (c) => {
    const id = validateEntityId(c.req.param("id"), "order id");
    const body = await readJsonObject(c, { maxBytes: 16_384 });
    const patch: { limitPrice?: number; stopPrice?: number; quantity?: number } = {};
    const limitPrice = parseOptionalFiniteNumber(body.limitPrice, "limitPrice", { positive: true });
    const stopPrice = parseOptionalFiniteNumber(body.stopPrice, "stopPrice", { positive: true });
    const quantity = parseOptionalFiniteNumber(body.quantity, "quantity", { positive: true });
    if (limitPrice !== undefined) patch.limitPrice = limitPrice;
    if (stopPrice !== undefined) patch.stopPrice = stopPrice;
    if (quantity !== undefined) patch.quantity = quantity;
    const order = await kernel.execution.modifyOrder(id, patch);
    return c.json({ ok: true, order, snapshot: await kernel.execution.getSnapshot() });
  });

  api.post("/execution/flatten", async (c) => {
    const result = await kernel.execution.flattenAll();
    const snapshot = await kernel.execution.getSnapshot();
    return c.json({ ok: true, result, snapshot, journal: kernel.journal.getOverview() });
  });

  api.post("/execution/kill", async (c) => {
    const body = await readJsonObject(c, { maxBytes: 8_192 });
    const reason = typeof body.reason === "string" && body.reason.trim() ? body.reason.slice(0, 240) : "Terminal Kill Switch";
    const killSwitch = kernel.execution.setKillSwitch(Boolean(body.on), reason);
    if (killSwitch.on) {
      kernel.setAutonomyMode("paused");
    }
    return c.json({ ok: true, killSwitch, autonomyMode: kernel.getAutonomyMode() });
  });

  api.post("/execution/pause", async (c) => {
    const body = await readJsonObject(c, { maxBytes: 4_096 });
    return c.json({ ok: true, ...kernel.execution.setPaused(Boolean(body.paused)) });
  });

  api.patch("/execution/guardrails", async (c) => {
    const body = await readJsonObject(c, { maxBytes: 32_768 });
    const guardrails = kernel.execution.updateGuardrails(body as unknown as GuardrailsUpdate);
    return c.json({ ok: true, guardrails });
  });

  api.get("/execution/signals", (c) => {
    const limit = parseBoundedInt(c.req.query("limit"), "limit", { defaultValue: 40, min: 1, max: 200 });
    return c.json({ ok: true, signals: kernel.execution.listSignals(limit) });
  });

  api.post("/execution/signals/:id/replay", async (c) => {
    const id = validateEntityId(c.req.param("id"), "signal id");
    const record = await kernel.execution.replaySignal(id);
    return c.json({ ok: true, record, snapshot: await kernel.execution.getSnapshot() });
  });

  api.post("/execution/simulator/reset", async (c) => {
    const body = await readJsonObject(c, { allowEmpty: true, maxBytes: 8_192 });
    const eq =
      parseOptionalFiniteNumber(body.startingEquity, "startingEquity", { positive: true, max: 100_000_000 }) ?? 100_000;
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

  // ── Broker Graduation (Execution Venues) ───────────────────────────────────
  api.get("/execution/venues", (c) =>
    c.json({
      ok: true,
      activeVenueId: kernel.execution.getActiveVenueId(),
      liveAcknowledgementSentence: LIVE_TRADING_ACKNOWLEDGEMENT,
      venues: kernel.execution.listExecutionVenues(),
    }),
  );

  api.post("/execution/venues/configure", async (c) => {
    const body = await readJsonObject(c, { maxBytes: 32_768 });
    const venueId = validateEntityId(typeof body.venueId === "string" ? body.venueId : undefined, "venueId") as Exclude<
      ExecutionVenueId,
      "simulator"
    >;
    const creds =
      body.credentials && typeof body.credentials === "object" && !Array.isArray(body.credentials)
        ? (body.credentials as Record<string, string>)
        : {};
    const venue = kernel.execution.configureExecutionVenue({
      venueId,
      credentials: creds,
      ...(typeof body.acknowledgeLiveTrading === "string" && body.acknowledgeLiveTrading
        ? { acknowledgeLiveTrading: body.acknowledgeLiveTrading }
        : {}),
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
    const body = await readJsonObject(c, { maxBytes: 8_192 });
    const venueId = validateEntityId(typeof body.venueId === "string" ? body.venueId : undefined, "venueId") as ExecutionVenueId;
    const venue = kernel.execution.setActiveVenue(venueId);
    return c.json({
      ok: true,
      venue,
      activeVenueId: kernel.execution.getActiveVenueId(),
      venues: kernel.execution.listExecutionVenues(),
    });
  });

  api.post("/execution/venues/:id/test", async (c) => {
    const venueId = validateEntityId(c.req.param("id"), "venue id") as ExecutionVenueId;
    const result = await kernel.execution.testExecutionVenue(venueId);
    return c.json({ ...result, venues: kernel.execution.listExecutionVenues() });
  });

  api.delete("/execution/venues/:id", (c) => {
    const venueId = validateEntityId(c.req.param("id"), "venue id") as Exclude<ExecutionVenueId, "simulator">;
    kernel.execution.removeExecutionVenue(venueId);
    return c.json({
      ok: true,
      activeVenueId: kernel.execution.getActiveVenueId(),
      venues: kernel.execution.listExecutionVenues(),
    });
  });

  // ── Watch-Only Portfolio Hub (22 Brokers via broker-sdk) ───────────────────
  api.get("/execution/watch", (c) =>
    c.json({ ok: true, accounts: kernel.execution.listWatchAccounts() }),
  );

  api.post("/execution/watch/validate", async (c) => {
    const body = await readJsonObject(c, { maxBytes: 32_768 });
    const broker = validateEntityId(typeof body.broker === "string" ? body.broker : undefined, "broker") as BrokerId;
    const creds =
      body.credentials && typeof body.credentials === "object" && !Array.isArray(body.credentials)
        ? (body.credentials as Record<string, string>)
        : {};
    const snapshot = await kernel.execution.validateWatchCredentials(broker, creds);
    return c.json({
      ok: true,
      broker: snapshot.broker,
      accountCount: snapshot.accounts.length,
      totalEquity: Number(snapshot.accounts.reduce((s, a) => s + a.equity, 0).toFixed(2)),
    });
  });

  api.post("/execution/watch", async (c) => {
    const body = await readJsonObject(c, { maxBytes: 32_768 });
    const broker = validateEntityId(typeof body.broker === "string" ? body.broker : undefined, "broker") as BrokerId;
    const creds =
      body.credentials && typeof body.credentials === "object" && !Array.isArray(body.credentials)
        ? (body.credentials as Record<string, string>)
        : {};
    const account = await kernel.execution.addWatchAccount({
      broker,
      label: typeof body.label === "string" ? body.label.slice(0, 80) : undefined,
      credentials: creds,
      skipValidation: Boolean(body.skipValidation),
    });
    return c.json({ ok: true, account, accounts: kernel.execution.listWatchAccounts() });
  });

  api.post("/execution/watch/sync-all", async (c) => {
    const result = await kernel.execution.syncAllWatchAccounts();
    return c.json({ ok: true, ...result });
  });

  api.post("/execution/watch/:id/sync", async (c) => {
    const id = validateEntityId(c.req.param("id"), "watch account id");
    const result = await kernel.execution.syncWatchAccount(id);
    return c.json({ ...result, accounts: kernel.execution.listWatchAccounts() });
  });

  api.post("/execution/watch/:id/import-journal", (c) => {
    const id = validateEntityId(c.req.param("id"), "watch account id");
    const fills = kernel.execution.getWatchAccountFills(id);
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
    const id = validateEntityId(c.req.param("id"), "watch account id");
    const removed = kernel.execution.removeWatchAccount(id);
    return c.json({ ok: removed, accounts: kernel.execution.listWatchAccounts() });
  });

  // ── Risk Engine (prop-firm-sim-core) ───────────────────────────────────────
  api.get("/risk/state", (c) =>
    c.json({ ok: true, hud: kernel.risk.getHudState(), config: kernel.risk.getConfig() }),
  );

  api.patch("/risk/config", async (c) => {
    const body = await readJsonObject(c, { maxBytes: 16_384 });
    const hud = kernel.risk.updateConfig(body as unknown as Partial<RiskProfileConfig>);
    return c.json({ ok: true, hud, config: kernel.risk.getConfig() });
  });

  api.post("/risk/simulate", async (c) => {
    const body = await readJsonObject(c, { allowEmpty: true, maxBytes: 16_384 });
    const result = kernel.risk.runMonteCarlo({
      winRate: parseOptionalFiniteNumber(body.winRate, "winRate", { min: 0, max: 1 }) ?? 0.52,
      avgWinR: parseOptionalFiniteNumber(body.avgWinR, "avgWinR", { positive: true, max: 100 }) ?? 1.8,
      avgLossR: parseOptionalFiniteNumber(body.avgLossR, "avgLossR", { positive: true, max: 100 }) ?? 1.0,
      tradesPerDay: parseOptionalFiniteNumber(body.tradesPerDay, "tradesPerDay", { min: 1, max: 100 }) ?? 3,
      riskPct: parseOptionalFiniteNumber(body.riskPct, "riskPct", { positive: true, max: 20 }) ?? 1.0,
      paths: parseOptionalFiniteNumber(body.paths, "paths", { integer: true, min: 50, max: 20_000 }) ?? 3000,
    });
    return c.json({ ok: true, result });
  });

  api.post("/risk/optimal-risk", async (c) => {
    const body = await readJsonObject(c, { allowEmpty: true, maxBytes: 16_384 });
    const result = kernel.risk.runOptimalRiskSweep({
      winRate: parseOptionalFiniteNumber(body.winRate, "winRate", { min: 0, max: 1 }) ?? 0.52,
      avgWinR: parseOptionalFiniteNumber(body.avgWinR, "avgWinR", { positive: true, max: 100 }) ?? 1.8,
      avgLossR: parseOptionalFiniteNumber(body.avgLossR, "avgLossR", { positive: true, max: 100 }) ?? 1.0,
      tradesPerDay: parseOptionalFiniteNumber(body.tradesPerDay, "tradesPerDay", { min: 1, max: 100 }) ?? 3,
      paths: parseOptionalFiniteNumber(body.paths, "paths", { integer: true, min: 50, max: 10_000 }) ?? 1500,
    });
    return c.json({ ok: true, result });
  });

  // ── Journal (journal-core + importers) ─────────────────────────────────────
  api.get("/journal/overview", (c) => c.json({ ok: true, ...kernel.journal.getOverview() }));

  api.get("/journal/calendar", (c) => {
    const now = new Date();
    const year = parseBoundedInt(c.req.query("year"), "year", {
      defaultValue: now.getUTCFullYear(),
      min: 2000,
      max: 2100,
    });
    const month = parseBoundedInt(c.req.query("month"), "month", {
      defaultValue: now.getUTCMonth() + 1,
      min: 1,
      max: 12,
    });
    return c.json({ ok: true, year, month, days: kernel.journal.getCalendar(year, month) });
  });

  api.post("/journal/import", async (c) => {
    const body = await readJsonObject(c, { maxBytes: 10_000_000 });
    const csv = typeof body.csv === "string" ? body.csv : "";
    const accountId = typeof body.accountId === "string" && body.accountId.trim() ? body.accountId.slice(0, 64) : "imported";
    const report = kernel.journal.importStatement(csv, accountId);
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
    const body = await readJsonObject(c, { maxBytes: 32_768 });
    const tradeKey = typeof body.tradeKey === "string" ? body.tradeKey.trim() : "";
    if (!tradeKey || tradeKey.length > 200) {
      throw new HttpValidationError("tradeKey must be a non-empty string (<= 200 chars).");
    }
    kernel.journal.saveTradeAnnotation(
      tradeKey,
      body as unknown as Parameters<typeof kernel.journal.saveTradeAnnotation>[1],
    );
    return c.json({ ok: true, overview: kernel.journal.getOverview() });
  });
}
