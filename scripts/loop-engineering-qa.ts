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
import { runConcurrentWalBurstAudit, runCrashRecoveryAudit, runSqliteWalFillAudit } from "./qa/execution-audit.js";
import { runLiveReconnectAndBargeInAudit } from "./qa/live-lifecycle-qa.js";
import { runEdgeStatsPresetAudit, runIntelPartialOutageAudit, runIntelSummaryAudit } from "./qa/intel-audit.js";
import { runKernelRestartIntegrityAudit } from "./qa/kernel-restart-audit.js";
import { runMarketCircuitBreakerAudit, runMarketStressMatrixAudit, runWsBackpressureAudit } from "./qa/market-audit.js";
import { runMcpProtocolAudit } from "./qa/mcp-audit.js";
import { runPineIsolationFuzzAudit } from "./qa/pine-audit.js";
import { runPineTsCacheSwitchAudit, runPineTsHeapAudit, runPineTsStrategyRotationAudit, runPineTsStressAudit } from "./qa/pinets-suite-audit.js";
import { runJournalCsvRoundTripAudit, runJournalEdgeScoreStabilityAudit, runJournalOverviewCheck, runRiskMonteCarloAudit, runRiskStateCheck } from "./qa/risk-journal-audit.js";
import { summarizeEngineHealth } from "../apps/terminal/web/src/diagnostics.js";
import type { SystemDiagnosticsView } from "../apps/terminal/web/src/types.js";
import { runApiValidationAudit, runChartMemoAudit, runCrossPlatformParityAudit, runWsResilienceAudit } from "./qa/system-parity-audit.js";
import { runAllUxAuditChecks } from "./qa/ux-check-registry.js";

import { runAlertsE2eAudit, runBackupE2eAudit } from "./qa/alerts-backup-e2e-audit.js";
import { runPineBuiltInAudit, runPineCrossTfMatrixAudit, runPineInvalidScriptAudit, runPineListAudit, runPineMarkerDeclutterAudit, runPineResultCacheAudit, runPineSmcV156Audit, runPineTearsheetSvgAudit } from "./qa/pinets-inline-audit.js";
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
    const baseMsg = err instanceof Error ? err.message : String(err);
    const causeObj = err instanceof Error ? (err as { cause?: unknown }).cause : undefined;
    const causeMsg = causeObj instanceof Error ? ` (${causeObj.message})` : causeObj ? ` (${String(causeObj)})` : "";
    const msg = `${baseMsg}${causeMsg}`;
    results.push({ name, category, ok: false, ms: Math.round(performance.now() - t0), detail: msg });
    console.error(`[FAIL] [${category}] ${name} (${Math.round(performance.now() - t0)}ms) — ${msg}`);
  }
}

async function getJson<T = Record<string, unknown>>(path: string, timeoutMs = 20_000): Promise<T> {
  for (let attempt = 0; attempt < 2; attempt++) {
    const ac = new AbortController();
    const timer = setTimeout(() => ac.abort(), timeoutMs);
    try {
      const res = await fetch(`${BASE}${path}`, { signal: ac.signal });
      const text = await res.text();
      if (!res.ok) throw new Error(`HTTP ${res.status}: ${text.slice(0, 240)}`);
      return JSON.parse(text) as T;
    } catch (err) {
      const cause = err instanceof Error ? (err as { cause?: { code?: string } }).cause : undefined;
      if (attempt === 0 && cause?.code === "ECONNRESET") continue;
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }
  throw new Error(`GET ${path} exhausted retries`);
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
  await check("PineTS", "List Strategies", () => runPineListAudit(getJson));

  await check("PineTS", "Run Built-in Strategy (ema-rsi-momentum)", () => runPineBuiltInAudit(postJson));

  await check("PineTS", "Run 4,934-line SMC V15.6 Strategy (OANDA:XAUUSD 15m)", () => runPineSmcV156Audit(postJson));

  await check("PineTS", "Result Cache, Singleflight & Bar-Fingerprint Invalidation", runPineResultCacheAudit);

  await check("PineTSHeap", "SMC V15.6 Post-Run Heap Retention Fix (disposePineContext)", runPineTsHeapAudit);

  await check("PineTSStress", "Sandbox Size/Loop Guards & 3x Concurrent SMC V15.6 Heap Stability", runPineTsStressAudit);

  await check("PineTSCache", "50x Rapid Symbol/TF Switches, 1m Live-Tick Slot Superseding & Steady-State Heap Guard", runPineTsCacheSwitchAudit);

  await check("PineTS", "Invalid Pine Script Graceful Error Handling & Line Parser", () => runPineInvalidScriptAudit(BASE));

  await check("PineTS", "Pine Signal Marker De-Cluttering (1m Overlap & Label Condensing)", runPineMarkerDeclutterAudit);

  await check("PineTS", "Strategy Backtest Tearsheet & SVG Equity Geometry", runPineTearsheetSvgAudit);

  await check("PineTS", "Cross-TF Atomic Run Matrix & Live EURUSD Parity (6 TFs)", () => runPineCrossTfMatrixAudit(getJson, postJson));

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

    await check("AlertsE2E", "Persistent Price Alerts CRUD, SQLite Restart & Tick Trigger", () => runAlertsE2eAudit(tempKernel!, qaApp, appJson, tempRoot));

    await check("IntelE2E", "Partial-Failure Resilience & /intel/edge Validation", () => runIntelPartialOutageAudit(tempKernel!, qaApp));

    await check("BackupE2E", "Zero-Secret Guard, Counts, Alerts Round-Trip & Invalid HTTP 400", () => runBackupE2eAudit(tempKernel!, qaApp, tempRoot));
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

  await runAllUxAuditChecks(check);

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

  await check("WalConcurrentBurst", "SQLite WAL Concurrent Execution & Alerts Burst Stress Audit", runConcurrentWalBurstAudit);

  await check("MarketCircuitBreaker", "Provider Circuit Breaker (3-fail -> 45s cooldown) & Stale-Cache Failover Parity", runMarketCircuitBreakerAudit);

  await check("WsBackpressure", "Live Market-Feed Cache Bounds, 200 tps Tick Coalescing & Dead/Slow Socket Pruning", runWsBackpressureAudit);

  await check("PineIsolationFuzz", "Multi-Strategy Concurrent Isolation & Custom .pine Import Fuzz Audit", runPineIsolationFuzzAudit);

  await check("PineStrategyRotate", "PineTS 4-Strategy Rotation & Cache Eviction Heap Audit", runPineTsStrategyRotationAudit);

  await check("AgentsE2E", "Stage 2 Risk Officer Live Market Telemetry Admission Wiring", async () => {
    const { evaluateStage2RiskOfficer } = await import("../packages/llm-router/src/orchestrator-risk.js");
    const fixedNow = 1_784_152_320_000; // 2026-07-15T21:52:00Z (Wed liquid)
    const mockInvoke = async (name: string) => {
      if (name === "execution_get_snapshot") {
        return {
          trace: { name, args: {}, ok: true, durationMs: 0, resultPreview: "ok" },
          data: { equity: { equity: 100_000 }, positions: [], guardrails: { maxPositionSize: 20_000 } },
        };
      }
      if (name === "risk_check_pretrade") {
        return {
          trace: { name, args: {}, ok: true, durationMs: 0, resultPreview: "ok" },
          data: { approved: true, reasons: [], dailyHeadroom: 5_000, maxHeadroom: 10_000 },
        };
      }
      return {
        trace: { name, args: {}, ok: true, durationMs: 0, resultPreview: "ok" },
        data: { metrics: { closedTrades: 0, netPnl: 0 }, recentTrades: [] },
      };
    };
    const common = {
      symbol: "BINANCE:BTCUSDT",
      bias: "long" as const,
      confidence: 80,
      currentPrice: 50_000,
      stopLoss: 49_500,
      takeProfit: 52_000,
      atrValue: 200,
      trailingPlan: null,
      minConfidenceToTrade: 60,
      killSwitchOn: false,
      nowMs: fixedNow,
      invokeTool: mockInvoke,
    };
    const clear = await evaluateStage2RiskOfficer({
      ...common,
      marketContext: { timeframe: "15m", quoteTimestampMs: fixedNow - 1_000, signalTimestampMs: fixedNow - 1_000, bid: 49_995, ask: 50_005, openPrice: 50_050, prevClose: 50_000, rollingBarDollarVolumeUsd: 5_000_000 },
    });
    const gapBlk = await evaluateStage2RiskOfficer({
      ...common,
      marketContext: { timeframe: "15m", quoteTimestampMs: fixedNow - 1_000, signalTimestampMs: fixedNow - 1_000, bid: 49_995, ask: 50_005, openPrice: 51_000, prevClose: 50_000, rollingBarDollarVolumeUsd: 5_000_000 },
    });
    const staleTaper = await evaluateStage2RiskOfficer({
      ...common,
      marketContext: { timeframe: "15m", quoteTimestampMs: fixedNow - 4_000, signalTimestampMs: fixedNow - 1_000, bid: 49_995, ask: 50_005, openPrice: 50_050, prevClose: 50_000, rollingBarDollarVolumeUsd: 5_000_000 },
    });
    const volBlk = await evaluateStage2RiskOfficer({
      ...common,
      marketContext: { timeframe: "15m", quoteTimestampMs: fixedNow - 1_000, signalTimestampMs: fixedNow - 1_000, bid: 49_995, ask: 50_005, openPrice: 50_050, prevClose: 50_000, rollingBarDollarVolumeUsd: 100_000 },
    });
    const sigTaper = await evaluateStage2RiskOfficer({
      ...common,
      marketContext: { timeframe: "15m", quoteTimestampMs: fixedNow - 1_000, signalTimestampMs: fixedNow - 180_000, bid: 49_995, ask: 50_005, openPrice: 50_050, prevClose: 50_000, rollingBarDollarVolumeUsd: 5_000_000 },
    });
    const churnBlk = await evaluateStage2RiskOfficer({
      ...common,
      marketContext: { timeframe: "15m", quoteTimestampMs: fixedNow - 1_000, signalTimestampMs: fixedNow - 1_000, bid: 49_995, ask: 50_005, openPrice: 50_050, prevClose: 50_000, rollingBarDollarVolumeUsd: 5_000_000 },
      invokeTool: async (name) => {
        if (name === "execution_get_snapshot") {
          return { trace: { id: "t1", name, args: {}, ok: true, durationMs: 0, resultPreview: "" }, data: { equity: { equity: 100_000 }, positions: [], guardrails: { maxPositionSize: 20_000 } } };
        }
        if (name === "risk_check_pretrade") {
          return { trace: { id: "t2", name, args: {}, ok: true, durationMs: 0, resultPreview: "" }, data: { approved: true, reasons: [], dailyHeadroom: 5_000, maxHeadroom: 10_000 } };
        }
        const recentTrades = Array.from({ length: 6 }, (_, i) => ({
          status: "closed",
          symbol: "BINANCE:BTCUSDT",
          openedAt: new Date(fixedNow - (i + 1) * 300_000).toISOString(),
          closedAt: new Date(fixedNow - i * 300_000).toISOString(),
          netPnl: 25,
        }));
        return { trace: { id: "t3", name, args: {}, ok: true, durationMs: 0, resultPreview: "" }, data: { metrics: { closedTrades: 6, netPnl: 150 }, recentTrades } };
      },
    });
    const holdBlk = await evaluateStage2RiskOfficer({
      ...common,
      marketContext: { timeframe: "15m", quoteTimestampMs: fixedNow - 1_000, signalTimestampMs: fixedNow - 1_000, bid: 49_995, ask: 50_005, openPrice: 50_050, prevClose: 50_000, rollingBarDollarVolumeUsd: 5_000_000 },
      invokeTool: async (name) => {
        if (name === "execution_get_snapshot") {
          return {
            trace: { id: "t1", name, args: {}, ok: true, durationMs: 0, resultPreview: "" },
            data: {
              equity: { equity: 100_000 },
              positions: [{ symbol: "BINANCE:BTCUSDT", quantity: 0.1, marketValue: 5_000, openedAt: new Date(fixedNow - 100 * 3_600_000).toISOString() }],
              guardrails: { maxPositionSize: 20_000 },
            },
          };
        }
        if (name === "risk_check_pretrade") {
          return { trace: { id: "t2", name, args: {}, ok: true, durationMs: 0, resultPreview: "" }, data: { approved: true, reasons: [], dailyHeadroom: 5_000, maxHeadroom: 10_000 } };
        }
        return { trace: { id: "t3", name, args: {}, ok: true, durationMs: 0, resultPreview: "" }, data: { metrics: { closedTrades: 0, netPnl: 0 }, recentTrades: [] } };
      },
    });
    const clusterBlk = await evaluateStage2RiskOfficer({
      ...common,
      marketContext: { timeframe: "15m", quoteTimestampMs: fixedNow - 1_000, signalTimestampMs: fixedNow - 1_000, bid: 49_995, ask: 50_005, openPrice: 50_050, prevClose: 50_000, rollingBarDollarVolumeUsd: 5_000_000 },
      invokeTool: async (name) => {
        if (name === "execution_get_snapshot") {
          return {
            trace: { id: "t1", name, args: {}, ok: true, durationMs: 0, resultPreview: "" },
            data: {
              equity: { equity: 100_000 },
              positions: [{ symbol: "BINANCE:ETHUSDT", quantity: 20, marketValue: 50_000 }],
              guardrails: { maxPositionSize: 20_000 },
            },
          };
        }
        if (name === "risk_check_pretrade") {
          return { trace: { id: "t2", name, args: {}, ok: true, durationMs: 0, resultPreview: "" }, data: { approved: true, reasons: [], dailyHeadroom: 5_000, maxHeadroom: 10_000 } };
        }
        return { trace: { id: "t3", name, args: {}, ok: true, durationMs: 0, resultPreview: "" }, data: { metrics: { closedTrades: 0, netPnl: 0 }, recentTrades: [] } };
      },
    });
    const clearData = clear.stage.data as Record<string, unknown>;
    const gapData = gapBlk.stage.data as Record<string, unknown>;
    const staleData = staleTaper.stage.data as Record<string, unknown>;
    const volData = volBlk.stage.data as Record<string, unknown>;
    const sigData = sigTaper.stage.data as Record<string, unknown>;
    const churnData = churnBlk.stage.data as Record<string, unknown>;
    const holdData = holdBlk.stage.data as Record<string, unknown>;
    const clusterData = clusterBlk.stage.data as Record<string, unknown>;
    if (
      !clear.riskApproved ||
      clearData.admissionAllowed !== true ||
      clearData.signalFreshnessBand !== "CLEAR_FRESH" ||
      clearData.volumeParticipationBand !== "CLEAR_VOLUME_PARTICIPATION" ||
      clearData.sectorClusterBand !== "CLEAR_CLUSTER_BALANCE" ||
      clearData.directionalBetaBand !== "CLEAR_BETA_BALANCE"
    ) {
      throw new Error(`Expected clear admission approved, got ${JSON.stringify(clearData)}`);
    }
    if (gapBlk.riskApproved || gapData.admissionRejectedStage !== "GAP_SHOCK") {
      throw new Error(`Expected GAP_SHOCK block, got ${JSON.stringify(gapData)}`);
    }
    if (!staleTaper.riskApproved || staleData.quoteStalenessBand !== "STALE_QUOTE_TAPER_HALF" || staleTaper.proposedQty >= clear.proposedQty) {
      throw new Error(`Expected stale quote taper qty reduction, got clear=${clear.proposedQty} stale=${staleTaper.proposedQty}`);
    }
    if (volBlk.riskApproved || volData.admissionRejectedStage !== "VOLUME_PARTICIPATION") {
      throw new Error(`Expected VOLUME_PARTICIPATION block, got ${JSON.stringify(volData)}`);
    }
    if (!sigTaper.riskApproved || sigData.signalFreshnessBand !== "SIGNAL_AGING_TAPER_HALF" || sigTaper.proposedQty >= clear.proposedQty) {
      throw new Error(`Expected signal freshness taper qty reduction, got clear=${clear.proposedQty} sig=${sigTaper.proposedQty}`);
    }
    if (churnBlk.riskApproved || churnData.admissionRejectedStage !== "ORDER_CHURN") {
      throw new Error(`Expected ORDER_CHURN block, got ${JSON.stringify(churnData)}`);
    }
    if (holdBlk.riskApproved || holdData.admissionRejectedStage !== "POSITION_HOLD") {
      throw new Error(`Expected POSITION_HOLD block, got ${JSON.stringify(holdData)}`);
    }
    if (clusterBlk.riskApproved || clusterData.admissionRejectedStage !== "SECTOR_CLUSTER") {
      throw new Error(`Expected SECTOR_CLUSTER block, got ${JSON.stringify(clusterData)}`);
    }
    return `clear=${clear.proposedQty}@${clearData.admissionStagesEvaluated}s gapBlk=${gapData.admissionRejectedStage} volBlk=${volData.admissionRejectedStage} churnBlk=${churnData.admissionRejectedStage} holdBlk=${holdData.admissionRejectedStage} clusterBlk=${clusterData.admissionRejectedStage} staleTaper=${staleTaper.proposedQty} sigTaper=${sigTaper.proposedQty}`;
  });

  await check("AgentsE2E", "Stage 2 Live Volatility Telemetry (ATR Shock & Spread Velocity)", async () => {
    const { evaluateStage2RiskOfficer } = await import("../packages/llm-router/src/orchestrator-risk.js");
    const fixedNow = Date.parse("2026-07-15T21:52:00Z");
    const okInvoke = async (name: string) => {
      if (name === "execution_get_snapshot") {
        return {
          trace: { id: "t1", name, args: {}, ok: true, durationMs: 0, resultPreview: "" },
          data: { equity: { equity: 100_000 }, positions: [], guardrails: { maxPositionSize: 20_000 } },
        };
      }
      if (name === "risk_check_pretrade") {
        return { trace: { id: "t2", name, args: {}, ok: true, durationMs: 0, resultPreview: "" }, data: { approved: true, reasons: [], dailyHeadroom: 5_000, maxHeadroom: 10_000 } };
      }
      return { trace: { id: "t3", name, args: {}, ok: true, durationMs: 0, resultPreview: "" }, data: { metrics: { closedTrades: 0, netPnl: 0 }, recentTrades: [] } };
    };
    const common = {
      symbol: "BINANCE:BTCUSDT",
      bias: "long" as const,
      confidence: 80,
      currentPrice: 50_000,
      stopLoss: 49_500,
      takeProfit: 51_250,
      atrValue: 200,
      trailingPlan: null,
      minConfidenceToTrade: 60,
      killSwitchOn: false,
      nowMs: fixedNow,
      invokeTool: okInvoke,
    };
    const clear = await evaluateStage2RiskOfficer({
      ...common,
      marketContext: {
        timeframe: "15m",
        quoteTimestampMs: fixedNow - 1_000,
        signalTimestampMs: fixedNow - 1_000,
        bid: 49_995,
        ask: 50_005,
        openPrice: 50_050,
        prevClose: 50_000,
        rollingBarDollarVolumeUsd: 5_000_000,
        baselineAtrs: [180, 195, 205, 210],
        baselineSpreadsBps: [1.8, 2.0, 2.1, 1.9],
      },
    });
    const atrBlk = await evaluateStage2RiskOfficer({
      ...common,
      atrValue: 800,
      marketContext: {
        timeframe: "15m",
        quoteTimestampMs: fixedNow - 1_000,
        signalTimestampMs: fixedNow - 1_000,
        bid: 49_995,
        ask: 50_005,
        openPrice: 50_050,
        prevClose: 50_000,
        rollingBarDollarVolumeUsd: 5_000_000,
        baselineAtrs: [180, 195, 200, 210],
        baselineSpreadsBps: [1.8, 2.0, 2.1, 1.9],
      },
    });
    const svBlk = await evaluateStage2RiskOfficer({
      ...common,
      marketContext: {
        timeframe: "15m",
        quoteTimestampMs: fixedNow - 1_000,
        signalTimestampMs: fixedNow - 1_000,
        bid: 49_970,
        ask: 50_030,
        openPrice: 50_050,
        prevClose: 50_000,
        rollingBarDollarVolumeUsd: 5_000_000,
        baselineAtrs: [180, 195, 205, 210],
        baselineSpreadsBps: [1.8, 2.0, 2.1, 1.9],
      },
    });
    const clearD = clear.stage.data as Record<string, unknown>;
    const atrD = atrBlk.stage.data as Record<string, unknown>;
    const svD = svBlk.stage.data as Record<string, unknown>;
    if (!clear.riskApproved || clearD.atrShockBand !== "CLEAR_NORMAL_ATR" || clearD.spreadVelocityBand !== "CLEAR") {
      throw new Error(`Expected clear ATR/spread telemetry, got ${JSON.stringify(clearD)}`);
    }
    if (atrBlk.riskApproved || atrD.admissionRejectedStage !== "ATR_SHOCK" || atrD.atrShockBand !== "ATR_SHOCK_BLOCKED") {
      throw new Error(`Expected ATR_SHOCK block, got ${JSON.stringify(atrD)}`);
    }
    if (svBlk.riskApproved || svD.admissionRejectedStage !== "SPREAD_VELOCITY" || svD.spreadVelocityBand !== "VELOCITY_SPIKE_BLOCK") {
      throw new Error(`Expected SPREAD_VELOCITY block, got ${JSON.stringify(svD)}`);
    }
    return `clear@${clearD.admissionStagesEvaluated}s atr=${clearD.atrShockBand} sv=${clearD.spreadVelocityBand} atrBlk=${atrD.admissionRejectedStage} svBlk=${svD.admissionRejectedStage}`;
  });

  await check("AgentsE2E", "Stage 2 Live Slippage Budget & Vol-Target Telemetry", async () => {
    const { evaluateStage2RiskOfficer } = await import("../packages/llm-router/src/orchestrator-risk.js");
    const fixedNow = Date.parse("2026-07-15T21:52:00Z");
    const okInvoke = async (name: string) => {
      if (name === "execution_get_snapshot") {
        return {
          trace: { id: "t1", name, args: {}, ok: true, durationMs: 0, resultPreview: "" },
          data: { equity: { equity: 100_000 }, positions: [], guardrails: { maxPositionSize: 20_000 } },
        };
      }
      if (name === "risk_check_pretrade") {
        return { trace: { id: "t2", name, args: {}, ok: true, durationMs: 0, resultPreview: "" }, data: { approved: true, reasons: [], dailyHeadroom: 5_000, maxHeadroom: 10_000 } };
      }
      return { trace: { id: "t3", name, args: {}, ok: true, durationMs: 0, resultPreview: "" }, data: { metrics: { closedTrades: 0, netPnl: 0 }, recentTrades: [] } };
    };
    const common = {
      symbol: "BINANCE:BTCUSDT",
      bias: "long" as const,
      confidence: 80,
      currentPrice: 50_000,
      stopLoss: 49_500,
      takeProfit: 51_250,
      atrValue: 200,
      trailingPlan: null,
      minConfidenceToTrade: 60,
      killSwitchOn: false,
      nowMs: fixedNow,
      invokeTool: okInvoke,
    };
    const clear = await evaluateStage2RiskOfficer({
      ...common,
      marketContext: {
        timeframe: "15m",
        quoteTimestampMs: fixedNow - 1_000,
        signalTimestampMs: fixedNow - 1_000,
        bid: 49_995,
        ask: 50_005,
        openPrice: 50_050,
        prevClose: 50_000,
        rollingBarDollarVolumeUsd: 5_000_000,
        baselineAtrs: [180, 195, 205, 210],
        baselineSpreadsBps: [1.8, 2.0, 2.1, 1.9],
        realizedAnnualVolPct: 12.0,
      },
    });
    const slipBlk = await evaluateStage2RiskOfficer({
      ...common,
      takeProfit: 50_050, // 10 bps TP edge vs 6 bps slip + 8 bps fees -> NEGATIVE_NET_EDGE_BLOCK
      marketContext: {
        timeframe: "15m",
        quoteTimestampMs: fixedNow - 1_000,
        signalTimestampMs: fixedNow - 1_000,
        bid: 49_995,
        ask: 50_005,
        openPrice: 50_050,
        prevClose: 50_000,
        rollingBarDollarVolumeUsd: 5_000_000,
      },
    });
    const volScale = await evaluateStage2RiskOfficer({
      ...common,
      marketContext: {
        timeframe: "15m",
        quoteTimestampMs: fixedNow - 1_000,
        signalTimestampMs: fixedNow - 1_000,
        bid: 49_995,
        ask: 50_005,
        openPrice: 50_050,
        prevClose: 50_000,
        rollingBarDollarVolumeUsd: 5_000_000,
        realizedAnnualVolPct: 30.0, // 2x target (15%) -> 0.5x scale
      },
    });
    const clearD = clear.stage.data as Record<string, unknown>;
    const slipD = slipBlk.stage.data as Record<string, unknown>;
    const volD = volScale.stage.data as Record<string, unknown>;
    if (!clear.riskApproved || clearD.slippageBudgetBand !== "CLEAR_FULL" || clearD.volTargetBand !== "CLEAR_FULL") {
      throw new Error(`Expected clear slippage/volTarget, got ${JSON.stringify(clearD)}`);
    }
    if (slipBlk.riskApproved || slipD.admissionRejectedStage !== "SLIPPAGE_BUDGET") {
      throw new Error(`Expected SLIPPAGE_BUDGET block, got ${JSON.stringify(slipD)}`);
    }
    if (!volScale.riskApproved || volD.volTargetBand !== "VOL_SCALED_DOWN" || volScale.proposedQty >= clear.proposedQty) {
      throw new Error(`Expected VOL_SCALED_DOWN taper, got clear=${clear.proposedQty} scaled=${volScale.proposedQty} band=${volD.volTargetBand}`);
    }
    return `clear@${clearD.admissionStagesEvaluated}s slip=${clearD.slippageBudgetBand} vt=${clearD.volTargetBand} slipBlk=${slipD.admissionRejectedStage} vtQty=${volScale.proposedQty}<${clear.proposedQty}`;
  });

  await check("AgentsE2E", "Gemini Live Transient-Drop Reconnect & Turn-Continuity Recap Parity", async () => {
    const { isTransientLiveNetworkDrop, buildReconnectSystemInstruction } = await import("../packages/llm-router/src/live-lifecycle.js");
    const transientOk =
      isTransientLiveNetworkDrop("Socket closed unexpectedly") &&
      isTransientLiveNetworkDrop("read ECONNRESET") &&
      isTransientLiveNetworkDrop("Connection timed out") &&
      isTransientLiveNetworkDrop("Broken pipe");
    const nonTransientRejected =
      !isTransientLiveNetworkDrop("HTTP 429 quota exceeded") &&
      !isTransientLiveNetworkDrop("401 Invalid API key") &&
      !isTransientLiveNetworkDrop("404 model not found") &&
      !isTransientLiveNetworkDrop("400 Bad Request") &&
      !isTransientLiveNetworkDrop("403 Forbidden") &&
      !isTransientLiveNetworkDrop("");
    if (!transientOk || !nonTransientRejected) {
      throw new Error(`Transient drop classification mismatch: transientOk=${transientOk} nonTransientRejected=${nonTransientRejected}`);
    }
    const base = "You are a quant analyst.";
    const unchanged = buildReconnectSystemInstruction(base, "   ", "");
    const longUser = "Analyze   BTCUSDT\n" + "x".repeat(400);
    const recap = buildReconnectSystemInstruction(base, longUser, "Bias is long.", 300);
    const userLine = recap.split("\n").find((l) => l.startsWith("- Previous user turn: ")) ?? "";
    const userPayloadLen = userLine.replace("- Previous user turn: ", "").length;
    if (unchanged !== base || !recap.includes("[Session Reconnect Context") || !recap.includes("Previous assistant turn: Bias is long.") || userPayloadLen !== 300) {
      throw new Error(`Unexpected reconnect recap output: len=${userPayloadLen}`);
    }
    return `transient=4/4 blocked=6/6 recapCap=${userPayloadLen}ch`;
  });

  await check("AgentsE2E", "Hybrid Memory Alias-Aware Recall & Deduplication Parity", async () => {
    const { expandMemorySymbolAliases, rankAgentMemories } = await import("../packages/llm-router/src/memory-policy.js");
    const xauAliases = expandMemorySymbolAliases("OANDA:XAUUSD");
    const eurAliases = expandMemorySymbolAliases("FX:EURUSD");
    if (!xauAliases.includes("XAUUSD") || !xauAliases.includes("GOLD") || !eurAliases.includes("EURUSD")) {
      throw new Error(`Alias expansion mismatch: xau=${JSON.stringify(xauAliases)} eur=${JSON.stringify(eurAliases)}`);
    }
    const nowMs = Date.parse("2026-12-30T00:00:00Z");
    const ranked = rankAgentMemories(
      [
        { id: "m-old-dup", createdAt: "2026-12-28T00:00:00Z", category: "regime", symbol: "XAUUSD", content: "GOLD sweeps London lows", source: "manual" },
        { id: "m-new-dup", createdAt: "2026-12-29T12:00:00Z", category: "regime", symbol: "OANDA:XAUUSD", content: "GOLD  sweeps   London lows", source: "manual" },
        { id: "m-other", createdAt: "2026-12-29T12:00:00Z", category: "regime", symbol: "AAPL", content: "Tech earnings drift", source: "manual" },
        { id: "m-alias-text", createdAt: "2026-12-29T12:00:00Z", category: "regime", content: "Watch GOLD rejection at OB", source: "manual" },
      ],
      { symbol: "OANDA:XAUUSD", nowMs, limit: 10 },
    );
    if (ranked.length !== 3 || ranked.some((r) => r.note.id === "m-old-dup")) {
      throw new Error(`Expected deduped 3 notes dropping m-old-dup, got ${JSON.stringify(ranked.map((r) => r.note.id))}`);
    }
    const aliasScore = ranked.find((r) => r.note.id === "m-alias-text")?.score ?? 0;
    const otherScore = ranked.find((r) => r.note.id === "m-other")?.score ?? 0;
    if (aliasScore <= otherScore) {
      throw new Error(`Expected alias-matched note to outrank unrelated note: alias=${aliasScore} other=${otherScore}`);
    }
    return `aliases=ok dedup=4->3 top=${ranked[0].note.id} boost=${aliasScore.toFixed(3)}>${otherScore.toFixed(3)}`;
  });

  await check("MarketStress", "Multi-Source History Stitch, Dedupe & Monotonic Validation Parity", async () => {
    const { stitchOlderMarketBars } = await import("../packages/engines/market-feed/src/feed-utils.js");
    const older = [
      { time: 2_000, open: 101, high: 102, low: 99, close: 100, volume: 5 },
      { time: 1_000, open: 100, high: 101, low: 99, close: 100.5, volume: -3 },
      { time: 1_500, open: Number.NaN, high: 101, low: 99, close: 100, volume: 1 },
      { time: 1_600, open: 100, high: 98, low: 99, close: 98.5, volume: 2 },
      { time: 3_000, open: 105, high: 106, low: 104, close: 105.5, volume: 10 },
    ];
    const existing = [
      { time: 4_000, open: 107, high: 107.5, low: 106.5, close: 109, volume: 8 },
      { time: 3_000, open: 105, high: 108, low: 104, close: 107, volume: 12 },
    ];
    const stitched = stitchOlderMarketBars(existing, older);
    if (
      stitched.map((b) => b.time).join(",") !== "1000,2000,3000,4000" ||
      stitched[0].volume !== 0 ||
      stitched[2].close !== 107 ||
      stitched[2].volume !== 12 ||
      stitched[3].high !== 109
    ) {
      throw new Error(`Unexpected stitched bars: ${JSON.stringify(stitched)}`);
    }
    const capped = stitchOlderMarketBars(existing, older, 2);
    if (capped.map((b) => b.time).join(",") !== "3000,4000") {
      throw new Error(`Unexpected capped bars: ${JSON.stringify(capped)}`);
    }
    return `stitched=${stitched.length}(1000..4000) dedupe=existing clamp=ok cap2=3000,4000`;
  });

  await check("MarketStress", "Multi-TF Bar Continuity & Gap-Detection Audit Parity", async () => {
    const { detectMarketBarGaps } = await import("../packages/engines/market-feed/src/feed-utils.js");
    const tfMs = 15 * 60_000;
    const base = 1_784_150_400_000;
    const bar = (idx: number) => ({ time: base + idx * tfMs, open: 100, high: 102, low: 99, close: 101, volume: 10 });
    const continuous = [bar(0), bar(1), bar(2), bar(3)];
    const cleanReport = detectMarketBarGaps(continuous, "15m");
    if (cleanReport.gapCount !== 0 || cleanReport.totalMissingBars !== 0 || cleanReport.continuityRatio !== 1) {
      throw new Error(`Expected zero gaps for continuous bars, got ${JSON.stringify(cleanReport)}`);
    }
    const gapped = [bar(0), bar(1), bar(4), bar(5), bar(7)];
    const gapReport = detectMarketBarGaps(gapped, "15m");
    if (
      gapReport.totalBars !== 5 ||
      gapReport.gapCount !== 2 ||
      gapReport.totalMissingBars !== 3 ||
      gapReport.maxGapBars !== 2 ||
      gapReport.continuityRatio !== 0.625 ||
      gapReport.gaps.length !== 2
    ) {
      throw new Error(`Unexpected gap report: ${JSON.stringify(gapReport)}`);
    }
    return `clean=0gaps gapped=${gapReport.gapCount}gaps/${gapReport.totalMissingBars}miss max=${gapReport.maxGapBars} ratio=${gapReport.continuityRatio}`;
  });

  await check("McpAudit", "Unified /mcp JSON-RPC 2.0 26-Tool Schema, Error Codes & Burst Audit", () => runMcpProtocolAudit(getJson));

  await check("AgentsE2E", "Gemini Live Reconnect Plan, Idempotent Recap & Barge-In Flush", runLiveReconnectAndBargeInAudit);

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
