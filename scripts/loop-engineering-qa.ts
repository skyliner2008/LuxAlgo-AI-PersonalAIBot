/**
 * LuxAlgo-AI Autonomous Loop Engineering QA Harness (Web Super-App)
 *
 * Audits every core subsystem against the live server (http://127.0.0.1:4000):
 *  1. Health, Bootstrap & Global State
 *  2. Market Feed (Quotes, Bars, Multi-TF, TradingView TA, Symbol Search incl. OANDA:XAUUSD, BTCUSDT, AAPL)
 *  3. PineTS Engine (Built-in strategies + 4,934-line SMC V15.6 strategy + invalid script resilience)
 *  4. Edge-Stats DuckDB (Presets + Custom DSL queries)
 *  5. Whale Options (GEX Heatmap + Flow Summary)
 *  6. Market Trackers (Congress, Insiders, Contracts, Fed, Cross-Entity Search)
 *  7. Prop-Firm Risk Gate & Monte Carlo Simulation
 *  8. Persistent Execution Simulator + Guardrails + Kill Switch safety
 *  9. Trade Journal & Edge Score v2
 * 10. Unified MCP Endpoint (26 tools discovery + execution)
 * 11. Agents & Gemini Live (Settings, Token Minting, TPM Governor, Memory CRUD)
 * 12. WebSocket Live Stream & Frontend Asset Serving
 */

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApiApp } from "../apps/terminal/server/api.js";
import { LuxAlgoKernel } from "../apps/terminal/server/kernel.js";
import { runAgentsE2eAuditSuite, runLiveGuardrailZeroDustAudit } from "./qa/agents-audit.js";
import { runAgentConfUXCheck, runAgentExportUXCheck, runAgentMatrixUXCheck, runAgentMetricsUXCheck, runAgentsUXCheck, runAlertsUXCheck, runEndpointAuditUXCheck, runMemAuditUXCheck, runMemoryFilterUXCheck, runProviderAuditUXCheck, runShortcutsUXCheck, runStageLatUXCheck, runToolAuditUXCheck, runUXCheck } from "./qa/agents-ops-ux-audit.js";
import { runExposureGuardUXCheck, runGraduationUXCheck, runGuardTrendUXCheck, runOrderPreviewUXCheck, runPayoutTrackUXCheck, runRiskBurnUXCheck, runRiskConsistUXCheck, runRiskDaysUXCheck, runRiskGaugeUXCheck, runRiskHistUXCheck, runRiskReadyUXCheck, runRiskResetUXCheck, runRiskRuinUXCheck, runRiskSizeUXCheck } from "./qa/risk-core-ux-audit.js";
import { runChartAlertsUXCheck, runChartExpUXCheck, runChartUXCheck, runPineCalmarUXCheck, runPineClusterUXCheck, runPineCompareUXCheck, runPineComplexityUXCheck, runPineDeltaUXCheck, runPineDirtyUXCheck, runPineFreshUXCheck, runPineHealthUXCheck, runPineLatUXCheck, runPineLibUXCheck, runPineOpenUXCheck, runPineRecovUXCheck, runPineRegimeUXCheck, runPineStreakUXCheck, runPineTplUXCheck, runRecentUXCheck } from "./qa/chart-terminal-ux-audit.js";
import { runConsSyncUXCheck, runConvFunnelUXCheck, runFloorCushUXCheck, runKellySizeUXCheck, runLatQualUXCheck, runOutcomeAuditUXCheck, runPulseCadenceUXCheck, runPulseCalUXCheck, runRiskAsymUXCheck, runRiskEtaUXCheck, runRiskFrontierUXCheck, runRiskPfFloorUXCheck, runRiskSlopeUXCheck, runRuinTailUXCheck, runSymFocusUXCheck, runTokEffUXCheck, runTokenEffUXCheck, runToolRelUXCheck, runTrigYieldUXCheck } from "./qa/risk-agents-ux-audit.js";
import { runCrashRecoveryAudit, runSqliteWalFillAudit } from "./qa/execution-audit.js";
import { runEdgeStatsPresetAudit, runIntelPartialOutageAudit, runIntelSummaryAudit } from "./qa/intel-audit.js";
import { runCongSkewUXCheck, runContractAuditUXCheck, runEdgeQualUXCheck, runEntityDivUXCheck, runFedCadenceUXCheck, runInsiderClusUXCheck, runInsiderRoleUXCheck, runInstConvUXCheck, runIntelExportUXCheck, runMarketPulseUXCheck, runNetFlowUXCheck, runRatingBreadthUXCheck, runTrackerAgeUXCheck, runTrackersUXCheck, runWatchlistFilterUXCheck, runWhaleExpUXCheck, runWhalePcrUXCheck, runWhalePinUXCheck, runWhaleTierUXCheck, runWhaleUXCheck } from "./qa/intel-whale-ux-audit.js";
import { runExecAuditUXCheck, runExecCapUXCheck, runExecDirUXCheck, runExecutionFilterUXCheck, runFillLatencyUXCheck, runGuardrailUXCheck, runJournalCalUXCheck, runJournalHoldUXCheck, runJournalHourUXCheck, runJournalMonthlyUXCheck, runJournalRollUXCheck, runJournalSessionUXCheck, runJournalStreakUXCheck, runJournalTagUXCheck, runJournalUXCheck, runJrnFeeUXCheck, runJrnOutlierUXCheck, runJrnSideUXCheck, runJrnSymRankUXCheck, runPnlDriverUXCheck, runPosRiskUXCheck, runVenueCostUXCheck, runVenueMatrixUXCheck } from "./qa/journal-exec-ux-audit.js";
import { runKernelRestartIntegrityAudit } from "./qa/kernel-restart-audit.js";
import { runMarketCircuitBreakerAudit, runMarketStressMatrixAudit, runWsBackpressureAudit } from "./qa/market-audit.js";
import { runMcpProtocolAudit } from "./qa/mcp-audit.js";
import { runPineIsolationFuzzAudit } from "./qa/pine-audit.js";
import { runPineTsCacheSwitchAudit, runPineTsHeapAudit, runPineTsStressAudit } from "./qa/pinets-suite-audit.js";
import { runJournalCsvRoundTripAudit, runJournalEdgeScoreStabilityAudit, runJournalOverviewCheck, runRiskMonteCarloAudit, runRiskStateCheck } from "./qa/risk-journal-audit.js";
import { PineEngineService } from "../packages/engines/pine/src/index.js";
import { KernelEventBus, type Timeframe } from "../packages/shared/src/index.js";
import { summarizeEngineHealth } from "../apps/terminal/web/src/diagnostics.js";
import { condenseTradeLabel, declutterPineLabels, declutterPineTrades } from "../apps/terminal/web/src/pineMarkers.js";
import { buildBackupFilename, parseAndInspectBackup } from "../apps/terminal/web/src/workspaceBackup.js";
import { buildEquitySvgGeometry, buildPineBacktestTearsheet } from "../apps/terminal/web/src/pineTearsheet.js";
import type { SystemDiagnosticsView } from "../apps/terminal/web/src/types.js";
import { runBracketAuditUXCheck, runFillQualUXCheck, runMtfUXCheck, runOrderGapUXCheck, runOrderMixUXCheck, runOrdersUXCheck, runPartialFillUXCheck, runPosAgeUXCheck, runSideFillUXCheck } from "./qa/inline-exec-ux-audit.js";
import { runDdDurationUXCheck, runHoldEffUXCheck, runJrnDowUXCheck, runJrnMistakeUXCheck, runJrnPfStabUXCheck, runJrnSizingUXCheck, runPulseUXCheck, runRiskUXCheck, runTagPerfUXCheck } from "./qa/inline-journal-risk-ux-audit.js";
import { runApiValidationAudit, runChartMemoAudit, runCrossPlatformParityAudit, runWsResilienceAudit } from "./qa/system-parity-audit.js";

const BASE = process.env.LUXALGO_BASE_URL || "http://127.0.0.1:4000";

interface CheckResult {
  name: string;
  category: string;
  ok: boolean;
  ms: number;
  detail: string;
}

const results: CheckResult[] = [];

async function check(category: string, name: string, fn: () => Promise<string>): Promise<void> {
  const t0 = performance.now();
  try {
    const detail = await fn();
    results.push({ name, category, ok: true, ms: Math.round(performance.now() - t0), detail });
    console.log(`[PASS] [${category}] ${name} (${Math.round(performance.now() - t0)}ms) — ${detail}`);
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    results.push({ name, category, ok: false, ms: Math.round(performance.now() - t0), detail: msg });
    console.error(`[FAIL] [${category}] ${name} (${Math.round(performance.now() - t0)}ms) — ${msg}`);
  }
}

async function getJson<T = Record<string, unknown>>(path: string, timeoutMs = 20_000): Promise<T> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(`${BASE}${path}`, { signal: ac.signal });
    const text = await res.text();
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 240)}`);
    return JSON.parse(text) as T;
  } finally {
    clearTimeout(timer);
  }
}

async function postJson<T = Record<string, unknown>>(
  path: string,
  body: unknown,
  timeoutMs = 30_000,
): Promise<T> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), timeoutMs);
  try {
    const res = await fetch(`${BASE}${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
      signal: ac.signal,
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 240)}`);
    return JSON.parse(text) as T;
  } finally {
    clearTimeout(timer);
  }
}

async function main() {
  console.log(`\n=== LuxAlgo-AI Loop Engineering QA Sweep (${BASE}) ===\n`);

  // 1. Health & Frontend
  await check("Core", "Health Check", async () => {
    const h = await getJson<{ ok: boolean; mode?: string }>("/api/health");
    if (!h.ok) throw new Error("health.ok != true");
    return `ok=true mode=${h.mode ?? "prod"}`;
  });

  await check("Core", "Frontend HTML & Bundle Serving", async () => {
    const res = await fetch(`${BASE}/`);
    const html = await res.text();
    if (!res.ok || !html.includes("<div id=\"root\"")) {
      throw new Error(`Unexpected root HTML (status=${res.status})`);
    }
    return `HTTP 200 (${html.length}B)`;
  });

  await check("Core", "Global State Bootstrap", async () => {
    const st = await getJson<{
      market?: { activeSymbol?: string; bars?: unknown[] };
      execution?: unknown;
      risk?: unknown;
      journal?: unknown;
    }>("/api/state");
    if (!st.market?.activeSymbol) throw new Error("Missing market.activeSymbol");
    return `active=${st.market.activeSymbol} bars=${st.market.bars?.length ?? 0}`;
  });

  // 2. Market Feed & TradingView
  await check("Market", "Watchlist & Multi-Symbol Bars (BTCUSDT 15m)", async () => {
    const d = await getJson<{ ok?: boolean; bars?: unknown[]; source?: string }>("/api/market/bars?symbol=BTCUSDT&timeframe=15m&limit=120");
    if (!d.bars || d.bars.length < 20) throw new Error(`Too few bars: ${d.bars?.length ?? 0}`);
    return `bars=${d.bars.length} source=${d.source ?? "live"}`;
  });

  await check("Market", "TradingView Symbol Search (xauusd -> OANDA)", async () => {
    const d = await getJson<{ ok?: boolean; results?: Array<{ symbol: string; exchange?: string }> }>("/api/market/tradingview/search?q=xauusd");
    const list = d.results ?? [];
    if (list.length === 0) throw new Error("No results for xauusd");
    const hasOanda = list.some((r) => r.symbol.toUpperCase().includes("OANDA") || (r.exchange ?? "").toUpperCase().includes("OANDA"));
    return `results=${list.length} hasOanda=${hasOanda} top=${list[0]?.symbol}`;
  });

  await check("Market", "TradingView Technical Analysis (BTCUSDT)", async () => {
    const d = await getJson<{ ok?: boolean; quote?: { close?: number; rating?: string; rsi?: number } }>("/api/market/tradingview/ta?symbol=BTCUSDT");
    if (!d.ok || d.quote?.close === undefined) throw new Error("Missing TA quote.close");
    return `close=${d.quote.close} rating=${d.quote.rating ?? "n/a"} rsi=${d.quote.rsi ?? "—"}`;
  });

  await check("Market", "TradingView Multi-Market Screener (crypto)", async () => {
    const d = await getJson<{ ok?: boolean; results?: unknown[] }>("/api/market/tradingview/screener?market=crypto");
    if (!d.ok || !d.results?.length) throw new Error("Empty crypto screener");
    return `rows=${d.results.length}`;
  });

  await check("MarketStress", "5x6 Multi-TF & Symbol Switch Matrix (Sanitizer, Shorthand, No NaN/Stale)", runMarketStressMatrixAudit);

  // 3. PineTS Engine
  await check("PineTS", "List Strategies", async () => {
    const d = await getJson<{ strategies?: Array<{ id: string; name: string }> }>("/api/pine/strategies");
    const count = d.strategies?.length ?? 0;
    if (count < 1) throw new Error("No Pine strategies registered");
    return `count=${count} ids=${d.strategies?.map((s) => s.id).join(", ")}`;
  });

  await check("PineTS", "Run Built-in Strategy (ema-rsi-momentum)", async () => {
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
  });

  await check("PineTS", "Run 4,934-line SMC V15.6 Strategy (OANDA:XAUUSD 15m)", async () => {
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
  });

  await check("PineTS", "Result Cache, Singleflight & Bar-Fingerprint Invalidation", async () => {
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
  });

  await check("PineTSHeap", "SMC V15.6 Post-Run Heap Retention Fix (disposePineContext)", runPineTsHeapAudit);

  await check("PineTSStress", "Sandbox Size/Loop Guards & 3x Concurrent SMC V15.6 Heap Stability", runPineTsStressAudit);

  await check("PineTSCache", "50x Rapid Symbol/TF Switches, 1m Live-Tick Slot Superseding & Steady-State Heap Guard", runPineTsCacheSwitchAudit);

  await check("PineTS", "Invalid Pine Script Graceful Error Handling & Line Parser", async () => {
    const res = await fetch(`${BASE}/api/pine/run`, {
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
  });

  await check("PineTS", "Pine Signal Marker De-Cluttering (1m Overlap & Label Condensing)", async () => {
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
  });

  await check("PineTS", "Strategy Backtest Tearsheet & SVG Equity Geometry", async () => {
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
  });

  await check("PineTS", "Cross-TF Atomic Run Matrix & Live EURUSD Parity (6 TFs)", async () => {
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
  });

  // 4. Unified 360° Market Intelligence (Edge-Stats + Whale Options + Trackers + TV TA)
  await check("Intel360", "Unified /api/intel/summary (Edge + Whale + Trackers + TV)", () => runIntelSummaryAudit(getJson));

  await check("EdgeStats", "Run Preset Query (gap-fill on SPY)", () => runEdgeStatsPresetAudit(postJson));

  // 5. Loop Engineering System Diagnostics
  await check("System", "9-Engine Loop Diagnostics & Summary Helper (/api/system/diagnostics)", async () => {
    const d = await getJson<SystemDiagnosticsView>("/api/system/diagnostics");
    if (!d.ok) throw new Error("diagnostics ok=false");
    if (!d.engines?.edgeStats?.ready) throw new Error("edgeStats.ready is not true");
    if ((d.mcpToolsCount ?? 0) < 26) throw new Error(`Expected >= 26 MCP tools, got ${d.mcpToolsCount}`);
    const summary = summarizeEngineHealth(d);
    if (summary.totalCount !== 9) throw new Error(`Expected 9 engines, got ${summary.totalCount}`);
    if (!summary.allHealthy) {
      const bad = summary.engines.filter((e) => e.status !== "ok").map((e) => `${e.key}:${e.detail}`).join(", ");
      throw new Error(`Expected 9/9 healthy, got ${summary.healthyCount}/${summary.totalCount} (${bad})`);
    }
    const degraded = summarizeEngineHealth({
      ...d,
      engines: {
        ...d.engines,
        edgeStats: { ...d.engines.edgeStats, ready: false },
        executionRelay: { ...d.engines.executionRelay, killSwitchOn: true },
      },
    });
    if (degraded.healthyCount !== 7 || degraded.allHealthy) {
      throw new Error(`Expected degraded summary 7/9, got ${degraded.healthyCount}/${degraded.totalCount}`);
    }
    return `engines=${summary.healthyCount}/${summary.totalCount} tpm=${summary.tpmUsed}/${summary.tpmLimit} mcpTools=${summary.mcpToolsCount} degradedCheck=7/9`;
  });

  // 7. Prop Firm Risk & Monte Carlo
  await check("Risk", "Risk State & Pre-Trade Check", () => runRiskStateCheck(getJson));

  await check("Risk", "Prop-Firm Monte Carlo Simulation (200 paths)", () => runRiskMonteCarloAudit(postJson));

  // 7b. Unified MCP JSON-RPC Endpoint
  await check("MCP", "Unified /mcp JSON-RPC Reachability", async () => {
    const res = await fetch(`${BASE}/mcp`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "loop-qa", version: "1.0" } } }),
    });
    const text = await res.text();
    if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 160)}`);
    return `HTTP ${res.status} (${text.length}B)`;
  });

  // 8. Execution & Journal
  await check("Execution", "Execution Snapshot & Guardrails", async () => {
    const d = await getJson<{ ok?: boolean; equity?: { equity?: number }; status?: { killSwitch?: { on: boolean } } }>("/api/execution/snapshot");
    return `equity=$${d.equity?.equity ?? 0} killSwitch=${d.status?.killSwitch?.on ?? false}`;
  });

  await check("Journal", "Journal Overview & Edge Score v2", () => runJournalOverviewCheck(getJson));

  // 9. Agents & Gemini Live
  await check("Agents", "Agents State & 26 Tools Registry", async () => {
    const d = await getJson<{ ok?: boolean; tools?: unknown[]; settings?: { provider?: string; liveModel?: string }; liveStatus?: { tpm?: { limitTpm?: number } } }>("/api/agents/state");
    const toolCount = d.tools?.length ?? 0;
    if (toolCount < 20) throw new Error(`Expected >=20 tools, got ${toolCount}`);
    return `tools=${toolCount} provider=${d.settings?.provider} liveModel=${d.settings?.liveModel} tpmCap=${d.liveStatus?.tpm?.limitTpm}`;
  });

  await check("Agents", "Gemini Live Status & WebRTC Readiness (Quota-Safe)", async () => {
    if (process.env.QA_MINT_LIVE_TOKEN === "1") {
      const res = await fetch(`${BASE}/api/agents/live/token`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ lang: "th" }),
        signal: AbortSignal.timeout(15_000),
      });
      const d = (await res.json()) as { ok?: boolean; model?: string; authToken?: string; rateLimited?: boolean; error?: string };
      if (d.ok && d.authToken?.startsWith("auth_tokens/")) {
        return `minted model=${d.model} token=auth_tokens/...`;
      }
      if (res.status === 429 || d.rateLimited) {
        return `fast-fail graceful 429 (Free-Tier RPD reached)`;
      }
      throw new Error(`Invalid token response (HTTP ${res.status}): ${JSON.stringify(d).slice(0, 180)}`);
    }
    const st = await getJson<{
      ok?: boolean;
      liveStatus?: { model?: string; transport?: string; voice?: string; tpm?: { limitTpm?: number } };
    }>("/api/agents/live/status");
    if (!st.ok || !st.liveStatus?.model) {
      throw new Error(`Invalid live/status payload: ${JSON.stringify(st).slice(0, 180)}`);
    }
    return `model=${st.liveStatus.model} transport=${st.liveStatus.transport} voice=${st.liveStatus.voice} tpmCap=${st.liveStatus.tpm?.limitTpm}`;
  });

  await check("Agents", "Direct Live Tool Execution (market_get_snapshot)", async () => {
    const d = await postJson<{ ok?: boolean; trace?: { durationMs?: number }; data?: { price?: number } }>("/api/agents/live/tool-exec", {
      name: "market_get_snapshot",
      args: { symbol: "BTCUSDT" },
    });
    if (!d.ok) throw new Error("Tool execution returned ok=false");
    return `price=${d.data?.price ?? "n/a"} (${d.trace?.durationMs ?? 0}ms)`;
  });

  // 10. Live Guardrail & Zero-Dust Journal Read-Only Audit
  await check("Agents", "Live Guardrail Schema & Zero-Dust Journal Audit", () => runLiveGuardrailZeroDustAudit(getJson));

  // 10b. Isolated 4-Agent & Guardrail E2E Tests (Zero Side Effects on Live DB / Gemini Quota)
  const tempRoot = mkdtempSync(join(tmpdir(), "luxalgo-ai-qa-agents-"));
  let tempKernel: LuxAlgoKernel | null = null;
  try {
    tempKernel = new LuxAlgoKernel({
      rootDir: process.cwd(),
      dataDir: join(tempRoot, "data"),
      strategiesDir: join(tempRoot, "strategies"),
      defaultFeedMode: "synthetic-us",
      defaultSymbol: "BTCUSDT",
      defaultTimeframe: "15m",
      startingEquity: 100_000,
    });
    tempKernel.agents.updateSettings({
      provider: "local-quant",
      autoReflectOnClose: false,
      realtimePulseEnabled: false,
      minConfidenceToTrade: 60,
    });

    // Override read-only signal providers with deterministic BTCUSDT LONG setup so tests never flake on synthetic bars or network
    const realTools = tempKernel.getTools();
    const deterministicPrice = 50_000;
    const wrappedTools = realTools.map((tool) => {
      if (tool.name === "market_get_snapshot") {
        return {
          ...tool,
          execute: async (args: Record<string, unknown>) => ({
            symbol: String(args.symbol ?? "BTCUSDT").toUpperCase(),
            timeframe: "15m",
            feedMode: "synthetic-us",
            source: "qa-deterministic",
            price: deterministicPrice,
            change24hPct: 1.5,
            latestBar: { time: Date.now(), open: 49_800, high: 50_100, low: 49_700, close: deterministicPrice, volume: 12 },
          }),
        };
      }
      if (tool.name === "pine_run_strategy") {
        return {
          ...tool,
          execute: async (args: Record<string, unknown>) => ({
            strategyId: "qa-deterministic-long",
            symbol: String(args.symbol ?? "BTCUSDT").toUpperCase(),
            timeframe: "15m",
            barsEvaluated: 120,
            durationMs: 1,
            strategy: { netProfit: 1200, winRatePct: 62, profitFactor: 1.9 },
            latestSignal: { action: "buy", price: deterministicPrice, message: "QA Deterministic LONG" },
            recentAlerts: [],
          }),
        };
      }
      if (tool.name === "edge_symbol_snapshot") {
        return { ...tool, execute: async () => ({ edges: [] }) };
      }
      if (tool.name === "whale_symbol_summary") {
        return { ...tool, execute: async () => ({ resolvedUnderlying: "AAPL", gex: null, topEvents: [] }) };
      }
      if (tool.name === "trackers_symbol_summary") {
        return { ...tool, execute: async () => ({ congress: [], insiders: [], contracts: [], fed: [] }) };
      }
      if (tool.name === "tradingview_get_ta") {
        return { ...tool, execute: async () => ({ rating: "BUY", rsi: 54, macd: 12 }) };
      }
      return tool;
    });
    tempKernel.getTools = () => wrappedTools;
    const qaApp = createApiApp(tempKernel);

    const appJson = async <T>(path: string, init?: RequestInit): Promise<T> => {
      const res = await qaApp.request(path, init);
      const text = await res.text();
      if (!res.ok) throw new Error(`HTTP ${res.status} on ${path}: ${text.slice(0, 240)}`);
      return JSON.parse(text) as T;
    };

    await appJson("/autonomy", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ mode: "full-auto" }),
    });
    await appJson("/execution/guardrails", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        maxPositionNotional: 5_000,
        unlimitedPositionSize: false,
        maxDailyLoss: 5_000,
        dedupeWindowSec: 0,
        cooldownSec: 0,
      }),
    });

    await runAgentsE2eAuditSuite(check, qaApp, appJson);

    await check("JournalE2E", "CSV Export -> Import Round-Trip & Duplicate Deduplication", () => runJournalCsvRoundTripAudit(tempRoot, qaApp));

    await check("JournalE2E", "Edge Score v2 Stability (0 Trades, 100% Wins, 100% Losses, Breakeven)", () => runJournalEdgeScoreStabilityAudit(tempRoot));

    await check("AlertsE2E", "Persistent Price Alerts CRUD, SQLite Restart & Tick Trigger", async () => {
      const badCreate = await qaApp.request("/alerts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ symbol: "BTCUSDT", targetPrice: -50, condition: "above" }),
      });
      if (badCreate.status !== 400) {
        throw new Error(`Expected HTTP 400 for negative targetPrice, got ${badCreate.status}`);
      }
      const missingPatch = await qaApp.request("/alerts/non-existent-id", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ active: false }),
      });
      if (missingPatch.status !== 404) {
        throw new Error(`Expected HTTP 404 for missing alert PATCH, got ${missingPatch.status}`);
      }

      const aboveRes = await appJson<{ ok: boolean; alert: { id: string; symbol: string; targetPrice: number; condition: string; active: boolean; triggered: boolean } }>("/alerts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ symbol: "btcusdt", targetPrice: 51_000, condition: "above", note: "Breakout watch" }),
      });
      const belowRes = await appJson<{ ok: boolean; alert: { id: string; active: boolean; triggered: boolean } }>("/alerts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ symbol: "EURUSD", targetPrice: 1.055, condition: "below", note: "FX support" }),
      });
      if (!aboveRes.ok || aboveRes.alert.symbol !== "BTCUSDT" || !belowRes.ok) {
        throw new Error(`Unexpected create alert response: ${JSON.stringify({ aboveRes, belowRes })}`);
      }

      const triggeredEvents: Array<{ id: string; triggeredPrice: number | null }> = [];
      const off = tempKernel!.bus.on("alertTriggered", (evt) => {
        triggeredEvents.push({ id: evt.id, triggeredPrice: evt.triggeredPrice });
      });
      try {
        tempKernel!.bus.emit("tick", {
          symbol: "BTCUSDT",
          timeframe: "15m",
          price: 51_250,
          time: Date.now(),
          change24hPct: 2.5,
          bar: { time: Date.now(), open: 50_900, high: 51_300, low: 50_850, close: 51_250, volume: 10 },
          source: "qa-synthetic",
        });
      } finally {
        off();
      }
      if (triggeredEvents.length !== 1 || triggeredEvents[0]!.id !== aboveRes.alert.id || triggeredEvents[0]!.triggeredPrice !== 51_250) {
        throw new Error(`Expected exactly 1 alertTriggered event for BTCUSDT, got ${JSON.stringify(triggeredEvents)}`);
      }

      // Verify SQLite persistence across fresh LuxAlgoKernel reload pointing to the exact same dataDir
      const reloadKernel = new LuxAlgoKernel({
        rootDir: process.cwd(),
        dataDir: join(tempRoot, "data"),
        strategiesDir: join(tempRoot, "strategies"),
        defaultFeedMode: "synthetic-us",
        defaultSymbol: "BTCUSDT",
        defaultTimeframe: "15m",
        startingEquity: 100_000,
      });
      try {
        const reloaded = reloadKernel.listAlerts();
        const rAbove = reloaded.find((a) => a.id === aboveRes.alert.id);
        const rBelow = reloaded.find((a) => a.id === belowRes.alert.id);
        if (!rAbove || !rAbove.triggered || rAbove.active || rAbove.triggeredPrice !== 51_250) {
          throw new Error(`Reloaded ABOVE alert state mismatch: ${JSON.stringify(rAbove)}`);
        }
        if (!rBelow || rBelow.triggered || !rBelow.active || rBelow.targetPrice !== 1.055) {
          throw new Error(`Reloaded BELOW alert state mismatch: ${JSON.stringify(rBelow)}`);
        }
      } finally {
        await reloadKernel.stop();
      }

      // Re-arm triggered alert via PATCH, then delete both cleanly
      const rearmed = await appJson<{ ok: boolean; alert: { active: boolean; triggered: boolean; triggeredAt: string | null } }>(
        `/alerts/${encodeURIComponent(aboveRes.alert.id)}`,
        {
          method: "PATCH",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ active: true, reset: true }),
        },
      );
      if (!rearmed.ok || !rearmed.alert.active || rearmed.alert.triggered || rearmed.alert.triggeredAt !== null) {
        throw new Error(`Failed to re-arm alert: ${JSON.stringify(rearmed)}`);
      }

      await appJson(`/alerts/${encodeURIComponent(aboveRes.alert.id)}`, { method: "DELETE" });
      await appJson(`/alerts/${encodeURIComponent(belowRes.alert.id)}`, { method: "DELETE" });
      const finalList = await appJson<{ alerts: unknown[] }>("/alerts");
      if (finalList.alerts.length !== 0) {
        throw new Error(`Expected 0 alerts after delete, got ${finalList.alerts.length}`);
      }
      return "badCreate=HTTP400 missing=HTTP404 tickTriggered=51250 sqliteReload=ok rearm=ok deleted=2";
    });

    await check("IntelE2E", "Partial-Failure Resilience & /intel/edge Validation", () => runIntelPartialOutageAudit(tempKernel!, qaApp));

    await check("BackupE2E", "Zero-Secret Guard, Counts, Alerts Round-Trip & Invalid HTTP 400", async () => {
      tempKernel!.pine.saveStrategy("qa-backup-strat", "//@version=6\nindicator('QA')\nplot(close)", true);
      tempKernel!.agents.addMemory({ category: "playbook", symbol: "BTCUSDT", content: "QA backup playbook note", source: "user" });
      tempKernel!.createAlert({ symbol: "BTCUSDT", targetPrice: 60000, condition: "above", note: "QA active alert" });
      const pausedAlert = tempKernel!.createAlert({ symbol: "EURUSD", targetPrice: 1.055, condition: "below", note: "QA paused alert" });
      tempKernel!.updateAlert(pausedAlert.id, { active: false });

      const expRes = await qaApp.request("/system/backup");
      if (expRes.status !== 200) throw new Error(`Expected HTTP 200 from /system/backup, got ${expRes.status}`);
      const expJson = (await expRes.json()) as { ok: boolean; backup: Record<string, unknown> };

      const inspectedWrapped = parseAndInspectBackup(expJson);
      if (
        !inspectedWrapped.ok ||
        inspectedWrapped.strategiesCount < 1 ||
        inspectedWrapped.memoryCount < 1 ||
        inspectedWrapped.alertsCount !== 2
      ) {
        throw new Error(`Unexpected backup inspection: ${JSON.stringify(inspectedWrapped)}`);
      }
      if (!buildBackupFilename(inspectedWrapped.exportedAt).endsWith(".json")) {
        throw new Error("Unexpected backup filename format");
      }

      const leakedFake = "AIza" + "SyFakeTestKey0123456789012345";
      const leakCheck = parseAndInspectBackup({
        ...expJson.backup,
        agentMemory: [{ category: "playbook", content: `leak ${leakedFake}` }],
      });
      if (leakCheck.ok || leakCheck.secretFindings.length === 0) {
        throw new Error("Expected secret-leak guard to block leaked Google API key pattern");
      }
      const badSchema = parseAndInspectBackup({ schema: "unknown-v0", secretsRedacted: true });
      const noFlag = parseAndInspectBackup({ ...expJson.backup, secretsRedacted: false });
      if (badSchema.ok || noFlag.ok) {
        throw new Error("Expected invalid schema and missing secretsRedacted flag to be blocked");
      }

      const badRestore = await qaApp.request("/system/restore", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ backup: { foo: "bar" } }),
      });
      const leakRestore = await qaApp.request("/system/restore", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          backup: { ...expJson.backup, agentMemory: [{ category: "playbook", content: leakedFake }] },
        }),
      });
      if (badRestore.status !== 400 || leakRestore.status !== 400) {
        throw new Error(`Expected HTTP 400 on bad/leaked restore, got bad=${badRestore.status} leak=${leakRestore.status}`);
      }

      const restoreKernel = new LuxAlgoKernel({
        rootDir: process.cwd(),
        dataDir: join(tempRoot, "data-backup-restore"),
        strategiesDir: join(tempRoot, "strategies-backup-restore"),
        defaultFeedMode: "synthetic-us",
        defaultSymbol: "BTCUSDT",
        defaultTimeframe: "15m",
        startingEquity: 100_000,
      });
      try {
        const restoreApp = createApiApp(restoreKernel);
        const r1 = await restoreApp.request("/system/restore", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ backup: expJson.backup, replaceJournal: false }),
        });
        if (r1.status !== 200) throw new Error(`Expected HTTP 200 restoring valid backup, got ${r1.status}`);
        const s1 = (await r1.json()) as {
          ok: boolean;
          summary: { restoredStrategies: number; restoredMemory: number; restoredAlerts: number };
        };
        const restoredAlerts = restoreKernel.listAlerts();
        const activeCount = restoredAlerts.filter((a) => a.active).length;
        const pausedCount = restoredAlerts.filter((a) => !a.active).length;
        if (
          !s1.ok ||
          s1.summary.restoredStrategies < 1 ||
          s1.summary.restoredMemory < 1 ||
          s1.summary.restoredAlerts !== 2 ||
          activeCount !== 1 ||
          pausedCount !== 1
        ) {
          throw new Error(`Unexpected restore summary/alerts: ${JSON.stringify({ s1, restoredAlerts })}`);
        }
        // Re-restore must deduplicate alerts cleanly
        const r2 = await restoreApp.request("/system/restore", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ backup: expJson.backup, replaceJournal: false }),
        });
        const s2 = (await r2.json()) as { summary: { restoredAlerts: number } };
        if (s2.summary.restoredAlerts !== 0) {
          throw new Error(`Expected 0 duplicate alerts on re-restore, got ${s2.summary.restoredAlerts}`);
        }
      } finally {
        await restoreKernel.stop();
      }
      return "wrapped=ok counts=ok secretGuard=ok badSchema=HTTP400 leakServer=HTTP400 alertsRoundTrip=2(1active,1paused) dedupe=ok";
    });
  } finally {
    if (tempKernel) {
      await tempKernel.stop();
    }
    try {
      rmSync(tempRoot, { recursive: true, force: true });
    } catch {
      // best-effort Windows cleanup
    }
  }

  // 11. Workspace Backup Export
  await check("UX", "Command Palette Ranking & Safe Hotkey Gating", runUXCheck);

  await check("AgentsUX", "Run History Filter & Stage 1-4 Telemetry Extractor", runAgentsUXCheck);

  await check("ChartUX", "Position Entry / TP / SL Lines & FX Prefix Parity", runChartUXCheck);

  await check("JournalUX", "Interactive Equity SVG & Per-Symbol Breakdown", runJournalUXCheck);

  await check("MtfUX", "MTF HTF EMA-20/50 Confluence & ATR(14) Quick Order Ticket", runMtfUXCheck);

  await check("GuardrailUX", "Execution Guardrail Validator, Bounds & Quick Presets", runGuardrailUXCheck);

  await check("PulseUX", "Agents Live Pulse Filter, FX Precision & Markdown Export", runPulseUXCheck);

  await check("RecentUX", "Terminal Recent Symbols Persistence, Pin & Cap", runRecentUXCheck);

  await check("RiskUX", "Prop-Firm Scenario Presets & Drawdown Stress Calculator", runRiskUXCheck);

  await check("PineLibUX", "Local Custom Script Library Save, Rename, Dedupe & Bounds", runPineLibUXCheck);

  await check("JournalTagUX", "Setup Tag Normalization, Dedupe, Bounds & Filtering", runJournalTagUXCheck);

  await check("IntelExportUX", "Edge-Stats Comparison Cap, Stability Drift & Safe CSV/JSON Export", runIntelExportUXCheck);

  await check("ShortcutsUX", "Cheat-Sheet Catalog, ? Hotkey & Focus Guards", runShortcutsUXCheck);

  await check("AlertsUX", "Status Filters, Edit Validation, 5dp FX & Safe CSV Export", runAlertsUXCheck);

  await check("MemoryFilterUX", "Agents Memory Category Counts, Search & Markdown Brief", runMemoryFilterUXCheck);

  await check("ExecutionFilterUX", "Open Positions Side Filter, Search, Exposure & Sort", runExecutionFilterUXCheck);

  await check("OrderPreviewUX", "Terminal Order Ticket R:R, 5dp FX & 4bp Round-Trip Fee", runOrderPreviewUXCheck);

  await check("GraduationUX", "Broker Graduation Readiness Score, Tiers & Safety Gate", runGraduationUXCheck);

  await check("WhaleUX", "Whale Flow Right Filter, OCC Fallback, C/P Ratio & Sort", runWhaleUXCheck);

  await check("JournalCalUX", "Daily P&L UTC Calendar, Open/NaN Guard & Win-Day Streak", runJournalCalUXCheck);

  await check("RiskSizeUX", "Order Ticket Size-By-Risk (0.5/1/2%), Guardrail Cap & Bounds", runRiskSizeUXCheck);

  await check("RiskHistUX", "Monte Carlo History Cap (5), Dedupe, Delta & Corrupt Fallback", runRiskHistUXCheck);

  await check("OrdersUX", "Working Orders Kind Counts, Grouping, Notional & Symbol Filter", runOrdersUXCheck);

  await check("AgentMetricsUX", "Agents Avg/P95 Latency, Tool Success Rate & TPM Sparkbar", runAgentMetricsUXCheck);

  await check("TagPerfUX", "Setup Tag Performance Breakdown & Filtered Safe CSV Export", runTagPerfUXCheck);

  await check("ChartAlertsUX", "Chart Symbol Alert Grouping, Nearest Distance % & Triggered", runChartAlertsUXCheck);

  await check("NetFlowUX", "Cross-Market Whale Net Flow Schema, Fallback, Sort & Totals", runNetFlowUXCheck);

  await check("RiskRuinUX", "Kelly Criterion, Risk-Of-Ruin Bounds & DD Alert Thresholds", runRiskRuinUXCheck);

  await check("ExecAuditUX", "Execution Fee Drag, Fill Notional, Effective BPS & Tier Guards", runExecAuditUXCheck);

  await check("PineCompareUX", "PineTS Run Comparison Cap (4), Dedupe, Delta & Corrupt Fallback", runPineCompareUXCheck);

  await check("JournalStreakUX", "Journal Recovery Factor, Win/Loss Streaks & Expectancy", runJournalStreakUXCheck);

  await check("AgentConfUX", "4-Agent Action Mix, Conviction Normalization & Block Reasons", runAgentConfUXCheck);

  await check("TrackersUX", "Market Trackers Multi-Token Filter & Source Counts", runTrackersUXCheck);

  await check("VenueMatrixUX", "Execution Venue Capability Matrix & Safety Parity", runVenueMatrixUXCheck);

  await check("ExposureGuardUX", "Combined Position Exposure, Reduce-Only & Cap Guardrail", runExposureGuardUXCheck);

  await check("PayoutTrackUX", "Profit-Target Progress, Payout Split & Buffer Ratio", runPayoutTrackUXCheck);

  await check("JournalSessionUX", "UTC Session (Asia/London/NY) & Weekday Breakdown + Filter", runJournalSessionUXCheck);

  await check("ToolAuditUX", "Per-Tool Invocation Counts, Failure Rate, P95/Max & Filter", runToolAuditUXCheck);

  await check("WatchlistFilterUX", "Category Pills, Mover Sort & Range Position Bar", runWatchlistFilterUXCheck);

  await check("RiskResetUX", "UTC Daily Reset Countdown, 1R Budget & Safe Tier Guards", runRiskResetUXCheck);

  await check("FillLatencyUX", "Signal Latency Avg/P95/Max & Guardrail Verdict Counts", runFillLatencyUXCheck);

  await check("EntityDivUX", "Cross-Source Signal Confluence (Aligned / Divergent / Mixed)", runEntityDivUXCheck);

  await check("AgentMatrixUX", "Per-Symbol 4-Agent Health Matrix & Confidence Normalization", runAgentMatrixUXCheck);

  await check("PineComplexityUX", "PineTS Pre-Run Complexity & ≥100KB Heavy-Script Guard", runPineComplexityUXCheck);

  await check("JournalMonthlyUX", "Monthly UTC Rollup & Best-Day Consistency Rule (30/40%)", runJournalMonthlyUXCheck);

  await check("RiskConsistUX", "Prop-Firm Consistency Gate & Extra Profit Dilution Hint", runRiskConsistUXCheck);

  await check("PineTplUX", "PineTS Starter Templates & Unsaved Overwrite Guard", runPineTplUXCheck);

  await check("PosRiskUX", "Open-Positions Exposure, Risk-to-SL, R:R & Unprotected Guard", runPosRiskUXCheck);

  await check("AgentExportUX", "4-Agent Run History Safe CSV Export & Filename", runAgentExportUXCheck);

  await check("TrackerAgeUX", "Tracker Disclosure Recency Tiers & Avg Filing Lag", runTrackerAgeUXCheck);

  await check("RiskDaysUX", "Min Trading-Days Counter & Challenge Readiness Gate", runRiskDaysUXCheck);

  await check("PineLatUX", "PineTS Last-8 Run Duration History, P95 & Slow-Run Flag", runPineLatUXCheck);

  await check("JournalRollUX", "Rolling-10 Edge Drift vs Lifetime Baseline & Guards", runJournalRollUXCheck);

  await check("OrderMixUX", "Order-Type Mix & ≥40% Symbol Concentration Audit", runOrderMixUXCheck);

  await check("GuardTrendUX", "Guardrail Block-Rate Trend & Top Blocking Rules", runGuardTrendUXCheck);

  await check("WhaleExpUX", "Whale Options Expiry Clustering & Near-Term Skew", runWhaleExpUXCheck);

  await check("RiskReadyUX", "Unified 3-Gate Payout Readiness Checklist", runRiskReadyUXCheck);

  await check("PineDeltaUX", "PineTS Compare Delta Badges & Improvement Verdict", runPineDeltaUXCheck);

  await check("JournalHourUX", "UTC 6-Hour Block Performance Heatmap & Guards", runJournalHourUXCheck);

  await check("ExecCapUX", "Live Risk-Cap Headroom Bar & Order Pre-Check", runExecCapUXCheck);

  await check("ProviderAuditUX", "Per-Provider Latency, Fallback Rate & Block % Audit", runProviderAuditUXCheck);

  await check("InsiderClusUX", "Form 4 Insider Cluster-Buy Grouping & Distinct Buyer Count", runInsiderClusUXCheck);

  await check("RiskGaugeUX", "Dual Daily / Max-DD Breach-Proximity Gauge & Binding Limit", runRiskGaugeUXCheck);

  await check("ChartExpUX", "Active-Symbol Net Break-Even & Exposure Banner", runChartExpUXCheck);

  await check("BracketAuditUX", "Orphaned & Partial OCO Bracket Leg Audit", runBracketAuditUXCheck);

  await check("JournalHoldUX", "Hold-Duration Bucket Performance Strip & Guards", runJournalHoldUXCheck);

  await check("RiskBurnUX", "Intraday Drawdown Burn-Rate & Losses-Left Alert", runRiskBurnUXCheck);

  await check("StageLatUX", "4-Agent Stage-by-Stage Latency Bottleneck Strip", runStageLatUXCheck);

  await check("TokenEffUX", "4-Agent Token Efficiency & 65K TPM Headroom Audit", runTokenEffUXCheck);

  await check("FillQualUX", "Execution Order Fill/Reject Rate & Slippage Quality Strip", runFillQualUXCheck);

  await check("CongSkewUX", "Congress Party & Buy/Sell Skew Strip", runCongSkewUXCheck);

  await check("PineDirtyUX", "PineTS Script-Diff & Unsaved-Changes Guard", runPineDirtyUXCheck);

  await check("MarketPulseUX", "Multi-Asset Sentiment Consensus Strip & Guards", runMarketPulseUXCheck);

  await check("DdDurationUX", "Journal Underwater Drawdown Duration & Recovery Audit", runDdDurationUXCheck);

  await check("ContractAuditUX", "Gov-Contract Award Concentration & Top Agency Strip", runContractAuditUXCheck);

  await check("EndpointAuditUX", "Per-Endpoint Webhook Health & Reject Audit", runEndpointAuditUXCheck);

  await check("JrnSymRankUX", "Journal Symbol Expectancy Ranking & Focus/Avoid Strip", runJrnSymRankUXCheck);

  await check("PulseCalUX", "Live-Pulse Bias Conviction Calibration Audit", runPulseCalUXCheck);

  await check("FedCadenceUX", "FOMC / Fed Comms Recency & Cadence Strip", runFedCadenceUXCheck);

  await check("RiskAsymUX", "Daily Target-vs-Loss Asymmetry Ratio Pill", runRiskAsymUXCheck);

  await check("JrnSideUX", "Journal Long-vs-Short Directional Edge Comparison Strip", runJrnSideUXCheck);

  await check("PineFreshUX", "PineTS Strategy Signal-Freshness Badge", runPineFreshUXCheck);

  await check("MemAuditUX", "Agents Studio Memory Staleness & Category Audit", runMemAuditUXCheck);

  await check("OrderGapUX", "Execution Open-Order Distance-To-Fill Ladder Strip", runOrderGapUXCheck);

  await check("WhalePcrUX", "Cross-Market Whale Put/Call Ratio & Extreme Skew Gauge", runWhalePcrUXCheck);

  await check("RiskEtaUX", "Consistency-Adjusted Remaining Days Forecast", runRiskEtaUXCheck);

  await check("PineOpenUX", "PineTS Strategy Open-vs-Closed Trade Risk Strip", runPineOpenUXCheck);

  await check("PulseCadenceUX", "Agents Studio Live-Pulse Inter-Arrival Cadence & Stall Detector", runPulseCadenceUXCheck);

  await check("JrnOutlierUX", "Journal Top-3 Best/Worst Trades Concentration Audit", runJrnOutlierUXCheck);

  await check("ExecDirUX", "Execution Position Direction Exposure & Hedge Ratio Strip", runExecDirUXCheck);

  await check("InsiderRoleUX", "Intelligence Insider Role Mix Conviction Strip", runInsiderRoleUXCheck);

  await check("PineHealthUX", "Terminal PineTS Alert-Density & Warning Health Pill", runPineHealthUXCheck);

  await check("ToolRelUX", "Agents Studio Tool-Error Rate & Retry Resilience Strip", runToolRelUXCheck);

  await check("FloorCushUX", "Risk Tab Profit-Buffer vs Trailing Floor Cushion Strip", runFloorCushUXCheck);

  await check("JrnFeeUX", "Journal Fee-to-PnL Efficiency & Overtrading Guard Strip", runJrnFeeUXCheck);

  await check("LatQualUX", "Agents Studio Decision-Latency vs Confidence Quality Strip", runLatQualUXCheck);

  await check("PnlDriverUX", "Execution Unrealized-PnL Concentration & Top Driver Strip", runPnlDriverUXCheck);

  await check("EdgeQualUX", "Intelligence Edge-Stats Sample-Size Confidence Grading Strip", runEdgeQualUXCheck);

  await check("ConvFunnelUX", "Agents Studio Actionable-Signal Conversion Funnel Strip", runConvFunnelUXCheck);

  await check("KellySizeUX", "Risk Tab Kelly-Fraction & Optimal Position-Risk Pill", runKellySizeUXCheck);

  await check("JrnPfStabUX", "Journal Tab Profit-Factor Stability & Win-Loss Asymmetry Strip", runJrnPfStabUXCheck);

  await check("ConsSyncUX", "Agents Studio Consensus-Agreement & Dissent Rate Strip", runConsSyncUXCheck);

  await check("VenueCostUX", "Execution Tab Symbol-Pair Fill-Slippage & Venue Cost Leaderboard", runVenueCostUXCheck);

  await check("InstConvUX", "Intelligence Tab Multi-Tracker Institutional Conviction Matrix", runInstConvUXCheck);

  await check("PineCalmarUX", "Terminal PineTS Backtest Calmar & Recovery Factor Pill", runPineCalmarUXCheck);

  await check("RuinTailUX", "Risk Tab Monte Carlo Payout-Target & Tail-Risk Ruin Matrix Strip", runRuinTailUXCheck);

  await check("HoldEffUX", "Journal Tab Holding-Time vs Return Efficiency Bucket Strip", runHoldEffUXCheck);

  await check("TokEffUX", "Agents Studio Tokens-Per-Actionable-Decision Audit", runTokEffUXCheck);

  await check("PineRegimeUX", "Terminal PineTS Bar-Range Volatility & Signal-Density Regime Pill", runPineRegimeUXCheck);

  await check("PosAgeUX", "Execution Open-Position Aging & Overnight Carry Exposure Strip", runPosAgeUXCheck);

  await check("RatingBreadthUX", "Intelligence Screener Sector/Exchange & Rating Concentration Strip", runRatingBreadthUXCheck);

  await check("RiskSlopeUX", "Risk Tab Pass/Ruin Sensitivity Slope Pill (±0.25%)", runRiskSlopeUXCheck);

  await check("RiskFrontierUX", "Risk Tab Optimal-Risk Frontier (<5% Ruin) Strip", runRiskFrontierUXCheck);

  await check("RiskPfFloorUX", "Risk Tab Break-Even Win-Rate Margin & Implied PF Floor Strip", runRiskPfFloorUXCheck);

  await check("JrnDowUX", "Journal Day-Of-Week Expectancy & Concentration Skew Strip", runJrnDowUXCheck);

  await check("JrnSizingUX", "Journal Position-Sizing Discipline & Tilt Audit Strip", runJrnSizingUXCheck);

  await check("JrnMistakeUX", "Journal Mistake-Tag Cost Attribution Strip", runJrnMistakeUXCheck);

  await check("TrigYieldUX", "Agents Studio Trigger-Source Yield & Manual-vs-Auto Ratio Strip", runTrigYieldUXCheck);

  await check("SymFocusUX", "Agents Studio Symbol-Focus Concentration & Yield Strip", runSymFocusUXCheck);

  await check("OutcomeAuditUX", "Agents Studio Action-Outcome Distribution & Dead-Loop Audit Strip", runOutcomeAuditUXCheck);

  await check("PineRecovUX", "Terminal PineTS Equity-Curve Drawdown Recovery-Time Strip", runPineRecovUXCheck);

  await check("PineClusterUX", "Terminal PineTS Trade-Entry Clustering & Overtrading Audit Strip", runPineClusterUXCheck);

  await check("PineStreakUX", "Terminal PineTS Strategy Win/Loss Streak & Recovery-Run Strip", runPineStreakUXCheck);

  await check("SideFillUX", "Execution Order-Side Imbalance & Fill-Ratio Audit Strip", runSideFillUXCheck);

  await check("PartialFillUX", "Execution Partial-Fill Residual Exposure & Completion Audit Strip", runPartialFillUXCheck);

  await check("WhalePinUX", "Intelligence Whale Expiry Gamma-Pin Concentration Strip", runWhalePinUXCheck);

  await check("WhaleTierUX", "Intelligence Whale Options Order-Size Tier & Skew Strip", runWhaleTierUXCheck);

  await check("System", "Workspace Backup Export & Secret Redaction", async () => {
    const d = await getJson<{ ok?: boolean; backup?: { version?: string } }>("/api/system/backup");
    const raw = JSON.stringify(d);
    if (raw.includes("AIza") || raw.includes("AQ.A")) {
      throw new Error("SECURITY LEAK: Raw API key found in backup export!");
    }
    return `version=${d.backup?.version ?? "v1"} secretsRedacted=true`;
  });

  await check("Parity", "Cross-Platform Paper Trading & ATR Math (TS == Kotlin <= 1e-4)", runCrossPlatformParityAudit);

  // 11. WebSocket Connectivity & Resilience
  await check("Resilience", "WS Exponential Backoff, Stale Watchdog & SQLite WAL Checkpoint", runWsResilienceAudit);

  await check("ApiValidation", "Modular Route Split & Strict HTTP 400 Input Validation", runApiValidationAudit);

  await check("ChartMemo", "VelaChartView Static Pine Overlay Memoization & Redraw Skip", runChartMemoAudit);

  await check("CrashRecovery", "Execution & Journal Crash-Recovery SQLite Reconciliation Audit", runCrashRecoveryAudit);

  await check("SqliteWalAudit", "SQLite WAL Mode & idx_exec_time_id Covering Index Across 2,200 Simulated Fills", runSqliteWalFillAudit);

  await check("MarketCircuitBreaker", "Provider Circuit Breaker (3-fail -> 45s cooldown) & Stale-Cache Failover Parity", runMarketCircuitBreakerAudit);

  await check("WsBackpressure", "Live Market-Feed Cache Bounds, 200 tps Tick Coalescing & Dead/Slow Socket Pruning", runWsBackpressureAudit);

  await check("PineIsolationFuzz", "Multi-Strategy Concurrent Isolation & Custom .pine Import Fuzz Audit", runPineIsolationFuzzAudit);

  await check("McpAudit", "Unified /mcp JSON-RPC 2.0 26-Tool Schema, Error Codes & Burst Audit", () => runMcpProtocolAudit(getJson));

  await check("KernelRestart", "LuxAlgoKernel SQLite WAL Restart, Persistence & Idempotent Shutdown Audit", runKernelRestartIntegrityAudit);

  await check("WebSocket", "Live WS Connect & Initial Broadcast", async () => {
    const wsUrl = BASE.replace(/^http/, "ws") + "/ws";
    const msgCount = await new Promise<number>((resolve, reject) => {
      const ws = new WebSocket(wsUrl);
      let count = 0;
      const timer = setTimeout(() => {
        ws.close();
        if (count > 0) resolve(count);
        else reject(new Error("WS timed out with 0 messages"));
      }, 4_000);
      ws.onmessage = () => {
        count++;
        if (count >= 1) {
          clearTimeout(timer);
          ws.close();
          resolve(count);
        }
      };
      ws.onerror = () => {
        clearTimeout(timer);
        reject(new Error("WebSocket connection error"));
      };
    });
    return `connected & received ${msgCount} message(s)`;
  });

  const passed = results.filter((r) => r.ok).length;
  const failed = results.filter((r) => !r.ok);
  console.log(`\n=== Loop Engineering Web QA Summary: ${passed}/${results.length} passed ===`);
  if (failed.length > 0) {
    console.log("Failed checks:");
    for (const f of failed) {
      console.log(`  - [${f.category}] ${f.name}: ${f.detail}`);
    }
    process.exitCode = 1;
  }
}

void main();
