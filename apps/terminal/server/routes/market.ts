import type { Hono } from "hono";
import type { FeedMode } from "@luxalgo-ai/shared";
import type { LuxAlgoKernel } from "../kernel.js";
import {
  HttpValidationError,
  parseBoundedInt,
  readJsonObject,
  validateEntityId,
  validateOptionalSymbol,
  validateTimeframe,
  validateTvMarket,
} from "./validation.js";

const VALID_FEED_MODES = new Set<FeedMode>(["crypto-live", "tradingview", "synthetic-us"]);

export function registerMarketAndPineRoutes(api: Hono, kernel: LuxAlgoKernel): void {
  // ── Market Feed ─────────────────────────────────────────────────────────────
  api.get("/market/bars", async (c) => {
    const state = kernel.market.getState();
    const symbol = validateOptionalSymbol(c.req.query("symbol"), state.activeSymbol);
    const timeframe = validateTimeframe(c.req.query("timeframe"), state.activeTimeframe);
    const limit = parseBoundedInt(c.req.query("limit"), "limit", { defaultValue: 250, min: 1, max: 500 });
    const bars = await kernel.market.getBars(symbol, timeframe, limit);
    return c.json({ ok: true, symbol, timeframe, bars });
  });

  api.post("/market/select", async (c) => {
    const body = await readJsonObject(c, { maxBytes: 16_384 });
    const feedMode = body.feedMode;
    if (feedMode !== undefined && (typeof feedMode !== "string" || !VALID_FEED_MODES.has(feedMode as FeedMode))) {
      throw new HttpValidationError(`Invalid feedMode: "${String(feedMode)}".`);
    }
    const selectionInput: { feedMode?: FeedMode; symbol?: string; timeframe?: ReturnType<typeof validateTimeframe> } = {};
    if (feedMode !== undefined) selectionInput.feedMode = feedMode as FeedMode;
    if (body.symbol !== undefined) selectionInput.symbol = validateOptionalSymbol(body.symbol, kernel.market.getState().activeSymbol);
    if (body.timeframe !== undefined) {
      selectionInput.timeframe = validateTimeframe(body.timeframe, kernel.market.getState().activeTimeframe);
    }
    const selection = await kernel.market.setSelection(selectionInput);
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
    const q = (c.req.query("q") ?? "").slice(0, 80);
    const market = validateTvMarket(c.req.query("market"), true);
    const limit = parseBoundedInt(c.req.query("limit"), "limit", { defaultValue: 15, min: 1, max: 30 });
    const results = await kernel.market.searchTradingView(q, market, limit);
    return c.json({ ok: true, q, market, results });
  });

  api.get("/market/tradingview/ta", async (c) => {
    const symbol = validateOptionalSymbol(c.req.query("symbol"), kernel.market.getState().activeSymbol);
    const quote = await kernel.market.getTradingViewTa(symbol);
    return c.json({ ok: Boolean(quote), symbol, quote });
  });

  api.get("/market/tradingview/screener", async (c) => {
    const market = validateTvMarket(c.req.query("market"), false);
    const results = await kernel.market.getTradingViewScreener(market);
    return c.json({ ok: true, market, results });
  });

  // ── TradingView Alert Webhook Receiver (JSON, TradersPost, or Plain Text) ──
  api.post("/webhooks/tradingview", async (c) => {
    const rawBody = await c.req.text();
    if (rawBody.length > 64_000) {
      throw new HttpValidationError("Webhook payload exceeds 64KB limit.");
    }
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
    const body = await readJsonObject(c, { maxBytes: 1_500_000 });
    const id = validateEntityId(typeof body.id === "string" ? body.id : undefined, "id");
    const source = typeof body.source === "string" ? body.source : "";
    if (!source.trim()) {
      throw new HttpValidationError("source must be a non-empty string.");
    }
    if (source.includes("\0")) {
      throw new HttpValidationError("source must not contain null bytes.");
    }
    if (Buffer.byteLength(source, "utf8") > 1_000_000) {
      throw new HttpValidationError("source exceeds 1MB PineTS limit.");
    }
    const saved = kernel.pine.saveStrategy(
      id,
      source,
      body.enabledForLiveScan === undefined ? undefined : Boolean(body.enabledForLiveScan),
    );
    return c.json({ ok: true, strategy: saved, strategies: kernel.pine.listStrategies() });
  });

  api.post("/pine/run", async (c) => {
    const body = await readJsonObject(c, { maxBytes: 1_500_000 });
    const mkt = kernel.market.getState();
    const symbol = validateOptionalSymbol(body.symbol, mkt.activeSymbol);
    const timeframe = validateTimeframe(body.timeframe, mkt.activeTimeframe);
    const strategyId =
      body.strategyId !== undefined && body.strategyId !== ""
        ? validateEntityId(String(body.strategyId), "strategyId")
        : undefined;
    const source = typeof body.source === "string" ? body.source : undefined;
    if (source && source.includes("\0")) {
      throw new HttpValidationError("source must not contain null bytes.");
    }
    if (source && Buffer.byteLength(source, "utf8") > 1_000_000) {
      throw new HttpValidationError("source exceeds 1MB PineTS limit.");
    }
    const bars = await kernel.market.getBars(symbol, timeframe, 250);
    const result = await kernel.pine.run({
      strategyId,
      source,
      symbol,
      timeframe,
      bars,
      alertMode: "all",
    });
    return c.json({ ok: true, result });
  });

  api.post("/pine/scanner", async (c) => {
    const body = await readJsonObject(c, { maxBytes: 4_096 });
    return c.json({ ok: true, ...kernel.pine.setLiveScanner(Boolean(body.enabled)) });
  });

  api.post("/pine/trigger-signal", async (c) => {
    const body = await readJsonObject(c, { maxBytes: 16_384 });
    if (body.action !== "buy" && body.action !== "sell") {
      throw new HttpValidationError('action must be "buy" or "sell".');
    }
    const mkt = kernel.market.getState();
    const symbol = validateOptionalSymbol(body.symbol, mkt.activeSymbol);
    const price = kernel.market.getLastPrice(symbol) ?? 100;
    const outcome = await kernel.handlePineSignal({
      strategyId:
        typeof body.strategyId === "string" && body.strategyId.trim()
          ? validateEntityId(body.strategyId, "strategyId")
          : "manual-pine-trigger",
      symbol,
      action: body.action,
      price,
      time: Date.now(),
      message:
        typeof body.message === "string" && body.message.trim()
          ? body.message.slice(0, 500)
          : `PineTS Signal ${body.action.toUpperCase()} ${symbol} @ ${price}`,
    });
    return c.json({ ok: true, outcome });
  });
}
