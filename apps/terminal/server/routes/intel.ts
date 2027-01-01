import type { Hono } from "hono";
import type { LuxAlgoKernel } from "../kernel.js";
import { registerIntelLabRoutes } from "./intel-lab.js";
import {
  HttpValidationError,
  parseBoundedInt,
  readJsonObject,
  validateOptionalSymbol,
} from "./validation.js";

const VALID_TRACKER_SOURCES = new Set(["federalreserve", "cftc", "finra", "usaspending"]);

export function registerIntelRoutes(api: Hono, kernel: LuxAlgoKernel): void {
  // ── Market Intelligence 360° (edge-stats + whale-options + market-trackers + TradingView TA) ─
  api.get("/intel/summary", async (c) => {
    const symbol = validateOptionalSymbol(c.req.query("symbol"), kernel.market.getState().activeSymbol);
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
    const body = await readJsonObject(c, { maxBytes: 32_768 });
    const dsl = typeof body.dsl === "string" ? body.dsl.trim() : "";
    if (!dsl) {
      throw new HttpValidationError("dsl must be a non-empty string");
    }
    const symbol = validateOptionalSymbol(body.symbol, kernel.market.getState().activeSymbol);
    const result = await kernel.edgeStats.runQueryDsl({
      symbol,
      dsl,
      ...(typeof body.groupBy === "string" && body.groupBy.trim() ? { groupBy: body.groupBy.trim() } : {}),
      force: body.force === undefined ? true : Boolean(body.force),
    });
    return c.json({ ok: true, result });
  });

  api.post("/intel/edge/preset", async (c) => {
    const body = await readJsonObject(c, { maxBytes: 32_768 });
    const presetId = typeof body.presetId === "string" ? body.presetId.trim() : "";
    if (!presetId) {
      throw new HttpValidationError("presetId must be a non-empty string");
    }
    const symbol = validateOptionalSymbol(body.symbol, kernel.market.getState().activeSymbol);
    const params =
      body.params && typeof body.params === "object" && !Array.isArray(body.params)
        ? (body.params as Record<string, number | string>)
        : {};
    const result = await kernel.edgeStats.runPresetById({
      presetId,
      symbol,
      params,
      force: true,
    });
    return c.json({ ok: true, result });
  });

  api.get("/intel/whale/summary", (c) => {
    const symbol = validateOptionalSymbol(c.req.query("symbol"), kernel.market.getState().activeSymbol);
    return c.json({ ok: true, ...kernel.whale.getSummaryForSymbol(symbol) });
  });

  api.get("/intel/whale/recent", (c) => {
    const rawTicker = c.req.query("ticker");
    const ticker = rawTicker && rawTicker.trim() ? validateOptionalSymbol(rawTicker, "", "ticker") : undefined;
    const limit = parseBoundedInt(c.req.query("limit"), "limit", { defaultValue: 25, min: 1, max: 100 });
    return c.json({ ok: true, events: kernel.whale.getRecentEvents({ ticker, limit }) });
  });

  api.get("/intel/trackers/search", async (c) => {
    const q = (c.req.query("q") ?? "").slice(0, 120);
    const results = q.trim() ? await kernel.trackers.search(q.trim(), 20) : [];
    return c.json({ ok: true, q, results });
  });

  api.post("/intel/trackers/sync", async (c) => {
    const body = await readJsonObject(c, { allowEmpty: true, maxBytes: 8_192 });
    let sources: Array<"federalreserve" | "cftc" | "finra" | "usaspending"> = ["federalreserve"];
    if (Array.isArray(body.sources) && body.sources.length > 0) {
      const cleaned = body.sources.filter((s): s is string => typeof s === "string").map((s) => s.trim().toLowerCase());
      for (const s of cleaned) {
        if (!VALID_TRACKER_SOURCES.has(s)) {
          throw new HttpValidationError(`Invalid tracker source: "${s}".`);
        }
      }
      sources = cleaned as Array<"federalreserve" | "cftc" | "finra" | "usaspending">;
    }
    const summary = await kernel.trackers.syncLiveSources(sources);
    return c.json({ ok: summary.ok || summary.partialOk, summary });
  });

  registerIntelLabRoutes(api, kernel);
}
