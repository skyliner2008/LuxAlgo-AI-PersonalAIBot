import type { Hono } from "hono";
import type { Timeframe } from "@luxalgo-ai/shared";
import {
  computeMarketRegime,
  runTradeTimeMachine,
  scanBarsForSetups,
} from "@luxalgo-ai/engine-risk";
import {
  buildSectorRotationMap,
  fetchForexFactoryCalendar,
  fetchLiveCongressPtrs,
  fetchMultiSourceNews,
} from "@luxalgo-ai/engine-trackers";
import type { LuxAlgoKernel } from "../kernel.js";
import {
  parseBoundedInt,
  readJsonObject,
  validateOptionalSymbol,
} from "./validation.js";

/**
 * Market Lab & Day-Trader Routes:
 *  - POST /api/intel/timemachine    (10,000-path seeded bootstrap replay + historical setup test)
 *  - GET  /api/intel/news           (7 free zero-key news sources + SEC EDGAR 8-K + catalyst tags)
 *  - GET  /api/intel/calendar       (Forex Factory official weekly economic calendar JSON/XML)
 *  - GET  /api/intel/scanner        (ORB/20d/Flag/EMA20/RSI/Squeeze setups + Confirmed-Close Entry Timer + Regime)
 *  - GET  /api/intel/sectors        (Sector / Asset-Class Rotation Relative-Strength Map)
 *  - GET  /api/intel/congress/live  (US House Clerk live PTR disclosures / Pelosi Tracker)
 */
export function registerIntelLabRoutes(api: Hono, kernel: LuxAlgoKernel): void {
  api.post("/intel/timemachine", async (c) => {
    const body = await readJsonObject(c, { maxBytes: 65_536 });
    const mkt = kernel.market.getState();
    const symbol = validateOptionalSymbol(body.symbol, mkt.activeSymbol);
    const timeframe = (typeof body.timeframe === "string" && body.timeframe.trim()
      ? body.timeframe.trim()
      : mkt.activeTimeframe) as Timeframe;
    const side: "LONG" | "SHORT" = String(body.side ?? "LONG").toUpperCase() === "SHORT" ? "SHORT" : "LONG";
    const paths = Number.isFinite(Number(body.paths)) ? Number(body.paths) : 10_000;
    const horizonBars = Number.isFinite(Number(body.horizonBars)) ? Number(body.horizonBars) : 24;
    const seed = Number.isFinite(Number(body.seed)) ? Number(body.seed) : 19;

    const bars = await kernel.market.getBars(symbol, timeframe, 250);
    const lastClose = bars[bars.length - 1]?.close ?? 100;
    const entry = Number.isFinite(Number(body.entry)) && Number(body.entry) > 0 ? Number(body.entry) : lastClose;
    const stopLoss = Number.isFinite(Number(body.stopLoss)) && Number(body.stopLoss) > 0
      ? Number(body.stopLoss)
      : side === "LONG"
        ? entry * 0.994
        : entry * 1.006;
    const takeProfit = Number.isFinite(Number(body.takeProfit)) && Number(body.takeProfit) > 0
      ? Number(body.takeProfit)
      : side === "LONG"
        ? entry * 1.012
        : entry * 0.988;

    const result = runTradeTimeMachine({
      symbol,
      timeframe,
      side,
      entry,
      stopLoss,
      takeProfit,
      bars,
      paths,
      horizonBars,
      seed,
    });
    return c.json({ ok: true, result });
  });

  api.get("/intel/news", async (c) => {
    const symbol = validateOptionalSymbol(c.req.query("symbol"), kernel.market.getState().activeSymbol);
    const limit = parseBoundedInt(c.req.query("limit"), "limit", { defaultValue: 25, min: 1, max: 60 });
    const force = c.req.query("force") === "1" || c.req.query("force") === "true";
    const snapshot = await fetchMultiSourceNews(symbol, limit, force);
    return c.json({ ok: true, ...snapshot });
  });

  api.get("/intel/calendar", async (c) => {
    const currency = (c.req.query("currency") ?? "ALL").trim().slice(0, 12);
    const impactParam = (c.req.query("impact") ?? "").trim();
    const impacts = impactParam ? impactParam.split(",").map((s) => s.trim()).filter(Boolean) : undefined;
    const force = c.req.query("force") === "1" || c.req.query("force") === "true";
    const snapshot = await fetchForexFactoryCalendar({
      currency,
      ...(impacts && impacts.length > 0 ? { impacts } : {}),
      force,
    });
    return c.json({ ok: true, ...snapshot });
  });

  api.get("/intel/scanner", async (c) => {
    const mkt = kernel.market.getState();
    const timeframe = (c.req.query("timeframe")?.trim() || mkt.activeTimeframe) as Timeframe;
    const rawSymbols = (c.req.query("symbols") ?? "").trim();
    const targetSymbols = rawSymbols
      ? rawSymbols.split(",").map((s) => s.trim()).filter(Boolean).slice(0, 12)
      : [...new Set([mkt.activeSymbol, ...kernel.market.getAllTicks().map((t) => t.symbol)])].slice(0, 10);

    const perSymbol = await Promise.all(
      targetSymbols.map(async (sym) => {
        try {
          const bars = await kernel.market.getBars(sym, timeframe, 120);
          return {
            symbol: sym,
            regime: computeMarketRegime(bars),
            setups: scanBarsForSetups(sym, timeframe, bars),
          };
        } catch {
          return { symbol: sym, regime: null, setups: [] };
        }
      }),
    );

    const setups = perSymbol.flatMap((x) => x.setups).sort((a, b) => b.confidence - a.confidence);
    const regimes = perSymbol
      .filter((x) => x.regime !== null)
      .map((x) => ({ symbol: x.symbol, ...x.regime! }));

    return c.json({
      ok: true,
      timeframe,
      scannedSymbols: targetSymbols.length,
      fetchedAt: new Date().toISOString(),
      setups,
      regimes,
    });
  });

  api.get("/intel/sectors", (c) => {
    const ticks = kernel.market.getAllTicks();
    const quotes = ticks.map((t) => ({
      symbol: t.symbol,
      price: t.price,
      changePct: t.change24hPct,
    }));
    const snapshot = buildSectorRotationMap(quotes);
    return c.json({ ok: true, ...snapshot });
  });

  api.get("/intel/congress/live", async (c) => {
    const member = (c.req.query("member") ?? "").trim().slice(0, 80);
    const limit = parseBoundedInt(c.req.query("limit"), "limit", { defaultValue: 30, min: 1, max: 100 });
    const force = c.req.query("force") === "1" || c.req.query("force") === "true";
    const snapshot = await fetchLiveCongressPtrs({
      ...(member ? { member } : {}),
      limit,
      force,
    });
    return c.json({ ok: true, ...snapshot });
  });
}
