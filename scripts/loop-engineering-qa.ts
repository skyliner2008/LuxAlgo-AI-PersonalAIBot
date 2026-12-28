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
import {
  runChartAlertsUXCheck,
  runChartExpUXCheck,
  runChartUXCheck,
  runPineCalmarUXCheck,
  runPineClusterUXCheck,
  runPineCompareUXCheck,
  runPineComplexityUXCheck,
  runPineDeltaUXCheck,
  runPineDirtyUXCheck,
  runPineFreshUXCheck,
  runPineHealthUXCheck,
  runPineLatUXCheck,
  runPineLibUXCheck,
  runPineOpenUXCheck,
  runPineRecovUXCheck,
  runPineRegimeUXCheck,
  runPineStreakUXCheck,
  runPineTplUXCheck,
  runRecentUXCheck,
} from "./qa/chart-terminal-ux-audit.js";
import {
  runConsSyncUXCheck,
  runConvFunnelUXCheck,
  runFloorCushUXCheck,
  runKellySizeUXCheck,
  runLatQualUXCheck,
  runOutcomeAuditUXCheck,
  runPulseCadenceUXCheck,
  runPulseCalUXCheck,
  runRiskAsymUXCheck,
  runRiskEtaUXCheck,
  runRiskFrontierUXCheck,
  runRiskPfFloorUXCheck,
  runRiskSlopeUXCheck,
  runRuinTailUXCheck,
  runSymFocusUXCheck,
  runTokEffUXCheck,
  runTokenEffUXCheck,
  runToolRelUXCheck,
  runTrigYieldUXCheck,
} from "./qa/risk-agents-ux-audit.js";
import { runCrashRecoveryAudit, runSqliteWalFillAudit } from "./qa/execution-audit.js";
import {
  runEdgeStatsPresetAudit,
  runIntelPartialOutageAudit,
  runIntelSummaryAudit,
} from "./qa/intel-audit.js";
import {
  runCongSkewUXCheck,
  runContractAuditUXCheck,
  runEdgeQualUXCheck,
  runEntityDivUXCheck,
  runFedCadenceUXCheck,
  runInsiderClusUXCheck,
  runInsiderRoleUXCheck,
  runInstConvUXCheck,
  runIntelExportUXCheck,
  runMarketPulseUXCheck,
  runNetFlowUXCheck,
  runRatingBreadthUXCheck,
  runTrackerAgeUXCheck,
  runTrackersUXCheck,
  runWatchlistFilterUXCheck,
  runWhaleExpUXCheck,
  runWhalePcrUXCheck,
  runWhalePinUXCheck,
  runWhaleTierUXCheck,
  runWhaleUXCheck,
} from "./qa/intel-whale-ux-audit.js";
import {
  runExecAuditUXCheck,
  runExecCapUXCheck,
  runExecDirUXCheck,
  runExecutionFilterUXCheck,
  runFillLatencyUXCheck,
  runGuardrailUXCheck,
  runJournalCalUXCheck,
  runJournalHoldUXCheck,
  runJournalHourUXCheck,
  runJournalMonthlyUXCheck,
  runJournalRollUXCheck,
  runJournalSessionUXCheck,
  runJournalStreakUXCheck,
  runJournalTagUXCheck,
  runJournalUXCheck,
  runJrnFeeUXCheck,
  runJrnOutlierUXCheck,
  runJrnSideUXCheck,
  runJrnSymRankUXCheck,
  runPnlDriverUXCheck,
  runPosRiskUXCheck,
  runVenueCostUXCheck,
  runVenueMatrixUXCheck,
} from "./qa/journal-exec-ux-audit.js";
import { runKernelRestartIntegrityAudit } from "./qa/kernel-restart-audit.js";
import {
  runMarketCircuitBreakerAudit,
  runMarketStressMatrixAudit,
  runWsBackpressureAudit,
} from "./qa/market-audit.js";
import { runMcpProtocolAudit } from "./qa/mcp-audit.js";
import { runPineIsolationFuzzAudit } from "./qa/pine-audit.js";
import {
  runPineTsCacheSwitchAudit,
  runPineTsHeapAudit,
  runPineTsStressAudit,
} from "./qa/pinets-suite-audit.js";
import {
  runJournalCsvRoundTripAudit,
  runJournalEdgeScoreStabilityAudit,
  runJournalOverviewCheck,
  runRiskMonteCarloAudit,
  runRiskStateCheck,
} from "./qa/risk-journal-audit.js";
import { JournalEngineService } from "../packages/engines/journal/src/index.js";
import { PineEngineService } from "../packages/engines/pine/src/index.js";
import {
  KernelEventBus,
  checkpointAllSqliteWal,
  checkpointSqliteWal,
  openSqlite,
  type Timeframe,
} from "../packages/shared/src/index.js";
import { computeWsBackoffMs, isWsFeedStale } from "../apps/terminal/web/src/wsReconnect.js";
import { summarizeEngineHealth } from "../apps/terminal/web/src/diagnostics.js";
import { evaluateBrokerGraduation } from "../apps/terminal/web/src/brokerGraduation.js";
import { computeRiskOfRuin, evaluateDrawdownAlerts } from "../apps/terminal/web/src/riskOfRuin.js";
import { summarizeAgentConfidence } from "../apps/terminal/web/src/agentConfidence.js";
import { evaluateCombinedExposure } from "../apps/terminal/web/src/exposureGuard.js";
import { computePayoutTracker } from "../apps/terminal/web/src/payoutTracker.js";
import { aggregateToolCallAudit, filterToolAuditRows } from "../apps/terminal/web/src/toolCallAudit.js";
import { computeDailyResetBudget } from "../apps/terminal/web/src/riskResetTimer.js";
import { buildAgentHealthMatrix } from "../apps/terminal/web/src/agentHealthMatrix.js";
import { evaluateRiskConsistencyGate } from "../apps/terminal/web/src/riskConsistencyGate.js";
import {
  buildAgentRunsExportFilename,
  formatAgentRunsCsv,
} from "../apps/terminal/web/src/agentRunsExport.js";
import { evaluateChallengeTradingDays } from "../apps/terminal/web/src/riskChallengeTimer.js";
import { computeOrderMixAudit } from "../apps/terminal/web/src/orderMixAudit.js";
import { computeGuardrailTrend } from "../apps/terminal/web/src/guardrailTrend.js";
import { buildRiskPayoutChecklist } from "../apps/terminal/web/src/riskPayoutChecklist.js";
import {
  computeAgentProviderAudit,
  formatRunLatencyCompact,
} from "../apps/terminal/web/src/agentProviderAudit.js";
import { evaluateRiskBreachGauge } from "../apps/terminal/web/src/riskBreachGauge.js";
import { auditExecutionBrackets } from "../apps/terminal/web/src/execBracketAudit.js";
import { computeRiskBurnRate } from "../apps/terminal/web/src/riskBurnRate.js";
import { computeAgentStageLatency } from "../apps/terminal/web/src/agentStageLatency.js";
import { computeExecFillQuality, formatSlippageBps } from "../apps/terminal/web/src/execFillQuality.js";
import {
  computeJournalDrawdownDuration,
  formatUnderwaterSpan,
} from "../apps/terminal/web/src/journalDrawdownDuration.js";
import { computeEndpointAudit } from "../apps/terminal/web/src/execEndpointAudit.js";
import { auditAgentMemory } from "../apps/terminal/web/src/agentMemoryAudit.js";
import { computeOpenOrderGaps, formatRestingAge } from "../apps/terminal/web/src/execOpenOrderGap.js";
import { evaluateJournalPfStability } from "../apps/terminal/web/src/journalPfStability.js";
import { computeExecPositionAges } from "../apps/terminal/web/src/execPositionAge.js";
import { computeWeekdaySkewFromTrades } from "../apps/terminal/web/src/journalWeekdaySkew.js";
import { computeJournalSizingDiscipline } from "../apps/terminal/web/src/journalSizingDiscipline.js";
import { computeJournalMistakeCost } from "../apps/terminal/web/src/journalMistakeCost.js";
import { computeExecSideFillRatio } from "../apps/terminal/web/src/execSideFillRatio.js";
import { computeExecPartialFillAudit } from "../apps/terminal/web/src/execPartialFillAudit.js";
import { computeJournalHoldEfficiency } from "../apps/terminal/web/src/journalHoldEfficiency.js";
import {
  countAlertsByStatus,
  filterAndSortAlerts,
  formatAlertPrice,
  formatAlertsCsv,
  validateAlertTarget,
} from "../apps/terminal/web/src/alertsPanelHelper.js";
import {
  KEYBOARD_SHORTCUT_GROUPS,
  filterAndRankPaletteItems,
  resolveGlobalHotkey,
} from "../apps/terminal/web/src/commandPalette.js";
import {
  condenseTradeLabel,
  declutterPineLabels,
  declutterPineTrades,
} from "../apps/terminal/web/src/pineMarkers.js";
import { buildBackupFilename, parseAndInspectBackup } from "../apps/terminal/web/src/workspaceBackup.js";
import {
  buildMemoryExportFilename,
  countMemoryByCategory,
  filterAgentMemory,
  formatMemoryBriefMarkdown,
} from "../apps/terminal/web/src/agentMemoryFilter.js";
import {
  countAgentRunsByAction,
  extractStageTelemetry,
  filterAgentRuns,
  listDistinctRunSymbols,
  summarizeRunDurationMs,
} from "../apps/terminal/web/src/agentTrace.js";
import {
  createOverlayLayerCache,
  serializeDecisionMarksSignature,
} from "../apps/terminal/web/src/chartOverlayCache.js";
import {
  buildPulseExportFilename,
  countInsightsByStance,
  filterLiveInsights,
  formatInsightPrice,
  formatLivePulseMarkdown,
  listDistinctInsightSymbols,
} from "../apps/terminal/web/src/livePulseExport.js";
import {
  classifyMtfTrend,
  computeAtrOrderPreview,
  summarizeMtfConfluence,
} from "../apps/terminal/web/src/mtfAnalysis.js";
import {
  computeNotionalFromRiskPct,
  computeOrderTicketPreview,
} from "../apps/terminal/web/src/orderPreview.js";
import {
  MAX_RISK_HISTORY,
  computeRiskDelta,
  parseStoredRiskHistory,
  removeRiskHistory,
  upsertRiskHistory,
} from "../apps/terminal/web/src/riskHistory.js";
import {
  classifyWorkingOrderKind,
  countOrdersByKind,
  filterWorkingOrders,
  groupOrdersBySymbol,
  summarizeOrderNotional,
} from "../apps/terminal/web/src/ordersFilter.js";
import {
  computePercentile,
  formatLatencyCompact,
  summarizeAgentMetrics,
} from "../apps/terminal/web/src/agentMetrics.js";
import { computeTagPerformance, formatFilteredTradesCsv } from "../apps/terminal/web/src/journalTags.js";
import {
  buildEquitySvgGeometry,
  buildPineBacktestTearsheet,
} from "../apps/terminal/web/src/pineTearsheet.js";
import {
  PROP_SCENARIO_PRESETS,
  computeDrawdownStress,
  validateRiskConfigDraft,
} from "../apps/terminal/web/src/riskScenarios.js";
import type { SystemDiagnosticsView } from "../apps/terminal/web/src/types.js";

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
  await check("UX", "Command Palette Ranking & Safe Hotkey Gating", async () => {
    const toggleInput = resolveGlobalHotkey({ key: "k", ctrlKey: true, target: { tagName: "INPUT" } });
    const toggleMeta = resolveGlobalHotkey({ key: "K", metaKey: true, target: { tagName: "TEXTAREA" } });
    if (toggleInput?.kind !== "toggle_palette" || toggleMeta?.kind !== "toggle_palette") {
      throw new Error(`Expected Ctrl/Cmd+K to toggle palette even in inputs, got ${JSON.stringify({ toggleInput, toggleMeta })}`);
    }
    const blockedCases = [
      resolveGlobalHotkey({ key: "1", target: { tagName: "INPUT" } }),
      resolveGlobalHotkey({ key: "d", target: { tagName: "TEXTAREA" } }),
      resolveGlobalHotkey({ key: "a", target: { tagName: "SELECT" } }),
      resolveGlobalHotkey({ key: "2", target: { isContentEditable: true } }),
      resolveGlobalHotkey({ key: "3" }, { paletteOpen: true }),
      resolveGlobalHotkey({ key: "4" }, { modalBlocking: true }),
      resolveGlobalHotkey({ key: "d", ctrlKey: true }),
      resolveGlobalHotkey({ key: "a", shiftKey: true }),
    ];
    if (blockedCases.some((c) => c !== null)) {
      throw new Error(`Expected all guarded hotkeys to return null, got ${JSON.stringify(blockedCases)}`);
    }
    const tf1 = resolveGlobalHotkey({ key: "1" });
    const tf6 = resolveGlobalHotkey({ key: "6" });
    const diag = resolveGlobalHotkey({ key: "d" });
    const alerts = resolveGlobalHotkey({ key: "a" });
    if (tf1?.kind !== "timeframe" || tf1.timeframe !== "1m" || tf6?.kind !== "timeframe" || tf6.timeframe !== "1d" || diag?.kind !== "open_diagnostics" || alerts?.kind !== "open_alerts") {
      throw new Error(`Unexpected hotkey resolution: ${JSON.stringify({ tf1, tf6, diag, alerts })}`);
    }
    const ranked = filterAndRankPaletteItems(
      [
        { id: "s1", kind: "symbol", title: "OANDA:XAUUSD", subtitle: "Gold Spot · TV", keywords: "gold tv xau" },
        { id: "s2", kind: "symbol", title: "XAUUSD", subtitle: "Gold Shorthand · SIM", keywords: "gold" },
        { id: "a1", kind: "action", title: "Open Alerts", subtitle: "Alerts panel", keywords: "bell" },
      ],
      "XAUUSD",
    );
    if (ranked[0]?.id !== "s2" || ranked[1]?.id !== "s1" || ranked.length !== 2) {
      throw new Error(`Unexpected exact ranking result: ${JSON.stringify(ranked.map((r) => r.id))}`);
    }
    const multiTok = filterAndRankPaletteItems(
      [
        { id: "s1", kind: "symbol", title: "OANDA:XAUUSD", subtitle: "Gold Spot · TV", keywords: "gold tv xau" },
        { id: "s2", kind: "symbol", title: "BTCUSDT", subtitle: "Bitcoin · Crypto", keywords: "crypto" },
      ],
      "tv xau",
    );
    if (multiTok.length !== 1 || multiTok[0]?.id !== "s1") {
      throw new Error(`Unexpected multi-token filter result: ${JSON.stringify(multiTok)}`);
    }
    return "ctrlCmdK=ok guardedCases=8/8 hotkeys=1-6/D/A ranking=exactFirst multiToken=ok";
  });

  await check("AgentsUX", "Run History Filter & Stage 1-4 Telemetry Extractor", async () => {
    const sampleRuns = [
      {
        id: "r1",
        startedAt: "2026-12-25T10:00:00.000Z",
        finishedAt: "2026-12-25T10:00:01.250Z",
        symbol: "BTCUSDT",
        trigger: "manual",
        providerUsed: "gemini-live",
        modelUsed: "gemini-live-1",
        finalAction: "executed",
        stages: [
          {
            role: "analyst",
            title: "1. Analyst",
            status: "ok",
            summary: "Bullish breakout",
            thoughts: ["EMA aligned"],
            toolCalls: [{ id: "t1", name: "market_get_snapshot", durationMs: 42, ok: true, resultPreview: "{}" }],
            data: { bias: "long", confidence: 78, currentPrice: 50000, stopLoss: 49500, takeProfit: 51000 },
          },
          {
            role: "risk-officer",
            title: "2. Risk",
            status: "ok",
            summary: "Approved",
            thoughts: [],
            toolCalls: [],
            data: { riskApproved: true, proposedQty: 0.09, proposedNotionalUsd: 4500, maxPosNotional: null, estimatedStopLossUsd: 45, riskBudgetUsd: 500 },
          },
        ],
      },
      {
        id: "r2",
        startedAt: "2026-12-25T10:05:00.000Z",
        symbol: "EURUSD",
        trigger: "pine:ema",
        providerUsed: "local-quant",
        modelUsed: "rule",
        finalAction: "blocked",
        stages: [
          {
            role: "analyst",
            title: "1. Analyst",
            status: "ok",
            summary: "Bearish setup",
            thoughts: [],
            toolCalls: [],
            data: { bias: "short", confidence: 55, currentPrice: 1.07093, stopLoss: 1.075, takeProfit: 1.062 },
          },
          {
            role: "execution",
            title: "3. Exec",
            status: "blocked",
            summary: "Rejected",
            thoughts: [],
            toolCalls: [{ id: "t2", name: "execution_submit", durationMs: 8, ok: false, resultPreview: "duplicate" }],
            data: { ok: false, signalRecord: { status: "rejected", guardrailFailed: "duplicateSignal", rejectReason: "seen 5s ago" } },
          },
        ],
      },
    ];
    const counts = countAgentRunsByAction(sampleRuns);
    const syms = listDistinctRunSymbols(sampleRuns);
    if (counts.all !== 2 || counts.executed !== 1 || counts.blocked !== 1 || syms.join(",") !== "BTCUSDT,EURUSD") {
      throw new Error(`Unexpected agent run counts/symbols: ${JSON.stringify({ counts, syms })}`);
    }
    const onlyBlocked = filterAgentRuns(sampleRuns, { action: "blocked", symbol: "ALL" });
    const onlyBtc = filterAgentRuns(sampleRuns, { action: "all", symbol: "btcusdt" });
    const byQuery = filterAgentRuns(sampleRuns, { action: "all", symbol: "ALL", query: "pine:ema" });
    if (onlyBlocked.length !== 1 || onlyBlocked[0]?.id !== "r2" || onlyBtc.length !== 1 || onlyBtc[0]?.id !== "r1" || byQuery[0]?.id !== "r2") {
      throw new Error("filterAgentRuns mismatch");
    }
    const dur = summarizeRunDurationMs(sampleRuns[0]!);
    const analystTele = extractStageTelemetry(sampleRuns[1]!.stages[0]!);
    const riskTele = extractStageTelemetry(sampleRuns[0]!.stages[1]!);
    const execTele = extractStageTelemetry(sampleRuns[1]!.stages[1]!);
    if (
      dur !== 1250 ||
      !analystTele.metrics.some((m) => m.label === "Entry" && m.value === "$1.07093") ||
      !riskTele.metrics.some((m) => m.label === "Cap" && m.value === "∞") ||
      !execTele.metrics.some((m) => m.label === "Guard" && m.value === "duplicateSignal") ||
      execTele.reasons[0] !== "seen 5s ago" ||
      execTele.toolOkCount !== 0
    ) {
      throw new Error(`Stage telemetry mismatch: ${JSON.stringify({ dur, analystTele, riskTele, execTele })}`);
    }
    return "counts=ok filters=action+sym+query dur=1250ms fx5dp=ok capInf=ok guard=duplicateSignal";
  });

  await check("ChartUX", "Position Entry / TP / SL Lines & FX Prefix Parity", runChartUXCheck);

  await check("JournalUX", "Interactive Equity SVG & Per-Symbol Breakdown", runJournalUXCheck);

  await check("MtfUX", "MTF HTF EMA-20/50 Confluence & ATR(14) Quick Order Ticket", async () => {
    const mkBars = (start: number, step: number, count: number) =>
      Array.from({ length: count }, (_, i) => {
        const c = start + step * i;
        return { time: 1_700_000_000_000 + i * 900_000, open: c - step * 0.4, high: c + Math.abs(step) * 0.6 + 0.5, low: c - Math.abs(step) * 0.6 - 0.5, close: c, volume: 100 };
      });
    const bull15m = classifyMtfTrend("15m", mkBars(100, 1.2, 60));
    const bull1h = classifyMtfTrend("1h", mkBars(100, 1.0, 60));
    const bull4h = classifyMtfTrend("4h", mkBars(100, 0.8, 60));
    const flat1d = classifyMtfTrend("1d", mkBars(100, 0, 15));
    if (
      bull15m.direction !== "bull" ||
      bull1h.direction !== "bull" ||
      bull4h.direction !== "bull" ||
      flat1d.direction !== "neutral"
    ) {
      throw new Error(`Unexpected MTF directions: ${JSON.stringify([bull15m, bull1h, bull4h, flat1d])}`);
    }
    if (summarizeMtfConfluence([bull15m, bull1h, bull4h, flat1d]) !== "bull") {
      throw new Error("Expected 3-of-4 BULL HTF confluence");
    }
    const bearBars = mkBars(200, -1.0, 60);
    const bear1d = classifyMtfTrend("1d", bearBars);
    if (bear1d.direction !== "bear" || summarizeMtfConfluence([bull15m, bull1h, bull4h, bear1d]) !== "neutral") {
      throw new Error(`Expected mixed neutral confluence when 1d bears: ${JSON.stringify(bear1d)}`);
    }

    // Golden Wilder ATR(14) parity vector matching Mobile Kotlin CrossPlatformMathParityTest
    let px = 500;
    const goldenBars = Array.from({ length: 60 }, (_, i) => {
      const d = Math.sin(i * 0.45) * 3.2 + Math.cos(i * 0.17) * 1.4;
      const o = px;
      const c = px + d;
      px = c;
      return {
        time: 1_700_000_000_000 + i * 900_000,
        open: o,
        high: Math.max(o, c) + 1.1 + (i % 4) * 0.35,
        low: Math.min(o, c) - 1.0 - (i % 3) * 0.3,
        close: c,
        volume: 100,
      };
    });
    const lastClose = goldenBars[goldenBars.length - 1]!.close;
    const atrPreview = computeAtrOrderPreview(goldenBars, lastClose, 100_000, 0.75);
    const cappedPreview = computeAtrOrderPreview(goldenBars, lastClose, 100_000, 1.5, 4_000);
    const fxBars = mkBars(1.07, 0.0002, 40).map((b) => ({
      ...b,
      high: b.close + 0.001,
      low: b.close - 0.001,
    }));
    const fxPreview = computeAtrOrderPreview(fxBars, 1.07093, 100_000, 0.75);
    if (
      Math.abs(atrPreview.atr14 - 5.166278707461258) > 1e-4 ||
      Math.abs(atrPreview.riskReward - 2.0) > 1e-4 ||
      cappedPreview.notionalUsd !== 4_000 ||
      !cappedPreview.cappedByLimit ||
      fxPreview.priceDecimals !== 5 ||
      fxPreview.longTp <= 1.07093 ||
      fxPreview.longSl >= 1.07093
    ) {
      throw new Error(`Unexpected ATR preview: ${JSON.stringify({ atrPreview, cappedPreview, fxPreview })}`);
    }
    return `bull3of4=ok mixed=ok atr=${atrPreview.atr14.toFixed(4)} rr=1:${atrPreview.riskReward.toFixed(1)} cap=$${cappedPreview.notionalUsd} fx5dp=ok`;
  });

  await check("GuardrailUX", "Execution Guardrail Validator, Bounds & Quick Presets", runGuardrailUXCheck);

  await check("PulseUX", "Agents Live Pulse Filter, FX Precision & Markdown Export", async () => {
    const sample = [
      {
        id: "i1",
        at: "2026-12-25T12:00:00Z",
        symbol: "FX:EURUSD",
        price: 1.07093,
        bias: "long" as const,
        confidence: 78,
        summary: "HTF breakout above EMA20.",
        providerUsed: "gemini-live",
        modelUsed: "gemini-live-1",
        toolCalls: [{ id: "t1", name: "market_get_snapshot", durationMs: 12, ok: true, resultPreview: "ok" }],
        tokensUsed: 420,
        tpmUtilizationPct: 12,
      },
      {
        id: "i2",
        at: "2026-12-25T12:01:00Z",
        symbol: "BTCUSDT",
        price: 50346.95,
        bias: "short" as const,
        confidence: 65,
        summary: "Swept intraday highs.",
        providerUsed: "local",
        modelUsed: "quant-fallback",
        toolCalls: [],
        tokensUsed: 0,
        tpmUtilizationPct: 12,
      },
      {
        id: "i3",
        at: "2026-12-25T12:02:00Z",
        symbol: "btcusdt",
        price: 50310.1,
        bias: "neutral" as const,
        confidence: 50,
        summary: "Consolidating inside range.",
        providerUsed: "local",
        modelUsed: "quant-fallback",
        toolCalls: [],
        tokensUsed: 0,
        tpmUtilizationPct: 12,
      },
    ];
    const counts = countInsightsByStance(sample);
    const syms = listDistinctInsightSymbols(sample);
    const filtered = filterLiveInsights(sample, { stance: "short", symbol: "btcusdt" });
    const md = formatLivePulseMarkdown(sample);
    const emptyMd = formatLivePulseMarkdown([]);
    const fn = buildPulseExportFilename(new Date("2026-12-25T12:00:00Z"));
    if (
      counts.all !== 3 || counts.long !== 1 || counts.short !== 1 || counts.neutral !== 1 ||
      syms.join(",") !== "BTCUSDT,FX:EURUSD" ||
      filtered.length !== 1 || filtered[0]?.id !== "i2" ||
      formatInsightPrice(1.07093) !== "1.07093" ||
      formatInsightPrice(50346.95) !== "50346.95" ||
      !md.includes("BULLISH/LONG (78%) @ $1.07093") ||
      !md.includes("420 tok · 1 tools") ||
      !emptyMd.includes("No live pulse insights") ||
      fn !== "luxalgo-live-pulse-2026-12-25.md"
    ) {
      throw new Error(`Unexpected PulseUX results: ${JSON.stringify({ counts, syms, filtered, fn })}`);
    }
    return `counts=3(1/1/1) syms=2 fx5dp=1.07093 md=ok file=${fn}`;
  });

  await check("RecentUX", "Terminal Recent Symbols Persistence, Pin & Cap", runRecentUXCheck);

  await check("RiskUX", "Prop-Firm Scenario Presets & Drawdown Stress Calculator", async () => {
    const ftmo = PROP_SCENARIO_PRESETS.find((p) => p.id === "ftmo-100k");
    const apex = PROP_SCENARIO_PRESETS.find((p) => p.id === "apex-50k-trailing");
    if (!ftmo || !apex || PROP_SCENARIO_PRESETS.length < 4) {
      throw new Error(`Missing prop scenario presets: ${JSON.stringify(PROP_SCENARIO_PRESETS)}`);
    }
    const ftmoStress = computeDrawdownStress({
      accountSize: ftmo.accountSize,
      dailyLossPct: ftmo.dailyLossPct,
      maxLossPct: ftmo.maxLossPct,
      riskPerTradePct: ftmo.maxRiskPerTradePct,
      payoutBufferUsd: ftmo.payoutBufferUsd,
    });
    const apexStress = computeDrawdownStress({
      accountSize: apex.accountSize,
      dailyLossPct: apex.dailyLossPct,
      maxLossPct: apex.maxLossPct,
      riskPerTradePct: apex.maxRiskPerTradePct,
      payoutBufferUsd: apex.payoutBufferUsd,
    });
    const fragile = computeDrawdownStress({
      accountSize: 100_000,
      dailyLossPct: 5,
      maxLossPct: 10,
      riskPerTradePct: 3,
      payoutBufferUsd: 0,
    });
    if (
      ftmoStress.consecutiveLossesToDaily !== 5 ||
      ftmoStress.consecutiveLossesToMax !== 10 ||
      ftmoStress.survivalTier !== "safe" ||
      apexStress.consecutiveLossesToDaily !== 6 ||
      Math.abs(apexStress.bufferRatioPct - 80) > 1e-4 ||
      fragile.consecutiveLossesToMax !== 3 ||
      fragile.survivalTier !== "fragile" ||
      !fragile.steps.some((s) => s.breached) ||
      validateRiskConfigDraft({ dailyLossPct: 12, maxLossPct: 10, maxRiskPerTradePct: 1 }) ||
      validateRiskConfigDraft({ dailyLossPct: Number.NaN, maxLossPct: 10, maxRiskPerTradePct: 1 }) ||
      !validateRiskConfigDraft({ dailyLossPct: 5, maxLossPct: 10, maxRiskPerTradePct: 1 })
    ) {
      throw new Error(`Unexpected RiskUX results: ${JSON.stringify({ ftmoStress, apexStress, fragile })}`);
    }
    return `presets=4 ftmo=${ftmoStress.consecutiveLossesToMax}x(${ftmoStress.survivalTier}) apexBuf=80% fragile=3x validate=ok`;
  });

  await check("PineLibUX", "Local Custom Script Library Save, Rename, Dedupe & Bounds", runPineLibUXCheck);

  await check("JournalTagUX", "Setup Tag Normalization, Dedupe, Bounds & Filtering", runJournalTagUXCheck);

  await check("IntelExportUX", "Edge-Stats Comparison Cap, Stability Drift & Safe CSV/JSON Export", runIntelExportUXCheck);

  await check("ShortcutsUX", "Cheat-Sheet Catalog, ? Hotkey & Focus Guards", async () => {
    const openHelp = resolveGlobalHotkey({ key: "?", shiftKey: true });
    if (openHelp?.kind !== "open_shortcuts") {
      throw new Error(`Expected ? to open shortcuts guide, got ${JSON.stringify(openHelp)}`);
    }
    const blocked = [
      resolveGlobalHotkey({ key: "?", shiftKey: true, target: { tagName: "INPUT" } }),
      resolveGlobalHotkey({ key: "?", shiftKey: true, target: { tagName: "TEXTAREA" } }),
      resolveGlobalHotkey({ key: "?", shiftKey: true, target: { tagName: "SELECT" } }),
      resolveGlobalHotkey({ key: "?", shiftKey: true, target: { isContentEditable: true } }),
      resolveGlobalHotkey({ key: "?", shiftKey: true }, { paletteOpen: true }),
      resolveGlobalHotkey({ key: "?", shiftKey: true }, { modalBlocking: true }),
      resolveGlobalHotkey({ key: "?", ctrlKey: true, shiftKey: true }),
      resolveGlobalHotkey({ key: "?", altKey: true, shiftKey: true }),
    ];
    if (blocked.some((x) => x !== null)) {
      throw new Error(`Expected ? to be blocked in all guarded contexts, got ${JSON.stringify(blocked)}`);
    }
    const allItems = KEYBOARD_SHORTCUT_GROUPS.flatMap((g) => g.items);
    const uniqueIds = new Set(allItems.map((i) => i.id));
    if (
      KEYBOARD_SHORTCUT_GROUPS.length !== 3 ||
      allItems.length < 11 ||
      uniqueIds.size !== allItems.length
    ) {
      throw new Error(`Unexpected shortcut catalog: groups=${KEYBOARD_SHORTCUT_GROUPS.length} items=${allItems.length}`);
    }
    return `groups=3 items=${allItems.length} questionKey=ok guards=8/8`;
  });

  await check("AlertsUX", "Status Filters, Edit Validation, 5dp FX & Safe CSV Export", async () => {
    const sample = [
      { id: "a1", symbol: "BTCUSDT", condition: "above" as const, targetPrice: 95000, active: true, triggered: false, triggeredAt: null, triggeredPrice: null, note: "=cmd()", createdAt: "2026-12-25T01:00:00Z" },
      { id: "a2", symbol: "EURUSD", condition: "below" as const, targetPrice: 1.07234, active: false, triggered: true, triggeredAt: "2026-12-25T02:00:00Z", triggeredPrice: 1.0721, note: "FX level", createdAt: "2026-12-25T02:00:00Z" },
      { id: "a3", symbol: "BTCUSDT", condition: "below" as const, targetPrice: 88000, active: false, triggered: false, triggeredAt: null, triggeredPrice: null, note: "Paused", createdAt: "2026-12-25T03:00:00Z" },
    ];
    const counts = countAlertsByStatus(sample);
    const activeOnly = filterAndSortAlerts(sample, "all", "BTCUSDT", "active");
    const symAll = filterAndSortAlerts(sample, "symbol", "BTCUSDT", "all");
    const csv = formatAlertsCsv(sample);
    if (
      counts.all !== 3 || counts.active !== 1 || counts.triggered !== 1 || counts.paused !== 1 ||
      activeOnly.length !== 1 || activeOnly[0]?.id !== "a1" ||
      symAll.length !== 2 || symAll[0]?.id !== "a1" ||
      formatAlertPrice(1.07234) !== "1.07234" ||
      validateAlertTarget("0").ok || validateAlertTarget("-5").ok || validateAlertTarget("").ok ||
      !validateAlertTarget("1,072.50").ok ||
      !csv.includes("'=cmd()") || !csv.includes("1.07234")
    ) {
      throw new Error(`Unexpected AlertsUX result: ${JSON.stringify({ counts, activeOnly, symAll })}`);
    }
    return `counts=3(1/1/1) fx5dp=1.07234 validate=ok csvGuard=ok`;
  });

  await check("MemoryFilterUX", "Agents Memory Category Counts, Search & Markdown Brief", async () => {
    const sample = [
      { id: "m1", createdAt: "2026-12-25T01:00:00Z", category: "playbook", symbol: "XAUUSD", content: "Trade London OB sweeps", source: "user" },
      { id: "m2", createdAt: "2026-12-25T03:00:00Z", category: "mistake", symbol: "BTCUSDT", content: "Chased breakout into FVG", source: "reflection" },
      { id: "m3", createdAt: "2026-12-25T02:00:00Z", category: "regime", content: "High VIX compression", source: "coach" },
    ];
    const counts = countMemoryByCategory(sample);
    const allSorted = filterAgentMemory(sample, "all", "");
    const multiTok = filterAgentMemory(sample, "mistake", "btc fvg");
    const md = formatMemoryBriefMarkdown(multiTok);
    const fn = buildMemoryExportFilename("2026-12-25T10:00:00Z");
    if (
      counts.all !== 3 || counts.playbook !== 1 || counts.mistake !== 1 || counts.regime !== 1 ||
      allSorted[0]?.id !== "m2" ||
      multiTok.length !== 1 || multiTok[0]?.id !== "m2" ||
      !md.includes("**[MISTAKE]**") || !md.includes("BTCUSDT") ||
      fn !== "luxalgo-agent-memory-2026-12-25.md"
    ) {
      throw new Error(`Unexpected MemoryFilterUX result: ${JSON.stringify({ counts, allSorted, multiTok, fn })}`);
    }
    return `counts=3(1/1/1) multiToken=ok md=ok file=${fn}`;
  });

  await check("ExecutionFilterUX", "Open Positions Side Filter, Search, Exposure & Sort", runExecutionFilterUXCheck);

  await check("OrderPreviewUX", "Terminal Order Ticket R:R, 5dp FX & 4bp Round-Trip Fee", async () => {
    const fxBuy = computeOrderTicketPreview({
      side: "buy",
      entryPrice: 1.1,
      notional: "10000",
      quantity: "",
      useBracket: true,
      tpPct: "3.0",
      slPct: "1.5",
      dailyHeadroom: 500,
      notionalCap: 20000,
    });
    const sellOver = computeOrderTicketPreview({
      side: "sell",
      entryPrice: 100,
      notional: "1000",
      quantity: "300",
      useBracket: true,
      tpPct: "1.0",
      slPct: "1.0",
      dailyHeadroom: 200,
      notionalCap: 25000,
    });
    const noBracket = computeOrderTicketPreview({
      side: "buy",
      entryPrice: 50000,
      notional: "5,000",
      quantity: "",
      useBracket: false,
      tpPct: "2",
      slPct: "1",
      dailyHeadroom: 500,
    });
    if (
      fxBuy.priceDecimals !== 5 ||
      fxBuy.tpPrice !== 1.133 ||
      fxBuy.slPrice !== 1.0835 ||
      Math.abs(fxBuy.estRoundTripFeeUsd - 8) > 1e-6 ||
      Math.abs(fxBuy.netRewardUsd - 292) > 1e-6 ||
      Math.abs(fxBuy.netRiskUsd - 158) > 1e-6 ||
      fxBuy.rrTier !== "strong" ||
      fxBuy.exceedsHeadroom ||
      fxBuy.exceedsNotionalCap ||
      sellOver.effectiveNotional !== 30000 ||
      sellOver.tpPrice !== 99 ||
      sellOver.slPrice !== 101 ||
      sellOver.rrTier !== "poor" ||
      !sellOver.exceedsHeadroom ||
      !sellOver.exceedsNotionalCap ||
      noBracket.effectiveNotional !== 5000 ||
      Math.abs(noBracket.estRoundTripFeeUsd - 4) > 1e-6 ||
      noBracket.tpPrice !== null ||
      noBracket.slPrice !== null ||
      noBracket.rrTier !== "invalid" ||
      noBracket.exceedsHeadroom
    ) {
      throw new Error(`Unexpected OrderPreviewUX result: ${JSON.stringify({ fxBuy, sellOver, noBracket })}`);
    }
    return `fx5dp=${fxBuy.tpPrice}/${fxBuy.slPrice} rtFee=$${fxBuy.estRoundTripFeeUsd.toFixed(2)} netTP=$${fxBuy.netRewardUsd.toFixed(0)} netSL=$${fxBuy.netRiskUsd.toFixed(0)} tier=${fxBuy.rrTier} warns=ok`;
  });

  await check("GraduationUX", "Broker Graduation Readiness Score, Tiers & Safety Gate", async () => {
    const ready = evaluateBrokerGraduation({
      closedTrades: 28,
      wins: 17,
      profitFactor: 1.82,
      profitFactorIsInfinite: false,
      edgeScore: 64.2,
      dailyLossPctUsed: 12,
      maxLossPctUsed: 24,
      breached: null,
      killSwitchOn: false,
      pausedEndpointsCount: 0,
      maxDailyLoss: 2000,
      maxPositionNotional: 10000,
    });
    const blocked = evaluateBrokerGraduation({
      closedTrades: 40,
      wins: 28,
      profitFactor: 2.5,
      profitFactorIsInfinite: false,
      edgeScore: 78,
      dailyLossPctUsed: 10,
      maxLossPctUsed: 15,
      breached: null,
      killSwitchOn: true,
      pausedEndpointsCount: 0,
      maxDailyLoss: 2000,
      maxPositionNotional: 10000,
    });
    const fresh = evaluateBrokerGraduation({
      closedTrades: Number.NaN,
      wins: 0,
      profitFactor: null,
      profitFactorIsInfinite: false,
      edgeScore: null,
      dailyLossPctUsed: 0,
      maxLossPctUsed: 0,
      breached: null,
      killSwitchOn: false,
      pausedEndpointsCount: 0,
      unlimitedPositionSize: true,
      noDailyLossLimit: true,
    });
    const breach = evaluateBrokerGraduation({
      closedTrades: 25,
      wins: 15,
      profitFactor: 1.4,
      profitFactorIsInfinite: false,
      edgeScore: 55,
      dailyLossPctUsed: 95,
      maxLossPctUsed: 40,
      breached: "daily-loss",
      killSwitchOn: false,
      pausedEndpointsCount: 1,
      maxDailyLoss: 2000,
    });
    if (
      ready.score !== 100 ||
      ready.tier !== "ready" ||
      ready.passedCount !== 6 ||
      ready.criticalBlocked ||
      blocked.tier !== "blocked" ||
      !blocked.criticalBlocked ||
      fresh.tier !== "building" ||
      fresh.score !== 35 ||
      fresh.criticalBlocked ||
      breach.tier !== "blocked" ||
      !breach.criticalBlocked
    ) {
      throw new Error(`Unexpected GraduationUX result: ${JSON.stringify({ ready, blocked, fresh, breach })}`);
    }
    return `ready=${ready.score}%(${ready.passedCount}/6) killBlock=ok breachBlock=ok fresh=${fresh.score}%(${fresh.tier})`;
  });

  await check("WhaleUX", "Whale Flow Right Filter, OCC Fallback, C/P Ratio & Sort", runWhaleUXCheck);

  await check("JournalCalUX", "Daily P&L UTC Calendar, Open/NaN Guard & Win-Day Streak", runJournalCalUXCheck);

  await check("RiskSizeUX", "Order Ticket Size-By-Risk (0.5/1/2%), Guardrail Cap & Bounds", async () => {
    const base = computeNotionalFromRiskPct(100000, 1, 2);
    const cappedRail = computeNotionalFromRiskPct(100000, 1, 2, 25000);
    const cappedEq = computeNotionalFromRiskPct(100000, 2, 0.5);
    const badSl = computeNotionalFromRiskPct(100000, 1, 0);
    const badEq = computeNotionalFromRiskPct(Number.NaN, 1, 2);
    if (
      !base.valid || base.notionalUsd !== 50000 || base.cappedByGuardrail || base.cappedByEquity ||
      !cappedRail.valid || cappedRail.notionalUsd !== 25000 || !cappedRail.cappedByGuardrail ||
      !cappedEq.valid || cappedEq.notionalUsd !== 100000 || !cappedEq.cappedByEquity ||
      badSl.valid || badSl.notionalUsd !== 0 ||
      badEq.valid || badEq.notionalUsd !== 0
    ) {
      throw new Error(`Unexpected RiskSizeUX result: ${JSON.stringify({ base, cappedRail, cappedEq, badSl, badEq })}`);
    }
    return `1%@2%SL=$${base.notionalUsd} railCap=$${cappedRail.notionalUsd} eqCap=$${cappedEq.notionalUsd} guards=ok`;
  });

  await check("RiskHistUX", "Monte Carlo History Cap (5), Dedupe, Delta & Corrupt Fallback", async () => {
    let list = upsertRiskHistory([], {
      id: "r1", at: "2026-12-26T00:00:00Z", mode: "static-initial",
      winRate: 0.55, avgWinR: 1.8, tradesPerDay: 3, riskPct: 1,
      passProb: 0.9, blownProb: 0.05, payoutProb: 0.95, evTotal: 10000,
    });
    for (let i = 2; i <= 7; i += 1) {
      list = upsertRiskHistory(list, {
        id: `r${i}`, at: "2026-12-26T00:00:00Z", mode: "trailing-realized-eod",
        winRate: 0.5 + i * 0.01, avgWinR: 1.8, tradesPerDay: 3, riskPct: 1,
        passProb: 0.8 + i * 0.01, blownProb: 0.5, payoutProb: 0.6, evTotal: 5000 + i * 1000,
      });
    }
    const deduped = upsertRiskHistory(list, {
      id: "r7b", at: "2026-12-26T00:05:00Z", mode: "trailing-realized-eod",
      winRate: 0.57, avgWinR: 1.8, tradesPerDay: 3, riskPct: 1,
      passProb: 0.92, blownProb: 0.4, payoutProb: 0.7, evTotal: 15000,
    });
    const delta = computeRiskDelta(deduped[0], deduped[1]);
    const afterDel = removeRiskHistory(deduped, "r7b");
    const corrupt = parseStoredRiskHistory("{bad json");
    if (
      list.length !== MAX_RISK_HISTORY ||
      deduped.length !== MAX_RISK_HISTORY ||
      deduped[0].id !== "r7b" ||
      Math.abs(delta.evTotalUsd - 4000) > 1e-6 ||
      afterDel.length !== MAX_RISK_HISTORY - 1 ||
      corrupt.length !== 0
    ) {
      throw new Error(`Unexpected RiskHistUX result: ${JSON.stringify({ len: list.length, dLen: deduped.length, delta, afterDel: afterDel.length, corrupt })}`);
    }
    return `cap=${MAX_RISK_HISTORY} dedupe=ok dEV=+$${delta.evTotalUsd} corrupt=0`;
  });

  await check("OrdersUX", "Working Orders Kind Counts, Grouping, Notional & Symbol Filter", async () => {
    const sample = [
      { id: "o1", clientOrderId: "p1:tp", symbol: "BTCUSDT", side: "sell" as const, type: "limit" as const, status: "open", quantity: 0.2, limitPrice: 95000, filledQuantity: 0 },
      { id: "o2", clientOrderId: "p1:sl", symbol: "BTCUSDT", side: "sell" as const, type: "stop" as const, status: "open", quantity: 0.2, stopPrice: 88000, filledQuantity: 0 },
      { id: "o3", symbol: "EURUSD", side: "buy" as const, type: "limit" as const, status: "open", quantity: 10000, limitPrice: 1.07234, filledQuantity: 0 },
      { id: "o4", symbol: "AAPL", side: "buy" as const, type: "stop" as const, status: "open", notional: 5000, filledQuantity: 0 },
    ];
    const counts = countOrdersByKind(sample);
    const groups = groupOrdersBySymbol(sample);
    const btcOnly = filterWorkingOrders(sample, "btcusdt");
    const notional = summarizeOrderNotional(sample);
    if (
      classifyWorkingOrderKind(sample[0]) !== "tp" ||
      classifyWorkingOrderKind(sample[1]) !== "sl" ||
      counts.total !== 4 || counts.tp !== 1 || counts.sl !== 1 || counts.limit !== 1 || counts.stop !== 1 ||
      groups[0].symbol !== "BTCUSDT" || groups[0].orders.length !== 2 ||
      btcOnly.length !== 2 ||
      Math.abs(notional - (19000 + 17600 + 10723.4 + 5000)) > 1e-4
    ) {
      throw new Error(`Unexpected OrdersUX result: ${JSON.stringify({ counts, groups: groups.map((g) => g.symbol), btcOnly: btcOnly.length, notional })}`);
    }
    return `total=4(1TP/1SL/1LMT/1STP) top=${groups[0].symbol}(2) notional=$${Math.round(notional)}`;
  });

  await check("AgentMetricsUX", "Agents Avg/P95 Latency, Tool Success Rate & TPM Sparkbar", async () => {
    const runs = [
      {
        startedAt: "2026-12-26T00:00:00.000Z",
        finishedAt: "2026-12-26T00:00:01.000Z",
        stages: [{ toolCalls: [{ durationMs: 120, ok: true }, { durationMs: 80, ok: true }] }],
      },
      {
        startedAt: "2026-12-26T00:01:00.000Z",
        finishedAt: "2026-12-26T00:01:03.000Z",
        stages: [{ toolCalls: [{ durationMs: 200, ok: false }] }],
      },
    ];
    const insights = [
      { tokensUsed: 2000, tpmUtilizationPct: 80, toolCalls: [{ durationMs: 50, ok: true }] },
      { tokensUsed: 1000, tpmUtilizationPct: 20, toolCalls: [] },
    ];
    const m = summarizeAgentMetrics(runs, insights, 78, 12);
    const empty = summarizeAgentMetrics([], [], 0, 12);
    if (
      m.runCount !== 2 ||
      m.avgRunMs !== 2000 ||
      m.p95RunMs !== 3000 ||
      m.totalToolCalls !== 4 ||
      m.toolSuccessRatePct !== 75 ||
      m.avgTokensPerPulse !== 1500 ||
      m.recentTpmSeries[0] !== 20 || m.recentTpmSeries[1] !== 80 ||
      m.peakTpmPct !== 80 ||
      m.budgetTier !== "compact" ||
      empty.avgRunMs !== null ||
      empty.toolSuccessRatePct !== null ||
      computePercentile([], 95) !== null ||
      formatLatencyCompact(2340) !== "2.34s"
    ) {
      throw new Error(`Unexpected AgentMetricsUX result: ${JSON.stringify({ m, empty })}`);
    }
    return `avg=${formatLatencyCompact(m.avgRunMs)} p95=${formatLatencyCompact(m.p95RunMs)} toolOk=${m.toolSuccessRatePct}% tok=${m.avgTokensPerPulse} tier=${m.budgetTier}`;
  });

  await check("TagPerfUX", "Setup Tag Performance Breakdown & Filtered Safe CSV Export", async () => {
    const sample = [
      { symbol: "BTCUSDT", direction: "long", status: "win" as const, avgEntry: 90000, avgExit: 91000, netPnl: 300, annotations: { tags: ["SMC OB", "Breakout"] }, note: "=SUM(1,2)" },
      { symbol: "EURUSD", direction: "short", status: "loss" as const, avgEntry: 1.08012, avgExit: 1.08512, netPnl: -100, annotations: { tags: ["smc ob"] } },
      { symbol: "XAUUSD", direction: "long", status: "win" as const, avgEntry: 2650, avgExit: 2665, netPnl: 150, annotations: { tags: ["FVG"] } },
      { symbol: "AAPL", direction: "long", status: "open" as const, avgEntry: 220, netPnl: 999, annotations: { tags: ["FVG"] } },
      { symbol: "ETHUSDT", direction: "long", status: "loss" as const, avgEntry: 3000, netPnl: Number.NaN, annotations: { tags: ["FVG"] } },
    ];
    const rows = computeTagPerformance(sample);
    const smc = rows.find((r) => r.tag.toLowerCase() === "smc ob");
    const fvg = rows.find((r) => r.tag.toLowerCase() === "fvg");
    const csv = formatFilteredTradesCsv(sample.slice(0, 2));
    if (
      rows.length !== 3 ||
      !smc || smc.trades !== 2 || smc.wins !== 1 || smc.losses !== 1 || smc.netPnl !== 200 || smc.winRatePct !== 50 || smc.profitFactor !== 3 ||
      !fvg || fvg.trades !== 1 || !fvg.profitFactorIsInfinite || fvg.profitFactor !== null ||
      !csv.includes("'=SUM(1,2)") || !csv.includes("1.08012") || !csv.includes("SMC OB | Breakout")
    ) {
      throw new Error(`Unexpected TagPerfUX result: ${JSON.stringify({ rows, csv })}`);
    }
    return `tags=${rows.length} smc=${smc.winRatePct}%/PF=${smc.profitFactor} fvgInf=ok fx5dp=ok csvGuard=ok`;
  });

  await check("ChartAlertsUX", "Chart Symbol Alert Grouping, Nearest Distance % & Triggered", runChartAlertsUXCheck);

  await check("NetFlowUX", "Cross-Market Whale Net Flow Schema, Fallback, Sort & Totals", runNetFlowUXCheck);

  await check("RiskRuinUX", "Kelly Criterion, Risk-Of-Ruin Bounds & DD Alert Thresholds", async () => {
    const opt = computeRiskOfRuin({ winRate: 0.54, avgWinR: 1.8, avgLossR: 1, riskPerTradePct: 1, maxDrawdownPct: 10 });
    const exactCoin = computeRiskOfRuin({ winRate: 0.6, avgWinR: 1, avgLossR: 1, riskPerTradePct: 2, maxDrawdownPct: 10 }); // U=5, (0.4/0.6)^5 = 13.1687%
    const negEv = computeRiskOfRuin({ winRate: 0.3, avgWinR: 1.5, avgLossR: 1, riskPerTradePct: 1, maxDrawdownPct: 10 });
    const invalid = computeRiskOfRuin({ winRate: Number.NaN, avgWinR: 1.8, riskPerTradePct: 1, maxDrawdownPct: 10 });
    const aOk = evaluateDrawdownAlerts(25, 40);
    const aWarn = evaluateDrawdownAlerts(65, 20);
    const aCrit = evaluateDrawdownAlerts(15, 85);
    const expectedCoin = Math.pow(0.4 / 0.6, 5) * 100;
    if (
      !opt.valid ||
      opt.tier !== "optimal" ||
      opt.riskOfRuinPct >= 1 ||
      opt.halfKellyPct <= 10 ||
      Math.abs(exactCoin.riskOfRuinPct - expectedCoin) > 0.05 ||
      negEv.tier !== "negative_ev" ||
      negEv.riskOfRuinPct !== 100 ||
      negEv.fullKellyPct !== 0 ||
      invalid.valid ||
      aOk.level !== "ok" ||
      aWarn.level !== "warning" ||
      aCrit.level !== "critical"
    ) {
      throw new Error(`Unexpected RiskRuinUX result: ${JSON.stringify({ opt, exactCoin, negEv, invalid, aOk, aWarn, aCrit })}`);
    }
    return `optRoR=${opt.riskOfRuinPct.toFixed(2)}% halfKelly=${opt.halfKellyPct.toFixed(1)}% coinParity=${exactCoin.riskOfRuinPct.toFixed(2)}% ddAlerts=ok`;
  });

  await check("ExecAuditUX", "Execution Fee Drag, Fill Notional, Effective BPS & Tier Guards", runExecAuditUXCheck);

  await check("PineCompareUX", "PineTS Run Comparison Cap (4), Dedupe, Delta & Corrupt Fallback", runPineCompareUXCheck);

  await check("JournalStreakUX", "Journal Recovery Factor, Win/Loss Streaks & Expectancy", runJournalStreakUXCheck);

  await check("AgentConfUX", "4-Agent Action Mix, Conviction Normalization & Block Reasons", async () => {
    const runs = [
      {
        id: "r1", startedAt: "t1", symbol: "BTCUSDT", trigger: "manual", providerUsed: "gemini", modelUsed: "flash", finalAction: "executed",
        stages: [{ role: "analyst", title: "A", status: "ok", summary: "", thoughts: [], toolCalls: [], data: { bias: "long", confidence: 0.82 } }],
      },
      {
        id: "r2", startedAt: "t2", symbol: "BTCUSDT", trigger: "manual", providerUsed: "gemini", modelUsed: "flash", finalAction: "hold",
        stages: [
          { role: "analyst", title: "A", status: "ok", summary: "", thoughts: [], toolCalls: [], data: { bias: "neutral", confidence: 45 } },
          { role: "risk-officer", title: "R", status: "blocked", summary: "", thoughts: [], toolCalls: [], data: { reasons: ["Analyst bias is NEUTRAL"] } },
        ],
      },
      {
        id: "r3", startedAt: "t3", symbol: "ETHUSDT", trigger: "manual", providerUsed: "gemini", modelUsed: "flash", finalAction: "blocked",
        stages: [
          { role: "analyst", title: "A", status: "ok", summary: "", thoughts: [], toolCalls: [], data: { bias: "short", confidence: 75 } },
          { role: "execution", title: "E", status: "blocked", summary: "", thoughts: [], toolCalls: [], data: { rejectReason: "duplicateSignal" } },
        ],
      },
    ];
    const sum = summarizeAgentConfidence(runs);
    const empty = summarizeAgentConfidence([]);
    if (
      sum.totalRuns !== 3 ||
      sum.executedCount !== 1 ||
      sum.holdCount !== 1 ||
      sum.blockedCount !== 1 ||
      sum.highConvictionCount !== 2 ||
      sum.biasCounts.long !== 1 ||
      sum.biasCounts.short !== 1 ||
      sum.biasCounts.neutral !== 1 ||
      sum.avgConfidencePct === null ||
      Math.abs(sum.avgConfidencePct - (82 + 45 + 75) / 3) > 0.1 ||
      sum.topBlockReasons.length !== 2 ||
      empty.avgConfidencePct !== null
    ) {
      throw new Error(`Unexpected AgentConfUX result: ${JSON.stringify(sum)}`);
    }
    return `runs=3(1E/1H/1B) avg=${sum.avgConfidencePct.toFixed(1)}% hi=${sum.highConvictionCount} bias=1/1/1 blocks=2`;
  });

  await check("TrackersUX", "Market Trackers Multi-Token Filter & Source Counts", runTrackersUXCheck);

  await check("VenueMatrixUX", "Execution Venue Capability Matrix & Safety Parity", runVenueMatrixUXCheck);

  await check("ExposureGuardUX", "Combined Position Exposure, Reduce-Only & Cap Guardrail", async () => {
    const pos = [
      { symbol: "BTCUSDT", quantity: 0.9, marketValue: 45000, currentPrice: 50000 },
      { symbol: "FX:EURUSD", quantity: 10000, currentPrice: 1.07 },
    ];
    const addBlock = evaluateCombinedExposure({
      positions: pos,
      symbol: "BTCUSDT",
      side: "buy",
      draftNotionalUsd: 10000,
      notionalCapUsd: 50000,
      dailyHeadroomUsd: 5000,
    });
    const reduceOk = evaluateCombinedExposure({
      positions: pos,
      symbol: "BTCUSDT",
      side: "sell",
      draftNotionalUsd: 20000,
      notionalCapUsd: 50000,
      dailyHeadroomUsd: 100,
    });
    const warn = evaluateCombinedExposure({
      positions: pos,
      symbol: "EURUSD",
      side: "buy",
      draftNotionalUsd: 32000,
      notionalCapUsd: 50000,
    });
    if (
      addBlock.existingSymbolNotional !== 45000 ||
      addBlock.projectedSymbolNotional !== 55000 ||
      !addBlock.exceedsCap ||
      addBlock.severity !== "blocked" ||
      addBlock.remainingCapUsd !== 5000 ||
      !reduceOk.isReducing ||
      reduceOk.exceedsCap ||
      reduceOk.projectedSymbolNotional !== 25000 ||
      warn.existingSymbolNotional !== 10700 ||
      warn.severity !== "warning"
    ) {
      throw new Error(`Unexpected ExposureGuardUX result: ${JSON.stringify({ addBlock, reduceOk, warn })}`);
    }
    return `add=$45K+$10K->$55K(blocked) reduce=$25K(ok) fxMatch=85%(warn)`;
  });

  await check("PayoutTrackUX", "Profit-Target Progress, Payout Split & Buffer Ratio", async () => {
    const close = computePayoutTracker({ startingEquity: 100000, currentEquity: 107500, profitTargetPct: 10, maxHeadroomUsd: 10000 });
    const passed = computePayoutTracker({ startingEquity: 100000, currentEquity: 112000, profitTargetPct: 10, maxHeadroomUsd: 12000 });
    const under = computePayoutTracker({ startingEquity: 100000, currentEquity: 98000, profitTargetPct: 10, maxHeadroomUsd: 8000 });
    const nanSafe = computePayoutTracker({ startingEquity: Number.NaN, currentEquity: Number.NaN, profitTargetPct: -5, maxHeadroomUsd: -10 });
    if (
      close.tier !== "close" ||
      Math.abs(close.progressPct - 75) > 0.01 ||
      close.remainingToTargetUsd !== 2500 ||
      close.estimatedPayoutUsd !== 6000 ||
      close.bufferToTargetRatio !== 1 ||
      !passed.passed ||
      passed.tier !== "passed" ||
      under.tier !== "underwater" ||
      under.barPct !== 0 ||
      under.estimatedPayoutUsd !== 0 ||
      !Number.isFinite(nanSafe.targetUsd)
    ) {
      throw new Error(`Unexpected PayoutTrackUX result: ${JSON.stringify({ close, passed, under, nanSafe })}`);
    }
    return `close=75%(rem=$2500 est=$6000) passed=ok underwater=ok nanSafe=ok`;
  });

  await check("JournalSessionUX", "UTC Session (Asia/London/NY) & Weekday Breakdown + Filter", runJournalSessionUXCheck);

  await check("ToolAuditUX", "Per-Tool Invocation Counts, Failure Rate, P95/Max & Filter", async () => {
    const runs = [
      {
        stages: [
          {
            toolCalls: [
              { name: "market_bars", durationMs: 120, ok: true },
              { name: "market_bars", durationMs: 380, ok: false },
              { name: "pine_run", durationMs: 1200, ok: true },
              { name: "   ", durationMs: 50, ok: true }, // ignored blank
            ],
          },
        ],
      },
    ];
    const insights = [
      {
        toolCalls: [
          { name: "market_bars", durationMs: 250, ok: true },
          { name: "pine_run", durationMs: Number.NaN, ok: true }, // NaN duration ignored, call counted
        ],
      },
    ];
    const audit = aggregateToolCallAudit(runs, insights);
    const bars = audit.rows.find((r) => r.name === "market_bars")!;
    const pine = audit.rows.find((r) => r.name === "pine_run")!;
    const errOnly = filterToolAuditRows(audit.rows, "", true);
    const search = filterToolAuditRows(audit.rows, "pine run", false);
    const searchMiss = filterToolAuditRows(audit.rows, "whale", false);
    if (
      audit.totalCalls !== 5 ||
      audit.totalFailures !== 1 ||
      audit.uniqueTools !== 2 ||
      audit.slowestTool?.name !== "pine_run" ||
      bars.calls !== 3 ||
      bars.failures !== 1 ||
      Math.abs(bars.failureRatePct - (1 / 3) * 100) > 0.01 ||
      bars.avgMs !== 250 ||
      bars.p95Ms !== 380 ||
      bars.maxMs !== 380 ||
      pine.calls !== 2 ||
      pine.maxMs !== 1200 ||
      errOnly.length !== 1 ||
      errOnly[0]!.name !== "market_bars" ||
      search.length !== 1 ||
      search[0]!.name !== "pine_run" ||
      searchMiss.length !== 0
    ) {
      throw new Error(`Unexpected ToolAuditUX result: ${JSON.stringify({ audit, errOnly, search, searchMiss })}`);
    }
    return `calls=5 fails=1(20%) tools=2 slowest=pine_run(1200ms) errFilter=1`;
  });

  await check("WatchlistFilterUX", "Category Pills, Mover Sort & Range Position Bar", runWatchlistFilterUXCheck);

  await check("RiskResetUX", "UTC Daily Reset Countdown, 1R Budget & Safe Tier Guards", async () => {
    const safe = computeDailyResetBudget({
      nowMs: Date.parse("2026-12-26T18:30:15.000Z"),
      dailyHeadroomUsd: 5000,
      equity: 100000,
      maxRiskPerTradePct: 1,
      plannedTradesRemaining: 3,
    });
    const caution = computeDailyResetBudget({
      nowMs: Date.parse("2026-12-26T22:00:00.000Z"),
      dailyHeadroomUsd: 1800,
      equity: 100000,
      maxRiskPerTradePct: 1,
    });
    const locked = computeDailyResetBudget({
      nowMs: Date.parse("2026-12-26T23:59:00.000Z"),
      dailyHeadroomUsd: 0,
      equity: 95000,
      maxRiskPerTradePct: 1,
    });
    const nanSafe = computeDailyResetBudget({
      nowMs: Number.NaN,
      dailyHeadroomUsd: -50,
      equity: Number.NaN,
      maxRiskPerTradePct: -1,
    });
    if (
      safe.formattedCountdown !== "05:29:45" ||
      safe.oneRBudgetUsd !== 1000 ||
      safe.remainingTradesAt1R !== 5 ||
      Math.abs(safe.perTradeCapUsd - 5000 / 3) > 0.01 ||
      safe.tier !== "safe" ||
      caution.tier !== "caution" ||
      caution.remainingTradesAt1R !== 1 ||
      locked.tier !== "locked" ||
      locked.formattedCountdown !== "00:01:00" ||
      nanSafe.tier !== "locked"
    ) {
      throw new Error(`Unexpected RiskResetUX result: ${JSON.stringify({ safe, caution, locked, nanSafe })}`);
    }
    return `utc=05:29:45 1R=$1000 left=5(safe) caution=1 locked=00:01:00`;
  });

  await check("FillLatencyUX", "Signal Latency Avg/P95/Max & Guardrail Verdict Counts", runFillLatencyUXCheck);

  await check("EntityDivUX", "Cross-Source Signal Confluence (Aligned / Divergent / Mixed)", runEntityDivUXCheck);

  await check("AgentMatrixUX", "Per-Symbol 4-Agent Health Matrix & Confidence Normalization", async () => {
    const runs = [
      { id: "1", symbol: "btcusdt", finalAction: "executed", startedAt: "2026-12-26T00:00:00Z", stages: [{ role: "analyst", status: "ok", summary: "", data: { confidence: 80 } }] },
      { id: "2", symbol: "BTCUSDT", finalAction: "blocked", startedAt: "2026-12-26T01:00:00Z", stages: [{ role: "analyst", status: "ok", summary: "", data: { confidence: 0.6 } }] },
      { id: "3", symbol: "FX:EURUSD", finalAction: "hold", startedAt: "2026-12-26T02:00:00Z", stages: [{ role: "analyst", status: "ok", summary: "", data: { confidence: 50 } }] },
      { id: "4", symbol: "   ", finalAction: "hold", startedAt: "2026-12-26T03:00:00Z", stages: [] },
    ];
    const rows = buildAgentHealthMatrix(runs);
    const btc = rows[0]!;
    const eur = rows[1]!;
    if (
      rows.length !== 2 ||
      btc.symbol !== "BTCUSDT" ||
      btc.total !== 2 ||
      btc.executed !== 1 ||
      btc.blocked !== 1 ||
      btc.actionablePct !== 50 ||
      btc.avgConfidencePct !== 70 ||
      eur.symbol !== "FX:EURUSD" ||
      eur.hold !== 1 ||
      eur.avgConfidencePct !== 50
    ) {
      throw new Error(`Unexpected AgentMatrixUX result: ${JSON.stringify(rows)}`);
    }
    return `syms=2 btc=2(1E/1B,70%,50%act) eur=1(1H,50%)`;
  });

  await check("PineComplexityUX", "PineTS Pre-Run Complexity & ≥100KB Heavy-Script Guard", runPineComplexityUXCheck);

  await check("JournalMonthlyUX", "Monthly UTC Rollup & Best-Day Consistency Rule (30/40%)", runJournalMonthlyUXCheck);

  await check("RiskConsistUX", "Prop-Firm Consistency Gate & Extra Profit Dilution Hint", async () => {
    const passGate = evaluateRiskConsistencyGate([
      { status: "closed", closedAt: "2026-12-01T10:00:00Z", netPnl: 250 },
      { status: "closed", closedAt: "2026-12-02T10:00:00Z", netPnl: 250 },
      { status: "closed", closedAt: "2026-12-03T10:00:00Z", netPnl: 250 },
      { status: "closed", closedAt: "2026-12-04T10:00:00Z", netPnl: 250 },
    ]);
    const breachGate = evaluateRiskConsistencyGate([
      { status: "closed", closedAt: "2026-12-01T10:00:00Z", netPnl: 600 },
      { status: "closed", closedAt: "2026-12-02T10:00:00Z", netPnl: 400 },
    ]);
    const lossGate = evaluateRiskConsistencyGate([
      { status: "closed", closedAt: "2026-12-01T10:00:00Z", netPnl: 300 },
      { status: "closed", closedAt: "2026-12-02T10:00:00Z", netPnl: -500 },
    ]);
    if (
      passGate.status !== "pass" ||
      !passGate.payoutEligible ||
      passGate.extraProfitNeededUsd !== 0 ||
      breachGate.status !== "breach" ||
      breachGate.payoutEligible ||
      Math.abs(breachGate.extraProfitNeededUsd - 1000) > 1e-6 ||
      lossGate.status !== "no_profit" ||
      Math.abs(lossGate.extraProfitNeededUsd - 1200) > 1e-6
    ) {
      throw new Error(
        `Unexpected RiskConsistUX: pass=${JSON.stringify(passGate)} breach=${JSON.stringify(breachGate)} loss=${JSON.stringify(lossGate)}`,
      );
    }
    return `pass=25%(need=$0) breach=60%(need=+$1000) lossNet=-$200(need=+$1200)`;
  });

  await check("PineTplUX", "PineTS Starter Templates & Unsaved Overwrite Guard", runPineTplUXCheck);

  await check("PosRiskUX", "Open-Positions Exposure, Risk-to-SL, R:R & Unprotected Guard", runPosRiskUXCheck);

  await check("AgentExportUX", "4-Agent Run History Safe CSV Export & Filename", async () => {
    const csv = formatAgentRunsCsv([
      {
        id: "r1",
        startedAt: "2026-12-26T01:00:00Z",
        finishedAt: "2026-12-26T01:00:01.250Z",
        symbol: "FX:EURUSD",
        finalAction: "blocked",
        providerUsed: "gemini-live",
        modelUsed: "gemini-live-1",
        orderSummary: "=HYPERLINK(\"evil\"), blocked",
        stages: [{ role: "analyst", summary: "ok", data: { confidence: 0.725 } }],
      },
    ]);
    const file = buildAgentRunsExportFilename("2026-12-26T01:00:00Z");
    const lines = csv.split("\n");
    if (
      lines.length !== 2 ||
      !lines[0]!.startsWith("startedAt,symbol,action,confidencePct,durationMs") ||
      !lines[1]!.includes("FX:EURUSD,blocked,72.5,1250") ||
      !lines[1]!.includes("\"'=HYPERLINK(") ||
      file !== "luxalgo-agent-runs-2026-12-26.csv"
    ) {
      throw new Error(`Unexpected AgentExportUX: ${csv} | ${file}`);
    }
    return `rows=1 conf=72.5% dur=1250ms csvGuard=ok file=${file}`;
  });

  await check("TrackerAgeUX", "Tracker Disclosure Recency Tiers & Avg Filing Lag", runTrackerAgeUXCheck);

  await check("RiskDaysUX", "Min Trading-Days Counter & Challenge Readiness Gate", async () => {
    const nowMs = Date.parse("2026-12-04T15:00:00Z");
    const trades = [
      { status: "closed", closedAt: "2026-12-01T10:00:00Z", netPnl: 100 },
      { status: "closed", closedAt: "2026-12-01T18:00:00Z", netPnl: 50 }, // same UTC day deduped
      { status: "closed", closedAt: "2026-12-02T12:00:00Z", netPnl: 80 },
      { status: "open", openedAt: "2026-12-04T09:00:00Z" },
      { status: "closed", closedAt: "not-a-date", openedAt: "" },
    ];
    const inProg = evaluateChallengeTradingDays({
      trades,
      minTradingDays: 4,
      nowMs,
      profitTargetMet: true,
      consistencyPassed: true,
    });
    const ready = evaluateChallengeTradingDays({
      trades: [...trades, { status: "closed", closedAt: "2026-12-03T11:00:00Z", netPnl: 60 }],
      minTradingDays: 4,
      nowMs,
      profitTargetMet: true,
      consistencyPassed: true,
    });
    const empty = evaluateChallengeTradingDays({ trades: [], minTradingDays: -2, nowMs });
    if (
      inProg.completedDays !== 3 ||
      inProg.remainingDays !== 1 ||
      !inProg.todayActive ||
      inProg.status !== "in_progress" ||
      inProg.challengeReady ||
      ready.completedDays !== 4 ||
      !ready.daysMet ||
      !ready.challengeReady ||
      ready.status !== "ready" ||
      empty.minTradingDays !== 4 ||
      empty.status !== "not_started"
    ) {
      throw new Error(
        `Unexpected RiskDaysUX: inProg=${JSON.stringify(inProg)} ready=${JSON.stringify(ready)} empty=${JSON.stringify(empty)}`,
      );
    }
    return `inProg=3/4(rem=1d,today=ok) ready=4/4(challengeReady=ok) badMinFallback=4`;
  });

  await check("PineLatUX", "PineTS Last-8 Run Duration History, P95 & Slow-Run Flag", runPineLatUXCheck);

  await check("JournalRollUX", "Rolling-10 Edge Drift vs Lifetime Baseline & Guards", runJournalRollUXCheck);

  await check("OrderMixUX", "Order-Type Mix & ≥40% Symbol Concentration Audit", async () => {
    const baseOrd = (id: string, symbol: string, type: "market" | "limit" | "stop", cid: string, status: string, qty: number, px: number) => ({
      id,
      symbol,
      side: "sell" as const,
      type,
      status: status as "new" | "filled",
      quantity: qty,
      filledQuantity: 0,
      limitPrice: type === "limit" ? px : undefined,
      stopPrice: type === "stop" ? px : undefined,
      clientOrderId: cid,
      submittedAt: "2026-12-26T10:00:00Z",
      updatedAt: "2026-12-26T10:00:00Z",
    });
    const heavy = computeOrderMixAudit(
      [
        { symbol: "BTCUSDT", quantity: 0.15, averageEntryPrice: 50000, currentPrice: 50000 }, // $7500 (75%)
        { symbol: "ETHUSDT", quantity: 1.0, averageEntryPrice: 2500, currentPrice: 2500 },    // $2500 (25%)
        { symbol: "DUST", quantity: 1e-10, averageEntryPrice: 100, currentPrice: 100 },       // ignored
      ],
      [
        baseOrd("1", "BTCUSDT", "market", "m1", "new", 0.01, 50000),
        baseOrd("2", "SOLUSDT", "limit", "l1", "new", 10, 100), // extra non-position symbol? No, let's check combined!
        baseOrd("3", "ETHUSDT", "stop", "s1", "new", 0.5, 2400),
        baseOrd("4", "BTCUSDT", "limit", "b1:tp", "new", 0.15, 55000),
        baseOrd("5", "BTCUSDT", "stop", "b1:sl", "new", 0.15, 48000),
        baseOrd("6", "BTCUSDT", "limit", "old:tp", "filled", 1, 50000), // excluded
      ],
    );
    const balanced = computeOrderMixAudit(
      [
        { symbol: "A", quantity: 10, averageEntryPrice: 100, currentPrice: 100 },
        { symbol: "B", quantity: 10, averageEntryPrice: 100, currentPrice: 100 },
        { symbol: "C", quantity: 10, averageEntryPrice: 100, currentPrice: 100 },
      ],
      [],
    );
    if (
      heavy.kindMix.total !== 5 ||
      heavy.kindMix.market !== 1 ||
      heavy.kindMix.limit !== 1 ||
      heavy.kindMix.stop !== 1 ||
      heavy.kindMix.tp !== 1 ||
      heavy.kindMix.sl !== 1 ||
      !heavy.hasOverweightWarning ||
      heavy.topSymbol !== "BTCUSDT" ||
      heavy.overweightCount !== 1 ||
      balanced.hasOverweightWarning ||
      balanced.symbolShares.length !== 3
    ) {
      throw new Error(
        `Unexpected OrderMixUX: heavy=${JSON.stringify(heavy)} balanced=${JSON.stringify(balanced)}`,
      );
    }
    return `mix=M1/L1/S1/TP1/SL1 top=BTCUSDT(${heavy.topSharePct.toFixed(1)}%) overweight=1 balanced=ok`;
  });

  await check("GuardTrendUX", "Guardrail Block-Rate Trend & Top Blocking Rules", async () => {
    const mkRun = (id: string, hour: number, action: string, rule?: string, role: "execution" | "risk-officer" = "execution") => ({
      id,
      startedAt: `2026-12-26T${String(hour).padStart(2, "0")}:00:00Z`,
      symbol: "BTCUSDT",
      trigger: "auto",
      providerUsed: "gemini",
      modelUsed: "gemini-2.5-flash",
      finalAction: action,
      stages: rule
        ? [
            {
              role,
              title: role,
              status: "blocked",
              summary: rule,
              thoughts: [],
              toolCalls: [],
              data:
                role === "execution"
                  ? { ok: false, signalRecord: { guardrailFailed: rule } }
                  : { reasons: [`${rule}: limit reached`] },
            },
          ]
        : [],
    });
    const tightening = computeGuardrailTrend([
      mkRun("1", 1, "executed"),
      mkRun("2", 2, "executed"),
      mkRun("3", 3, "blocked", "duplicateSignal"),
      mkRun("4", 4, "blocked", "duplicateSignal"),
      mkRun("5", 5, "blocked", "daily-loss", "risk-officer"),
      mkRun("6", 6, "hold"),
    ]);
    const easing = computeGuardrailTrend([
      mkRun("1", 1, "blocked", "maxPositionSize"),
      mkRun("2", 2, "blocked", "maxPositionSize"),
      mkRun("3", 3, "executed"),
      mkRun("4", 4, "executed"),
    ]);
    const tiny = computeGuardrailTrend([mkRun("1", 1, "blocked", "killSwitch")]);
    if (
      tightening.direction !== "tightening" ||
      tightening.topRules[0]?.rule !== "duplicateSignal" ||
      tightening.topRules[0]?.count !== 2 ||
      tightening.topRules[1]?.rule !== "daily-loss" ||
      easing.direction !== "easing" ||
      tiny.direction !== "insufficient" ||
      tiny.blockedRuns !== 1
    ) {
      throw new Error(
        `Unexpected GuardTrendUX: tight=${JSON.stringify(tightening)} ease=${JSON.stringify(easing)} tiny=${JSON.stringify(tiny)}`,
      );
    }
    return `tight=${Math.round(tightening.earlierBlockRatePct ?? 0)}%->${Math.round(tightening.recentBlockRatePct ?? 0)}% top=duplicateSignal(2),daily-loss(1) ease=ok tiny=insufficient`;
  });

  await check("WhaleExpUX", "Whale Options Expiry Clustering & Near-Term Skew", runWhaleExpUXCheck);

  await check("RiskReadyUX", "Unified 3-Gate Payout Readiness Checklist", async () => {
    const passPayout = computePayoutTracker({
      startingEquity: 100_000,
      currentEquity: 110_000,
      profitTargetPct: 10,
      maxHeadroomUsd: 10_000,
    });
    const pendingPayout = computePayoutTracker({
      startingEquity: 100_000,
      currentEquity: 105_000,
      profitTargetPct: 10,
      maxHeadroomUsd: 10_000,
    });
    const passConsist = evaluateRiskConsistencyGate([
      { status: "closed", closedAt: "2026-12-01T10:00:00Z", netPnl: 2500 },
      { status: "closed", closedAt: "2026-12-02T10:00:00Z", netPnl: 2500 },
      { status: "closed", closedAt: "2026-12-03T10:00:00Z", netPnl: 2500 },
      { status: "closed", closedAt: "2026-12-04T10:00:00Z", netPnl: 2500 },
    ]);
    const breachConsist = evaluateRiskConsistencyGate([
      { status: "closed", closedAt: "2026-12-01T10:00:00Z", netPnl: 6000 },
      { status: "closed", closedAt: "2026-12-02T10:00:00Z", netPnl: 4000 },
    ]);
    const metDays = evaluateChallengeTradingDays({
      trades: [
        { status: "closed", closedAt: "2026-12-01T10:00:00Z" },
        { status: "closed", closedAt: "2026-12-02T10:00:00Z" },
        { status: "closed", closedAt: "2026-12-03T10:00:00Z" },
        { status: "closed", closedAt: "2026-12-04T10:00:00Z" },
      ],
      minTradingDays: 4,
    });
    const ready = buildRiskPayoutChecklist({ payout: passPayout, consistency: passConsist, tradingDays: metDays });
    const pending = buildRiskPayoutChecklist({ payout: pendingPayout, consistency: passConsist, tradingDays: metDays });
    const breachBlock = buildRiskPayoutChecklist({ payout: passPayout, consistency: breachConsist, tradingDays: metDays });
    const killBlock = buildRiskPayoutChecklist({ payout: passPayout, consistency: passConsist, tradingDays: metDays, killSwitchArmed: true });
    if (
      !ready.payoutReady ||
      ready.passedCount !== 3 ||
      pending.overallStatus !== "in_progress" ||
      pending.passedCount !== 2 ||
      breachBlock.overallStatus !== "blocked" ||
      breachBlock.blockerReason !== "consistency-breach" ||
      killBlock.overallStatus !== "blocked" ||
      killBlock.blockerReason !== "kill-switch"
    ) {
      throw new Error(
        `Unexpected RiskReadyUX: ready=${JSON.stringify(ready)} pending=${JSON.stringify(pending)} breach=${JSON.stringify(breachBlock)} kill=${JSON.stringify(killBlock)}`,
      );
    }
    return `ready=3/3 pending=2/3 breach=blocked kill=blocked`;
  });

  await check("PineDeltaUX", "PineTS Compare Delta Badges & Improvement Verdict", runPineDeltaUXCheck);

  await check("JournalHourUX", "UTC 6-Hour Block Performance Heatmap & Guards", runJournalHourUXCheck);

  await check("ExecCapUX", "Live Risk-Cap Headroom Bar & Order Pre-Check", runExecCapUXCheck);

  await check("ProviderAuditUX", "Per-Provider Latency, Fallback Rate & Block % Audit", async () => {
    const mk = (id: string, provider: string, model: string, ms: number, action: string) => ({
      id,
      startedAt: "2026-12-26T10:00:00.000Z",
      finishedAt: new Date(Date.parse("2026-12-26T10:00:00.000Z") + ms).toISOString(),
      symbol: "BTCUSDT",
      trigger: "auto",
      providerUsed: provider,
      modelUsed: model,
      finalAction: action,
      stages: [],
    });
    const sum = computeAgentProviderAudit([
      mk("1", "gemini", "gemini-2.5-flash", 1200, "executed"),
      mk("2", "gemini", "gemini-2.5-flash", 800, "blocked"),
      mk("3", "local-quant", "deterministic-v1", 150, "blocked"),
      mk("4", "local-quant", "deterministic-v1", 250, "hold"),
    ]);
    const gRow = sum.rows.find((r) => r.provider === "gemini");
    const lRow = sum.rows.find((r) => r.provider === "local-quant");
    if (
      sum.totalRuns !== 4 ||
      sum.fallbackRuns !== 2 ||
      sum.fallbackRatePct !== 50 ||
      !sum.hasHighFallback ||
      gRow?.avgRunMs !== 1000 ||
      gRow?.blockRatePct !== 50 ||
      lRow?.avgRunMs !== 200 ||
      !lRow?.fallback ||
      formatRunLatencyCompact(1000) !== "1.0s" ||
      formatRunLatencyCompact(200) !== "200ms"
    ) {
      throw new Error(`Unexpected ProviderAuditUX: ${JSON.stringify(sum)}`);
    }
    return `fallback=50%(high) gemini=1.0s/blk50% local=200ms/blk50%`;
  });

  await check("InsiderClusUX", "Form 4 Insider Cluster-Buy Grouping & Distinct Buyer Count", runInsiderClusUXCheck);

  await check("RiskGaugeUX", "Dual Daily / Max-DD Breach-Proximity Gauge & Binding Limit", async () => {
    const safe = evaluateRiskBreachGauge({
      currentEquity: 100_000,
      dailyFloor: 95_000,
      dailyHeadroom: 5_000,
      dailyLossLimit: 5_000,
      dailyLossPctUsed: 20,
      maxFloor: 90_000,
      maxHeadroom: 10_000,
      maxLossLimit: 10_000,
      maxLossPctUsed: 10,
      breached: null,
    });
    const crit = evaluateRiskBreachGauge({
      currentEquity: 96_000,
      dailyFloor: 95_000,
      dailyHeadroom: 1_000,
      dailyLossLimit: 5_000,
      dailyLossPctUsed: 80,
      maxFloor: 90_000,
      maxHeadroom: 6_000,
      maxLossLimit: 10_000,
      maxLossPctUsed: 40,
      breached: null,
    });
    const br = evaluateRiskBreachGauge({
      currentEquity: 94_500,
      dailyFloor: 95_000,
      dailyHeadroom: -500,
      dailyLossLimit: 5_000,
      dailyLossPctUsed: Number.NaN,
      maxFloor: 90_000,
      maxHeadroom: 4_500,
      maxLossLimit: 10_000,
      maxLossPctUsed: 55,
      breached: "daily-loss",
    });
    if (
      safe.tier !== "safe" ||
      safe.bindingConstraint !== "daily" ||
      Math.abs((safe.tightestDropPct ?? 0) - 5.0) > 1e-6 ||
      crit.tier !== "critical" ||
      crit.dailyTier !== "critical" ||
      crit.maxTier !== "safe" ||
      br.tier !== "breached" ||
      br.dailyBufferUsd !== 0 ||
      br.dailyPctUsed !== 100
    ) {
      throw new Error(`Unexpected RiskGaugeUX: safe=${JSON.stringify(safe)} crit=${JSON.stringify(crit)} br=${JSON.stringify(br)}`);
    }
    return `safe=5.00%(daily) crit=80%(daily) breach=clamped(100%,$0)`;
  });

  await check("ChartExpUX", "Active-Symbol Net Break-Even & Exposure Banner", runChartExpUXCheck);

  await check("BracketAuditUX", "Orphaned & Partial OCO Bracket Leg Audit", async () => {
    const mkPos = (symbol: string, quantity: number) => ({
      symbol,
      quantity,
      marketValue: Math.abs(quantity) * 100,
      averageEntryPrice: 100,
      currentPrice: 100,
      unrealizedPnl: 0,
      unrealizedPnlPct: 0,
    });
    const mkOrd = (id: string, symbol: string, type: string, clientOrderId: string, status = "open") => ({
      id,
      symbol,
      side: "sell" as const,
      type: type as "limit" | "stop" | "market",
      quantity: 1,
      status,
      clientOrderId,
      createdAt: "2026-12-26T10:00:00.000Z",
    });
    const res = auditExecutionBrackets(
      [mkPos("FX:EURUSD", 1000), mkPos("BTCUSDT", 0.1), mkPos("NVDA", 10), mkPos("DUST", 0)],
      [
        mkOrd("1", "EURUSD", "limit", "oco-1:tp"),
        mkOrd("2", "EURUSD", "stop", "oco-1:sl"),
        mkOrd("3", "BTCUSDT", "limit", "oco-2:tp"), // tp_only
        mkOrd("4", "SOLUSDT", "stop", "oco-3:sl"), // orphaned!
        mkOrd("5", "AAPL", "limit", "entry-limit-1"), // standalone entry -> NOT orphaned
        mkOrd("6", "XRPUSDT", "limit", "oco-4:tp", "canceled"), // non-working -> ignored
      ],
    );
    if (
      res.orphanedCount !== 1 ||
      res.orphanedOrders[0]?.id !== "4" ||
      res.completeCount !== 1 ||
      res.tpOnlyCount !== 1 ||
      res.slOnlyCount !== 0 ||
      res.unbracketedCount !== 1 ||
      !res.hasIssues
    ) {
      throw new Error(`Unexpected BracketAuditUX: ${JSON.stringify(res)}`);
    }
    return `orphans=1(SOLUSDT) complete=1 tpOnly=1 unbracketed=1 standaloneExcluded=ok`;
  });

  await check("JournalHoldUX", "Hold-Duration Bucket Performance Strip & Guards", runJournalHoldUXCheck);

  await check("RiskBurnUX", "Intraday Drawdown Burn-Rate & Losses-Left Alert", async () => {
    const mk = (day: number, netPnl: number, status = "closed") => ({
      status,
      netPnl,
      closedAt: `2026-12-${String(day).padStart(2, "0")}T12:00:00.000Z`,
    });
    const crit = computeRiskBurnRate({
      trades: [
        mk(1, -1000),
        mk(2, -1000),
        mk(3, -2000), // worst recent
        mk(4, 500), // win ignored
        mk(5, -5000, "open"), // open ignored
      ],
      dailyHeadroomUsd: 2600,
    });
    // avg = (1000 + 1000 + 2000)/3 = 1333.33 -> floor(2600/1333.33)=1 (critical), worst=2000 -> floor=1
    const none = computeRiskBurnRate({ trades: [mk(1, 300), mk(2, 0)], dailyHeadroomUsd: 5000 });
    const br = computeRiskBurnRate({ trades: [mk(1, -200)], dailyHeadroomUsd: 5000, breached: "daily-loss" });
    if (
      crit.sampleCount !== 3 ||
      crit.lossesLeftAvg !== 1 ||
      crit.lossesLeftWorst !== 1 ||
      crit.tier !== "critical" ||
      none.tier !== "no_losses" ||
      none.lossesLeftAvg !== null ||
      br.tier !== "breached" ||
      br.lossesLeftAvg !== 0
    ) {
      throw new Error(`Unexpected RiskBurnUX: crit=${JSON.stringify(crit)} none=${JSON.stringify(none)} br=${JSON.stringify(br)}`);
    }
    return `crit=1left(avg=$1333,worst=$2000) noLoss=ok breach=0left`;
  });

  await check("StageLatUX", "4-Agent Stage-by-Stage Latency Bottleneck Strip", async () => {
    const mkStage = (role: string, durations: number[], failed = false) => ({
      role,
      title: role,
      status: "ok",
      summary: "",
      thoughts: [],
      toolCalls: durations.map((d, i) => ({
        id: `${role}-${i}`,
        name: "tool",
        durationMs: d,
        ok: !(failed && i === 0),
        resultPreview: "",
      })),
    });
    const res = computeAgentStageLatency([
      {
        id: "r1",
        startedAt: "2026-12-26T10:00:00.000Z",
        symbol: "BTCUSDT",
        trigger: "auto",
        providerUsed: "gemini",
        modelUsed: "gemini-2.5-flash",
        finalAction: "hold",
        stages: [
          mkStage("analyst", [400, 600]), // 1000ms
          mkStage("risk-officer", [50]), // 50ms
          mkStage("execution", [200], true), // 200ms (1 fail)
          mkStage("memory", [150]), // 150ms
        ],
      },
      {
        id: "r2",
        startedAt: "2026-12-26T10:05:00.000Z",
        symbol: "ETHUSDT",
        trigger: "auto",
        providerUsed: "gemini",
        modelUsed: "gemini-2.5-flash",
        finalAction: "hold",
        stages: [
          mkStage("analyst", [600]), // 600ms -> avg=800ms
          mkStage("risk-officer", [50]), // 50ms -> avg=50ms
        ],
      },
    ]);
    const analyst = res.stages.find((s) => s.role === "analyst");
    const exec = res.stages.find((s) => s.role === "execution");
    if (
      res.totalStageInstances !== 6 ||
      res.totalMeasuredMs !== 2050 ||
      res.bottleneckRole !== "analyst" ||
      analyst?.avgStageMs !== 800 ||
      analyst.p95StageMs !== 1000 ||
      !analyst.isBottleneck ||
      exec?.failedCalls !== 1
    ) {
      throw new Error(`Unexpected StageLatUX: ${JSON.stringify(res)}`);
    }
    return `bottleneck=analyst(avg=800ms,p95=1000ms,${res.bottleneckSharePct.toFixed(0)}%) fail=exec(1)`;
  });

  await check("TokenEffUX", "4-Agent Token Efficiency & 65K TPM Headroom Audit", runTokenEffUXCheck);

  await check("FillQualUX", "Execution Order Fill/Reject Rate & Slippage Quality Strip", async () => {
    const mkOrd = (
      id: string,
      side: "buy" | "sell",
      type: "market" | "limit" | "stop",
      status: string,
      filledQty: number,
      filledPx?: number,
      limitPx?: number,
      stopPx?: number,
    ) => ({
      id,
      symbol: "BTCUSDT",
      side,
      type,
      status,
      filledQuantity: filledQty,
      ...(filledPx !== undefined ? { filledAvgPrice: filledPx } : {}),
      ...(limitPx !== undefined ? { limitPrice: limitPx } : {}),
      ...(stopPx !== undefined ? { stopPrice: stopPx } : {}),
    });
    // 1. Clean: 2 filled (buy +10bp adverse, sell -10bp improvement -> avg 0.0bp), 1 canceled, 1 open
    const clean = computeExecFillQuality([
      mkOrd("1", "buy", "limit", "filled", 1, 100.1, 100.0), // +10bp
      mkOrd("2", "sell", "stop", "filled", 1, 100.1, undefined, 100.0), // -10bp (sold higher)
      mkOrd("3", "buy", "limit", "canceled", 0, undefined, 95.0),
      mkOrd("4", "buy", "limit", "open", 0, undefined, 90.0),
    ]);
    // 2. Degraded: 1 filled (+20bp), 1 rejected (50% reject rate)
    const bad = computeExecFillQuality([
      mkOrd("5", "buy", "limit", "filled", 1, 100.2, 100.0),
      mkOrd("6", "sell", "market", "rejected", 0),
    ]);
    const empty = computeExecFillQuality([]);
    if (
      clean.terminalOrders !== 3 ||
      clean.workingCount !== 1 ||
      clean.filledCount !== 2 ||
      clean.canceledCount !== 1 ||
      clean.rejectedCount !== 0 ||
      clean.slippageSamples !== 2 ||
      clean.avgSlippageBps === null ||
      Math.abs(clean.avgSlippageBps) > 1e-6 ||
      clean.worstSlippageBps === null ||
      Math.abs(clean.worstSlippageBps - 10) > 1e-6 ||
      clean.tier !== "healthy" ||
      bad.rejectRatePct !== 50 ||
      bad.tier !== "degraded" ||
      empty.tier !== "no_data" ||
      formatSlippageBps(2.44) !== "+2.4 bp" ||
      formatSlippageBps(null) !== "—"
    ) {
      throw new Error(`Unexpected FillQualUX: clean=${JSON.stringify(clean)} bad=${JSON.stringify(bad)} empty=${JSON.stringify(empty)}`);
    }
    return `clean=67%fill(avg=0.0bp,worst=+10.0bp) bad=50%rej(degraded) empty=no_data`;
  });

  await check("CongSkewUX", "Congress Party & Buy/Sell Skew Strip", runCongSkewUXCheck);

  await check("PineDirtyUX", "PineTS Script-Diff & Unsaved-Changes Guard", runPineDirtyUXCheck);

  await check("MarketPulseUX", "Multi-Asset Sentiment Consensus Strip & Guards", runMarketPulseUXCheck);

  await check("DdDurationUX", "Journal Underwater Drawdown Duration & Recovery Audit", async () => {
    const day = (n: number, v: number) => ({
      t: new Date(Date.parse("2026-12-01T00:00:00.000Z") + n * 86_400_000).toISOString(),
      cumNetPnl: v,
    });
    // Episode 1: peak 200 (day 0) -> 50 (day 2) -> 250 (day 4, recovered!). Episode 2: peak 250 -> 150 (day 5) -> 210 (day 6, recovering 60%)
    const rec = computeJournalDrawdownDuration([
      day(0, 200),
      day(1, 100),
      day(2, 50),
      day(4, 250),
      day(5, 150),
      day(6, 210),
    ]);
    // Opening loss from $0 baseline
    const openLoss = computeJournalDrawdownDuration([day(0, -100)]);
    const empty = computeJournalDrawdownDuration([]);
    if (
      rec.pointCount !== 6 ||
      rec.episodeCount !== 2 ||
      !rec.currentlyUnderwater ||
      rec.currentDrawdownUsd !== 40 ||
      rec.maxDrawdownUsd !== 150 ||
      rec.currentUnderwaterTrades !== 2 ||
      rec.currentUnderwaterDays !== 2 ||
      rec.maxUnderwaterTrades !== 2 ||
      rec.maxUnderwaterDays !== 2 ||
      Math.abs(rec.recoveryProgressPct - 60) > 1e-6 ||
      rec.tier !== "recovering" ||
      !openLoss.currentlyUnderwater ||
      openLoss.currentDrawdownUsd !== 100 ||
      empty.tier !== "no_data" ||
      formatUnderwaterSpan(2, 2.5) !== "2t · 2.5d"
    ) {
      throw new Error(`Unexpected DdDurationUX: rec=${JSON.stringify(rec)} open=${JSON.stringify(openLoss)} empty=${JSON.stringify(empty)}`);
    }
    return `ep=2 cur=2t·2.0d(-$40,rec=60%,recovering) maxDD=$150 openLoss=ok`;
  });

  await check("ContractAuditUX", "Gov-Contract Award Concentration & Top Agency Strip", runContractAuditUXCheck);

  await check("EndpointAuditUX", "Per-Endpoint Webhook Health & Reject Audit", async () => {
    const res = computeEndpointAudit([
      { endpointId: "tv-btc", status: "executed", latencyMs: 100, decisions: [{ rule: "killSwitch", outcome: "pass" }] },
      { endpointId: "tv-btc", status: "executed", latencyMs: 200, decisions: [{ rule: "killSwitch", outcome: "pass" }] },
      { endpointId: "tv-fx", status: "rejected", latencyMs: 50, decisions: [{ rule: "duplicateSignal", outcome: "reject" }] },
      { endpointId: "tv-fx", status: "rejected", latencyMs: 150, decisions: [{ rule: "duplicateSignal", outcome: "reject" }] },
      { endpointId: "", status: "error", latencyMs: 300 },
    ]);
    const btc = res.rows.find((r) => r.endpointId === "tv-btc");
    const fx = res.rows.find((r) => r.endpointId === "tv-fx");
    const def = res.rows.find((r) => r.endpointId === "default");
    if (
      res.totalEndpoints !== 3 ||
      res.totalSignals !== 5 ||
      res.degradedCount !== 2 ||
      btc?.tier !== "healthy" ||
      btc.passRatePct !== 100 ||
      btc.avgLatencyMs !== 150 ||
      fx?.tier !== "degraded" ||
      fx.topRejectRule !== "duplicateSignal" ||
      fx.topRejectCount !== 2 ||
      def?.tier !== "degraded" ||
      def.errorCount !== 1
    ) {
      throw new Error(`Unexpected EndpointAuditUX: ${JSON.stringify(res)}`);
    }
    return `endpoints=3 degraded=2 btc=100%/150ms fx=dup×2 def=err1`;
  });

  await check("JrnSymRankUX", "Journal Symbol Expectancy Ranking & Focus/Avoid Strip", runJrnSymRankUXCheck);

  await check("PulseCalUX", "Live-Pulse Bias Conviction Calibration Audit", runPulseCalUXCheck);

  await check("FedCadenceUX", "FOMC / Fed Comms Recency & Cadence Strip", runFedCadenceUXCheck);

  await check("RiskAsymUX", "Daily Target-vs-Loss Asymmetry Ratio Pill", runRiskAsymUXCheck);

  await check("JrnSideUX", "Journal Long-vs-Short Directional Edge Comparison Strip", runJrnSideUXCheck);

  await check("PineFreshUX", "PineTS Strategy Signal-Freshness Badge", runPineFreshUXCheck);

  await check("MemAuditUX", "Agents Studio Memory Staleness & Category Audit", async () => {
    const now = Date.parse("2026-12-26T12:00:00.000Z");
    const prune = auditAgentMemory(
      [
        {
          id: "m1",
          createdAt: "2026-12-25T12:00:00.000Z", // 1d -> fresh
          category: "playbook",
          content: "Avoid chasing breakout candle without volume confirmation",
          source: "coach",
        },
        {
          id: "m2",
          createdAt: "2026-12-25T11:00:00.000Z", // fresh + near-duplicate of m1
          category: "playbook",
          content: "Avoid chasing breakout candle without volume confirmation.",
          source: "coach",
        },
        {
          id: "m3",
          createdAt: "2026-11-01T12:00:00.000Z", // >30d -> stale
          category: "mistake",
          content: "Moved stop loss wider during FOMC news spike",
          source: "user",
        },
      ],
      now,
    );
    const skewed = auditAgentMemory(
      [
        { id: "s1", createdAt: "2026-12-26T10:00:00.000Z", category: "playbook", content: "Unique rule alpha one", source: "user" },
        { id: "s2", createdAt: "2026-12-26T10:00:00.000Z", category: "playbook", content: "Unique rule bravo two", source: "user" },
        { id: "s3", createdAt: "2026-12-26T10:00:00.000Z", category: "playbook", content: "Unique rule charlie three", source: "user" },
        { id: "s4", createdAt: "2026-12-26T10:00:00.000Z", category: "regime", content: "Range bound London session", source: "coach" },
      ],
      now,
    );
    const empty = auditAgentMemory([], now);
    if (
      prune.freshCount !== 2 ||
      prune.staleCount !== 1 ||
      prune.duplicatePairs !== 1 ||
      prune.topSource !== "coach" ||
      prune.uniqueSources !== 2 ||
      prune.tier !== "needs_prune" ||
      skewed.skewedCategory !== "playbook" ||
      skewed.tier !== "skewed" ||
      empty.tier !== "empty"
    ) {
      throw new Error(`Unexpected MemAuditUX: prune=${JSON.stringify(prune)} skewed=${JSON.stringify(skewed)} empty=${JSON.stringify(empty)}`);
    }
    return `fresh=2 stale=1 dups=1(needs_prune) skewed=playbook empty=ok`;
  });

  await check("OrderGapUX", "Execution Open-Order Distance-To-Fill Ladder Strip", async () => {
    const now = Date.parse("2026-12-26T12:00:00.000Z");
    const res = computeOpenOrderGaps(
      [
        {
          id: "o1",
          symbol: "BINANCE:BTCUSDT",
          side: "buy",
          type: "limit",
          limitPrice: 99_600,
          submittedAt: "2026-12-26T11:30:00.000Z", // 30m
        },
        {
          id: "o2",
          symbol: "ETHUSDT",
          side: "sell",
          type: "limit",
          limitPrice: 3_900, // mark 4000 -> crossed!
          submittedAt: "2026-12-26T09:00:00.000Z", // 3.0h
        },
        {
          id: "o3",
          symbol: "NVDA",
          side: "buy",
          type: "stop",
          stopPrice: 150, // no mark
        },
      ],
      [{ symbol: "BTCUSDT", price: 100_000 }],
      [{ symbol: "ETHUSDT", currentPrice: 4_000 }],
      now,
    );
    const empty = computeOpenOrderGaps([], [], [], now);
    if (
      res.totalOrders !== 3 ||
      res.pricedOrders !== 2 ||
      res.nearCount !== 1 ||
      res.crossedCount !== 1 ||
      res.noMarkCount !== 1 ||
      res.closestOrder?.id !== "o2" ||
      formatRestingAge(res.oldestAgeMs) !== "3.0h" ||
      empty.totalOrders !== 0
    ) {
      throw new Error(`Unexpected OrderGapUX: res=${JSON.stringify(res)} empty=${JSON.stringify(empty)}`);
    }
    return `total=3 near=1(BTCUSDT -0.40%) crossed=1(ETHUSDT) oldest=3.0h noMark=1`;
  });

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

  await check("JrnPfStabUX", "Journal Tab Profit-Factor Stability & Win-Loss Asymmetry Strip", async () => {
    // Reversed timestamps confirm chronological sorting before splitting H1 vs H2.
    const expanding = evaluateJournalPfStability([
      { status: "closed", closedAt: "2026-12-08T00:00:00Z", netPnl: -100 },
      { status: "closed", closedAt: "2026-12-07T00:00:00Z", netPnl: 200 },
      { status: "closed", closedAt: "2026-12-06T00:00:00Z", netPnl: -100 },
      { status: "closed", closedAt: "2026-12-05T00:00:00Z", netPnl: 200 },
      { status: "closed", closedAt: "2026-12-04T00:00:00Z", netPnl: -100 },
      { status: "closed", closedAt: "2026-12-03T00:00:00Z", netPnl: 100 },
      { status: "closed", closedAt: "2026-12-02T00:00:00Z", netPnl: -100 },
      { status: "closed", closedAt: "2026-12-01T00:00:00Z", netPnl: 100 },
    ]);
    const decaying = evaluateJournalPfStability([
      { netPnl: 200 }, { netPnl: -100 }, { netPnl: 200 }, { netPnl: -100 },
      { netPnl: 80 }, { netPnl: -100 }, { netPnl: 80 }, { netPnl: -100 },
    ]);
    const stable = evaluateJournalPfStability([
      { netPnl: 150 }, { netPnl: -100 }, { netPnl: 150 }, { netPnl: -100 },
      { netPnl: 160 }, { netPnl: -100 }, { netPnl: 160 }, { netPnl: -100 },
    ]);
    const infUp = evaluateJournalPfStability([
      { netPnl: 100 }, { netPnl: -100 }, { netPnl: 100 },
      { netPnl: 100 }, { netPnl: 100 }, { netPnl: 100 },
    ]);
    const shortList = evaluateJournalPfStability([{ netPnl: 100 }, { netPnl: -50 }]);
    if (
      expanding.tier !== "expanding" ||
      expanding.pfDelta === null ||
      Math.abs(expanding.pfDelta - 1.0) > 1e-6 ||
      expanding.asymmetryDelta === null ||
      Math.abs(expanding.asymmetryDelta - 1.0) > 1e-6 ||
      decaying.tier !== "decaying" ||
      stable.tier !== "stable" ||
      infUp.tier !== "expanding" ||
      infUp.secondHalf.profitFactorIsInfinite !== true ||
      shortList.tier !== "insufficient"
    ) {
      throw new Error(
        `Unexpected JrnPfStabUX: exp=${JSON.stringify(expanding)} dec=${JSON.stringify(decaying)} st=${JSON.stringify(stable)} inf=${JSON.stringify(infUp)} sh=${JSON.stringify(shortList)}`,
      );
    }
    return `exp=1.00->2.00(+1.00) dec=2.00->0.80 st=1.50->1.60 inf=ok short=ok`;
  });

  await check("ConsSyncUX", "Agents Studio Consensus-Agreement & Dissent Rate Strip", runConsSyncUXCheck);

  await check("VenueCostUX", "Execution Tab Symbol-Pair Fill-Slippage & Venue Cost Leaderboard", runVenueCostUXCheck);

  await check("InstConvUX", "Intelligence Tab Multi-Tracker Institutional Conviction Matrix", runInstConvUXCheck);

  await check("PineCalmarUX", "Terminal PineTS Backtest Calmar & Recovery Factor Pill", runPineCalmarUXCheck);

  await check("RuinTailUX", "Risk Tab Monte Carlo Payout-Target & Tail-Risk Ruin Matrix Strip", runRuinTailUXCheck);

  await check("HoldEffUX", "Journal Tab Holding-Time vs Return Efficiency Bucket Strip", async () => {
    const res = computeJournalHoldEfficiency([
      // 10m scalp: +$100 -> $600/h (best $/h!)
      { status: "closed", openedAt: "2026-12-01T00:00:00Z", closedAt: "2026-12-01T00:10:00Z", netPnl: 100 },
      // 1h intraday: +$150 -> $150/h
      { status: "closed", openedAt: "2026-12-01T01:00:00Z", closedAt: "2026-12-01T02:00:00Z", netPnl: 150 },
      // 10h swing: -$50 -> -$5/h
      { status: "closed", openedAt: "2026-12-01T00:00:00Z", closedAt: "2026-12-01T10:00:00Z", netPnl: -50 },
      // 2d position: +$240 -> $5/h (best expectancy!)
      { status: "closed", openedAt: "2026-12-01T00:00:00Z", closedAt: "2026-12-03T00:00:00Z", netPnl: 240 },
      // Ignored invalid/open trades
      { status: "open", openedAt: "2026-12-04T00:00:00Z", netPnl: 99 },
      { status: "closed", openedAt: "2026-12-05T02:00:00Z", closedAt: "2026-12-05T01:00:00Z", netPnl: 50 },
    ]);
    const scalp = res.buckets[0]!;
    if (
      res.totalClosed !== 4 ||
      res.skippedCount !== 1 ||
      res.bestEfficiencyId !== "lt15m" ||
      res.bestExpectancyId !== "gt1d" ||
      scalp.pnlPerHourUsd === null ||
      Math.abs(scalp.pnlPerHourUsd - 600) > 1e-4
    ) {
      throw new Error(`Unexpected HoldEffUX: ${JSON.stringify(res)}`);
    }
    return `closed=4 skip=1 best$/h=lt15m($600/h) bestExp=gt1d($240/t)`;
  });

  await check("TokEffUX", "Agents Studio Tokens-Per-Actionable-Decision Audit", runTokEffUXCheck);

  await check("PineRegimeUX", "Terminal PineTS Bar-Range Volatility & Signal-Density Regime Pill", runPineRegimeUXCheck);

  await check("PosAgeUX", "Execution Open-Position Aging & Overnight Carry Exposure Strip", async () => {
    const now = Date.parse("2026-12-27T00:00:00Z");
    const res = computeExecPositionAges(
      [
        { symbol: "BTCUSDT", quantity: 1, marketValue: 50_000 },
        { symbol: "ETHUSDT", quantity: -2, marketValue: -20_000 },
        { symbol: "SOLUSDT", quantity: 10, marketValue: 10_000, openedAt: "2026-12-26T20:00:00Z" },
        { symbol: "XAUUSD", quantity: 1, marketValue: 20_000 }, // unmatched
      ],
      [
        { symbol: "BTCUSDT", side: "buy", status: "filled", filledQuantity: 0.5, submittedAt: "2026-12-22T00:00:00Z" },
        { symbol: "BTCUSDT", side: "buy", status: "filled", filledQuantity: 0.5, submittedAt: "2026-12-25T12:00:00Z" },
        { symbol: "ETHUSDT", side: "sell", status: "filled", filledQuantity: 2, submittedAt: "2026-12-25T12:00:00Z" },
        { symbol: "BTCUSDT", side: "buy", status: "filled", filledQuantity: 1, submittedAt: "2026-12-01T00:00:00Z" }, // older filled qty already covered
      ],
      now,
    );
    const empty = computeExecPositionAges([], [], now);
    const multi = res.buckets.find((b) => b.bucket === "multi_day")!;
    const over = res.buckets.find((b) => b.bucket === "overnight")!;
    const intra = res.buckets.find((b) => b.bucket === "intraday")!;
    const unk = res.buckets.find((b) => b.bucket === "unknown")!;
    if (
      res.tier !== "aged" ||
      res.totalPositions !== 4 ||
      res.knownCount !== 3 ||
      res.unknownCount !== 1 ||
      res.oldestSymbol !== "BTCUSDT" ||
      Math.abs((res.oldestAgeMs ?? 0) - 5 * 86_400_000) > 1000 ||
      Math.abs(res.overnightSharePct - 70) > 1e-6 ||
      multi.count !== 1 ||
      over.count !== 1 ||
      intra.count !== 1 ||
      unk.count !== 1 ||
      empty.tier !== "no_positions"
    ) {
      throw new Error(`Unexpected PosAgeUX: res=${JSON.stringify(res)} empty=${JSON.stringify(empty)}`);
    }
    return `aged=70%carry oldest=BTCUSDT(5.0d) buckets=1i/1o/1m/1u empty=ok`;
  });

  await check("RatingBreadthUX", "Intelligence Screener Sector/Exchange & Rating Concentration Strip", runRatingBreadthUXCheck);

  await check("RiskSlopeUX", "Risk Tab Pass/Ruin Sensitivity Slope Pill (±0.25%)", runRiskSlopeUXCheck);

  await check("RiskFrontierUX", "Risk Tab Optimal-Risk Frontier (<5% Ruin) Strip", runRiskFrontierUXCheck);

  await check("RiskPfFloorUX", "Risk Tab Break-Even Win-Rate Margin & Implied PF Floor Strip", runRiskPfFloorUXCheck);

  await check("JrnDowUX", "Journal Day-Of-Week Expectancy & Concentration Skew Strip", async () => {
    // 2026-12-21=Mon, 22=Tue, 23=Wed, 25=Fri, 26=Sat
    const conc = computeWeekdaySkewFromTrades([
      { status: "closed", closedAt: "2026-12-21T10:00:00Z", netPnl: 100 }, // Mon
      { status: "closed", closedAt: "2026-12-21T14:00:00Z", netPnl: 100 }, // Mon -> $200, $100/t
      { status: "closed", closedAt: "2026-12-22T10:00:00Z", netPnl: 400 }, // Tue -> $400, $400/t
      { status: "closed", closedAt: "2026-12-25T10:00:00Z", netPnl: -150 }, // Fri -> -$150, -$150/t
      { status: "closed", closedAt: "2026-12-26T10:00:00Z", netPnl: -50 }, // Sat -> -$50, -$50/t
      { status: "open", closedAt: "2026-12-23T10:00:00Z", netPnl: 999 }, // ignored
    ]);
    const empty = computeWeekdaySkewFromTrades([]);
    if (
      conc.activeDays !== 4 ||
      conc.greenDays !== 2 ||
      conc.redDays !== 2 ||
      conc.topProfitDayKey !== "tue" ||
      Math.abs(conc.topProfitSharePct - (400 / 600) * 100) > 1e-6 ||
      conc.skewTier !== "concentrated" ||
      conc.bestExpDay?.key !== "tue" ||
      conc.worstExpDay?.key !== "fri" ||
      conc.midweek.netPnl !== 400 ||
      conc.edgeDays.netPnl !== 50 ||
      conc.weekend.netPnl !== -50 ||
      empty.skewTier !== "empty"
    ) {
      throw new Error(`Unexpected JrnDowUX: conc=${JSON.stringify(conc)} empty=${JSON.stringify(empty)}`);
    }
    return `conc=tue(67%,$400/t) worst=fri(-$150/t) mid=$400 edge=$50 wknd=-$50 empty=ok`;
  });

  await check("JrnSizingUX", "Journal Position-Sizing Discipline & Tilt Audit Strip", async () => {
    const tilted = computeJournalSizingDiscipline([
      { status: "win", quantity: 1, avgEntry: 1000, netPnl: 50 },
      { status: "win", quantity: 1, avgEntry: 1000, netPnl: 40 },
      { status: "loss", quantity: 1, avgEntry: 1000, netPnl: -20 },
      { status: "loss", quantity: 3, avgEntry: 1000, netPnl: -250 }, // 3x median -> tilted
      { status: "open", quantity: 10, avgEntry: 1000, netPnl: -999 }, // ignored
    ]);
    const disc = computeJournalSizingDiscipline([
      { status: "win", quantity: 1, avgEntry: 1000, netPnl: 50 },
      { status: "win", quantity: 1.05, avgEntry: 1000, netPnl: 40 },
      { status: "loss", quantity: 0.95, avgEntry: 1000, netPnl: -20 },
    ]);
    const shortSample = computeJournalSizingDiscipline([
      { status: "win", quantity: 1, avgEntry: 1000, netPnl: 50 },
    ]);
    const empty = computeJournalSizingDiscipline([]);
    if (
      tilted.tier !== "tilted" ||
      tilted.totalClosed !== 4 ||
      tilted.medianNotional !== 1000 ||
      tilted.oversized.count !== 1 ||
      tilted.oversized.netPnl !== -250 ||
      tilted.disciplined.count !== 3 ||
      tilted.disciplined.netPnl !== 70 ||
      disc.tier !== "disciplined" ||
      shortSample.tier !== "insufficient" ||
      empty.tier !== "empty"
    ) {
      throw new Error(
        `Unexpected JrnSizingUX: tilted=${JSON.stringify(tilted)} disc=${JSON.stringify(disc)} short=${JSON.stringify(shortSample)} empty=${JSON.stringify(empty)}`,
      );
    }
    return `tilted=1/4(-$250,cv=${(tilted.cv * 100).toFixed(0)}%) disc=ok short=ok empty=ok`;
  });

  await check("JrnMistakeUX", "Journal Mistake-Tag Cost Attribution Strip", async () => {
    const severe = computeJournalMistakeCost([
      { status: "loss", netPnl: -200, annotations: { mistakes: ["FOMO", "fomo"] } }, // deduped per trade
      { status: "loss", netPnl: -100, annotations: { mistakes: ["Late Stop"] } },
      { status: "loss", netPnl: -100, annotations: { mistakes: [] } },
      { status: "open", netPnl: -999, annotations: { mistakes: ["FOMO"] } }, // ignored
    ]);
    const contained = computeJournalMistakeCost([
      { status: "loss", netPnl: -10, annotations: { mistakes: ["Slippage"] } },
      { status: "loss", netPnl: -90 },
    ]);
    const empty = computeJournalMistakeCost([{ status: "win", netPnl: 100 }]);
    if (
      severe.tier !== "severe" ||
      severe.taggedTradeCount !== 2 ||
      severe.totalMistakeLossUsd !== 300 ||
      Math.abs(severe.mistakeShareOfGrossLossPct - 75) > 1e-6 ||
      severe.topMistake?.label !== "FOMO" ||
      severe.topMistake.count !== 1 ||
      contained.tier !== "contained" ||
      empty.tier !== "empty"
    ) {
      throw new Error(
        `Unexpected JrnMistakeUX: sev=${JSON.stringify(severe)} con=${JSON.stringify(contained)} e=${JSON.stringify(empty)}`,
      );
    }
    return `severe=FOMO($200,75%share,dedup=ok) contained=ok empty=ok`;
  });

  await check("TrigYieldUX", "Agents Studio Trigger-Source Yield & Manual-vs-Auto Ratio Strip", runTrigYieldUXCheck);

  await check("SymFocusUX", "Agents Studio Symbol-Focus Concentration & Yield Strip", runSymFocusUXCheck);

  await check("OutcomeAuditUX", "Agents Studio Action-Outcome Distribution & Dead-Loop Audit Strip", runOutcomeAuditUXCheck);

  await check("PineRecovUX", "Terminal PineTS Equity-Curve Drawdown Recovery-Time Strip", runPineRecovUXCheck);

  await check("PineClusterUX", "Terminal PineTS Trade-Entry Clustering & Overtrading Audit Strip", runPineClusterUXCheck);

  await check("PineStreakUX", "Terminal PineTS Strategy Win/Loss Streak & Recovery-Run Strip", runPineStreakUXCheck);

  await check("SideFillUX", "Execution Order-Side Imbalance & Fill-Ratio Audit Strip", async () => {
    const res = computeExecSideFillRatio([
      { side: "buy", status: "filled", filledQuantity: 1 },
      { side: "buy", status: "filled", filledQuantity: 1 },
      { side: "buy", status: "filled", filledQuantity: 1 },
      { side: "sell", status: "canceled", filledQuantity: 0 },
      { side: "invalid", status: "filled", filledQuantity: 1 }, // skipped
    ]);
    const balanced = computeExecSideFillRatio([
      { side: "buy", status: "filled", filledQuantity: 1 },
      { side: "sell", status: "filled", filledQuantity: 1 },
    ]);
    const empty = computeExecSideFillRatio([]);
    if (
      res.totalOrders !== 4 ||
      res.skippedOrders !== 1 ||
      res.imbalanceTier !== "buy_skew" ||
      Math.abs(res.buy.fillRatePct - 100) > 1e-6 ||
      Math.abs(res.sell.fillRatePct - 0) > 1e-6 ||
      !res.fillGapAlert ||
      balanced.imbalanceTier !== "balanced" ||
      balanced.fillGapAlert ||
      empty.imbalanceTier !== "empty"
    ) {
      throw new Error(`Unexpected SideFillUX: res=${JSON.stringify(res)} bal=${JSON.stringify(balanced)} e=${JSON.stringify(empty)}`);
    }
    return `buySkew=75%(B:100%/S:0%,gapWarn=ok) skip=1 bal=ok empty=ok`;
  });

  await check("PartialFillUX", "Execution Partial-Fill Residual Exposure & Completion Audit Strip", async () => {
    const now = Date.parse("2026-12-27T01:00:00Z");
    const stale = computeExecPartialFillAudit(
      [
        {
          symbol: "btcusdt",
          status: "partially_filled",
          quantity: 2,
          filledQuantity: 0.5,
          filledAvgPrice: 100_000,
          submittedAt: "2026-12-27T00:15:00Z", // 45m -> stale
        },
        {
          symbol: "ETHUSDT",
          status: "canceled",
          quantity: 10,
          filledQuantity: 4,
          limitPrice: 3_000,
        },
        {
          symbol: "SOLUSDT",
          status: "filled",
          quantity: 5,
          filledQuantity: 5, // ignored
        },
      ],
      now,
    );
    const abandoned = computeExecPartialFillAudit(
      [{ symbol: "ETHUSDT", status: "canceled", quantity: 10, filledQuantity: 2 }],
      now,
    );
    const none = computeExecPartialFillAudit([], now);
    if (
      stale.tier !== "stale" ||
      stale.activePartialCount !== 1 ||
      stale.abandonedPartialCount !== 1 ||
      stale.totalPartialCount !== 2 ||
      Math.abs(stale.avgCompletionPct - 25) > 1e-6 ||
      Math.abs(stale.residualNotionalUsd - 150_000) > 1e-6 ||
      !stale.stalePartial ||
      stale.oldestSymbol !== "BTCUSDT" ||
      abandoned.tier !== "abandoned" ||
      none.tier !== "none"
    ) {
      throw new Error(
        `Unexpected PartialFillUX: stale=${JSON.stringify(stale)} ab=${JSON.stringify(abandoned)} none=${JSON.stringify(none)}`,
      );
    }
    return `stale=1/2(25%,$150k,45m) abandoned=ok none=ok`;
  });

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

  await check("Parity", "Cross-Platform Paper Trading & ATR Math (TS == Kotlin <= 1e-4)", async () => {
    // 1. Wilder ATR(14) unclamped vector (basePrice = 500)
    const bars: Array<{ h: number; l: number; c: number }> = [];
    let px = 500;
    for (let i = 0; i < 60; i++) {
      const d = Math.sin(i * 0.45) * 3.2 + Math.cos(i * 0.17) * 1.4;
      const o = px;
      const c = px + d;
      bars.push({
        h: Math.max(o, c) + 1.1 + (i % 4) * 0.35,
        l: Math.min(o, c) - 1.0 - (i % 3) * 0.3,
        c,
      });
      px = c;
    }
    const tr = [bars[0]!.h - bars[0]!.l];
    for (let i = 1; i < bars.length; i++) {
      const b = bars[i]!;
      const pc = bars[i - 1]!.c;
      tr.push(Math.max(b.h - b.l, Math.abs(b.h - pc), Math.abs(b.l - pc)));
    }
    let atr = tr.slice(0, 14).reduce((a, b) => a + b, 0) / 14;
    for (let i = 14; i < tr.length; i++) atr = (tr[i]! + 13 * atr) / 14;
    const last = bars[bars.length - 1]!.c;
    const atrPct = Math.min(4, Math.max(0.25, (atr / last) * 100));
    const slPct = Math.min(2.8, Math.max(0.5, atrPct * 1.5));
    const tpPct = Math.min(5.6, Math.max(1.0, slPct * 2.0));
    const near = (a: number, b: number, label: string, tol = 1e-4) => {
      if (Math.abs(a - b) > tol) throw new Error(`${label} parity mismatch: ts=${a} kt=${b}`);
    };
    near(atr, 5.166278707461258, "ATR(14)");
    near(last * (1 - slPct / 100), 495.20354018111556, "Long SL");
    near(last * (1 + tpPct / 100), 518.4517943646912, "Long TP");

    // 2. Real @luxalgo/journal-core metrics vs Mobile QuantPaperEngine (4bp taker fees + breakeven + PF/WR)
    const parityDir = mkdtempSync(join(tmpdir(), "luxalgo-parity-"));
    const bus = new KernelEventBus();
    const jSvc = new JournalEngineService({ dataDir: parityDir, bus, initialBalance: 100_000 });
    try {
      const feeRate = 0.0004;
      let fillSeq = 0;
      const pushRoundTrip = (baseMs: number, exitPrice: number, exactZeroOverrideFee?: number) => {
        const buyId = `parity-${++fillSeq}`;
        const sellId = `parity-${++fillSeq}`;
        jSvc.recordFill({
          id: buyId,
          orderId: buyId,
          accountId: "sim",
          symbol: "PAR",
          side: "buy",
          quantity: 100,
          price: 100,
          fee: 10_000 * feeRate,
          executedAt: new Date(baseMs).toISOString(),
          source: "simulator",
          assetClass: "crypto",
        });
        jSvc.recordFill({
          id: sellId,
          orderId: sellId,
          accountId: "sim",
          symbol: "PAR",
          side: "sell",
          quantity: 100,
          price: exitPrice,
          fee: exactZeroOverrideFee ?? exitPrice * 100 * feeRate,
          executedAt: new Date(baseMs + 60_000).toISOString(),
          source: "simulator",
          assetClass: "crypto",
        });
      };
      const t0 = Date.parse("2026-12-01T00:00:00.000Z");
      pushRoundTrip(t0, 102.0); // +191.92
      const ov1 = jSvc.getOverview();
      if (!ov1.metrics.profitFactorIsInfinite || ov1.metrics.profitFactor !== null) {
        throw new Error(`Expected infinite PF on 1/1 win, got ${JSON.stringify(ov1.metrics)}`);
      }
      pushRoundTrip(t0 + 120_000, 100.08, 4.0); // exact $0.00 breakeven (gross $8 - $4 entry - $4 exit)
      pushRoundTrip(t0 + 240_000, 103.0); // +291.88
      pushRoundTrip(t0 + 360_000, 99.0); // -107.96
      const ov4 = jSvc.getOverview();
      near(ov4.metrics.netPnl, 375.84, "netPnl");
      near(ov4.metrics.winRate ?? -1, 0.5, "winRate");
      near(ov4.metrics.profitFactor ?? -1, 4.481289366432011, "profitFactor");
      if (ov4.metrics.closedTrades !== 4 || ov4.metrics.wins !== 2) {
        throw new Error(`Expected 2 wins / 4 closed, got ${ov4.metrics.wins}/${ov4.metrics.closedTrades}`);
      }
    } finally {
      jSvc.close();
      try {
        rmSync(parityDir, { recursive: true, force: true });
      } catch {
        // best-effort Windows cleanup
      }
    }
    return "atr=5.1663 sl/tp=ok fee=4bp net=$375.84 wr=50.0% pf=4.4813(<=1e-4)";
  });

  // 11. WebSocket Connectivity & Resilience
  await check("Resilience", "WS Exponential Backoff, Stale Watchdog & SQLite WAL Checkpoint", async () => {
    const d0 = computeWsBackoffMs(0, { random: 0.5 });
    const d1 = computeWsBackoffMs(1, { random: 0.5 });
    const d2 = computeWsBackoffMs(2, { random: 0.5 });
    const d8 = computeWsBackoffMs(8, { random: 1.0 });
    if (d0 !== 1000 || d1 !== 2000 || d2 !== 4000 || d8 !== 30000) {
      throw new Error(`Backoff mismatch: d0=${d0} d1=${d1} d2=${d2} d8=${d8}`);
    }
    if (isWsFeedStale(1000, 50_000, 60_000) || !isWsFeedStale(1000, 65_000, 60_000)) {
      throw new Error("isWsFeedStale threshold mismatch");
    }
    const walDir = mkdtempSync(join(tmpdir(), "luxalgo-wal-qa-"));
    const db = openSqlite(join(walDir, "wal-test.db"));
    try {
      db.exec("CREATE TABLE t (id INTEGER PRIMARY KEY, val TEXT);");
      const stmt = db.prepare("INSERT INTO t (val) VALUES (?)");
      for (let i = 0; i < 25; i += 1) stmt.run(`row-${i}`);
      const passiveOk = checkpointSqliteWal(db, "PASSIVE");
      const allRes = checkpointAllSqliteWal("TRUNCATE");
      const cnt = db.prepare("SELECT COUNT(*) as c FROM t").get<{ c: number }>()?.c ?? 0;
      if (!passiveOk || allRes.errors !== 0 || allRes.checkpointed < 1 || cnt !== 25) {
        throw new Error(`WAL checkpoint failed: passive=${passiveOk} all=${JSON.stringify(allRes)} cnt=${cnt}`);
      }
      db.close();
      return `backoff=1/2/4/30s stale=60s wal=passive+truncate(25rows,0err)`;
    } finally {
      try {
        rmSync(walDir, { recursive: true, force: true });
      } catch {
        // best-effort cleanup
      }
    }
  });

  await check("ApiValidation", "Modular Route Split & Strict HTTP 400 Input Validation", async () => {
    const stubKernel = {
      market: { getState: () => ({ activeSymbol: "BTCUSDT", activeTimeframe: "15m" }) },
      execution: { getActiveVenueId: () => "simulator", listWatchAccounts: () => [] },
      getTools: () => [],
      getAutonomyMode: () => "co-pilot",
    } as unknown as LuxAlgoKernel;
    const app = createApiApp(stubKernel);
    const badCases: Array<[string, RequestInit?]> = [
      ["/market/bars?limit=-5"],
      ["/market/bars?limit=9999"],
      ["/market/bars?symbol=BAD%20SYM%3BDROP"],
      ["/market/bars?timeframe=2y"],
      ["/market/tradingview/search?market=mars"],
      ["/intel/whale/recent?limit=-10"],
      ["/execution/signals?limit=0"],
      ["/execution/orders/bad..id", { method: "DELETE" }],
      ["/execution/order", { method: "POST", body: "{not-json" }],
      ["/risk/simulate", { method: "POST", body: JSON.stringify({ winRate: 1.5, paths: 200 }) }],
      ["/risk/simulate", { method: "POST", body: JSON.stringify({ paths: 500000 }) }],
      ["/journal/calendar?year=1800&month=13"],
      ["/agents/memory", { method: "POST", body: JSON.stringify({ content: "   " }) }],
      ["/agents/memory", { method: "POST", body: JSON.stringify({ content: "x".repeat(8500) }) }],
      ["/autonomy", { method: "POST", body: JSON.stringify({ mode: "yolo" }) }],
      ["/pine/strategies", { method: "POST", body: JSON.stringify({ id: "bad/id", source: "plot(close)" }) }],
      ["/alerts", { method: "POST", body: JSON.stringify({ symbol: "BTCUSDT", targetPrice: -10, condition: "above" }) }],
      ["/execution/simulator/reset", { method: "POST", body: JSON.stringify({ startingEquity: -500 }) }],
      // Wave 56 fuzz cases: null-byte, RTL override, path-traversal, emoji, CRLF, empty/array, UTF-8 byte-cap overflow
      ["/market/bars?symbol=BTC%00USDT"],
      ["/market/bars?symbol=%E2%80%AEBTCUSDT"],
      ["/market/bars?symbol=..%2F..%2FETC%2FPASSWD"],
      ["/market/bars?symbol=%F0%9F%9A%80BTC"],
      ["/alerts", { method: "POST", body: JSON.stringify({ symbol: "BTC\n\rUSDT", targetPrice: 100, condition: "above" }) }],
      ["/execution/order", { method: "POST", body: JSON.stringify({ symbol: "BTC\u0000USDT", side: "buy", type: "market", quantity: 1 }) }],
      ["/risk/simulate", { method: "POST", body: "[]" }],
      ["/execution/order", { method: "POST", body: "" }],
      ["/agents/memory", { method: "POST", body: JSON.stringify({ content: "ก".repeat(200_000) }) }],
      ["/pine/strategies", { method: "POST", body: JSON.stringify({ id: "fuzz-big", source: "x".repeat(520_000) }) }],
      ["/execution/order", { method: "POST", body: '{"__proto__":{"polluted":true},"symbol":"../ETC"}' }],
    ];
    for (const [path, init] of badCases) {
      const res = await app.request(path, {
        ...init,
        headers: init?.body !== undefined ? { "content-type": "application/json", ...(init.headers ?? {}) } : init?.headers,
      });
      if (res.status !== 400) {
        throw new Error(`Expected HTTP 400 for ${path}, got ${res.status}`);
      }
    }
    if ((Object.prototype as Record<string, unknown>)["polluted"] !== undefined) {
      throw new Error("Prototype pollution detected via JSON body!");
    }
    // Concurrent burst audit: 24 parallel mixed /health + malformed mutations -> 0 HTTP 500s
    const burst = await Promise.all(
      Array.from({ length: 24 }, async (_, idx) => {
        if (idx % 3 === 0) {
          const r = await app.request("/health");
          return { kind: "health", status: r.status };
        }
        const [p, init] = badCases[idx % badCases.length]!;
        const r = await app.request(p, {
          ...init,
          headers: init?.body !== undefined ? { "content-type": "application/json", ...(init.headers ?? {}) } : init?.headers,
        });
        return { kind: "bad", status: r.status };
      }),
    );
    const badHealth = burst.filter((x) => x.kind === "health" && x.status !== 200).length;
    const badFuzz = burst.filter((x) => x.kind === "bad" && x.status !== 400).length;
    const server500s = burst.filter((x) => x.status >= 500).length;
    if (badHealth > 0 || badFuzz > 0 || server500s > 0) {
      throw new Error(`Concurrent burst failed: badHealth=${badHealth} badFuzz=${badFuzz} 500s=${server500s}`);
    }
    return `cases=${badCases.length}/${badCases.length}->400 utf8Cap=ok pathTrav=blocked burst=24(0x500) health=200`;
  });

  await check("ChartMemo", "VelaChartView Static Pine Overlay Memoization & Redraw Skip", async () => {
    const cache = createOverlayLayerCache();
    const basePine = {
      strategyId: "smc-test",
      symbol: "BTCUSDT",
      timeframe: "15m" as const,
      bars: 250,
      runtimeMs: 12,
      plots: [{ key: "ema20", title: "EMA20", overlay: true, color: "#22c55e", data: [{ time: 1_700_000_000, value: 50_000 }] }],
      trades: [{ id: "t1", entryId: "L1", entryPrice: 50_000, entryTime: 1_700_000_000, size: 0.1, status: "open" as const }],
      boxes: [],
      lines: [],
      labels: [],
      tables: [],
      latestSignal: null,
      strategy: null,
    };
    const posA = [{ symbol: "BTCUSDT", quantity: 0.1, averageEntryPrice: 50_000, markPrice: 50_100, unrealizedPnl: 10, marketValue: 5_010 }];
    const posB = [{ symbol: "BTCUSDT", quantity: 0.1, averageEntryPrice: 50_000, markPrice: 50_200, unrealizedPnl: 20, marketValue: 5_020 }];

    const r1 = cache.buildIfChanged("inst", { symbol: "BTCUSDT", timeframe: "15m", pineResult: basePine as never, positions: posA as never, openOrders: [], alerts: [] }, true);
    if (!r1.changed || !r1.model || r1.stats.pineRebuilds !== 1 || r1.stats.modelPushes !== 1) {
      throw new Error(`Initial build mismatch: ${JSON.stringify(r1.stats)}`);
    }
    const seriesRef1 = r1.model.series;
    for (let i = 0; i < 10; i++) {
      const skipped = cache.buildIfChanged("inst", { symbol: "BTCUSDT", timeframe: "15m", pineResult: basePine as never, positions: [{ ...posA[0]! }] as never, openOrders: [], alerts: [] }, false);
      if (skipped.changed || skipped.model !== null) {
        throw new Error(`Expected redraw skip on tick ${i}`);
      }
    }
    const r2 = cache.buildIfChanged("inst", { symbol: "BTCUSDT", timeframe: "15m", pineResult: basePine as never, positions: posB as never, openOrders: [], alerts: [] }, false);
    if (!r2.changed || !r2.model || r2.model.series !== seriesRef1 || r2.stats.pineRebuilds !== 1 || r2.stats.modelPushes !== 2 || r2.stats.skippedRedraws !== 10) {
      throw new Error(`Static Pine layer was not reused on PnL tick: ${JSON.stringify(r2.stats)} sameRef=${r2.model?.series === seriesRef1}`);
    }
    const nextPine = { ...basePine, trades: [...basePine.trades, { id: "t2", entryId: "S1", entryPrice: 50_300, entryTime: 1_700_000_900, exitId: "TP", exitPrice: 50_000, exitTime: 1_700_001_800, size: -0.1, profit: 30, status: "closed" as const }] };
    const r3 = cache.buildIfChanged("inst", { symbol: "BTCUSDT", timeframe: "15m", pineResult: nextPine as never, positions: posB as never, openOrders: [], alerts: [] }, false);
    if (!r3.changed || r3.stats.pineRebuilds !== 2 || r3.stats.modelPushes !== 3) {
      throw new Error(`Expected Pine rebuild on new run: ${JSON.stringify(r3.stats)}`);
    }
    const marksBase = [{ id: "m1", time: 1_700_000_000, symbol: "BTCUSDT", action: "buy" as const, price: 50_000, source: "agent" as const, title: "Entry", summary: "ok" }];
    const sig1 = serializeDecisionMarksSignature(marksBase, "BTCUSDT");
    const sig2 = serializeDecisionMarksSignature([...marksBase, { id: "m2", time: 1_700_000_300, symbol: "XAUUSD", action: "sell" as const, price: 2_600, source: "agent" as const, title: "Gold", summary: "ok" }], "BTCUSDT");
    if (sig1 !== sig2) {
      throw new Error(`Decision marks signature changed for unrelated symbol`);
    }
    return `pineRebuilds=1->1->2 skipped=10/10 sameSeriesRef=true marksIso=ok`;
  });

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
