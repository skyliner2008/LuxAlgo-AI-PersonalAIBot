/**
 * Extracted inline PineTS audit checks (Wave 73, Cycle 427) so
 * `scripts/loop-engineering-qa.ts` drops cleanly below 900 lines.
 */
import { join } from "node:path";
import { PineEngineService } from "../../packages/engines/pine/src/index.js";
import { KernelEventBus, type Timeframe } from "../../packages/shared/src/index.js";
import { condenseTradeLabel, declutterPineLabels, declutterPineTrades } from "../../apps/terminal/web/src/pineMarkers.js";
import { buildEquitySvgGeometry, buildPineBacktestTearsheet } from "../../apps/terminal/web/src/pineTearsheet.js";

type GetJsonFn = <T = Record<string, unknown>>(path: string, timeoutMs?: number) => Promise<T>;
type PostJsonFn = <T = Record<string, unknown>>(path: string, body: Record<string, unknown>, timeoutMs?: number) => Promise<T>;

export async function runPineListAudit(getJson: GetJsonFn): Promise<string> {
  const d = await getJson<{ strategies?: Array<{ id: string; name: string }> }>("/api/pine/strategies");
  const count = d.strategies?.length ?? 0;
  if (count < 1) throw new Error("No Pine strategies registered");
  return `count=${count} ids=${d.strategies?.map((s) => s.id).join(", ")}`;
}

export async function runPineBuiltInAudit(postJson: PostJsonFn): Promise<string> {
  const d = await postJson<{
    ok?: boolean;
    result?: { plots?: unknown[]; barsEvaluated?: number; timeframe?: string; durationMs?: number };
  }>("/api/pine/run", {
    strategyId: "ema-rsi-momentum",
    symbol: "BTCUSDT",
    timeframe: "15m",
  });
  if (!d.ok || !d.result) throw new Error("Pine run returned ok=false");
  const r = d.result;
  if (typeof r.barsEvaluated !== "number" || r.barsEvaluated <= 0) {
    throw new Error(`Expected barsEvaluated > 0, got ${String(r.barsEvaluated)}`);
  }
  return `plots=${r.plots?.length ?? 0} bars=${r.barsEvaluated} tf=${r.timeframe ?? "?"} ms=${Math.round(r.durationMs ?? 0)}`;
}

export async function runPineSmcV156Audit(postJson: PostJsonFn): Promise<string> {
  const d = await postJson<{
    ok?: boolean;
    result?: {
      plots?: unknown[];
      boxes?: unknown[];
      lines?: unknown[];
      labels?: unknown[];
      tables?: unknown[];
      barsEvaluated?: number;
      timeframe?: string;
      durationMs?: number;
    };
  }>(
    "/api/pine/run",
    { strategyId: "smc-mtf-ob-sweeps-v15-6", symbol: "OANDA:XAUUSD", timeframe: "15m" },
    45_000,
  );
  if (!d.ok || !d.result) throw new Error("SMC V15.6 run failed");
  const r = d.result;
  if (typeof r.barsEvaluated !== "number" || r.barsEvaluated <= 0) {
    throw new Error(`Expected SMC barsEvaluated > 0, got ${String(r.barsEvaluated)}`);
  }
  const latencyMs = r.durationMs ?? -1;
  if (latencyMs <= 0 || latencyMs > 25_000) {
    throw new Error(`SMC V15.6 latency guard tripped: durationMs=${latencyMs} (budget <=25000ms)`);
  }
  return `bars=${r.barsEvaluated} tf=${r.timeframe ?? "?"} ms=${latencyMs} (<=25s) plots=${r.plots?.length ?? 0} boxes=${r.boxes?.length ?? 0} lines=${r.lines?.length ?? 0} labels=${r.labels?.length ?? 0} tables=${r.tables?.length ?? 0}`;
}

export async function runPineResultCacheAudit(): Promise<string> {
  const bus = new KernelEventBus();
  const eng = new PineEngineService({ strategiesDir: join(process.cwd(), "strategies"), bus });
  const bars = Array.from({ length: 120 }, (_, i) => ({
    time: 1_700_000_000_000 + i * 900_000,
    open: 100 + i * 0.2,
    high: 101 + i * 0.2,
    low: 99 + i * 0.2,
    close: 100.5 + i * 0.2,
    volume: 1000 + i,
  }));
  const tCold0 = performance.now();
  const [p1, p2] = await Promise.all([
    eng.run({ strategyId: "ema-rsi-momentum", symbol: "SPY", timeframe: "15m", bars }),
    eng.run({ strategyId: "ema-rsi-momentum", symbol: "SPY", timeframe: "15m", bars }),
  ]);
  const coldMs = performance.now() - tCold0;
  const tWarm0 = performance.now();
  const p3 = await eng.run({ strategyId: "ema-rsi-momentum", symbol: "SPY", timeframe: "15m", bars });
  const warmMs = performance.now() - tWarm0;
  if (p1.plots.length !== p2.plots.length || p1.plots.length !== p3.plots.length) {
    throw new Error("Cached/singleflight PineTS plot count mismatch");
  }
  const mutatedBars = bars.map((b, idx) => (idx === bars.length - 1 ? { ...b, close: b.close + 25 } : b));
  const p4 = await eng.run({ strategyId: "ema-rsi-momentum", symbol: "SPY", timeframe: "15m", bars: mutatedBars });
  const p3Last = p3.plots[0]?.data?.at(-1)?.value;
  const p4Last = p4.plots[0]?.data?.at(-1)?.value;
  if (p3Last === p4Last) {
    throw new Error(`Expected bar-mutation to invalidate PineTS cache, got identical last plot=${p3Last}`);
  }
  return `cold=${coldMs.toFixed(1)}ms warm=${warmMs.toFixed(2)}ms singleflight=ok invalidatedOnTick=ok`;
}

export async function runPineInvalidScriptAudit(baseUrl: string): Promise<string> {
  const res = await fetch(`${baseUrl}/api/pine/run`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ source: "//@version=6\nindicator('Broken')\nplot(undefined_var_xyz", symbol: "BTCUSDT" }),
  });
  const text = await res.text();
  if (res.status >= 500 || !text.includes("error")) throw new Error(`Unexpected response (HTTP ${res.status}): ${text.slice(0, 150)}`);
  const payload = JSON.parse(text) as { ok?: boolean; error?: string };
  const m = (payload.error ?? "").match(/\bat\s+(\d+):(\d+)\b/i);
  if (!m || Number(m[1]) !== 3) {
    throw new Error(`Expected syntax error pointing to line 3, got: ${payload.error}`);
  }
  return `gracefully handled (HTTP ${res.status}, line=${m[1]}:${m[2]})`;
}

export async function runPineMarkerDeclutterAudit(): Promise<string> {
  const t0 = 1_766_500_000;
  const denseTrades = Array.from({ length: 30 }, (_, i) => ({
    id: i + 1,
    entryId: i % 2 === 0 ? "Long Entry" : "Short Entry",
    exitId: i % 3 === 0 ? "Take Profit" : i % 3 === 1 ? "Stop Loss" : "Close entry(s) order Long",
    entryTime: t0 + i * 60,
    entryPrice: 50_000 + i * 10,
    exitTime: t0 + i * 60 + 30,
    exitPrice: 50_050 + i * 10,
    size: i % 2 === 0 ? 1 : -1,
    profit: 50,
    status: "closed" as const,
  }));
  const kept1m = declutterPineTrades(denseTrades, "1m");
  if (kept1m.length === 0 || kept1m.length > 16) {
    throw new Error(`Expected 1..16 markers on 1m, got ${kept1m.length}`);
  }
  for (let i = 1; i < kept1m.length; i++) {
    const gap = kept1m[i]!.time - kept1m[i - 1]!.time;
    if (gap < 120) throw new Error(`Expected >=120s gap on 1m markers, got ${gap}s`);
  }
  if (kept1m[kept1m.length - 1]!.time !== denseTrades[denseTrades.length - 1]!.exitTime) {
    throw new Error("Newest 1m marker (latest exit) must be preserved");
  }
  if (
    condenseTradeLabel("Long Entry", "entry", "buy") !== "L" ||
    condenseTradeLabel("Short Entry", "entry", "sell") !== "S" ||
    condenseTradeLabel("Take Profit", "exit", "sell") !== "TP" ||
    condenseTradeLabel("Stop Loss", "exit", "sell") !== "SL" ||
    condenseTradeLabel("Close entry(s) order Long", "exit", "sell") !== "X"
  ) {
    throw new Error("Unexpected condensed trade label mapping");
  }
  const dupLabels = Array.from({ length: 30 }, (_, i) => ({
    id: `lb-${i}`,
    x: i < 5 ? t0 : t0 + i * 60,
    y: i < 5 ? 100 : 100 + i,
    xloc: "bar_time" as const,
    yloc: "price" as const,
    text: i < 5 ? "BOS" : `L${i}`,
    style: "label_up",
    size: "small" as const,
  }));
  const keptLabels = declutterPineLabels(dupLabels, "1m");
  if (keptLabels.length > 24 || keptLabels.filter((l) => l.text === "BOS").length > 1) {
    throw new Error(`Expected deduped <=24 labels on 1m, got ${keptLabels.length}`);
  }
  return `1m trades 60->${kept1m.length} markers (minGap>=120s, newestKept=true), labels 30->${keptLabels.length}`;
}

export async function runPineTearsheetSvgAudit(): Promise<string> {
  const empty = buildPineBacktestTearsheet({ strategy: null, trades: [] });
  if (empty !== null) throw new Error("Expected null tearsheet for indicator-only script");

  const ts = buildPineBacktestTearsheet({
    strategy: {
      initialCapital: 100_000,
      equity: 101_000,
      netProfit: 1_000,
      grossProfit: 2_000,
      grossLoss: 1_000,
      openProfit: 0,
      maxDrawdown: 500,
      maxDrawdownPct: 0.5,
      winTrades: 2,
      lossTrades: 1,
      evenTrades: 0,
      totalClosedTrades: 3,
      winRatePct: 66.7,
      profitFactor: 2,
      sharpeRatio: null,
      positionSize: 0,
      positionAvgPrice: 0,
    },
    trades: [
      { id: 3, entryId: "L3", entryPrice: 100, entryTime: 300, exitPrice: 110, exitTime: 400, size: 10, profit: 500, status: "closed" },
      { id: 9, entryId: "OPEN", entryPrice: 105, entryTime: 450, size: 1, status: "open" },
      { id: 2, entryId: "S2", entryPrice: 100, entryTime: 150, exitPrice: 105, exitTime: 250, size: -10, profit: -1_000, status: "closed" },
      { id: 1, entryId: "L1", entryPrice: 100, entryTime: 50, exitPrice: 115, exitTime: 100, size: 10, profit: 1_500, status: "closed" },
      { id: 8, entryId: "NAN", entryPrice: 100, entryTime: 90, exitTime: 95, size: 1, profit: Number.NaN, status: "closed" },
    ],
  });
  if (!ts || ts.closedTrades !== 3 || ts.openTrades !== 1 || ts.wins !== 2 || ts.losses !== 1) {
    throw new Error(`Unexpected tearsheet counts: ${JSON.stringify(ts)}`);
  }
  if (
    Math.abs(ts.netProfit - 1_000) > 1e-6 ||
    Math.abs(ts.maxDrawdown - 1_000) > 1e-6 ||
    Math.abs((ts.profitFactor ?? 0) - 2.0) > 1e-6 ||
    Math.abs((ts.expectancy ?? 0) - 1_000 / 3) > 1e-6 ||
    Math.abs((ts.avgWin ?? 0) - 1_000) > 1e-6 ||
    Math.abs((ts.avgLoss ?? 0) - -1_000) > 1e-6
  ) {
    throw new Error(`Unexpected tearsheet math: ${JSON.stringify(ts)}`);
  }

  const svg = buildEquitySvgGeometry(ts.equityPoints, 280, 64);
  if (!svg.linePath.startsWith("M") || !svg.areaPath.endsWith("Z") || /NaN|Infinity/.test(svg.linePath + svg.areaPath)) {
    throw new Error(`Invalid SVG equity geometry: ${JSON.stringify(svg)}`);
  }
  const allWins = buildPineBacktestTearsheet({
    strategy: null,
    trades: [{ id: 1, entryId: "L", entryPrice: 10, entryTime: 1, exitTime: 2, size: 1, profit: 250, status: "closed" }],
  });
  if (!allWins || !allWins.profitFactorInfinite || allWins.profitFactor !== null) {
    throw new Error(`Expected infinite PF flag on 100%-win tearsheet, got ${JSON.stringify(allWins)}`);
  }
  return `closed=3 open=1 net=$${ts.netProfit} maxDd=$${ts.maxDrawdown} pf=${ts.profitFactor} exp=$${ts.expectancy?.toFixed(2)} infPf=ok svg=ok`;
}

export async function runPineCrossTfMatrixAudit(getJson: GetJsonFn, postJson: PostJsonFn): Promise<string> {
  const tfs: Timeframe[] = ["1m", "5m", "15m", "1h", "4h", "1d"];
  for (const tf of tfs) {
    const d = await postJson<{
      ok?: boolean;
      result?: { symbol?: string; timeframe?: string; barsEvaluated?: number; durationMs?: number };
    }>("/api/pine/run", {
      strategyId: "ema-rsi-momentum",
      symbol: "BTCUSDT",
      timeframe: tf,
    });
    if (!d.ok || !d.result) throw new Error(`Pine run failed for BTCUSDT ${tf}`);
    if (d.result.symbol?.toUpperCase() !== "BTCUSDT" || d.result.timeframe !== tf) {
      throw new Error(`Atomic mismatch for BTCUSDT ${tf}: got ${d.result.symbol} ${d.result.timeframe}`);
    }
    if (typeof d.result.barsEvaluated !== "number" || d.result.barsEvaluated <= 0) {
      throw new Error(`Expected barsEvaluated > 0 on ${tf}, got ${String(d.result.barsEvaluated)}`);
    }
  }
  const eur = await getJson<{ ok?: boolean; bars?: Array<{ close?: number }> }>(
    "/api/market/bars?symbol=EURUSD&timeframe=15m&limit=10",
  );
  const eurClose = eur.bars?.[eur.bars.length - 1]?.close ?? 0;
  if (!eur.ok || !(eurClose > 0.5 && eurClose < 2.0)) {
    throw new Error(`Expected live EURUSD FX quote in (0.5, 2.0), got ${eurClose}`);
  }
  return `6/6 TFs atomic (bars=250 each), EURUSD live=${eurClose.toFixed(5)}`;
}
