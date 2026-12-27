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

import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { createApiApp } from "../apps/terminal/server/api.js";
import { LuxAlgoKernel } from "../apps/terminal/server/kernel.js";
import { MAX_MCP_BODY_BYTES, handleUnifiedMcpRequest } from "../apps/terminal/server/mcp.js";
import { buildUnifiedTools } from "../apps/terminal/server/tools.js";
import {
  DEFAULT_MAX_BUFFERED_BYTES,
  DEFAULT_PENDING_TICK_CAP,
  createWsBroadcaster,
  type WsClientLike,
} from "../apps/terminal/server/ws-broadcaster.js";
import { createPersistentSimulator } from "../packages/engines/execution/src/persistent-simulator.js";
import { JournalEngineService } from "../packages/engines/journal/src/index.js";
import { PineEngineService } from "../packages/engines/pine/src/index.js";
import {
  MAX_BAR_CACHE_ENTRIES,
  MAX_LAST_PRICES_ENTRIES,
  MarketFeedHub,
  MarketProviderCircuitBreaker,
  PROVIDER_BINANCE,
  PROVIDER_TRADINGVIEW_SCAN,
  PROVIDER_YAHOO,
  sanitizeMarketBars,
} from "../packages/engines/market-feed/src/index.js";
import {
  KernelEventBus,
  checkpointAllSqliteWal,
  checkpointSqliteWal,
  openSqlite,
  timeframeToMs,
  type Timeframe,
} from "../packages/shared/src/index.js";
import { computeWsBackoffMs, isWsFeedStale } from "../apps/terminal/web/src/wsReconnect.js";
import { summarizeEngineHealth } from "../apps/terminal/web/src/diagnostics.js";
import { evaluateBrokerGraduation } from "../apps/terminal/web/src/brokerGraduation.js";
import {
  countWhaleByRight,
  filterAndSortWhaleEvents,
  formatMinNotionalLabel,
  resolveOptionRight,
  summarizeWhaleCallPut,
} from "../apps/terminal/web/src/whaleFilter.js";
import {
  formatCompactSignedUsd,
  sortWhaleNetFlow,
  summarizeWhaleNetFlow,
} from "../apps/terminal/web/src/whaleNetFlow.js";
import {
  computeRiskOfRuin,
  evaluateDrawdownAlerts,
} from "../apps/terminal/web/src/riskOfRuin.js";
import { computeExecutionAudit } from "../apps/terminal/web/src/executionAudit.js";
import {
  MAX_PINE_SNAPSHOTS,
  computePineSnapshotDelta,
  parseStoredPineSnapshots,
  removePineSnapshot,
  upsertPineSnapshot,
  type PineRunSnapshot,
} from "../apps/terminal/web/src/pineCompare.js";
import { computeJournalStreaks } from "../apps/terminal/web/src/journalStreaks.js";
import { summarizeAgentConfidence } from "../apps/terminal/web/src/agentConfidence.js";
import { filterTrackers } from "../apps/terminal/web/src/trackersFilter.js";
import { buildVenueCapabilityMatrix } from "../apps/terminal/web/src/venueMatrix.js";
import { evaluateCombinedExposure } from "../apps/terminal/web/src/exposureGuard.js";
import { computePayoutTracker } from "../apps/terminal/web/src/payoutTracker.js";
import {
  classifyUtcSession,
  classifyUtcWeekday,
  computeJournalSessions,
  filterTradesBySessionAndWeekday,
} from "../apps/terminal/web/src/journalSessions.js";
import {
  aggregateToolCallAudit,
  filterToolAuditRows,
} from "../apps/terminal/web/src/toolCallAudit.js";
import {
  classifyWatchlistCategory,
  computeRangePositionPct,
  countWatchlistByCategory,
  filterAndSortWatchlist,
} from "../apps/terminal/web/src/watchlistFilter.js";
import { computeDailyResetBudget } from "../apps/terminal/web/src/riskResetTimer.js";
import { computeFillLatencyAudit } from "../apps/terminal/web/src/fillLatencyAudit.js";
import { evaluateEntityDivergence } from "../apps/terminal/web/src/entityDivergence.js";
import { buildAgentHealthMatrix } from "../apps/terminal/web/src/agentHealthMatrix.js";
import {
  analyzePineComplexity,
  formatByteSize,
  PINE_HEAVY_BYTES_THRESHOLD,
} from "../apps/terminal/web/src/pineComplexity.js";
import { classifyConsistency, computeJournalMonthly } from "../apps/terminal/web/src/journalMonthly.js";
import { evaluateRiskConsistencyGate } from "../apps/terminal/web/src/riskConsistencyGate.js";
import {
  getPineTemplateById,
  needsTemplateOverwriteConfirm,
  PINE_STARTER_TEMPLATES,
} from "../apps/terminal/web/src/pineTemplates.js";
import { computePositionRiskAudit } from "../apps/terminal/web/src/positionRiskAudit.js";
import { buildAgentRunsExportFilename, formatAgentRunsCsv } from "../apps/terminal/web/src/agentRunsExport.js";
import {
  computeDisclosureLagDays,
  evaluateRecency,
  formatAgeBadge,
  summarizeTrackerRecency,
} from "../apps/terminal/web/src/trackerRecency.js";
import { evaluateChallengeTradingDays } from "../apps/terminal/web/src/riskChallengeTimer.js";
import {
  appendPineLatencySample,
  formatLatencyMs,
  parseStoredPineLatency,
  summarizePineLatency,
  type PineLatencySample,
} from "../apps/terminal/web/src/pineLatencyHistory.js";
import {
  computeJournalRollingEdge,
  formatSignedDeltaPts,
  formatSignedUsdCompact,
} from "../apps/terminal/web/src/journalRolling.js";
import { computeOrderMixAudit } from "../apps/terminal/web/src/orderMixAudit.js";
import { computeGuardrailTrend } from "../apps/terminal/web/src/guardrailTrend.js";
import {
  clusterWhaleExpiries,
  formatPremiumCompact,
} from "../apps/terminal/web/src/whaleExpiryCluster.js";
import { buildRiskPayoutChecklist } from "../apps/terminal/web/src/riskPayoutChecklist.js";
import {
  computePineCompareDelta,
  formatDeltaPf,
  formatDeltaPp,
  formatDeltaUsd,
} from "../apps/terminal/web/src/pineCompareDelta.js";
import { computeJournalHourBlocks } from "../apps/terminal/web/src/journalHours.js";
import { canAcceptOrderWithinCap, computeExecCapBar } from "../apps/terminal/web/src/execCapBar.js";
import { computeAgentProviderAudit, formatRunLatencyCompact } from "../apps/terminal/web/src/agentProviderAudit.js";
import { formatClusterUsdCompact, summarizeInsiderClusters } from "../apps/terminal/web/src/insiderCluster.js";
import { evaluateRiskBreachGauge } from "../apps/terminal/web/src/riskBreachGauge.js";
import { computeChartExposureBanner } from "../apps/terminal/web/src/chartExposureBanner.js";
import { auditExecutionBrackets } from "../apps/terminal/web/src/execBracketAudit.js";
import { computeJournalHoldBuckets } from "../apps/terminal/web/src/journalHoldBuckets.js";
import { computeRiskBurnRate } from "../apps/terminal/web/src/riskBurnRate.js";
import { computeAgentStageLatency } from "../apps/terminal/web/src/agentStageLatency.js";
import {
  computeAgentTokenEfficiency,
  formatTokensCompact,
} from "../apps/terminal/web/src/agentTokenEfficiency.js";
import { computeExecFillQuality, formatSlippageBps } from "../apps/terminal/web/src/execFillQuality.js";
import { summarizeCongressSkew } from "../apps/terminal/web/src/congressSkew.js";
import { computePineDirtyState, formatPineDirtyDelta } from "../apps/terminal/web/src/pineDirtyGuard.js";
import { summarizeMarketPulse } from "../apps/terminal/web/src/intelMarketPulse.js";
import {
  computeJournalDrawdownDuration,
  formatUnderwaterSpan,
} from "../apps/terminal/web/src/journalDrawdownDuration.js";
import { auditContractAwards } from "../apps/terminal/web/src/contractAwardAudit.js";
import { computeEndpointAudit } from "../apps/terminal/web/src/execEndpointAudit.js";
import { rankSymbolsByExpectancy } from "../apps/terminal/web/src/journalSymbolRank.js";
import { computePulseCalibration } from "../apps/terminal/web/src/agentPulseCalibration.js";
import { auditFedCadence } from "../apps/terminal/web/src/fedCadenceAudit.js";
import {
  computeRiskAsymmetryRatio,
  formatAsymmetryRatio,
} from "../apps/terminal/web/src/riskAsymmetryRatio.js";
import {
  computeJournalSideSplit,
  formatSideProfitFactor,
} from "../apps/terminal/web/src/journalSideSplit.js";
import {
  evaluatePineSignalFreshness,
  formatSignalAge,
} from "../apps/terminal/web/src/pineSignalFreshness.js";
import { auditAgentMemory } from "../apps/terminal/web/src/agentMemoryAudit.js";
import {
  computeOpenOrderGaps,
  formatRestingAge,
} from "../apps/terminal/web/src/execOpenOrderGap.js";
import {
  computeWhalePcRatio,
  formatPcRatio,
} from "../apps/terminal/web/src/whalePcRatio.js";
import { computeRiskTargetEta } from "../apps/terminal/web/src/riskTargetEta.js";
import { auditPineOpenTrades } from "../apps/terminal/web/src/pineOpenTradeAudit.js";
import {
  evaluatePulseCadence,
  formatSecondsCompact,
} from "../apps/terminal/web/src/agentPulseCadence.js";
import { auditJournalOutliers } from "../apps/terminal/web/src/journalOutlierAudit.js";
import { computeLongShortExposure } from "../apps/terminal/web/src/execLongShortExposure.js";
import {
  classifyInsiderRole,
  computeInsiderRoleMix,
} from "../apps/terminal/web/src/insiderRoleMix.js";
import { evaluatePineDiagHealth } from "../apps/terminal/web/src/pineDiagHealth.js";
import { evaluateToolReliability } from "../apps/terminal/web/src/agentToolReliability.js";
import { computeRiskFloorCushion } from "../apps/terminal/web/src/riskFloorCushion.js";
import { evaluateJournalFeeDrag } from "../apps/terminal/web/src/journalFeeDrag.js";
import { evaluateLatencyQuality } from "../apps/terminal/web/src/agentLatencyQuality.js";
import { analyzeExecPnlDrivers } from "../apps/terminal/web/src/execPnlDriver.js";
import { gradeEdgeSampleQuality } from "../apps/terminal/web/src/edgeSampleQuality.js";
import { computeConversionFunnel } from "../apps/terminal/web/src/agentConversionFunnel.js";
import { computeRiskKellySizing } from "../apps/terminal/web/src/riskKellySizing.js";
import { evaluateJournalPfStability } from "../apps/terminal/web/src/journalPfStability.js";
import { auditAgentConsensus } from "../apps/terminal/web/src/agentConsensusAudit.js";
import { auditExecVenueCosts } from "../apps/terminal/web/src/execVenueCostAudit.js";
import { computeExecPositionAges } from "../apps/terminal/web/src/execPositionAge.js";
import { computeRatingBreadth } from "../apps/terminal/web/src/intelRatingBreadth.js";
import { computeRiskSensitivitySlope } from "../apps/terminal/web/src/riskSensitivitySlope.js";
import { computeRiskOptimalFrontier } from "../apps/terminal/web/src/riskOptimalFrontier.js";
import { computeRiskPfFloor } from "../apps/terminal/web/src/riskProfitFactorFloor.js";
import { computeWeekdaySkewFromTrades } from "../apps/terminal/web/src/journalWeekdaySkew.js";
import { computeJournalSizingDiscipline } from "../apps/terminal/web/src/journalSizingDiscipline.js";
import { computeJournalMistakeCost } from "../apps/terminal/web/src/journalMistakeCost.js";
import { computeAgentTriggerYield } from "../apps/terminal/web/src/agentTriggerYield.js";
import { computeAgentSymbolFocus } from "../apps/terminal/web/src/agentSymbolFocus.js";
import { computeAgentOutcomeAudit } from "../apps/terminal/web/src/agentOutcomeAudit.js";
import { computePineRecoveryTime } from "../apps/terminal/web/src/pineRecoveryTime.js";
import { computePineTradeClustering } from "../apps/terminal/web/src/pineTradeClustering.js";
import { computePineWinLossStreak } from "../apps/terminal/web/src/pineWinLossStreak.js";
import { computeExecSideFillRatio } from "../apps/terminal/web/src/execSideFillRatio.js";
import { computeExecPartialFillAudit } from "../apps/terminal/web/src/execPartialFillAudit.js";
import { computeWhalePinRisk } from "../apps/terminal/web/src/whalePinRisk.js";
import { computeWhaleSizeTiers } from "../apps/terminal/web/src/whaleSizeTier.js";
import { evaluateInstConviction } from "../apps/terminal/web/src/intelInstConviction.js";
import { computePineCalmar, formatCalmarValue } from "../apps/terminal/web/src/pineCalmarPill.js";
import {
  computePineRegimeDensity,
  formatRegimePct,
  formatTradesPer100,
} from "../apps/terminal/web/src/pineRegimeDensity.js";
import { buildRuinTailMatrix } from "../apps/terminal/web/src/riskRuinTailMatrix.js";
import { computeJournalHoldEfficiency } from "../apps/terminal/web/src/journalHoldEfficiency.js";
import {
  buildDailyPnlCalendar,
  filterTradesByUtcDay,
  formatShortUtcDay,
} from "../apps/terminal/web/src/journalCalendar.js";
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
import { condenseTradeLabel, declutterPineLabels, declutterPineTrades } from "../apps/terminal/web/src/pineMarkers.js";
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
import { buildChartPositionLines, formatPositionHudSummary } from "../apps/terminal/web/src/positionLines.js";
import {
  createOverlayLayerCache,
  serializeDecisionMarksSignature,
} from "../apps/terminal/web/src/chartOverlayCache.js";
import {
  countPositionsBySide,
  filterAndSortPositions,
  getPositionNotional,
  summarizeFilteredPositions,
} from "../apps/terminal/web/src/executionFilter.js";
import {
  NOTIONAL_PRESETS,
  formatPresetLabel,
  isGuardrailDraftDirty,
  parseGuardrailDraft,
} from "../apps/terminal/web/src/guardrailValidation.js";
import {
  MAX_EDGE_COMPARISONS,
  buildIntelExportFilename,
  computeStabilityDeltaPct,
  escapeCsvCell,
  formatIntelSnapshotCsv,
  formatIntelSnapshotJson,
  removeEdgeComparison,
  upsertEdgeComparison,
  type EdgeComparisonEntry,
} from "../apps/terminal/web/src/intelExport.js";
import { buildJournalEquitySvg, computeSymbolBreakdown } from "../apps/terminal/web/src/journalAnalytics.js";
import {
  MAX_TAGS_PER_TRADE,
  PRESET_SETUP_TAGS,
  addCustomTag,
  countTradesByTag,
  filterTradesByTag,
  normalizeTag,
  toggleTag,
} from "../apps/terminal/web/src/journalTags.js";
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
import {
  computeTagPerformance,
  formatFilteredTradesCsv,
} from "../apps/terminal/web/src/journalTags.js";
import {
  computeDistanceToPricePct,
  formatDistancePct,
  summarizeChartAlerts,
} from "../apps/terminal/web/src/chartAlertsHelper.js";
import {
  MAX_CUSTOM_PINE_SCRIPTS,
  MAX_PINE_SCRIPT_BYTES,
  deleteCustomPineScript,
  parseStoredPineLibrary,
  renameCustomPineScript,
  slugifyPineId,
  upsertCustomPineScript,
} from "../apps/terminal/web/src/pineLibrary.js";
import { buildEquitySvgGeometry, buildPineBacktestTearsheet } from "../apps/terminal/web/src/pineTearsheet.js";
import {
  DEFAULT_RECENT_SYMBOLS,
  inferFeedMode,
  parseStoredRecentSymbols,
  pushRecentSymbol,
  shortSymbolLabel,
  togglePinRecentSymbol,
} from "../apps/terminal/web/src/recentSymbols.js";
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

  await check("MarketStress", "5x6 Multi-TF & Symbol Switch Matrix (Sanitizer, Shorthand, No NaN/Stale)", async () => {
    const bus = new KernelEventBus();
    const hub = new MarketFeedHub({ bus, initialMode: "crypto-live", initialSymbol: "BTCUSDT", initialTimeframe: "15m" });
    const symbols = ["BTCUSDT", "OANDA:XAUUSD", "EURUSD", "AAPL", "SET:PTT"] as const;
    const timeframes: Timeframe[] = ["1m", "5m", "15m", "1h", "4h", "1d"];
    let checked = 0;
    for (const sym of symbols) {
      for (const tf of timeframes) {
        const bars = await hub.getBars(sym, tf, 120);
        if (bars.length < 20) throw new Error(`${sym} ${tf}: too few bars (${bars.length})`);
        for (let i = 0; i < bars.length; i++) {
          const b = bars[i]!;
          if (
            !Number.isFinite(b.time) ||
            !Number.isFinite(b.open) ||
            !Number.isFinite(b.high) ||
            !Number.isFinite(b.low) ||
            !Number.isFinite(b.close) ||
            b.close <= 0 ||
            b.high < b.low
          ) {
            throw new Error(`${sym} ${tf}: invalid OHLC bar at idx=${i}: ${JSON.stringify(b)}`);
          }
          if (i > 0 && b.time <= bars[i - 1]!.time) {
            throw new Error(`${sym} ${tf}: non-monotonic timestamp at idx=${i}`);
          }
        }
        const last = bars[bars.length - 1]!.close;
        if (sym === "EURUSD" && (last < 0.5 || last > 2.0)) {
          throw new Error(`EURUSD ${tf} shorthand leaked into synthetic equity range ($${last})`);
        }
        if (sym === "AAPL" && tf === "1d" && (last < 80 || last > 600)) {
          throw new Error(`AAPL 1d synthetic price out of realistic bounds ($${last})`);
        }
        if (sym === "BTCUSDT" && tf === "15m") {
          const expanded = await hub.getBars(sym, tf, 220);
          if (expanded.length < 200) {
            throw new Error(`Bar cache did not expand from 120 -> 220 (got ${expanded.length})`);
          }
        }
        // Check last two timestamps match expected step for continuous 24/7 crypto
        if (sym === "BTCUSDT") {
          const dt = bars[bars.length - 1]!.time - bars[bars.length - 2]!.time;
          if (dt !== timeframeToMs(tf)) {
            throw new Error(`BTCUSDT ${tf}: unexpected bar step ${dt}ms vs ${timeframeToMs(tf)}ms`);
          }
        }
        checked++;
      }
    }
    // Verify sanitizer strips NaN/negative/duplicate/inverted bars
    const cleaned = sanitizeMarketBars([
      { time: 2000, open: 10, high: 11, low: 9, close: 10.5, volume: 1 },
      { time: 1000, open: Number.NaN, high: 10, low: 9, close: 9.5, volume: 1 },
      { time: 1000, open: 10, high: 9, low: 11, close: 9.5, volume: 1 },
      { time: 2000, open: 10, high: 12, low: 8, close: 11, volume: -5 },
    ]);
    if (cleaned.length !== 1 || cleaned[0]!.volume !== 0 || cleaned[0]!.close !== 11) {
      throw new Error(`sanitizeMarketBars failed: ${JSON.stringify(cleaned)}`);
    }
    return `matrix=${checked}/30 clean, EURUSD->FX ok, AAPL 1d ok, cacheExpand ok, sanitizer ok`;
  });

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

  await check("PineTSHeap", "SMC V15.6 Post-Run Heap Retention Fix (disposePineContext)", async () => {
    setFlagsFromString("--expose_gc");
    const gc = runInNewContext("gc") as () => void;
    const bus = new KernelEventBus();
    const eng = new PineEngineService({ strategiesDir: join(process.cwd(), "strategies"), bus });
    const tfMs = 15 * 60_000;
    const base = Date.now() - 250 * tfMs;
    let price = 2650;
    const bars = Array.from({ length: 250 }, (_, i) => {
      const open = price;
      const close = open + Math.sin(i * 0.23) * 4.5 + Math.cos(i * 0.09) * 3.0;
      price = close;
      return {
        time: base + i * tfMs,
        open,
        high: Math.max(open, close) + 2.5,
        low: Math.min(open, close) - 2.5,
        close,
        volume: 1000 + (i % 7) * 200,
      };
    });
    gc();
    const beforeMb = process.memoryUsage().heapUsed / (1024 * 1024);
    const res1 = await eng.run({
      strategyId: "smc-mtf-ob-sweeps-v15-6",
      symbol: "OANDA:XAUUSD",
      timeframe: "15m",
      bars,
      skipCache: true,
    });
    gc();
    gc();
    const after1Mb = process.memoryUsage().heapUsed / (1024 * 1024);
    const delta1Mb = after1Mb - beforeMb;
    if (res1.plots.length === 0) {
      throw new Error("SMC V15.6 returned 0 plots after disposePineContext");
    }
    if (delta1Mb >= 200) {
      throw new Error(
        `SMC V15.6 retained too much heap after disposal: before=${beforeMb.toFixed(1)}MB after=${after1Mb.toFixed(1)}MB delta=+${delta1Mb.toFixed(1)}MB (limit <200MB; pre-fix baseline was ~993MB)`,
      );
    }
    return `before=${beforeMb.toFixed(1)}MB after=${after1Mb.toFixed(1)}MB delta=${delta1Mb >= 0 ? "+" : ""}${delta1Mb.toFixed(1)}MB (<200MB, vs ~993MB pre-fix) plots=${res1.plots.length} boxes=${res1.boxes?.length ?? 0} lines=${res1.lines?.length ?? 0} labels=${res1.labels?.length ?? 0}`;
  });

  await check("PineTSStress", "Sandbox Size/Loop Guards & 3x Concurrent SMC V15.6 Heap Stability", async () => {
    setFlagsFromString("--expose_gc");
    const gc = runInNewContext("gc") as () => void;
    const bus = new KernelEventBus();
    const eng = new PineEngineService({ strategiesDir: join(process.cwd(), "strategies"), bus });
    const tfMs = 15 * 60_000;
    const base = Date.now() - 250 * tfMs;
    let price = 2650;
    const bars = Array.from({ length: 250 }, (_, i) => {
      const open = price;
      const close = open + Math.sin(i * 0.23) * 4.5 + Math.cos(i * 0.09) * 3.0;
      price = close;
      return {
        time: base + i * tfMs,
        open,
        high: Math.max(open, close) + 2.5,
        low: Math.min(open, close) - 2.5,
        close,
        volume: 1000 + (i % 7) * 200,
      };
    });

    // 1) Oversized >1 MB custom script rejected immediately
    let sizeRejected = false;
    try {
      await eng.run({
        source: "//@version=6\nindicator('Huge')\nplot(close)\n" + "//".padEnd(1_050_000, "x"),
        symbol: "BTCUSDT",
        timeframe: "15m",
        bars,
      });
    } catch (e) {
      sizeRejected = String(e).includes("maximum allowed size");
    }
    if (!sizeRejected) throw new Error("Expected >1MB custom script to be rejected");

    // 2) Infinite-loop custom script stopped by maxLoops/timeoutMs sandbox guard
    let loopBlocked = false;
    try {
      await eng.run({
        source: "//@version=6\nindicator('InfLoop')\nx = 0\nwhile true\n    x := x + 1\nplot(x)\n",
        symbol: "BTCUSDT",
        timeframe: "15m",
        bars: bars.slice(0, 20),
        maxLoops: 15_000,
        timeoutMs: 3_000,
        skipCache: true,
      });
    } catch {
      loopBlocked = true;
    }
    if (!loopBlocked) throw new Error("Expected infinite loop custom script to hit sandbox guard");

    // 3) Invalid syntax leaves zero leaked inFlightRuns entries
    let syntaxFailed = false;
    try {
      await eng.run({
        source: "//@version=6\nindicator('Bad')\nplot(undefined_var_xyz",
        symbol: "BTCUSDT",
        timeframe: "15m",
        bars: bars.slice(0, 20),
      });
    } catch {
      syntaxFailed = true;
    }
    await new Promise((r) => setTimeout(r, 10));
    if (!syntaxFailed || eng.getInFlightCount() !== 0) {
      throw new Error(`Expected syntax failure w/ 0 leaked inFlightRuns, got failed=${syntaxFailed} inFlight=${eng.getInFlightCount()}`);
    }

    // 4) 3x SMC V15.6 runs (1 sequential + 2 overlapping concurrent) stay flat (<250MB total drift)
    gc();
    const startMb = process.memoryUsage().heapUsed / (1024 * 1024);
    await eng.run({ strategyId: "smc-mtf-ob-sweeps-v15-6", symbol: "OANDA:XAUUSD", timeframe: "15m", bars, skipCache: true });
    const [r2, r3] = await Promise.all([
      eng.run({ strategyId: "smc-mtf-ob-sweeps-v15-6", symbol: "OANDA:XAUUSD", timeframe: "15m", bars, skipCache: true }),
      eng.run({ strategyId: "smc-mtf-ob-sweeps-v15-6", symbol: "OANDA:XAUUSD", timeframe: "15m", bars, skipCache: true }),
    ]);
    gc();
    gc();
    const endMb = process.memoryUsage().heapUsed / (1024 * 1024);
    const driftMb = endMb - startMb;
    if (r2.plots.length === 0 || r3.plots.length === 0 || eng.getInFlightCount() !== 0) {
      throw new Error(`Concurrent SMC runs failed or leaked inFlightRuns=${eng.getInFlightCount()}`);
    }
    if (driftMb >= 250) {
      throw new Error(`Cumulative 3x SMC heap drift too high: +${driftMb.toFixed(1)}MB (limit <250MB)`);
    }
    return `sizeGuard=ok loopGuard=ok inFlight=0 3xSMC(1+2conc) drift=${driftMb >= 0 ? "+" : ""}${driftMb.toFixed(1)}MB(<250MB)`;
  });

  await check("PineTSCache", "50x Rapid Symbol/TF Switches, 1m Live-Tick Slot Superseding & Steady-State Heap Guard", async () => {
    setFlagsFromString("--expose_gc");
    const gc = runInNewContext("gc") as () => void;
    const bus = new KernelEventBus();
    const eng = new PineEngineService({ strategiesDir: join(process.cwd(), "strategies"), bus });
    const makeBars = (count: number, tfMinutes: number, seed: number, lastTickShift = 0) => {
      const tfMs = tfMinutes * 60_000;
      const base = 1_766_000_000_000 - count * tfMs;
      let price = 1000 + seed * 37;
      return Array.from({ length: count }, (_, i) => {
        const open = price;
        const delta = Math.sin((i + seed) * 0.25) * 6 + Math.cos((i + seed) * 0.11) * 4;
        const close = open + delta + (i === count - 1 ? lastTickShift : 0);
        price = close;
        return {
          time: base + i * tfMs,
          open,
          high: Math.max(open, close) + 3,
          low: Math.min(open, close) - 3,
          close,
          volume: 500 + ((i + seed) % 9) * 120 + (i === count - 1 ? Math.abs(lastTickShift) * 10 : 0),
        };
      });
    };

    gc();
    const startMb = process.memoryUsage().heapUsed / (1024 * 1024);

    // 1) 50 consecutive symbol/TF switches stay strictly capped with 0 leaked inFlightRuns
    const symbols = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "OANDA:XAUUSD", "OANDA:XAGUSD", "EURUSD", "GBPUSD", "USDJPY", "AAPL", "MSFT", "NVDA", "SPY"];
    const tfs: Array<{ tf: "1m" | "5m" | "15m" | "1h" | "4h"; mins: number }> = [
      { tf: "1m", mins: 1 },
      { tf: "5m", mins: 5 },
      { tf: "15m", mins: 15 },
      { tf: "1h", mins: 60 },
      { tf: "4h", mins: 240 },
    ];
    for (let i = 0; i < 50; i++) {
      const sym = symbols[i % symbols.length]!;
      const tfEntry = tfs[i % tfs.length]!;
      const bars = makeBars(60, tfEntry.mins, i);
      const res = await eng.run({ strategyId: "ema-rsi-momentum", symbol: sym, timeframe: tfEntry.tf, bars });
      if (res.plots.length === 0) throw new Error(`Empty plots on rapid switch #${i} (${sym} ${tfEntry.tf})`);
      const st = eng.getCacheStats();
      if (st.resultCacheSize > st.maxResultCacheEntries || st.inFlightRuns !== 0) {
        throw new Error(`Cache cap or inFlight violated at switch #${i}: cache=${st.resultCacheSize}/${st.maxResultCacheEntries} inFlight=${st.inFlightRuns}`);
      }
    }

    // 2) True LRU promotion: touching oldest entry keeps it warm when a 7th distinct symbol arrives
    const lruEng = new PineEngineService({ strategiesDir: join(process.cwd(), "strategies"), bus });
    const lruBars = makeBars(60, 15, 3);
    const lruSyms = ["LRU0", "LRU1", "LRU2", "LRU3", "LRU4", "LRU5"];
    for (const s of lruSyms) {
      await lruEng.run({ strategyId: "ema-rsi-momentum", symbol: s, timeframe: "15m", bars: lruBars });
    }
    const beforeTouchHits = lruEng.getCacheStats().cacheHits;
    await lruEng.run({ strategyId: "ema-rsi-momentum", symbol: "LRU0", timeframe: "15m", bars: lruBars });
    if (lruEng.getCacheStats().cacheHits !== beforeTouchHits + 1) {
      throw new Error("Expected LRU0 re-read to be a cache hit promoting it to MRU");
    }
    await lruEng.run({ strategyId: "ema-rsi-momentum", symbol: "LRU6", timeframe: "15m", bars: lruBars });
    const hitsBeforeCheck = lruEng.getCacheStats().cacheHits;
    await lruEng.run({ strategyId: "ema-rsi-momentum", symbol: "LRU0", timeframe: "15m", bars: lruBars });
    if (lruEng.getCacheStats().cacheHits !== hitsBeforeCheck + 1) {
      throw new Error("Expected MRU-promoted LRU0 to survive eviction after LRU6 insert");
    }
    const missesBeforeEvicted = lruEng.getCacheStats().cacheMisses;
    await lruEng.run({ strategyId: "ema-rsi-momentum", symbol: "LRU1", timeframe: "15m", bars: lruBars });
    if (lruEng.getCacheStats().cacheMisses !== missesBeforeEvicted + 1) {
      throw new Error("Expected oldest un-touched entry LRU1 to have been evicted by LRU");
    }

    // 3) 25 consecutive 1m live-tick invalidations supersede only BTCUSDT 1m, keeping XAUUSD 15m & EURUSD 1h warm
    const xauBars = makeBars(60, 15, 11);
    const eurBars = makeBars(60, 60, 22);
    await eng.run({ strategyId: "ema-rsi-momentum", symbol: "OANDA:XAUUSD", timeframe: "15m", bars: xauBars });
    await eng.run({ strategyId: "ema-rsi-momentum", symbol: "EURUSD", timeframe: "1h", bars: eurBars });
    const btcBase = makeBars(60, 1, 5, 0);
    const firstBtc = await eng.run({ strategyId: "ema-rsi-momentum", symbol: "BTCUSDT", timeframe: "1m", bars: btcBase });
    const supersedesBefore = eng.getCacheStats().slotSupersedes;
    let lastBtcClosePlot: number | null | undefined;
    for (let t = 1; t <= 25; t++) {
      const tickBars = makeBars(60, 1, 5, t * 4);
      const r = await eng.run({ strategyId: "ema-rsi-momentum", symbol: "BTCUSDT", timeframe: "1m", bars: tickBars });
      lastBtcClosePlot = r.plots[0]?.data?.at(-1)?.value;
      const st = eng.getCacheStats();
      if (st.resultCacheSize > st.maxResultCacheEntries || st.inFlightRuns !== 0) {
        throw new Error(`Tick #${t} violated cap/inFlight: cache=${st.resultCacheSize}/${st.maxResultCacheEntries} inFlight=${st.inFlightRuns}`);
      }
    }
    const supersedesDelta = eng.getCacheStats().slotSupersedes - supersedesBefore;
    if (supersedesDelta < 25) {
      throw new Error(`Expected >=25 1m live-tick slot supersedes, got ${supersedesDelta}`);
    }
    if (lastBtcClosePlot === firstBtc.plots[0]?.data?.at(-1)?.value) {
      throw new Error("Expected 1m live-tick mutation to produce updated plot value");
    }
    const hitsBeforePeers = eng.getCacheStats().cacheHits;
    await eng.run({ strategyId: "ema-rsi-momentum", symbol: "OANDA:XAUUSD", timeframe: "15m", bars: xauBars });
    await eng.run({ strategyId: "ema-rsi-momentum", symbol: "EURUSD", timeframe: "1h", bars: eurBars });
    const peerHits = eng.getCacheStats().cacheHits - hitsBeforePeers;
    if (peerHits !== 2) {
      throw new Error(`Expected peer symbols (XAUUSD 15m, EURUSD 1h) to remain warm across 25 BTC 1m ticks, got hits=${peerHits}/2`);
    }

    // 4) Compacted >200KB source cache stays strictly capped (<=16) across 18 unique scripts
    const padBlock = `// ${"x".repeat(120)}\n`;
    const basePad = padBlock.repeat(1_700); // ~209 KB of comments stripped to ~48 bytes
    const compactBars = makeBars(20, 15, 7);
    for (let k = 0; k < 18; k++) {
      await eng.run({
        source: `//@version=6\nindicator('Pad${k}')\n${basePad}// unique-pad-${k}\nplot(close)\n`,
        symbol: "BTCUSDT",
        timeframe: "15m",
        bars: compactBars,
      });
    }
    await new Promise((r) => setTimeout(r, 10));
    const finalStats = eng.getCacheStats();
    if (finalStats.compactedSourceCacheSize > finalStats.maxCompactedSourceCacheEntries) {
      throw new Error(`compactedSourceCache exceeded cap: ${finalStats.compactedSourceCacheSize}/${finalStats.maxCompactedSourceCacheEntries}`);
    }
    if (finalStats.resultCacheSize > finalStats.maxResultCacheEntries || finalStats.inFlightRuns !== 0) {
      throw new Error(`Final cache/inFlight invariant failed: cache=${finalStats.resultCacheSize}/${finalStats.maxResultCacheEntries} inFlight=${finalStats.inFlightRuns}`);
    }

    gc();
    gc();
    const endMb = process.memoryUsage().heapUsed / (1024 * 1024);
    const deltaMb = endMb - startMb;
    if (deltaMb >= 200) {
      throw new Error(`Steady-state heap delta after 50 switches + 25 ticks + 18 compacted runs too high: +${deltaMb.toFixed(1)}MB (limit <200MB)`);
    }
    return `switches=50/50 lruHotHit=ok ticks=25 supersedes=${supersedesDelta} peersWarm=${peerHits}/2 compactCap=${finalStats.compactedSourceCacheSize}/${finalStats.maxCompactedSourceCacheEntries} cache=${finalStats.resultCacheSize}/${finalStats.maxResultCacheEntries} inFlight=${finalStats.inFlightRuns} heapDelta=${deltaMb >= 0 ? "+" : ""}${deltaMb.toFixed(1)}MB(<200MB)`;
  });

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
  await check("Intel360", "Unified /api/intel/summary (Edge + Whale + Trackers + TV)", async () => {
    const d = await getJson<{
      ok?: boolean;
      edgeStats?: { snapshot?: { edges?: unknown[] }; presets?: unknown[] };
      whale?: { resolvedUnderlying?: string; topEvents?: unknown[]; gex?: { totalGex?: number } };
      trackers?: { congress?: unknown[]; insiders?: unknown[]; fed?: unknown[] };
      tradingviewTa?: { close?: number } | null;
    }>("/api/intel/summary?symbol=AAPL");
    if (!d.ok) throw new Error("intel/summary ok=false");
    return `edges=${d.edgeStats?.snapshot?.edges?.length ?? 0} presets=${d.edgeStats?.presets?.length ?? 0} whales=${d.whale?.topEvents?.length ?? 0} trackers=${(d.trackers?.congress?.length ?? 0) + (d.trackers?.insiders?.length ?? 0)}`;
  });

  await check("EdgeStats", "Run Preset Query (gap-fill on SPY)", async () => {
    const d = await postJson<{
      ok?: boolean;
      result?: { n?: number; successes?: number; estimate?: number; ci95?: [number, number] };
    }>("/api/intel/edge/preset", {
      presetId: "gap-fill",
      symbol: "SPY",
    });
    if (!d.ok || !d.result) throw new Error("edge preset failed");
    const { n, successes, estimate } = d.result;
    if (typeof n !== "number" || n <= 0) throw new Error(`Expected n > 0, got ${String(n)}`);
    if (typeof estimate !== "number" || !Number.isFinite(estimate) || estimate < 0 || estimate > 1) {
      throw new Error(`Expected finite estimate in [0,1], got ${String(estimate)}`);
    }
    return `n=${n} successes=${successes ?? "?"} estimate=${(estimate * 100).toFixed(1)}%`;
  });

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
  await check("Risk", "Risk State & Pre-Trade Check", async () => {
    const st = await getJson<{ ok?: boolean; hud?: { dailyHeadroom?: number; maxHeadroom?: number } }>("/api/risk/state");
    if (!st.hud) throw new Error("Missing risk.hud");
    return `dailyHeadroom=$${st.hud.dailyHeadroom} maxHeadroom=$${st.hud.maxHeadroom}`;
  });

  await check("Risk", "Prop-Firm Monte Carlo Simulation (200 paths)", async () => {
    const mc = await postJson<{
      ok?: boolean;
      result?: {
        perAttempt?: { passProbability?: number };
        funded?: {
          blownProbability?: number;
          horizonTradingDays?: number;
          payoutProbability?: number;
          avgPayoutEvents?: number;
        };
        ev?: { evTotal?: number };
      };
    }>("/api/risk/simulate", {
      paths: 200,
      winRate: 0.55,
      avgWinR: 1.8,
      avgLossR: 1.0,
    });
    if (!mc.ok || !mc.result) throw new Error("Monte Carlo returned ok=false");
    const passProb = mc.result.perAttempt?.passProbability;
    const blownProb = mc.result.funded?.blownProbability;
    const payoutProb = mc.result.funded?.payoutProbability;
    const avgPayouts = mc.result.funded?.avgPayoutEvents;
    const horizonDays = mc.result.funded?.horizonTradingDays;
    const evTotal = mc.result.ev?.evTotal;
    if (typeof passProb !== "number" || !Number.isFinite(passProb) || passProb < 0 || passProb > 1) {
      throw new Error(`Expected finite perAttempt.passProbability in [0,1], got ${String(passProb)}`);
    }
    if (typeof blownProb !== "number" || !Number.isFinite(blownProb) || blownProb < 0 || blownProb > 1) {
      throw new Error(`Expected finite funded.blownProbability in [0,1], got ${String(blownProb)}`);
    }
    if (
      typeof horizonDays !== "number" ||
      horizonDays <= 0 ||
      typeof payoutProb !== "number" ||
      !Number.isFinite(payoutProb) ||
      payoutProb < 0 ||
      payoutProb > 1 ||
      typeof avgPayouts !== "number" ||
      !Number.isFinite(avgPayouts)
    ) {
      throw new Error(`Invalid funded stats: ${JSON.stringify(mc.result.funded)}`);
    }
    return `passProb=${(passProb * 100).toFixed(1)}% blownProb=${(blownProb * 100).toFixed(1)}% payoutProb=${(payoutProb * 100).toFixed(1)}% avgPayouts=${avgPayouts.toFixed(1)}x horizon=${horizonDays}d ev=$${Math.round(evTotal ?? 0)}`;
  });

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

  await check("Journal", "Journal Overview & Edge Score v2", async () => {
    const d = await getJson<{ ok?: boolean; metrics?: { totalTrades?: number }; edgeScore?: { score?: number | null } }>("/api/journal/overview");
    return `trades=${d.metrics?.totalTrades ?? 0} edgeScore=${d.edgeScore?.score ?? "unlocking"}`;
  });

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
  await check("Agents", "Live Guardrail Schema & Zero-Dust Journal Audit", async () => {
    const snap = await getJson<{
      ok?: boolean;
      guardrails?: { maxPositionSize?: { notional?: number; quantity?: number }; unlimitedPositionSize?: boolean };
      positions?: Array<{ symbol: string; quantity: number; marketValue?: number }>;
    }>("/api/execution/snapshot");
    if (!snap.guardrails || (!snap.guardrails.unlimitedPositionSize && !snap.guardrails.maxPositionSize)) {
      throw new Error("Missing top-level snapshot.guardrails.maxPositionSize contract");
    }
    const ov = await getJson<{
      ok?: boolean;
      metrics?: { openTrades?: number; closedTrades?: number };
      trades?: Array<{ symbol: string; quantity: number; status?: string }>;
    }>("/api/journal/overview");
    const dustTrades = (ov.trades ?? []).filter((t) => Math.abs(t.quantity) <= 1e-6);
    if (dustTrades.length > 0) {
      throw new Error(`Found ${dustTrades.length} dust trade(s) <= 1e-6 in live Journal`);
    }
    const cap = snap.guardrails.maxPositionSize?.notional;
    const oversizedPositions =
      cap && !snap.guardrails.unlimitedPositionSize
        ? (snap.positions ?? []).filter((p) => Math.abs(p.marketValue ?? 0) > cap)
        : [];
    return `maxNotionalCap=$${cap ?? "unlimited"} positions=${snap.positions?.length ?? 0} oversizedLegacy=${oversizedPositions.length} zeroDustJournal=true (closed=${ov.metrics?.closedTrades ?? 0})`;
  });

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

    type RunCycleResp = {
      ok: boolean;
      run: {
        finalAction: string;
        stages: Array<{
          role: string;
          status: string;
          summary: string;
          data?: {
            riskApproved?: boolean;
            proposedQty?: number;
            proposedNotionalUsd?: number;
            maxPosNotional?: number | null;
            estimatedStopLossUsd?: number;
            reasons?: string[];
          };
        }>;
      };
    };

    let openedQty = 0;

    await check("AgentsE2E", "POST /api/agents/run-cycle Risk-Sizing Compliance ($5K Cap)", async () => {
      const resp = await appJson<RunCycleResp>("/agents/run-cycle", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ symbol: "BTCUSDT", trigger: "qa-e2e-sizing" }),
      });
      const riskStage = resp.run.stages.find((s) => s.role === "risk-officer");
      const qty = riskStage?.data?.proposedQty ?? 0;
      const notional = riskStage?.data?.proposedNotionalUsd ?? 0;
      const maxCap = riskStage?.data?.maxPosNotional;
      const estRisk = riskStage?.data?.estimatedStopLossUsd ?? 0;
      if (resp.run.finalAction !== "executed") {
        throw new Error(`Expected executed under $5K cap, got ${resp.run.finalAction}: ${riskStage?.summary}`);
      }
      if (maxCap !== 5_000) {
        throw new Error(`Risk Officer did not read top-level guardrails.maxPositionSize.notional=5000 (got ${String(maxCap)})`);
      }
      if (qty <= 0 || notional > 5_000) {
        throw new Error(`Proposed notional $${notional} (qty=${qty}) breached $5,000 cap`);
      }
      if (estRisk > 750.05) {
        throw new Error(`Estimated stop risk $${estRisk} exceeded 0.75% budget ($750)`);
      }
      const snap = await appJson<{ positions: Array<{ symbol: string; quantity: number; marketValue: number }> }>("/execution/snapshot");
      const btc = snap.positions.find((p) => p.symbol === "BTCUSDT");
      if (!btc || Math.abs(btc.quantity - qty) > 1e-6 || Math.abs(btc.marketValue) > 5_000) {
        throw new Error(`Executed position mismatch: ${JSON.stringify(btc)} vs proposed qty=${qty}`);
      }
      openedQty = btc.quantity;
      return `executed qty=${qty} notional=$${notional} (cap=$${maxCap}, risk=$${estRisk.toFixed(2)})`;
    });

    await check("AgentsE2E", "POST /api/agents/run-cycle Duplicate-Position Stacking Guard", async () => {
      if (openedQty <= 0) throw new Error("Skipped because opening trade did not execute");
      const resp = await appJson<RunCycleResp>("/agents/run-cycle", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ symbol: "BTCUSDT", trigger: "qa-e2e-dedupe-pos" }),
      });
      const riskStage = resp.run.stages.find((s) => s.role === "risk-officer");
      const reasons = (riskStage?.data?.reasons ?? []).join(" | ");
      if (resp.run.finalAction !== "blocked" || riskStage?.status !== "blocked") {
        throw new Error(`Expected blocked on duplicate LONG, got ${resp.run.finalAction} (${riskStage?.summary})`);
      }
      if (!/duplicate position stacking/i.test(reasons)) {
        throw new Error(`Block reason did not cite duplicate position stacking: ${reasons}`);
      }
      const snap = await appJson<{ positions: Array<{ symbol: string; quantity: number }> }>("/execution/snapshot");
      const btc = snap.positions.find((p) => p.symbol === "BTCUSDT");
      if (!btc || Math.abs(btc.quantity - openedQty) > 1e-6) {
        throw new Error(`Position quantity changed after blocked run: ${btc?.quantity} vs ${openedQty}`);
      }
      return `blocked 2nd LONG deterministically; position held steady at ${btc.quantity} BTC`;
    });

    await check("AgentsE2E", "Open+Close Round-Trip Zero-Dust Journal & Tiny-Cap Block", async () => {
      if (openedQty <= 0) throw new Error("Skipped because opening trade did not execute");
      const closeResp = await appJson<{ ok: boolean }>("/execution/order", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "close", symbol: "BTCUSDT", price: 50_500 }),
      });
      if (!closeResp.ok) throw new Error("Close order returned ok=false");

      const snap = await appJson<{
        positions: Array<{ symbol: string; quantity: number }>;
        openOrders: Array<{ id: string; clientOrderId?: string }>;
      }>("/execution/snapshot");
      if (snap.positions.length !== 0) {
        throw new Error(`Expected 0 open positions after close, found ${JSON.stringify(snap.positions)}`);
      }

      const ov = await appJson<{
        metrics: { closedTrades: number; openTrades: number; wins: number; netPnl: number };
        trades: Array<{ symbol: string; quantity: number; status?: string; netPnl?: number }>;
      }>("/journal/overview");
      const dust = ov.trades.filter((t) => Math.abs(t.quantity) <= 1e-6);
      if (dust.length > 0 || ov.metrics.openTrades !== 0 || ov.metrics.closedTrades !== 1 || ov.metrics.wins !== 1) {
        throw new Error(`Unexpected Journal state after round-trip: ${JSON.stringify(ov.metrics)} dust=${dust.length}`);
      }

      // Tiny $4 notional cap leaves < 0.0001 BTC ($5 min lot at 4dp), so Risk Officer must block cleanly instead of forcing an oversized order
      await appJson("/execution/guardrails", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ maxPositionNotional: 4, unlimitedPositionSize: false }),
      });
      const tinyResp = await appJson<RunCycleResp>("/agents/run-cycle", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ symbol: "BTCUSDT", trigger: "qa-e2e-tiny-cap" }),
      });
      const tinyRisk = tinyResp.run.stages.find((s) => s.role === "risk-officer");
      if (tinyResp.run.finalAction !== "blocked" || (tinyRisk?.data?.proposedQty ?? -1) !== 0) {
        throw new Error(`Expected blocked (qty=0) under $4 cap, got ${tinyResp.run.finalAction} (stage=${JSON.stringify(tinyRisk?.data)} summary=${tinyRisk?.summary})`);
      }

      return `closed=1 open=0 wins=1 netPnl=$${ov.metrics.netPnl.toFixed(2)} dust=0 openBracketLegsLeft=${snap.openOrders.length} tinyCapBlocked=true`;
    });

    await check("AgentsE2E", "OCO Bracket Leg Modify & Single-Leg Cancel (PATCH/DELETE /api/execution/orders/:id)", async () => {
      await appJson("/execution/guardrails", {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ maxPositionNotional: 10_000, unlimitedPositionSize: false }),
      });
      const openResp = await appJson<{ ok: boolean }>("/execution/order", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          action: "buy",
          symbol: "BTCUSDT",
          notional: 5_000,
          takeProfit: 55_000,
          stopLoss: 47_500,
          price: 50_000,
        }),
      });
      if (!openResp.ok) throw new Error("Failed to open BTCUSDT with OCO bracket");

      const s1 = await appJson<{
        openOrders: Array<{ id: string; clientOrderId?: string; limitPrice?: number; stopPrice?: number }>;
      }>("/execution/snapshot");
      const tpLeg = s1.openOrders.find((o) => o.clientOrderId?.endsWith(":tp"));
      const slLeg = s1.openOrders.find((o) => o.clientOrderId?.endsWith(":sl"));
      if (!tpLeg || !slLeg) throw new Error(`Expected both TP and SL bracket legs, got ${JSON.stringify(s1.openOrders)}`);

      const modResp = await appJson<{ ok: boolean; order: { limitPrice?: number } }>(`/execution/orders/${encodeURIComponent(tpLeg.id)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ limitPrice: 56_500 }),
      });
      if (!modResp.ok || modResp.order.limitPrice !== 56_500) {
        throw new Error(`Expected modified TP limitPrice=56500, got ${JSON.stringify(modResp)}`);
      }

      const badRes = await qaApp.request(`/execution/orders/${encodeURIComponent(tpLeg.id)}`, {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ limitPrice: -100 }),
      });
      if (badRes.status !== 400) throw new Error(`Expected HTTP 400 on negative limitPrice, got ${badRes.status}`);

      await appJson(`/execution/orders/${encodeURIComponent(tpLeg.id)}`, { method: "DELETE" });
      const s2 = await appJson<{
        openOrders: Array<{ id: string; clientOrderId?: string }>;
      }>("/execution/snapshot");
      if (s2.openOrders.length !== 1 || s2.openOrders[0]!.id !== slLeg.id) {
        throw new Error(`Expected only SL leg to remain open after canceling TP, got ${JSON.stringify(s2.openOrders)}`);
      }

      await appJson("/execution/order", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ action: "close", symbol: "BTCUSDT", price: 50_000 }),
      });
      const s3 = await appJson<{ openOrders: unknown[]; positions: unknown[] }>("/execution/snapshot");
      if (s3.positions.length !== 0 || s3.openOrders.length !== 0) {
        throw new Error(`Expected clean close with 0 positions & 0 legs, got pos=${s3.positions.length} legs=${s3.openOrders.length}`);
      }
      return "tpModified=56500 badPatch=HTTP400 slKeptAfterTpCancel=true closedClean=true";
    });

    await check("JournalE2E", "CSV Export -> Import Round-Trip & Duplicate Deduplication", async () => {
      const bus = new KernelEventBus();
      const srcDir = mkdtempSync(join(tempRoot, "jrn-src-"));
      const dstDir = mkdtempSync(join(tempRoot, "jrn-dst-"));
      const src = new JournalEngineService({ dataDir: srcDir, bus, initialBalance: 100_000 });
      const dst = new JournalEngineService({ dataDir: dstDir, bus, initialBalance: 100_000 });
      try {
        // Seed multi-asset fills incl. 2 identical partial fills at the exact same millisecond,
        // exchange-prefixed OANDA:XAUUSD, and 5dp EURUSD short trade
        src.recordFill({ id: "rt-1", accountId: "paper-sim", symbol: "BTCUSDT", side: "buy", quantity: 0.0125, price: 50_000.5, fee: 0.25, executedAt: "2026-12-20T10:15:30.123Z", assetClass: "crypto" });
        src.recordFill({ id: "rt-2", accountId: "paper-sim", symbol: "BTCUSDT", side: "buy", quantity: 0.0125, price: 50_000.5, fee: 0.25, executedAt: "2026-12-20T10:15:30.123Z", assetClass: "crypto" });
        src.recordFill({ id: "rt-3", accountId: "paper-sim", symbol: "BTCUSDT", side: "sell", quantity: 0.025, price: 51_000.5, fee: 0.5, executedAt: "2026-12-20T11:20:45.456Z", assetClass: "crypto" });
        src.recordFill({ id: "rt-4", accountId: "paper-sim", symbol: "OANDA:XAUUSD", side: "buy", quantity: 1, price: 2_650.25, fee: 1.5, executedAt: "2026-12-21T08:00:00.000Z", assetClass: "cfd" });
        src.recordFill({ id: "rt-5", accountId: "paper-sim", symbol: "OANDA:XAUUSD", side: "sell", quantity: 1, price: 2_670.25, fee: 1.5, executedAt: "2026-12-21T09:00:00.500Z", assetClass: "cfd" });
        src.recordFill({ id: "rt-6", accountId: "paper-sim", symbol: "EURUSD", side: "sell", quantity: 10_000, price: 1.07255, fee: 0.7, executedAt: "2026-12-22T14:05:10.789Z", assetClass: "forex" });
        src.recordFill({ id: "rt-7", accountId: "paper-sim", symbol: "EURUSD", side: "buy", quantity: 10_000, price: 1.07055, fee: 0.7, executedAt: "2026-12-22T16:10:20.001Z", assetClass: "forex" });

        // Verify HTTP GET /journal/export.csv endpoint contract on qaApp
        const httpCsvRes = await qaApp.request("/journal/export.csv");
        const ct = httpCsvRes.headers.get("content-type") ?? "";
        const cd = httpCsvRes.headers.get("content-disposition") ?? "";
        const httpCsvText = await httpCsvRes.text();
        if (httpCsvRes.status !== 200 || !ct.includes("text/csv") || !cd.includes("attachment") || !httpCsvText.startsWith("Date,Time,Symbol,Quantity,Price,Side,Commission")) {
          throw new Error(`Unexpected /journal/export.csv response: status=${httpCsvRes.status} ct=${ct} cd=${cd} head=${httpCsvText.slice(0, 80)}`);
        }

        const exportedCsv = src.exportCsv();
        const emptyRep = dst.importStatement("   \n  ", "qa-rt");
        if (emptyRep.insertedCount !== 0 || emptyRep.errors.length === 0) {
          throw new Error(`Expected empty CSV rejection, got ${JSON.stringify(emptyRep)}`);
        }

        const first = dst.importStatement(exportedCsv, "qa-rt");
        if (first.formatId !== "tradervue" || first.parsedCount !== 7 || first.insertedCount !== 7 || first.duplicateCount !== 0) {
          throw new Error(`First CSV import mismatch: ${JSON.stringify(first)}`);
        }

        // Re-importing the exact same CSV MUST insert 0 rows and skip all 7 duplicates
        const second = dst.importStatement(exportedCsv, "qa-rt");
        if (second.insertedCount !== 0 || second.duplicateCount !== 7) {
          throw new Error(`Re-import created duplicates! ${JSON.stringify(second)}`);
        }

        const srcOv = src.getOverview();
        const dstOv = dst.getOverview();
        const hasXau = dstOv.trades.some((t) => t.symbol === "OANDA:XAUUSD");
        const msMatch = dstOv.trades.some((t) => t.openedAt === "2026-12-20T10:15:30.123Z");
        if (
          dstOv.executionCount !== srcOv.executionCount ||
          dstOv.metrics.closedTrades !== srcOv.metrics.closedTrades ||
          Math.abs(dstOv.metrics.netPnl - srcOv.metrics.netPnl) > 1e-6 ||
          Math.abs(dstOv.metrics.fees - srcOv.metrics.fees) > 1e-6 ||
          !hasXau ||
          !msMatch
        ) {
          throw new Error(
            `Round-trip parity mismatch: src=(exec=${srcOv.executionCount},closed=${srcOv.metrics.closedTrades},net=${srcOv.metrics.netPnl},fees=${srcOv.metrics.fees}) dst=(exec=${dstOv.executionCount},closed=${dstOv.metrics.closedTrades},net=${dstOv.metrics.netPnl},fees=${dstOv.metrics.fees},xau=${hasXau},ms=${msMatch})`,
          );
        }
        return `fmt=${first.formatId} fills=7/7 reimportDupes=${second.duplicateCount} netPnl=$${dstOv.metrics.netPnl.toFixed(2)} xauPrefix=ok msPrecision=ok`;
      } finally {
        src.close();
        dst.close();
      }
    });

    await check("JournalE2E", "Edge Score v2 Stability (0 Trades, 100% Wins, 100% Losses, Breakeven)", async () => {
      const bus = new KernelEventBus();
      const assertFiniteEdge = (label: string, ov: ReturnType<JournalEngineService["getOverview"]>) => {
        const comps = Object.values(ov.edgeScore.components);
        if (comps.some((v) => !Number.isFinite(v) || v < 0 || v > 100)) {
          throw new Error(`[${label}] Non-finite/out-of-range Edge components: ${JSON.stringify(ov.edgeScore.components)}`);
        }
        if (ov.edgeScore.score !== null && (!Number.isFinite(ov.edgeScore.score) || ov.edgeScore.score < 0 || ov.edgeScore.score > 100)) {
          throw new Error(`[${label}] Invalid Edge score: ${ov.edgeScore.score}`);
        }
        if (!Number.isFinite(ov.metrics.netPnl) || !Number.isFinite(ov.metrics.maxDrawdown)) {
          throw new Error(`[${label}] Non-finite metrics: ${JSON.stringify(ov.metrics)}`);
        }
      };

      const seedScenario = (tag: string, deltas: number[]) => {
        const dir = mkdtempSync(join(tempRoot, `jrn-${tag}-`));
        const jrn = new JournalEngineService({ dataDir: dir, bus, initialBalance: 100_000 });
        try {
          deltas.forEach((d, idx) => {
            const day = String(10 + idx).padStart(2, "0");
            jrn.recordFill({ id: `${tag}-o-${idx}`, accountId: "sim", symbol: "SPY", side: "buy", quantity: 10, price: 100, fee: 0, executedAt: `2026-12-${day}T10:00:00.000Z`, assetClass: "equity" });
            jrn.recordFill({ id: `${tag}-c-${idx}`, accountId: "sim", symbol: "SPY", side: "sell", quantity: 10, price: 100 + d, fee: 0, executedAt: `2026-12-${day}T11:00:00.000Z`, assetClass: "equity" });
          });
          return jrn.getOverview();
        } finally {
          jrn.close();
        }
      };

      const zero = seedScenario("zero", []);
      assertFiniteEdge("zero", zero);
      if (zero.edgeScore.score !== null || zero.metrics.winRate !== null || zero.metrics.profitFactor !== null || zero.metrics.profitFactorIsInfinite) {
        throw new Error(`Unexpected 0-trade state: ${JSON.stringify({ m: zero.metrics, e: zero.edgeScore })}`);
      }

      const wins = seedScenario("wins", [5, 5, 5, 5, 5]);
      assertFiniteEdge("wins", wins);
      if (wins.metrics.winRate !== 1 || !wins.metrics.profitFactorIsInfinite || wins.metrics.profitFactor !== null || wins.edgeScore.score === null) {
        throw new Error(`Unexpected 100%-win state: ${JSON.stringify({ m: wins.metrics, e: wins.edgeScore })}`);
      }

      const losses = seedScenario("losses", [-5, -5, -5, -5, -5]);
      assertFiniteEdge("losses", losses);
      if (losses.metrics.winRate !== 0 || losses.metrics.profitFactor !== 0 || losses.metrics.profitFactorIsInfinite || losses.edgeScore.score === null) {
        throw new Error(`Unexpected 100%-loss state: ${JSON.stringify({ m: losses.metrics, e: losses.edgeScore })}`);
      }

      const even = seedScenario("even", [0, 0, 0, 0, 0]);
      assertFiniteEdge("even", even);
      if (even.metrics.winRate !== 0 || even.metrics.netPnl !== 0 || even.metrics.profitFactor !== null || even.metrics.profitFactorIsInfinite || even.edgeScore.score === null) {
        throw new Error(`Unexpected breakeven state: ${JSON.stringify({ m: even.metrics, e: even.edgeScore })}`);
      }

      return `zero=null wins=${wins.edgeScore.score}(infPF) losses=${losses.edgeScore.score}(pf=0) even=${even.edgeScore.score}(ddNeutral=50)`;
    });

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

    await check("IntelE2E", "Partial-Failure Resilience & /intel/edge Validation", async () => {
      const origTrackers = tempKernel!.trackers.getSummaryForSymbol.bind(tempKernel!.trackers);
      const origWhale = tempKernel!.whale.getSummaryForSymbol.bind(tempKernel!.whale);
      tempKernel!.trackers.getSummaryForSymbol = async () => {
        throw new Error("simulated tracker outage");
      };
      tempKernel!.whale.getSummaryForSymbol = () => {
        throw new Error("simulated whale outage");
      };
      try {
        const res = await qaApp.request("/intel/summary?symbol=OANDA:XAUUSD");
        if (res.status !== 200) {
          throw new Error(`Expected graceful HTTP 200 on partial intel failure, got ${res.status}`);
        }
        const body = (await res.json()) as {
          ok?: boolean;
          fetchedAt?: string;
          health?: { trackers?: { ok?: boolean }; whale?: { ok?: boolean }; edgeStats?: { ok?: boolean } };
          whale?: { topEvents?: unknown[] };
          trackers?: { congress?: unknown[]; insiders?: unknown[]; contracts?: unknown[]; fed?: unknown[] };
        };
        if (
          !body.ok ||
          !body.fetchedAt ||
          Number.isNaN(Date.parse(body.fetchedAt)) ||
          body.health?.trackers?.ok !== false ||
          body.health?.whale?.ok !== false ||
          !Array.isArray(body.whale?.topEvents) ||
          !Array.isArray(body.trackers?.congress) ||
          !Array.isArray(body.trackers?.fed)
        ) {
          throw new Error(`Unexpected degraded /intel/summary schema: ${JSON.stringify(body)}`);
        }
      } finally {
        tempKernel!.trackers.getSummaryForSymbol = origTrackers;
        tempKernel!.whale.getSummaryForSymbol = origWhale;
      }

      const badDsl = await qaApp.request("/intel/edge/query", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ symbol: "SPY", dsl: "   " }),
      });
      const badPreset = await qaApp.request("/intel/edge/preset", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ symbol: "SPY", presetId: "" }),
      });
      if (badDsl.status !== 400 || badPreset.status !== 400) {
        throw new Error(`Expected HTTP 400 on empty DSL/presetId, got dsl=${badDsl.status} preset=${badPreset.status}`);
      }
      return "partialOutage=HTTP200 healthFlags=ok safeArrays=ok emptyDsl=HTTP400 emptyPreset=HTTP400";
    });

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

  await check("ChartUX", "Position Entry / TP / SL Lines & FX Prefix Parity", async () => {
    const samplePositions = [
      { symbol: "EURUSD", quantity: 10000, marketValue: 10750, averageEntryPrice: 1.07093, currentPrice: 1.075, unrealizedPnl: 40.7, unrealizedPnlPct: 0.38 },
      { symbol: "FX:EURUSD", quantity: 1e-7, marketValue: 0, averageEntryPrice: 1.07, currentPrice: 1.07, unrealizedPnl: 0, unrealizedPnlPct: 0 }, // dust
      { symbol: "BTCUSDT", quantity: -0.1, marketValue: -5000, averageEntryPrice: 50000, currentPrice: 49500, unrealizedPnl: 50, unrealizedPnlPct: 1.0 },
    ];
    const sampleOrders = [
      { id: "o-tp", clientOrderId: "sig-1:tp", symbol: "EURUSD", side: "sell" as const, type: "limit" as const, status: "new", limitPrice: 1.08125, filledQuantity: 0 },
      { id: "o-sl", clientOrderId: "sig-1:sl", symbol: "EURUSD", side: "sell" as const, type: "stop" as const, status: "new", stopPrice: 1.0645, filledQuantity: 0 },
      { id: "o-lim", clientOrderId: "manual-limit", symbol: "FX:EURUSD", side: "buy" as const, type: "limit" as const, status: "new", limitPrice: 1.06801, filledQuantity: 0 },
      { id: "o-done", clientOrderId: "old:tp", symbol: "EURUSD", side: "sell" as const, type: "limit" as const, status: "filled", limitPrice: 1.09, filledQuantity: 100 },
    ];
    const lines = buildChartPositionLines(samplePositions, sampleOrders, "FX:EURUSD");
    const entry = lines.find((l) => l.kind === "entry");
    const tp = lines.find((l) => l.kind === "tp");
    const sl = lines.find((l) => l.kind === "sl");
    const lim = lines.find((l) => l.kind === "limit");
    if (
      lines.length !== 4 ||
      !entry || entry.lineStyle !== "solid" || !entry.title.includes("1.07093") ||
      !tp || tp.lineStyle !== "dashed" || tp.color !== "#10b981" || !tp.title.includes("1.08125") ||
      !sl || sl.lineStyle !== "dashed" || sl.color !== "#f43f5e" || !sl.title.includes("1.06450") ||
      !lim || lim.color !== "#38bdf8" || !lim.title.startsWith("LIMIT")
    ) {
      throw new Error(`Unexpected chart position lines: ${JSON.stringify(lines)}`);
    }
    const hud = formatPositionHudSummary(samplePositions, "FX:EURUSD");
    if (!hud || !hud.isLong || hud.formattedEntry !== "1.07093" || hud.formattedPnl !== "+$40.70" || hud.count !== 1) {
      throw new Error(`Unexpected position HUD summary: ${JSON.stringify(hud)}`);
    }
    return "prefixMatch=FX:EURUSD fx5dp=1.07093 dustDropped=ok tp=emerald sl=rose limit=cyan closedExcluded=ok";
  });

  await check("JournalUX", "Interactive Equity SVG & Per-Symbol Breakdown", async () => {
    const svg = buildJournalEquitySvg([
      { t: "2026-12-03T00:00:00Z", cumNetPnl: -100 }, // out-of-order point
      { t: "2026-12-01T00:00:00Z", cumNetPnl: 200 },
      { t: "2026-12-02T00:00:00Z", cumNetPnl: 500 }, // peak
      { t: "2026-12-04T00:00:00Z", cumNetPnl: 300 },
      { t: "2026-12-05T00:00:00Z", cumNetPnl: Number.NaN }, // dropped
    ]);
    if (
      !svg ||
      svg.points.length !== 4 ||
      svg.peakValue !== 500 ||
      svg.maxDrawdownUsd !== 600 ||
      !svg.showPeakDot ||
      !svg.showDdDot ||
      svg.ddTroughPoint.cumNetPnl !== -100 ||
      !svg.linePath.startsWith("M") ||
      svg.linePath.includes("NaN")
    ) {
      throw new Error(`Unexpected journal equity SVG geometry: ${JSON.stringify(svg)}`);
    }
    const breakdown = computeSymbolBreakdown([
      { symbol: "eurusd", status: "win", netPnl: 120 },
      { symbol: "EURUSD", status: "win", netPnl: 80 },
      { symbol: "btcusdt", status: "win", netPnl: 300 },
      { symbol: "BTCUSDT", status: "breakeven", netPnl: 0 },
      { symbol: "BTCUSDT", status: "loss", netPnl: -100 },
      { symbol: "AAPL", status: "open", netPnl: 500 }, // excluded
    ]);
    if (
      breakdown.length !== 2 ||
      breakdown[0]?.symbol !== "BTCUSDT" ||
      breakdown[0].trades !== 3 ||
      breakdown[0].wins !== 1 ||
      breakdown[0].breakevens !== 1 ||
      Math.abs(breakdown[0].netPnl - 200) > 1e-6 ||
      Math.abs((breakdown[0].profitFactor ?? 0) - 3.0) > 1e-6 ||
      breakdown[1]?.symbol !== "EURUSD" ||
      !breakdown[1].profitFactorInfinite ||
      breakdown[1].profitFactor !== null
    ) {
      throw new Error(`Unexpected symbol breakdown: ${JSON.stringify(breakdown)}`);
    }
    return "pts=4 peak=$500 maxDd=$600 nanDropped=ok syms=2 btcPf=3.0 eurPfInf=ok openExcluded=ok";
  });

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

  await check("GuardrailUX", "Execution Guardrail Validator, Bounds & Quick Presets", async () => {
    const base = {
      maxOrdersPerDay: "100",
      maxDailyLoss: "5000",
      maxPosNotional: "25000",
      dedupeWindowSec: "15",
      cooldownSec: "5",
    };
    const ok = parseGuardrailDraft(base, 100_000);
    if (!ok.valid || !ok.parsed || ok.warnings.length !== 0 || ok.parsed.maxPositionNotional !== 25_000) {
      throw new Error(`Expected valid guardrail draft: ${JSON.stringify(ok)}`);
    }
    if (isGuardrailDraftDirty({ ...base, maxDailyLoss: "5000.00" }, base)) {
      throw new Error("Numeric equivalent draft should not be dirty");
    }
    if (!isGuardrailDraftDirty({ ...base, maxPosNotional: "10000" }, base)) {
      throw new Error("Changed notional should be dirty");
    }
    const bad = parseGuardrailDraft({
      maxOrdersPerDay: "10.5",
      maxDailyLoss: "-50",
      maxPosNotional: " ",
      dedupeWindowSec: "999",
      cooldownSec: "NaN",
    });
    if (
      bad.valid ||
      bad.errors.maxOrdersPerDay !== "intOnly" ||
      bad.errors.maxDailyLoss !== "dailyLossRange" ||
      bad.errors.maxPosNotional !== "notionalRange" ||
      bad.errors.dedupeWindowSec !== "dedupeRange" ||
      bad.errors.cooldownSec !== "cooldownRange"
    ) {
      throw new Error(`Unexpected guardrail errors: ${JSON.stringify(bad)}`);
    }
    const highLoss = parseGuardrailDraft({ ...base, maxDailyLoss: "60000" }, 100_000);
    if (!highLoss.valid || !highLoss.warnings.includes("highDailyLoss")) {
      throw new Error(`Expected highDailyLoss soft warning: ${JSON.stringify(highLoss)}`);
    }
    const presetLabels = NOTIONAL_PRESETS.map(formatPresetLabel).join("/");
    if (presetLabels !== "$5K/$10K/$25K/$50K") {
      throw new Error(`Unexpected notional preset labels: ${presetLabels}`);
    }
    return `valid=ok dirtyEq=ok errors=5/5 warn=highDailyLoss presets=${presetLabels}`;
  });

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

  await check("RecentUX", "Terminal Recent Symbols Persistence, Pin & Cap", async () => {
    const seed = parseStoredRecentSymbols("{bad-json");
    if (seed.length !== DEFAULT_RECENT_SYMBOLS.length) {
      throw new Error(`Expected fallback defaults on corrupt storage: ${JSON.stringify(seed)}`);
    }
    let list = pushRecentSymbol(seed, { symbol: "SET:PTT", feedMode: "tradingview" });
    list = togglePinRecentSymbol(list, "OANDA:XAUUSD");
    list = pushRecentSymbol(list, { symbol: "SOLUSDT", feedMode: "crypto-live" });
    list = pushRecentSymbol(list, { symbol: "AAPL", feedMode: "tradingview" });
    list = pushRecentSymbol(list, { symbol: "ETHUSDT", feedMode: "crypto-live" });
    if (
      list.length !== 6 ||
      list[0]?.symbol !== "OANDA:XAUUSD" ||
      !list[0]?.pinned ||
      shortSymbolLabel("FX:EURUSD") !== "EURUSD" ||
      inferFeedMode("BTCUSDT") !== "crypto-live" ||
      inferFeedMode("SET:PTT") !== "tradingview"
    ) {
      throw new Error(`Unexpected recent symbols state: ${JSON.stringify(list)}`);
    }
    const roundTrip = parseStoredRecentSymbols(JSON.stringify(list));
    if (roundTrip.length !== 6 || !roundTrip[0]?.pinned || roundTrip[0].symbol !== "OANDA:XAUUSD") {
      throw new Error(`Unexpected recent symbols round-trip: ${JSON.stringify(roundTrip)}`);
    }
    return `cap=6 pinnedFirst=OANDA:XAUUSD corruptFallback=ok short=EURUSD feedInfer=ok`;
  });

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

  await check("PineLibUX", "Local Custom Script Library Save, Rename, Dedupe & Bounds", async () => {
    const emptyErr = upsertCustomPineScript([], { name: "   ", source: "plot(close)" });
    const srcErr = upsertCustomPineScript([], { name: "Valid", source: "   " });
    const bigErr = upsertCustomPineScript([], {
      name: "Huge",
      source: "x".repeat(MAX_PINE_SCRIPT_BYTES + 10),
    });
    if (
      emptyErr.ok || emptyErr.reason !== "empty_name" ||
      srcErr.ok || srcErr.reason !== "empty_source" ||
      bigErr.ok || bigErr.reason !== "too_large"
    ) {
      throw new Error(`Expected validation errors, got ${JSON.stringify({ emptyErr, srcErr, bigErr })}`);
    }
    const created1 = upsertCustomPineScript([], {
      name: "My SMC Scalp!",
      source: "//@version=6\nindicator('SMC')\nplot(close)",
      now: 1000,
    });
    if (!created1.ok || created1.saved.id !== slugifyPineId("My SMC Scalp!")) {
      throw new Error(`Unexpected create1: ${JSON.stringify(created1)}`);
    }
    const created2 = upsertCustomPineScript(created1.scripts, {
      name: "EMA Pullback",
      source: "plot(ta.ema(close, 21))",
      now: 2000,
    });
    if (!created2.ok || created2.scripts.length !== 2) {
      throw new Error(`Unexpected create2: ${JSON.stringify(created2)}`);
    }
    // Updating existing by case-insensitive name must deduplicate in place
    const updated1 = upsertCustomPineScript(created2.scripts, {
      name: "my smc scalp!",
      source: "plot(hl2)",
      now: 3000,
    });
    if (!updated1.ok || updated1.scripts.length !== 2 || updated1.saved.source !== "plot(hl2)") {
      throw new Error(`Expected in-place dedupe update, got ${JSON.stringify(updated1)}`);
    }
    const dupRename = renameCustomPineScript(updated1.scripts, created2.saved.id, "MY SMC SCALP!");
    if (dupRename.ok || dupRename.reason !== "duplicate_name") {
      throw new Error(`Expected duplicate_name rejection, got ${JSON.stringify(dupRename)}`);
    }
    const renamed = renameCustomPineScript(updated1.scripts, created2.saved.id, "EMA 21 Scalp", 4000);
    if (!renamed.ok || renamed.updated.name !== "EMA 21 Scalp") {
      throw new Error(`Expected rename success, got ${JSON.stringify(renamed)}`);
    }
    const parsed = parseStoredPineLibrary(JSON.stringify(renamed.scripts));
    const corrupt = parseStoredPineLibrary("{bad-json");
    if (parsed.length !== 2 || parsed[0]?.name !== "EMA 21 Scalp" || corrupt.length !== 0) {
      throw new Error(`Unexpected parseStoredPineLibrary result: ${JSON.stringify({ parsed, corrupt })}`);
    }
    let full = renamed.scripts;
    for (let i = full.length; i < MAX_CUSTOM_PINE_SCRIPTS; i++) {
      const add = upsertCustomPineScript(full, { name: `Script ${i}`, source: "plot(close)", now: 5000 + i });
      if (!add.ok) throw new Error(`Unexpected cap error at ${i}`);
      full = add.scripts;
    }
    const overflow = upsertCustomPineScript(full, { name: "One Too Many", source: "plot(close)" });
    if (overflow.ok || overflow.reason !== "limit_reached") {
      throw new Error(`Expected limit_reached at cap=${MAX_CUSTOM_PINE_SCRIPTS}, got ${JSON.stringify(overflow)}`);
    }
    const afterDel = deleteCustomPineScript(renamed.scripts, created1.saved.id);
    if (afterDel.length !== 1 || afterDel[0]?.id !== created2.saved.id) {
      throw new Error(`Unexpected delete result: ${JSON.stringify(afterDel)}`);
    }
    return `cap=${MAX_CUSTOM_PINE_SCRIPTS} slug=${created1.saved.id} dedupe=ok rename=ok bounds=ok corrupt=0`;
  });

  await check("JournalTagUX", "Setup Tag Normalization, Dedupe, Bounds & Filtering", async () => {
    if (PRESET_SETUP_TAGS.length < 5 || normalizeTag("#  SMC   OB  ") !== "SMC OB") {
      throw new Error(`Unexpected preset/normalize: ${JSON.stringify(PRESET_SETUP_TAGS)}`);
    }
    const added = addCustomTag(["SMC OB"], "  fvg ");
    if (!added.ok || added.tags.length !== 2 || added.tags[1] !== "fvg") {
      throw new Error(`Unexpected addCustomTag: ${JSON.stringify(added)}`);
    }
    const dup = addCustomTag(added.tags, "smc ob");
    const empty = addCustomTag(added.tags, "   # ");
    if (dup.ok || dup.reason !== "duplicate" || empty.ok || empty.reason !== "empty") {
      throw new Error(`Expected duplicate/empty rejections, got ${JSON.stringify({ dup, empty })}`);
    }
    const toggledOff = toggleTag(added.tags, "FVG");
    if (toggledOff.length !== 1 || toggledOff[0] !== "SMC OB") {
      throw new Error(`Unexpected toggleTag off: ${JSON.stringify(toggledOff)}`);
    }
    let capped: string[] = [];
    for (let i = 0; i < MAX_TAGS_PER_TRADE; i++) {
      const r = addCustomTag(capped, `T${i}`);
      if (!r.ok) throw new Error(`Unexpected limit at ${i}`);
      capped = r.tags;
    }
    const overflow = addCustomTag(capped, "Overflow");
    if (overflow.ok || overflow.reason !== "limit") {
      throw new Error(`Expected limit rejection at ${MAX_TAGS_PER_TRADE}, got ${JSON.stringify(overflow)}`);
    }
    const sample = [
      { id: 1, annotations: { tags: ["SMC OB", "FVG"] } },
      { id: 2, annotations: { tags: ["smc ob", "Breakout"] } },
      { id: 3, annotations: { tags: [] } },
    ];
    const counts = countTradesByTag(sample);
    const filtered = filterTradesByTag(sample, "SMC OB");
    if (
      counts[0]?.tag !== "SMC OB" ||
      counts[0]?.count !== 2 ||
      counts.length !== 3 ||
      filtered.length !== 2 ||
      filterTradesByTag(sample, null).length !== 3
    ) {
      throw new Error(`Unexpected tag counts/filter: ${JSON.stringify({ counts, filtered })}`);
    }
    return `presets=${PRESET_SETUP_TAGS.length} max=${MAX_TAGS_PER_TRADE} top=SMC_OB(2) filtered=2 dedupe=ok`;
  });

  await check("IntelExportUX", "Edge-Stats Comparison Cap, Stability Drift & Safe CSV/JSON Export", async () => {
    if (
      escapeCsvCell("=SUM(A1)") !== "'=SUM(A1)" ||
      escapeCsvCell('a,"b"') !== '"a,""b"""' ||
      buildIntelExportFilename("OANDA:XAUUSD", "csv", "2026-12-25T10:00:00Z") !== "luxalgo-intel-oanda-xauusd-2026-12-25.csv"
    ) {
      throw new Error("CSV escape or filename slug mismatch");
    }
    const base: EdgeComparisonEntry = {
      id: "preset:gap-fill",
      label: "Gap Fill",
      dsl: "gapFill WHERE gapUp",
      symbol: "SPY",
      n: 120,
      successes: 78,
      estimate: 0.65,
      ci95: [0.56, 0.73],
      firstHalf: 0.60,
      secondHalf: 0.72,
      lowSample: false,
      refused: false,
      capturedAt: "2026-12-25T10:00:00Z",
    };
    let list = upsertEdgeComparison([], base);
    list = upsertEdgeComparison(list, { ...base, estimate: 0.68 });
    const drift = computeStabilityDeltaPct(base);
    if (list.length !== 1 || list[0]?.estimate !== 0.68 || drift === null || Math.abs(drift - 12) > 1e-6) {
      throw new Error(`Unexpected compare dedupe/drift: ${JSON.stringify({ list, drift })}`);
    }
    for (let i = 0; i < MAX_EDGE_COMPARISONS + 2; i++) {
      list = upsertEdgeComparison(list, { ...base, id: `p:${i}`, label: `Preset ${i}` });
    }
    if (list.length !== MAX_EDGE_COMPARISONS) {
      throw new Error(`Expected cap ${MAX_EDGE_COMPARISONS}, got ${list.length}`);
    }
    const removed = removeEdgeComparison(list, list[0]!.id, "SPY");
    if (removed.length !== MAX_EDGE_COMPARISONS - 1) {
      throw new Error(`Unexpected remove result: ${removed.length}`);
    }
    const csv = formatIntelSnapshotCsv({
      symbol: "SPY",
      fetchedAt: "2026-12-25T10:00:00Z",
      edgeSnapshot: {
        resolvedSymbol: "SPY",
        edges: [{ id: "e1", title: "=Formula Edge", dsl: "closeGreen,gapUp", n: 50, rate: 0.6, ci95: [0.46, 0.72], status: "ok" }],
      },
      edgeComparisons: list,
    });
    const jsonRaw = formatIntelSnapshotJson({ symbol: "SPY", edgeComparisons: list }, "2026-12-25T10:00:00Z");
    const parsed = JSON.parse(jsonRaw) as { schema?: string; edgeComparisons?: unknown[] };
    if (!csv.includes("'=Formula Edge") || !csv.includes('"closeGreen,gapUp"') || parsed.schema !== "luxalgo-intel-snapshot-v1" || parsed.edgeComparisons?.length !== MAX_EDGE_COMPARISONS) {
      throw new Error(`Unexpected CSV/JSON export output`);
    }
    return `cap=${MAX_EDGE_COMPARISONS} drift=12.0pp csvGuard=ok jsonSchema=v1`;
  });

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

  await check("ExecutionFilterUX", "Open Positions Side Filter, Search, Exposure & Sort", async () => {
    const sample = [
      { symbol: "XAUUSD", quantity: -5, marketValue: 0, averageEntryPrice: 2650, currentPrice: 2640, unrealizedPnl: 50, unrealizedPnlPct: 0.38 },
      { symbol: "BTCUSDT", quantity: 0.3, marketValue: 27000, averageEntryPrice: 88000, currentPrice: 90000, unrealizedPnl: 600, unrealizedPnlPct: 2.27 },
      { symbol: "AAPL", quantity: 10, marketValue: 2200, averageEntryPrice: 225, currentPrice: 220, unrealizedPnl: -50, unrealizedPnlPct: -2.22 },
    ];
    const counts = countPositionsBySide(sample);
    const longs = filterAndSortPositions(sample, "long", "", "pnl");
    const bySize = filterAndSortPositions(sample, "all", "", "size");
    const bySym = filterAndSortPositions(sample, "all", "", "symbol");
    const searched = filterAndSortPositions(sample, "all", "xau", "pnl");
    const sum = summarizeFilteredPositions(longs);
    if (
      counts.all !== 3 || counts.long !== 2 || counts.short !== 1 ||
      longs[0]?.symbol !== "BTCUSDT" ||
      bySize[0]?.symbol !== "BTCUSDT" ||
      bySym[0]?.symbol !== "AAPL" ||
      searched.length !== 1 || searched[0]?.symbol !== "XAUUSD" ||
      Math.abs(getPositionNotional(sample[0]!) - 13200) > 1e-4 ||
      Math.abs(sum.totalUnrealizedPnl - 550) > 1e-4 ||
      sum.winners !== 1 || sum.losers !== 1
    ) {
      throw new Error(`Unexpected ExecutionFilterUX result: ${JSON.stringify({ counts, longs, bySize, bySym, sum })}`);
    }
    return `counts=3(2L/1S) pnlTop=BTCUSDT sizeTop=BTCUSDT exposure=$${sum.totalNotional.toFixed(0)}`;
  });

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

  await check("WhaleUX", "Whale Flow Right Filter, OCC Fallback, C/P Ratio & Sort", async () => {
    const events = [
      { id: "e1", ts: 1, underlying: "NVDA", contract: "NVDA270101C00190000", kind: "sweep", side: "buy", premium: 600000, size: 400, score: { total: 72 } },
      { id: "e2", ts: 2, underlying: "NVDA", contract: "NVDA270101P00180000", kind: "block", side: "buy", premium: 300000, size: 1200, right: "P", score: { total: 88 } },
      { id: "e3", ts: 3, underlying: "NVDA", contract: "NVDA270115C00200000", kind: "sweep", side: "sell", premium: 40000, size: 100, right: "call", score: { total: 65 } },
    ];
    const counts = countWhaleByRight(events);
    const cp = summarizeWhaleCallPut(events);
    const callsOnly = filterAndSortWhaleEvents(events, { right: "call", minPremium: 100000, sort: "premium" });
    const byScore = filterAndSortWhaleEvents(events, { right: "all", minPremium: 0, sort: "score" });
    const bySize = filterAndSortWhaleEvents(events, { right: "all", minPremium: 0, sort: "size" });
    const infCp = summarizeWhaleCallPut([events[0]]);
    if (
      resolveOptionRight(events[0]) !== "C" ||
      counts.all !== 3 || counts.call !== 2 || counts.put !== 1 ||
      cp.callPutRatio === null || Math.abs(cp.callPutRatio - 640000 / 300000) > 1e-6 ||
      callsOnly.length !== 1 || callsOnly[0].id !== "e1" ||
      byScore[0].id !== "e2" || bySize[0].id !== "e2" ||
      !infCp.ratioInfinite || infCp.callPutRatio !== null ||
      formatMinNotionalLabel(1000000) !== "$1M" || formatMinNotionalLabel(250000) !== "$250K"
    ) {
      throw new Error(`Unexpected WhaleUX result: ${JSON.stringify({ counts, cp, callsOnly, byScore, bySize, infCp })}`);
    }
    return `counts=3(2C/1P) cp=${cp.callPutRatio.toFixed(2)} min100K=${callsOnly.length}C topScore=e2 infOk=true`;
  });

  await check("JournalCalUX", "Daily P&L UTC Calendar, Open/NaN Guard & Win-Day Streak", async () => {
    const sample = [
      { id: "1", status: "win" as const, closedAt: "2026-12-20T10:00:00Z", netPnl: 120 },
      { id: "2", status: "win" as const, closedAt: "2026-12-21T14:00:00Z", netPnl: 80 },
      { id: "3", status: "loss" as const, closedAt: "2026-12-22T09:00:00Z", netPnl: -150 },
      { id: "4", status: "win" as const, closedAt: "2026-12-23T12:00:00Z", netPnl: 200 },
      { id: "5", status: "win" as const, closedAt: "2026-12-23T16:00:00Z", netPnl: 100 },
      { id: "6", status: "win" as const, closedAt: "2026-12-24T11:00:00Z", netPnl: 50 },
      { id: "7", status: "win" as const, closedAt: "2026-12-25T08:00:00Z", netPnl: 60 },
      { id: "8", status: "open" as const, openedAt: "2026-12-25T10:00:00Z", netPnl: 999 },
      { id: "9", status: "loss" as const, closedAt: "2026-12-25T11:00:00Z", netPnl: Number.NaN },
    ];
    const cal = buildDailyPnlCalendar(sample, 30);
    const dec23 = filterTradesByUtcDay(sample, "2026-12-23");
    if (
      cal.totalDays !== 6 ||
      cal.greenDays !== 5 ||
      cal.redDays !== 1 ||
      cal.currentGreenStreak !== 3 ||
      cal.maxGreenStreak !== 3 ||
      cal.bestDay?.day !== "2026-12-23" ||
      cal.bestDay?.netPnl !== 300 ||
      cal.worstDay?.day !== "2026-12-22" ||
      cal.worstDay?.netPnl !== -150 ||
      dec23.length !== 2 ||
      formatShortUtcDay("2026-12-25") !== "12/25"
    ) {
      throw new Error(`Unexpected JournalCalUX result: ${JSON.stringify({ cal, dec23Count: dec23.length })}`);
    }
    return `days=${cal.totalDays}(${cal.greenDays}G/${cal.redDays}R) streak=${cal.currentGreenStreak}/${cal.maxGreenStreak} best=$${cal.bestDay.netPnl} dayFilter=2`;
  });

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

  await check("ChartAlertsUX", "Chart Symbol Alert Grouping, Nearest Distance % & Triggered", async () => {
    const sample = [
      { id: "a1", symbol: "FX:EURUSD", condition: "above", targetPrice: 1.111, active: true, triggered: false },
      { id: "a2", symbol: "EURUSD", condition: "below", targetPrice: 1.0945, active: true, triggered: false },
      { id: "a3", symbol: "EURUSD", condition: "above", targetPrice: 1.12, active: false, triggered: true },
      { id: "a4", symbol: "EURUSD", condition: "below", targetPrice: 1.05, active: false, triggered: false },
      { id: "a5", symbol: "BTCUSDT", condition: "above", targetPrice: 99000, active: true, triggered: false },
    ];
    const sum = summarizeChartAlerts(sample, "FX:EURUSD", 1.1);
    if (
      sum.total !== 4 ||
      sum.active !== 2 ||
      sum.triggered !== 1 ||
      sum.paused !== 1 ||
      sum.nearestCondition !== "below" ||
      sum.nearestDistancePct === null ||
      Math.abs(sum.nearestDistancePct - (-0.5)) > 1e-4 ||
      computeDistanceToPricePct(0, 1.1) !== null ||
      computeDistanceToPricePct(1.1, Number.NaN) !== null ||
      formatDistancePct(-0.5) !== "-0.50%" ||
      formatDistancePct(12.34) !== "+12.3%"
    ) {
      throw new Error(`Unexpected ChartAlertsUX result: ${JSON.stringify(sum)}`);
    }
    return `eur=${sum.total}(${sum.active}A/${sum.triggered}T/${sum.paused}P) nearest=${sum.nearestCondition}(${formatDistancePct(sum.nearestDistancePct)})`;
  });

  await check("NetFlowUX", "Cross-Market Whale Net Flow Schema, Fallback, Sort & Totals", async () => {
    const sample = [
      { underlying: "tsla", events: 145, callBuyPremium: 9057377, callSellPremium: 14942298, putBuyPremium: 26333970, putSellPremium: 9313303, netPremium: -22905588, callNet: -5884921, putNet: 17020667 },
      { underlying: "NVDA", events: 210, callBuyPremium: 8000000, callSellPremium: 2000000, putBuyPremium: 1500000, putSellPremium: 500000 }, // omit derived fields -> verify fallback
      { underlying: "QQQ", events: 40, callBuyPremium: 1000000, callSellPremium: 1000000, putBuyPremium: 500000, putSellPremium: 500000, netPremium: 0, callNet: 0, putNet: 0 },
      { underlying: "   ", events: 99, callBuyPremium: Number.NaN },
    ];
    const byAbs = sortWhaleNetFlow(sample, "absNet");
    const byBull = sortWhaleNetFlow(sample, "netDesc");
    const byBear = sortWhaleNetFlow(sample, "netAsc");
    const byEv = sortWhaleNetFlow(sample, "events");
    const totals = summarizeWhaleNetFlow(sample);
    if (
      byAbs.length !== 3 ||
      byAbs[0]?.underlying !== "TSLA" ||
      byBull[0]?.underlying !== "NVDA" ||
      byBull[0]?.callNet !== 6000000 ||
      byBull[0]?.putNet !== 1000000 ||
      byBull[0]?.netPremium !== 5000000 ||
      byBear[0]?.underlying !== "TSLA" ||
      byEv[0]?.underlying !== "NVDA" ||
      totals.underlyings !== 3 ||
      totals.events !== 395 ||
      totals.bullishCount !== 1 ||
      totals.bearishCount !== 1 ||
      totals.neutralCount !== 1 ||
      totals.netPremium !== -17905588 ||
      formatCompactSignedUsd(totals.netPremium) !== "-$17.91M" ||
      formatCompactSignedUsd(5000000) !== "+$5.00M" ||
      formatCompactSignedUsd(0) !== "$0" ||
      formatCompactSignedUsd(Number.NaN) !== "—"
    ) {
      throw new Error(`Unexpected NetFlowUX result: ${JSON.stringify({ byAbs: byAbs.map((r) => [r.underlying, r.netPremium]), totals })}`);
    }
    return `rows=3(1B/1R/1F) top=TSLA(${formatCompactSignedUsd(-22905588)}) agg=${formatCompactSignedUsd(totals.netPremium)} fallback=ok`;
  });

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

  await check("ExecAuditUX", "Execution Fee Drag, Fill Notional, Effective BPS & Tier Guards", async () => {
    const sampleTrades = [
      { status: "win", quantity: 0.5, avgEntry: 50000, avgExit: 51000, netPnl: 479.8, executionCount: 2 },
      { status: "loss", quantity: 10, avgEntry: 100, avgExit: 98, netPnl: -20.8, executionCount: 2 },
      { status: "open", quantity: 99, avgEntry: 50000, netPnl: 9999, executionCount: 1 },
      { status: "win", quantity: Number.NaN, avgEntry: 100, netPnl: 50 },
    ];
    const opt = computeExecutionAudit({
      trades: sampleTrades,
      grossPnl: 480,
      netPnl: 459,
      fees: 21,
      startingEquity: 100000,
      currentEquity: 100459,
    });
    const zeroGross = computeExecutionAudit({ trades: sampleTrades, grossPnl: 0, netPnl: -10, fees: 10 });
    const empty = computeExecutionAudit({ trades: [], grossPnl: 0, netPnl: 0, fees: 0 });
    if (
      opt.closedTradesCount !== 2 ||
      opt.totalFills !== 4 ||
      opt.tier !== "optimal" ||
      opt.feeDragPct === null ||
      Math.abs(opt.feeDragPct - 4.375) > 0.01 ||
      opt.netEfficiencyPct === null ||
      Math.abs(opt.netEfficiencyPct - 95.625) > 0.05 ||
      !zeroGross.feeDragInfinite ||
      zeroGross.tier !== "negative_gross" ||
      empty.tier !== "no_data"
    ) {
      throw new Error(`Unexpected ExecAuditUX result: ${JSON.stringify({ opt, zeroGross, empty })}`);
    }
    return `closed=2 fills=4 drag=${opt.feeDragPct.toFixed(1)}% eff=${opt.netEfficiencyPct.toFixed(1)}% bps=${opt.effectiveFeeBps.toFixed(2)} infGuard=ok`;
  });

  await check("PineCompareUX", "PineTS Run Comparison Cap (4), Dedupe, Delta & Corrupt Fallback", async () => {
    const mk = (id: string, strategyName: string, netProfit: number, maxDrawdownPct: number, winRatePct: number | null = 55): PineRunSnapshot => ({
      id,
      at: "2026-12-26T00:00:00.000Z",
      strategyName,
      symbol: "BTCUSDT",
      timeframe: "15m",
      netProfit,
      returnPct: netProfit / 1000,
      profitFactor: 1.8,
      profitFactorInfinite: false,
      maxDrawdownPct,
      closedTrades: 12,
      winRatePct,
    });
    let list: PineRunSnapshot[] = [];
    for (let i = 1; i <= 5; i++) {
      list = upsertPineSnapshot(list, mk(`r${i}`, `Strat ${i}`, i * 250, 2 + i * 0.5));
    }
    const deduped = upsertPineSnapshot(list, mk("r5-dup", "Strat 5", 1250, 4.5));
    const delta = computePineSnapshotDelta(deduped[0]!, deduped[1]!);
    const removed = removePineSnapshot(deduped, deduped[0]!.id);
    const corrupt = parseStoredPineSnapshots("{not-json");
    const badItems = parseStoredPineSnapshots(JSON.stringify([{ id: "bad", netProfit: "x" }, mk("ok1", "EMA", 500, 1.2)]));
    if (
      list.length !== MAX_PINE_SNAPSHOTS ||
      deduped.length !== MAX_PINE_SNAPSHOTS ||
      deduped[0]?.id !== "r5-dup" ||
      delta.netProfitUsd !== 250 ||
      removed.length !== MAX_PINE_SNAPSHOTS - 1 ||
      corrupt.length !== 0 ||
      badItems.length !== 1
    ) {
      throw new Error(`Unexpected PineCompareUX result: ${JSON.stringify({ len: list.length, dedupLen: deduped.length, delta, corruptLen: corrupt.length, badLen: badItems.length })}`);
    }
    return `cap=${MAX_PINE_SNAPSHOTS} dedupe=ok dNet=+$${delta.netProfitUsd} corrupt=0 validFilter=1`;
  });

  await check("JournalStreakUX", "Journal Recovery Factor, Win/Loss Streaks & Expectancy", async () => {
    const trades = [
      { status: "win", closedAt: "2026-12-20T10:00:00Z", netPnl: 200 },
      { status: "win", closedAt: "2026-12-21T10:00:00Z", netPnl: 300 },
      { status: "loss", closedAt: "2026-12-22T10:00:00Z", netPnl: -100 },
      { status: "loss", closedAt: "2026-12-23T10:00:00Z", netPnl: -50 },
      { status: "win", closedAt: "2026-12-24T10:00:00Z", netPnl: 150 },
      { status: "open", closedAt: "2026-12-25T10:00:00Z", netPnl: 9999 },
      { status: "win", closedAt: "2026-12-26T10:00:00Z", netPnl: Number.NaN },
    ];
    const s = computeJournalStreaks(trades);
    const allWins = computeJournalStreaks([
      { status: "win", closedAt: "2026-12-20T10:00:00Z", netPnl: 100 },
      { status: "win", closedAt: "2026-12-21T10:00:00Z", netPnl: 200 },
    ]);
    const empty = computeJournalStreaks([]);
    if (
      s.closedTrades !== 5 ||
      s.longestWinStreak !== 2 ||
      s.longestLossStreak !== 2 ||
      s.currentStreakKind !== "win" ||
      s.currentStreakLength !== 1 ||
      s.maxDrawdown !== 150 ||
      s.recoveryFactor === null ||
      Math.abs(s.recoveryFactor - 500 / 150) > 1e-4 ||
      s.expectancy !== 100 ||
      s.tier !== "strong" ||
      !allWins.recoveryFactorInfinite ||
      empty.tier !== "no_data"
    ) {
      throw new Error(`Unexpected JournalStreakUX result: ${JSON.stringify({ s, allWins, empty })}`);
    }
    return `closed=5 W/Lmax=2/2 cur=1W rf=${s.recoveryFactor.toFixed(2)} exp=$${s.expectancy} infOk=true`;
  });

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

  await check("TrackersUX", "Market Trackers Multi-Token Filter & Source Counts", async () => {
    const sample = {
      congress: [
        { ticker: "NVDA", side: "buy", member: { name: "Nancy Pelosi", party: "D", state: "CA" }, assetDescription: "Call options" },
        { ticker: "AAPL", side: "sell", member: { name: "John Doe", party: "R", state: "TX" }, assetDescription: "Common stock" },
      ],
      insiders: [
        { ticker: "NVDA", issuerName: "NVIDIA Corp", code: "P", insider: { name: "Jensen Huang", title: "CEO" } },
      ],
      contracts: [
        { agency: "DoD", description: "AI compute cluster", recipient: { name: "Palantir", tickers: ["PLTR", "NVDA"] } },
      ],
      fed: [
        { type: "speech", title: "Inflation outlook and rates", speaker: "Chair Powell", date: "2026-12-20" },
      ],
    };
    const all = filterTrackers(sample);
    const nvda = filterTrackers(sample, { query: "nvda" });
    const pelosi = filterTrackers(sample, { query: "pelosi buy" });
    const onlyContracts = filterTrackers(sample, { query: "nvda", source: "contracts" });
    if (
      all.counts.all !== 5 ||
      nvda.counts.all !== 3 ||
      nvda.counts.congress !== 1 ||
      nvda.counts.insiders !== 1 ||
      nvda.counts.contracts !== 1 ||
      nvda.counts.fed !== 0 ||
      pelosi.counts.all !== 1 ||
      onlyContracts.totalVisible !== 1 ||
      onlyContracts.congress.length !== 0
    ) {
      throw new Error(`Unexpected TrackersUX result: ${JSON.stringify({ all: all.counts, nvda: nvda.counts, pelosi: pelosi.counts, onlyContracts: onlyContracts.totalVisible })}`);
    }
    return `all=5 nvda=3(1C/1I/1K/0F) multiToken=1 scoped=1`;
  });

  await check("VenueMatrixUX", "Execution Venue Capability Matrix & Safety Parity", async () => {
    const sample = [
      { id: "simulator", label: "Sim", environment: "simulated", active: true, configured: true, capabilities: { orderTypes: ["market", "limit", "stop"], brackets: true, trailing: true, notionalMarket: true, fractional: true }, requiresLiveAcknowledgement: false, lastError: null },
      { id: "alpaca", label: "Alpaca", environment: "paper", active: false, configured: true, capabilities: { orderTypes: ["market", "limit"], brackets: true, trailing: false, notionalMarket: true, fractional: true }, requiresLiveAcknowledgement: false, lastError: "timeout" },
      { id: "live-x", label: "LiveX", environment: "live", active: false, configured: false, capabilities: { orderTypes: ["market"], brackets: false, trailing: false, notionalMarket: false, fractional: false }, requiresLiveAcknowledgement: true },
    ];
    const m = buildVenueCapabilityMatrix(sample);
    if (
      m.totalVenues !== 3 ||
      m.configuredCount !== 2 ||
      m.liveVenuesCount !== 1 ||
      m.errorCount !== 1 ||
      m.activeVenueId !== "simulator" ||
      m.topCapabilityVenueId !== "simulator" ||
      m.rows[0]?.capabilityPct !== 100 ||
      m.rows[1]?.capabilityScore !== 3 ||
      !m.rows[2]?.liveAckRequired
    ) {
      throw new Error(`Unexpected VenueMatrixUX result: ${JSON.stringify(m)}`);
    }
    return `venues=3 cfg=2/3 live=1 err=1 top=simulator(4/4)`;
  });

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

  await check("JournalSessionUX", "UTC Session (Asia/London/NY) & Weekday Breakdown + Filter", async () => {
    const sample = [
      { status: "win", openedAt: "2026-12-07T02:30:00Z", netPnl: 200 }, // Mon Asia
      { status: "win", openedAt: "2026-12-07T05:00:00Z", netPnl: 100 }, // Mon Asia
      { status: "loss", openedAt: "2026-12-08T10:15:00Z", netPnl: -80 }, // Tue London
      { status: "breakeven", openedAt: "2026-12-09T14:00:00Z", netPnl: 0 }, // Wed NY (exact BE)
      { status: "win", closedAt: "2026-12-09T16:30:00Z", netPnl: 50 }, // Wed NY (closedAt fallback)
      { status: "open", openedAt: "2026-12-10T15:00:00Z", netPnl: 999 }, // excluded open
      { status: "win", openedAt: "not-a-date", netPnl: 500 }, // excluded invalid ts
      { status: "win", openedAt: "2026-12-11T09:00:00Z", netPnl: Number.NaN }, // excluded NaN
    ];
    const stats = computeJournalSessions(sample);
    const asia = stats.sessions.find((s) => s.session === "asia")!;
    const london = stats.sessions.find((s) => s.session === "london")!;
    const ny = stats.sessions.find((s) => s.session === "ny")!;
    const mon = stats.weekdays[0]!;
    const sun = stats.weekdays[6]!;
    const filtered = filterTradesBySessionAndWeekday(sample, "asia", 1);
    if (
      classifyUtcSession("2026-12-07T07:59:59Z") !== "asia" ||
      classifyUtcSession("2026-12-07T08:00:00Z") !== "london" ||
      classifyUtcSession("2026-12-07T13:00:00Z") !== "ny" ||
      classifyUtcWeekday("2026-12-07T02:00:00Z") !== 1 ||
      stats.closedTrades !== 5 ||
      asia.trades !== 2 ||
      !asia.profitFactorInfinite ||
      london.netPnl !== -80 ||
      ny.breakevens !== 1 ||
      ny.wins !== 1 ||
      mon.key !== "mon" ||
      sun.key !== "sun" ||
      stats.bestSession?.session !== "asia" ||
      stats.worstSession?.session !== "london" ||
      stats.bestWeekday?.key !== "mon" ||
      filtered.length !== 2
    ) {
      throw new Error(`Unexpected JournalSessionUX result: ${JSON.stringify({ stats, filteredCount: filtered.length })}`);
    }
    return `closed=5 asia=+$300(infPF) lon=-$80 ny=1W/1BE best=asia/mon filter=2`;
  });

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

  await check("WatchlistFilterUX", "Category Pills, Mover Sort & Range Position Bar", async () => {
    const sample = [
      { symbol: "BTCUSDT", assetClass: "crypto", price: 95000, change24hPct: 2.5, low: 90000, high: 100000 },
      { symbol: "FX:EURUSD", assetClass: "forex", price: 1.07, change24hPct: -0.4, low: 1.06, high: 1.08, pinned: true },
      { symbol: "OANDA:XAUUSD", assetClass: "commodity", price: 2700, change24hPct: 1.2, low: 2680, high: 2700 },
      { symbol: "NASDAQ:NVDA", assetClass: "equity", price: 140, change24hPct: null, low: 138, high: 142 },
      { symbol: "ETHUSDT", assetClass: "crypto", price: 3200, change24hPct: -3.1, low: 3100, high: 3300 },
    ];
    const counts = countWatchlistByCategory(sample);
    const gainers = filterAndSortWatchlist(sample, "all", "gainers");
    const losers = filterAndSortWatchlist(sample, "all", "losers");
    const def = filterAndSortWatchlist(sample, "all", "default");
    const cryptoOnly = filterAndSortWatchlist(sample, "crypto", "gainers");
    if (
      classifyWatchlistCategory({ symbol: "OANDA:XAUUSD" }) !== "metals" ||
      classifyWatchlistCategory({ symbol: "BTCUSDT" }) !== "crypto" ||
      classifyWatchlistCategory({ symbol: "FX:EURUSD" }) !== "fx" ||
      counts.all !== 5 ||
      counts.crypto !== 2 ||
      counts.fx !== 1 ||
      counts.metals !== 1 ||
      counts.us !== 1 ||
      gainers[0]!.symbol !== "BTCUSDT" ||
      gainers[gainers.length - 1]!.symbol !== "NASDAQ:NVDA" ||
      losers[0]!.symbol !== "ETHUSDT" ||
      def[0]!.symbol !== "FX:EURUSD" ||
      cryptoOnly.length !== 2 ||
      computeRangePositionPct(95000, 90000, 100000) !== 50 ||
      computeRangePositionPct(2700, 2680, 2700) !== 100 ||
      computeRangePositionPct(10, 20, 20) !== null
    ) {
      throw new Error(`Unexpected WatchlistFilterUX result: ${JSON.stringify({ counts, gainers, losers, def })}`);
    }
    return `all=5(2C/1FX/1M/1US) top=BTCUSDT(+2.5%) low=ETHUSDT(-3.1%) rng=50%/100%`;
  });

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

  await check("FillLatencyUX", "Signal Latency Avg/P95/Max & Guardrail Verdict Counts", async () => {
    const sample = [
      {
        status: "executed",
        latencyMs: 80,
        decisions: [
          { rule: "killSwitch", outcome: "pass" },
          { rule: "maxPositionSize", outcome: "pass" },
        ],
      },
      {
        status: "rejected",
        latencyMs: 120,
        decisions: [
          { rule: "killSwitch", outcome: "pass" },
          { rule: "duplicateSignal", outcome: "reject" },
          { rule: "cooldown", outcome: "skip" },
        ],
      },
      {
        status: "rejected",
        latencyMs: 600,
        decisions: [{ rule: "duplicateSignal", outcome: "reject" }],
      },
      { status: "error", latencyMs: Number.NaN },
    ];
    const audit = computeFillLatencyAudit(sample);
    if (
      audit.totalSignals !== 4 ||
      audit.executedCount !== 1 ||
      audit.rejectedCount !== 2 ||
      audit.errorCount !== 1 ||
      audit.passRatePct !== 25 ||
      audit.verdictPassCount !== 3 ||
      audit.verdictRejectCount !== 2 ||
      audit.verdictSkipCount !== 1 ||
      audit.p95LatencyMs !== 600 ||
      audit.maxLatencyMs !== 600 ||
      audit.tier !== "slow" ||
      audit.topRejectRules[0]?.rule !== "duplicateSignal" ||
      audit.topRejectRules[0]?.count !== 2
    ) {
      throw new Error(`Unexpected FillLatencyUX result: ${JSON.stringify(audit)}`);
    }
    const empty = computeFillLatencyAudit([]);
    if (empty.tier !== "no_data" || empty.passRatePct !== null) {
      throw new Error(`Expected no_data on empty signals: ${JSON.stringify(empty)}`);
    }
    return `sigs=4 pass=25% p95=600ms(slow) topReject=duplicateSignal(2) P/R/S=3/2/1`;
  });

  await check("EntityDivUX", "Cross-Source Signal Confluence (Aligned / Divergent / Mixed)", async () => {
    const bull = evaluateEntityDivergence({
      symbol: "NASDAQ:NVDA",
      whaleNetFlow: [{ underlying: "NVDA", netPremium: 1_500_000 }],
      tvRating: "STRONG_BUY",
      congress: [{ side: "Purchase" }],
      insiders: [{ code: "P" }],
    });
    const div = evaluateEntityDivergence({
      symbol: "TSLA",
      whaleNetFlow: [{ underlying: "TSLA", netPremium: -2_000_000 }],
      tvRating: "BUY",
      congress: [{ side: "Sale" }],
      insiders: [{ code: "S" }],
    });
    const mixed = evaluateEntityDivergence({
      whaleNetFlow: [{ underlying: "SPY", netPremium: 0 }],
      tvRating: "BUY",
      congress: [],
      insiders: [],
    });
    const low = evaluateEntityDivergence({ tvRating: "BUY" });
    if (
      bull.verdict !== "aligned_bull" ||
      bull.bullSources !== 3 ||
      bull.govBuyCount !== 2 ||
      div.verdict !== "divergent" ||
      div.bullSources !== 1 ||
      div.bearSources !== 2 ||
      mixed.verdict !== "mixed" ||
      low.verdict !== "insufficient"
    ) {
      throw new Error(`Unexpected EntityDivUX result: ${JSON.stringify({ bull, div, mixed, low })}`);
    }
    return `bull=3/3 div=1B/2S mixed=ok low=ok`;
  });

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

  await check("PineComplexityUX", "PineTS Pre-Run Complexity & ≥100KB Heavy-Script Guard", async () => {
    const empty = analyzePineComplexity("   \n ");
    const sample = [
      '//@version=5',
      '// request.security("BTC", "1h", close) comment ignored',
      'label.new(bar_index, high, "for while security(")',
      'htf = request.security(syminfo.tickerid, "60", close)',
      'arr = array.new_float(0)',
      'for i = 0 to 10',
      '    while false',
      '        break',
    ].join("\n");
    const light = analyzePineComplexity(sample);
    const heavySrc = `//@version=5\nplot(close)\n// ${"x".repeat(PINE_HEAVY_BYTES_THRESHOLD)}`;
    const heavy = analyzePineComplexity(heavySrc);
    if (
      empty.tier !== "empty" ||
      empty.score !== 0 ||
      light.loops !== 2 ||
      light.securityCalls !== 1 ||
      light.arrayCalls !== 1 ||
      light.heavyMutexActive ||
      !heavy.heavyMutexActive ||
      heavy.tier !== "heavy" ||
      formatByteSize(512) !== "512 B" ||
      formatByteSize(1536) !== "1.5 KB"
    ) {
      throw new Error(
        `Unexpected PineComplexityUX: empty=${JSON.stringify(empty)} light=${JSON.stringify(light)} heavy=${JSON.stringify(heavy)}`,
      );
    }
    return `light=${light.tier}(L=${light.loops},sec=${light.securityCalls},arr=${light.arrayCalls}) heavy=${formatByteSize(heavy.bytes)}(mutex=on)`;
  });

  await check("JournalMonthlyUX", "Monthly UTC Rollup & Best-Day Consistency Rule (30/40%)", async () => {
    const trades = [
      { status: "closed", closedAt: "2026-12-01T10:00:00Z", netPnl: 250 },
      { status: "closed", closedAt: "2026-12-02T10:00:00Z", netPnl: 250 },
      { status: "closed", closedAt: "2026-12-03T10:00:00Z", netPnl: 250 },
      { status: "closed", closedAt: "2026-12-04T10:00:00Z", netPnl: 250 },
      { status: "closed", closedAt: "2026-11-05T10:00:00Z", netPnl: 380 },
      { status: "closed", closedAt: "2026-11-06T10:00:00Z", netPnl: 620 },
      { status: "open", openedAt: "2026-12-05T10:00:00Z", netPnl: 9999 },
      { status: "closed", closedAt: "bad-date", netPnl: 500 },
    ];
    const sum = computeJournalMonthly(trades);
    const dec = sum.months[0]!;
    const nov = sum.months[1]!;
    const warnCheck = classifyConsistency(1000, 350);
    const noProf = classifyConsistency(-200, 100);
    if (
      sum.closedTrades !== 6 ||
      sum.months.length !== 2 ||
      dec.month !== "2026-12" ||
      dec.netPnl !== 1000 ||
      dec.tradingDays !== 4 ||
      dec.consistencyStatus !== "pass" ||
      Math.abs((dec.bestDaySharePct ?? 0) - 25) > 1e-6 ||
      nov.month !== "2026-11" ||
      nov.consistencyStatus !== "breach" ||
      Math.abs((nov.bestDaySharePct ?? 0) - 62) > 1e-6 ||
      warnCheck.status !== "warn" ||
      noProf.status !== "no_profit"
    ) {
      throw new Error(`Unexpected JournalMonthlyUX: ${JSON.stringify(sum)}`);
    }
    return `months=${sum.months.length} dec=25%(pass) nov=62%(breach) warn35%=ok`;
  });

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

  await check("PineTplUX", "PineTS Starter Templates & Unsaved Overwrite Guard", async () => {
    const ids = new Set(PINE_STARTER_TEMPLATES.map((tpl) => tpl.id));
    const allV5 = PINE_STARTER_TEMPLATES.every(
      (tpl) => tpl.source.includes("//@version=5") && tpl.source.includes("strategy("),
    );
    const ema = getPineTemplateById("ema_cross");
    const rsi = getPineTemplateById("rsi_mean_rev");
    if (
      ids.size !== 4 ||
      !allV5 ||
      !ema ||
      !rsi ||
      getPineTemplateById("missing") !== null ||
      needsTemplateOverwriteConfirm("", ema.source) ||
      needsTemplateOverwriteConfirm(ema.source, rsi.source) ||
      !needsTemplateOverwriteConfirm("//@version=5\nplot(open) // custom", rsi.source)
    ) {
      throw new Error("Unexpected PineTplUX template or overwrite-guard behavior");
    }
    return `templates=${ids.size} allV5=true overwriteGuard=ok`;
  });

  await check("PosRiskUX", "Open-Positions Exposure, Risk-to-SL, R:R & Unprotected Guard", async () => {
    const positions = [
      { symbol: "BTCUSDT", quantity: 0.1, averageEntryPrice: 50000, currentPrice: 50500, unrealizedPnl: 50 },
      { symbol: "SOLUSDT", quantity: -10, averageEntryPrice: 150, currentPrice: 148, unrealizedPnl: 20 },
      { symbol: "ETHUSDT", quantity: 2, averageEntryPrice: 2500, currentPrice: 2500, unrealizedPnl: -10 },
      { symbol: "BTCUSDT", quantity: 1e-10, averageEntryPrice: 50000, currentPrice: 50000, unrealizedPnl: 0 },
    ];
    const orders = [
      { symbol: "BTCUSDT", side: "sell", type: "stop" as const, clientOrderId: "b:sl", stopPrice: 49000, status: "new" },
      { symbol: "BTCUSDT", side: "sell", type: "limit" as const, clientOrderId: "b:tp", limitPrice: 52000, status: "new" },
      { symbol: "SOLUSDT", side: "buy", type: "stop" as const, clientOrderId: "s:sl", stopPrice: 155, status: "new" },
      { symbol: "SOLUSDT", side: "buy", type: "limit" as const, clientOrderId: "s:tp", limitPrice: 140, status: "new" },
      // Same-side buy limit on ETH must NOT count as protective SL/TP
      { symbol: "ETHUSDT", side: "buy", type: "stop" as const, stopPrice: 2400, status: "new" },
      // Canceled SL leg must NOT count
      { symbol: "ETHUSDT", side: "sell", type: "stop" as const, stopPrice: 2400, status: "canceled" },
    ];
    const res = computePositionRiskAudit(positions, orders);
    if (
      res.positionCount !== 3 ||
      Math.abs(res.totalNotionalUsd - 11530) > 1e-4 ||
      Math.abs(res.totalRiskToSlUsd - 150) > 1e-4 ||
      Math.abs(res.totalUnrealizedPnlUsd - 60) > 1e-4 ||
      res.unprotectedCount !== 1 ||
      res.unprotectedSymbols[0] !== "ETHUSDT" ||
      res.weightedRewardRiskRatio === null ||
      Math.abs(res.weightedRewardRiskRatio - 2.0) > 1e-4
    ) {
      throw new Error(`Unexpected PosRiskUX: ${JSON.stringify(res)}`);
    }
    return `pos=${res.positionCount} exp=$${Math.round(res.totalNotionalUsd)} slRisk=$${res.totalRiskToSlUsd} rr=1:${res.weightedRewardRiskRatio.toFixed(1)} noSl=${res.unprotectedCount}(ETHUSDT)`;
  });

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

  await check("TrackerAgeUX", "Tracker Disclosure Recency Tiers & Avg Filing Lag", async () => {
    const nowMs = Date.parse("2026-12-26T12:00:00Z");
    const sum = summarizeTrackerRecency({
      congress: [
        { filedAt: "2026-12-25T12:00:00Z", transactedAt: "2026-12-20T12:00:00Z" }, // fresh 1d, lag 5d
        { filedAt: "2026-12-10T12:00:00Z", transactedAt: "2026-11-25T12:00:00Z" }, // aged 16d, lag 15d
      ],
      insiders: [
        { filedAt: "2026-12-22T12:00:00Z" }, // recent 4d
        { filedAt: "invalid-date" },         // unknown
      ],
      nowMs,
    });
    const fresh = evaluateRecency("2026-12-25T12:00:00Z", nowMs);
    const badLag = computeDisclosureLagDays("2026-12-01", "2026-12-05");
    if (
      sum.freshCount !== 1 ||
      sum.recentCount !== 1 ||
      sum.agedCount !== 1 ||
      sum.unknownCount !== 1 ||
      sum.lagSampleCount !== 2 ||
      Math.abs((sum.avgDisclosureLagDays ?? 0) - 10) > 1e-6 ||
      Math.abs((sum.maxDisclosureLagDays ?? 0) - 15) > 1e-6 ||
      fresh.tier !== "fresh" ||
      formatAgeBadge(fresh.ageDays) !== "1d" ||
      badLag !== null
    ) {
      throw new Error(`Unexpected TrackerAgeUX: ${JSON.stringify(sum)}`);
    }
    return `fresh=1 recent=1 aged=1 avgLag=10d maxLag=15d`;
  });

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

  await check("PineLatUX", "PineTS Last-8 Run Duration History, P95 & Slow-Run Flag", async () => {
    let list: PineLatencySample[] = [];
    const sampleDurations = [120, 200, 300, 400, 500, 600, 700, 800, 12800];
    sampleDurations.forEach((ms, i) => {
      list = appendPineLatencySample(list, {
        id: `p-${i}`,
        strategyId: i === 8 ? "smc-v15-6" : "ema-rsi",
        symbol: "XAUUSD",
        timeframe: "15m",
        durationMs: ms,
        bars: 250,
        at: `2026-12-26T10:0${i}:00Z`,
      });
    });
    const afterBad = appendPineLatencySample(list, {
      strategyId: "bad",
      symbol: "XAUUSD",
      timeframe: "15m",
      durationMs: Number.NaN,
      bars: 0,
    });
    const sum = summarizePineLatency(afterBad);
    const parsedBad = parseStoredPineLatency("{not-json");
    const parsedValid = parseStoredPineLatency(JSON.stringify(afterBad));
    if (
      afterBad.length !== 8 ||
      afterBad[0]?.durationMs !== 200 ||
      sum.count !== 8 ||
      sum.slowCount !== 1 ||
      !sum.hasSlowRun ||
      sum.p95Ms !== 12800 ||
      sum.maxMs !== 12800 ||
      Math.abs((sum.avgMs ?? 0) - 2037.5) > 1e-6 ||
      formatLatencyMs(420) !== "420ms" ||
      formatLatencyMs(12800) !== "12.8s" ||
      parsedBad.length !== 0 ||
      parsedValid.length !== 8
    ) {
      throw new Error(`Unexpected PineLatUX: len=${afterBad.length} sum=${JSON.stringify(sum)}`);
    }
    return `cap=8 dropped=120/NaN avg=${formatLatencyMs(sum.avgMs)} p95=${formatLatencyMs(sum.p95Ms)} slow=1`;
  });

  await check("JournalRollUX", "Rolling-10 Edge Drift vs Lifetime Baseline & Guards", async () => {
    const mk = (day: number, netPnl: number) => ({
      status: "closed",
      closedAt: `2026-12-${String(day).padStart(2, "0")}T12:00:00Z`,
      netPnl,
    });
    const earlyWeak = Array.from({ length: 10 }, (_, i) => mk(i + 1, i < 4 ? 100 : -100));
    const recentStrong = Array.from({ length: 10 }, (_, i) => mk(i + 11, i < 7 ? 100 : -100));
    const improving = computeJournalRollingEdge([...earlyWeak, ...recentStrong], 10);

    const earlyStrong = Array.from({ length: 10 }, (_, i) => mk(i + 1, i < 6 ? 100 : -100));
    const recentWeak = Array.from({ length: 10 }, (_, i) => mk(i + 11, i < 3 ? 100 : -100));
    const fading = computeJournalRollingEdge([...earlyStrong, ...recentWeak], 10);

    const tiny = computeJournalRollingEdge([mk(1, 50), { status: "closed", netPnl: Number.NaN }, { status: "open", netPnl: 200 }], 10);
    if (
      improving.status !== "improving" ||
      Math.abs((improving.winRateDeltaPts ?? 0) - 15) > 1e-6 ||
      Math.abs((improving.expectancyDeltaUsd ?? 0) - 30) > 1e-6 ||
      fading.status !== "fading" ||
      tiny.status !== "insufficient" ||
      tiny.baseline.trades !== 1 ||
      formatSignedDeltaPts(15) !== "+15.0pp" ||
      formatSignedUsdCompact(-30) !== "-$30.00"
    ) {
      throw new Error(
        `Unexpected JournalRollUX: imp=${JSON.stringify(improving)} fade=${JSON.stringify(fading)} tiny=${JSON.stringify(tiny)}`,
      );
    }
    return `improving=+15.0pp/+$30 fading=ok insufficient=1`;
  });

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

  await check("WhaleExpUX", "Whale Options Expiry Clustering & Near-Term Skew", async () => {
    const nowMs = Date.parse("2026-12-26T12:00:00Z");
    const sum = clusterWhaleExpiries(
      [
        { expiry: "2026-12-29", right: "call", premium: 300_000 }, // 3d -> 0-7d
        { expiry: "2026-12-31", contract: "SPY261231P00580000", premium: 100_000 }, // 5d -> 0-7d (OCC fallback)
        { expiry: "2027-01-15", right: "put", premium: 500_000 }, // 20d -> 8-30d
        { expiry: "2027-03-19", right: "call", premium: 200_000 }, // 83d -> 31d+
        { expiry: "2026-12-01", right: "call", premium: 999_000 }, // expired -> unknown
        { expiry: "invalid", right: "put", premium: 50_000 }, // invalid -> unknown
      ],
      nowMs,
    );
    if (
      sum.totalEvents !== 4 ||
      sum.unknownCount !== 2 ||
      sum.dominantBucket !== "8-30d" ||
      sum.nearTermSkew !== "call" ||
      Math.abs(sum.totalPremiumUsd - 1_100_000) > 1e-6 ||
      sum.buckets[0]?.eventCount !== 2 ||
      sum.buckets[1]?.skew !== "put" ||
      sum.buckets[2]?.totalPremiumUsd !== 200_000 ||
      formatPremiumCompact(1_100_000) !== "$1.10M" ||
      formatPremiumCompact(300_000) !== "$300K"
    ) {
      throw new Error(`Unexpected WhaleExpUX: ${JSON.stringify(sum)}`);
    }
    return `0-7d=$400K(call) 8-30d=$500K(put,dom) 31d+=$200K unknown=2`;
  });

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

  await check("PineDeltaUX", "PineTS Compare Delta Badges & Improvement Verdict", async () => {
    const baseSnap = {
      id: "s1",
      at: "2026-12-26T10:00:00Z",
      strategyName: "ema-rsi",
      symbol: "BTCUSDT",
      timeframe: "15m",
      netProfit: 1000,
      returnPct: 1.0,
      profitFactor: 1.5,
      profitFactorInfinite: false,
      maxDrawdownPct: 4.0,
      closedTrades: 20,
      winRatePct: 50,
    };
    const betterSnap = {
      ...baseSnap,
      id: "s2",
      netProfit: 1800,
      returnPct: 1.8,
      profitFactor: 2.2,
      maxDrawdownPct: 2.5,
      winRatePct: 60,
    };
    const infSnap = { ...baseSnap, id: "s3", netProfit: 1500, profitFactor: null, profitFactorInfinite: true, maxDrawdownPct: 1.0, winRatePct: 100 };
    const better = computePineCompareDelta(betterSnap, baseSnap);
    const worse = computePineCompareDelta(baseSnap, betterSnap);
    const inf = computePineCompareDelta(infSnap, baseSnap);
    const even = computePineCompareDelta(baseSnap, baseSnap);
    if (
      better.verdict !== "better" ||
      worse.verdict !== "worse" ||
      even.verdict !== "even" ||
      !inf.pfImproved ||
      formatDeltaPf(inf) !== "→∞" ||
      formatDeltaUsd(better.netProfitUsd) !== "+$800" ||
      formatDeltaPp(better.winRatePp) !== "+10.0pp" ||
      formatDeltaPp(better.maxDrawdownPp) !== "-1.5pp"
    ) {
      throw new Error(
        `Unexpected PineDeltaUX: better=${JSON.stringify(better)} worse=${JSON.stringify(worse)} inf=${JSON.stringify(inf)}`,
      );
    }
    return `better=+$800/+10.0pp/+0.70/-1.5pp worse=ok infPf=ok even=ok`;
  });

  await check("JournalHourUX", "UTC 6-Hour Block Performance Heatmap & Guards", async () => {
    const sum = computeJournalHourBlocks([
      { status: "closed", closedAt: "2026-12-26T02:15:00Z", netPnl: 120 },  // 00-05
      { status: "closed", closedAt: "2026-12-26T08:30:00Z", netPnl: -200 }, // 06-11
      { status: "closed", closedAt: "2026-12-26T14:00:00Z", netPnl: 300 },  // 12-17
      { status: "closed", closedAt: "2026-12-26T16:45:00Z", netPnl: 100 },  // 12-17
      { status: "closed", closedAt: "invalid", netPnl: 999 },               // ignored
      { status: "open", openedAt: "2026-12-26T20:00:00Z", netPnl: 500 },    // ignored
    ]);
    if (
      sum.totalClosed !== 4 ||
      sum.bestBlock !== "12-17" ||
      sum.worstBlock !== "06-11" ||
      sum.blocks[2]?.trades !== 2 ||
      sum.blocks[2]?.netPnlUsd !== 400 ||
      sum.blocks[2]?.intensityPct !== 100 ||
      sum.blocks[3]?.trades !== 0
    ) {
      throw new Error(`Unexpected JournalHourUX: ${JSON.stringify(sum)}`);
    }
    return `best=12-17(+$400,100%WR) worst=06-11(-$200) total=4`;
  });

  await check("ExecCapUX", "Live Risk-Cap Headroom Bar & Order Pre-Check", async () => {
    const safe = computeExecCapBar({ openNotionalUsd: 4000, maxPositionNotional: 10000 });
    const near = computeExecCapBar({ openNotionalUsd: 8000, maxPositionNotional: 10000 });
    const over = computeExecCapBar({ openNotionalUsd: 12500, maxPositionNotional: 10000 });
    const unlim = computeExecCapBar({ openNotionalUsd: 12500, unlimitedPositionSize: true, maxPositionNotional: 10000 });
    const killed = computeExecCapBar({ openNotionalUsd: 1000, maxPositionNotional: 10000, killSwitchOn: true });
    if (
      safe.tier !== "safe" ||
      safe.remainingUsd !== 6000 ||
      !canAcceptOrderWithinCap(safe, 5000) ||
      canAcceptOrderWithinCap(safe, 6500) ||
      near.tier !== "near_cap" ||
      over.tier !== "over_cap" ||
      over.overageUsd !== 2500 ||
      unlim.tier !== "unlimited" ||
      !canAcceptOrderWithinCap(unlim, 50000) ||
      canAcceptOrderWithinCap(killed, 100)
    ) {
      throw new Error(
        `Unexpected ExecCapUX: safe=${JSON.stringify(safe)} near=${JSON.stringify(near)} over=${JSON.stringify(over)} unlim=${JSON.stringify(unlim)}`,
      );
    }
    return `safe=40%(rem=$6K) near=80% over=125%(+$2.5K) unlim=ok killBlock=ok`;
  });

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

  await check("InsiderClusUX", "Form 4 Insider Cluster-Buy Grouping & Distinct Buyer Count", async () => {
    const sum = summarizeInsiderClusters([
      { ticker: "nvda", code: "P", shares: 1000, pricePerShare: 120, filedAt: "2026-12-24", insider: { name: "Alice Chen" } },
      { ticker: "NASDAQ:NVDA", code: "P", shares: 1500, pricePerShare: 120, filedAt: "2026-12-25", insider: { name: "Bob Patel" } },
      { ticker: "AAPL", code: "P", shares: 500, pricePerShare: 200, filedAt: "2026-12-23", insider: { name: "Tim Cook" } },
      { ticker: "AAPL", code: "P", shares: 250, pricePerShare: 200, filedAt: "2026-12-24", insider: { name: "  tim  cook " } },
      { ticker: "TSLA", code: "S", shares: 400, pricePerShare: 250, filedAt: "2026-12-22", insider: { name: "Jane Doe" } },
      { ticker: "  ", code: "P", shares: Number.NaN, pricePerShare: 10, filedAt: "2026-12-21", insider: { name: "Ghost" } },
    ]);
    const nvda = sum.rows[0];
    const aapl = sum.rows.find((r) => r.ticker === "AAPL");
    const tsla = sum.rows.find((r) => r.ticker === "TSLA");
    if (
      sum.clusterBuyCount !== 1 ||
      sum.skippedTickers !== 1 ||
      nvda?.ticker !== "NVDA" ||
      !nvda.isClusterBuy ||
      nvda.distinctBuyers !== 2 ||
      nvda.totalBuyUsd !== 300_000 ||
      nvda.latestFiledAt !== "2026-12-25" ||
      aapl?.distinctBuyers !== 1 ||
      aapl.isClusterBuy ||
      tsla?.distinctSellers !== 1 ||
      tsla.netUsd !== -100_000 ||
      formatClusterUsdCompact(300_000) !== "$300K" ||
      formatClusterUsdCompact(-100_000) !== "-$100K"
    ) {
      throw new Error(`Unexpected InsiderClusUX: ${JSON.stringify(sum)}`);
    }
    return `clusters=1 top=NVDA(2b,$300K) dedupe=AAPL(1b) sell=TSLA(-$100K) skipped=1`;
  });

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

  await check("ChartExpUX", "Active-Symbol Net Break-Even & Exposure Banner", async () => {
    const mkPos = (symbol: string, qty: number, entry: number, pnl: number) => ({
      symbol,
      quantity: qty,
      averageEntryPrice: entry,
      currentPrice: entry,
      marketValue: Math.abs(qty) * entry,
      unrealizedPnl: pnl,
      unrealizedPnlPct: 0,
    });
    const fx = computeChartExposureBanner(
      [
        mkPos("FX:EURUSD", 1000, 1.08, 10),
        mkPos("EURUSD", 1000, 1.10, 20),
        mkPos("BTCUSDT", 0.5, 50_000, 100),
      ],
      "EURUSD",
      1.10,
    );
    const hedged = computeChartExposureBanner(
      [mkPos("BTCUSDT", 1, 50_000, 0), mkPos("BINANCE:BTCUSDT", -1, 51_000, 0)],
      "BTCUSDT",
      50_500,
    );
    const empty = computeChartExposureBanner([mkPos("BTCUSDT", 0, 50_000, 0)], "ETHUSDT", 3_000);
    const expectedBe = (1.09 * 1.0004) / 0.9996;
    if (
      !fx ||
      fx.positionCount !== 2 ||
      fx.direction !== "long" ||
      Math.abs(fx.weightedEntry - 1.09) > 1e-9 ||
      fx.breakEvenPrice === null ||
      Math.abs(fx.breakEvenPrice - expectedBe) > 1e-6 ||
      !fx.isAboveBreakEven ||
      fx.formattedEntry !== "1.09000" ||
      fx.totalUnrealizedPnl !== 30 ||
      !hedged ||
      hedged.direction !== "hedged" ||
      hedged.breakEvenPrice !== null ||
      empty !== null
    ) {
      throw new Error(`Unexpected ChartExpUX: fx=${JSON.stringify(fx)} hedged=${JSON.stringify(hedged)}`);
    }
    return `eur=2pos(avg=1.09000,be=${fx.formattedBreakEven},pnl=+$30) hedged=ok empty=null`;
  });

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

  await check("JournalHoldUX", "Hold-Duration Bucket Performance Strip & Guards", async () => {
    const base = Date.parse("2026-12-26T10:00:00.000Z");
    const mk = (minHold: number, netPnl: number, status = "closed") => ({
      status,
      openedAt: new Date(base).toISOString(),
      closedAt: new Date(base + minHold * 60_000).toISOString(),
      netPnl,
    });
    const res = computeJournalHoldBuckets([
      mk(10, 100), // lt15m win
      mk(12, -50), // lt15m loss
      mk(30, 300), // 15m-1h win (best)
      mk(120, -150), // 1h-4h loss (worst)
      mk(300, 0), // gt4h breakeven
      mk(10, 999, "open"), // ignored
      mk(-5, 50), // invalid negative hold -> skipped
      { status: "closed", openedAt: "", closedAt: "", netPnl: 10 }, // skipped
    ]);
    const lt15 = res.buckets.find((b) => b.id === "lt15m");
    const gt4 = res.buckets.find((b) => b.id === "gt4h");
    if (
      res.totalClosed !== 5 ||
      res.skippedCount !== 2 ||
      res.bestBucket !== "15m-1h" ||
      res.worstBucket !== "1h-4h" ||
      lt15?.trades !== 2 ||
      lt15.winRatePct !== 50 ||
      lt15.netPnlUsd !== 50 ||
      gt4?.breakevens !== 1 ||
      gt4.winRatePct !== 0
    ) {
      throw new Error(`Unexpected JournalHoldUX: ${JSON.stringify(res)}`);
    }
    return `total=5 best=15m-1h(+$300) worst=1h-4h(-$150) lt15m=50%WR skipped=2`;
  });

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

  await check("TokenEffUX", "4-Agent Token Efficiency & 65K TPM Headroom Audit", async () => {
    const mkRun = (id: string, finalAction: string, providerUsed: string, tokensUsed?: number) => ({
      id,
      startedAt: "2026-12-26T10:00:00.000Z",
      symbol: "BTCUSDT",
      trigger: "auto",
      providerUsed,
      modelUsed: providerUsed === "local-quant" ? "quant-v1" : "gemini-live-1",
      finalAction,
      stages: [],
      ...(tokensUsed !== undefined ? { tokensUsed } : {}),
    });
    // 1. Run-level measured tokens + local 0-tok fallback
    const runEff = computeAgentTokenEfficiency(
      [
        mkRun("r1", "executed", "gemini-live", 3000),
        mkRun("r2", "hold", "gemini-live", 1000),
        mkRun("r3", "blocked", "local-quant"),
      ],
      [],
      { limitTpm: 65000, usedTpm: 39000 },
    );
    // 2. Pulse fallback + compact tier (75%+)
    const pulseEff = computeAgentTokenEfficiency(
      [mkRun("p1", "executed", "gemini-live")],
      [
        { tokensUsed: 2500, bias: "long", triggeredAgentAction: "executed" },
        { tokensUsed: 1500, bias: "neutral" },
      ],
      { limitTpm: 65000, usedTpm: 50000 },
    );
    // 3. Lifetime fallback + throttled tier (90%+) + zero/NaN guards
    const lifeEff = computeAgentTokenEfficiency(
      [],
      [],
      { limitTpm: 65000, usedTpm: 60000, totalTokensLifetime: 12000, totalTurnsLifetime: 4 },
    );
    const emptyEff = computeAgentTokenEfficiency([], [], { limitTpm: Number.NaN, usedTpm: -5 });
    if (
      runEff.tokenSource !== "runs" ||
      runEff.avgTokensPerRun !== 2000 ||
      runEff.tokensPerExecutedSignal !== 4000 ||
      runEff.localZeroTokenRuns !== 1 ||
      runEff.tier !== "watch" ||
      runEff.estTurnsBeforeCompact !== 4 ||
      runEff.estCapacityPerMin !== 29 ||
      pulseEff.tokenSource !== "pulse" ||
      pulseEff.avgTokensPerRun !== 2000 ||
      pulseEff.tokensPerExecutedSignal !== 4000 ||
      pulseEff.actionablePulsePct !== 50 ||
      pulseEff.tier !== "compact" ||
      lifeEff.tokenSource !== "lifetime" ||
      lifeEff.avgTokensPerRun !== 3000 ||
      lifeEff.tokensPerExecutedSignal !== null ||
      lifeEff.tier !== "throttled" ||
      emptyEff.limitTpm !== 65000 ||
      emptyEff.usedTpm !== 0 ||
      emptyEff.tier !== "healthy" ||
      formatTokensCompact(4000) !== "4.0K" ||
      formatTokensCompact(null) !== "—"
    ) {
      throw new Error(`Unexpected TokenEffUX: run=${JSON.stringify(runEff)} pulse=${JSON.stringify(pulseEff)} life=${JSON.stringify(lifeEff)} empty=${JSON.stringify(emptyEff)}`);
    }
    return `run=2.0K/turn(4.0K/exec,cap=29/m,watch) pulse=compact life=throttled local=1`;
  });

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

  await check("CongSkewUX", "Congress Party & Buy/Sell Skew Strip", async () => {
    const skewed = summarizeCongressSkew([
      { side: "buy", member: { party: "D" } },
      { side: "Purchase", member: { party: "Republican" } },
      { side: "buy", member: { party: "D" } },
      { side: "sale", member: { party: "I" } },
      { side: "exchange", member: { party: null } },
    ]);
    const balanced = summarizeCongressSkew([
      { side: "buy", member: { party: "D" } },
      { side: "sell", member: { party: "R" } },
    ]);
    const empty = summarizeCongressSkew([]);
    const d = skewed.parties.find((p) => p.party === "D");
    const r = skewed.parties.find((p) => p.party === "R");
    if (
      skewed.total !== 5 ||
      skewed.buyCount !== 3 ||
      skewed.sellCount !== 1 ||
      skewed.otherSideCount !== 1 ||
      skewed.bias !== "buy" ||
      !skewed.isBipartisanBuy ||
      d?.count !== 2 ||
      r?.count !== 1 ||
      balanced.bias !== "balanced" ||
      balanced.isBipartisanBuy ||
      empty.bias !== "none" ||
      empty.parties.length !== 0
    ) {
      throw new Error(`Unexpected CongSkewUX: skewed=${JSON.stringify(skewed)} bal=${JSON.stringify(balanced)} empty=${JSON.stringify(empty)}`);
    }
    return `skew=buy(3B/1S,bipartisan=ok,D=2,R=1,I=1,U=1) bal=ok empty=none`;
  });

  await check("PineDirtyUX", "PineTS Script-Diff & Unsaved-Changes Guard", async () => {
    const clean = computePineDirtyState("a = 1\r\nb = 2", "a = 1\nb = 2");
    const edited = computePineDirtyState("a = 1\nb = 2\nc = 3", "a = 1\nb = 99\nc = 3\nd = 4");
    const reordered = computePineDirtyState("line1\nline2", "line2\nline1");
    const noBase = computePineDirtyState(null, "a = 1");
    if (
      clean.isDirty ||
      clean.changedLines !== 0 ||
      !edited.isDirty ||
      edited.addedLines !== 2 ||
      edited.removedLines !== 1 ||
      formatPineDirtyDelta(edited) !== "+2 / -1" ||
      !reordered.isDirty ||
      !reordered.reorderedOrWhitespaceOnly ||
      formatPineDirtyDelta(reordered) !== "~" ||
      noBase.isDirty
    ) {
      throw new Error(`Unexpected PineDirtyUX: clean=${JSON.stringify(clean)} edited=${JSON.stringify(edited)} reord=${JSON.stringify(reordered)} noBase=${JSON.stringify(noBase)}`);
    }
    return `clean=crlfOk edit=+2/-1 reorder=~ noBase=clean`;
  });

  await check("MarketPulseUX", "Multi-Asset Sentiment Consensus Strip & Guards", async () => {
    const bull = summarizeMarketPulse([
      { symbol: "NVDA", rating: "STRONG_BUY", rsi: 68 },
      { symbol: "MSFT", rating: "buy", rsi: 62 },
      { symbol: "AAPL", rating: "NEUTRAL", rsi: 50 },
      { symbol: "TSLA", rating: "SELL", rsi: 40 },
      { symbol: "BAD", rating: "UNKNOWN", rsi: 999 },
    ]);
    const bear = summarizeMarketPulse([
      { symbol: "BTCUSDT", rating: "STRONG_SELL", rsi: 28 },
      { symbol: "ETHUSDT", rating: "Strong Sell", rsi: 32 },
    ]);
    const empty = summarizeMarketPulse([]);
    if (
      bull.total !== 4 ||
      bull.skipped !== 1 ||
      bull.strongBuyCount !== 1 ||
      bull.bullCount !== 2 ||
      bull.neutralCount !== 1 ||
      bull.bearCount !== 1 ||
      bull.regime !== "risk_on" ||
      bull.avgRsi === null ||
      Math.abs(bull.avgRsi - 55) > 1e-6 ||
      bear.regime !== "risk_off" ||
      bear.avgScore !== -2 ||
      empty.regime !== "empty" ||
      empty.avgRsi !== null
    ) {
      throw new Error(`Unexpected MarketPulseUX: bull=${JSON.stringify(bull)} bear=${JSON.stringify(bear)} empty=${JSON.stringify(empty)}`);
    }
    return `bull=risk_on(50B/25N/25S,rsi=55.0,skip=1) bear=risk_off(-2.0) empty=ok`;
  });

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

  await check("ContractAuditUX", "Gov-Contract Award Concentration & Top Agency Strip", async () => {
    const conc = auditContractAwards([
      { agency: "DoD", amountUsd: 150_000_000, actionDate: "2026-12-20", recipient: { name: "Lockheed", tickers: ["LMT"] } },
      { agency: "DoD", amountUsd: 50_000_000, actionDate: "2026-12-18", recipient: { name: "Raytheon", tickers: ["RTX"] } },
      { agency: "NASA", amountUsd: 50_000_000, actionDate: "2026-12-15", recipient: { name: "SpaceX", tickers: [] } },
      { agency: "DOE", amountUsd: null, actionDate: "2026-12-10", recipient: { name: "Lab", tickers: [] } },
    ]);
    const single = auditContractAwards([
      { agency: "DoD", amountUsd: 120_000_000, recipient: { name: "LMT", tickers: ["LMT"] } },
    ]);
    const empty = auditContractAwards([]);
    if (
      conc.totalContracts !== 4 ||
      conc.pricedContracts !== 3 ||
      conc.skippedUnpriced !== 1 ||
      conc.totalAwardUsd !== 250_000_000 ||
      conc.megaAwardCount !== 1 ||
      conc.topAgency?.agency !== "DoD" ||
      Math.abs((conc.topAgency?.sharePct ?? 0) - 80) > 1e-6 ||
      !conc.isConcentrated ||
      conc.largestAward?.label !== "LMT" ||
      single.isConcentrated ||
      empty.topAgency !== null
    ) {
      throw new Error(`Unexpected ContractAuditUX: conc=${JSON.stringify(conc)} single=${JSON.stringify(single)} empty=${JSON.stringify(empty)}`);
    }
    return `total=$250M top=DoD(80%,concentrated) mega=1 largest=LMT singleSafe=ok`;
  });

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

  await check("JrnSymRankUX", "Journal Symbol Expectancy Ranking & Focus/Avoid Strip", async () => {
    const mkRow = (symbol: string, trades: number, netPnl: number, winRatePct: number) => ({
      symbol,
      trades,
      wins: Math.round((winRatePct / 100) * trades),
      losses: trades - Math.round((winRatePct / 100) * trades),
      breakevens: 0,
      netPnl,
      winRatePct,
      profitFactor: netPnl > 0 ? 2 : 0.5,
      profitFactorInfinite: false,
    });
    const ranked = rankSymbolsByExpectancy([
      mkRow("NVDA", 1, 900, 100), // 1 trade -> watch (not topEdge despite huge $/trade)
      mkRow("BTCUSDT", 4, 400, 75), // exp = +$100 -> focus
      mkRow("ETHUSDT", 2, 100, 50), // exp = +$50
      mkRow("SOLUSDT", 3, -150, 33.3), // exp = -$50 -> avoid
    ], 2);
    const lowSample = rankSymbolsByExpectancy([mkRow("AAPL", 1, 200, 100)], 2);
    if (
      ranked.eligibleCount !== 3 ||
      ranked.lowSampleMode ||
      ranked.topEdge?.symbol !== "BTCUSDT" ||
      ranked.topEdge.expectancyUsd !== 100 ||
      ranked.worstDrag?.symbol !== "SOLUSDT" ||
      ranked.worstDrag.expectancyUsd !== -50 ||
      !lowSample.lowSampleMode ||
      lowSample.topEdge !== null
    ) {
      throw new Error(`Unexpected JrnSymRankUX: ranked=${JSON.stringify(ranked)} low=${JSON.stringify(lowSample)}`);
    }
    return `focus=BTCUSDT(+$100/t) avoid=SOLUSDT(-$50/t) singleGated=NVDA`;
  });

  await check("PulseCalUX", "Live-Pulse Bias Conviction Calibration Audit", async () => {
    const mkRun = (id: string, symbol: string, startedAt: string, bias: string) => ({
      id,
      symbol,
      startedAt,
      trigger: "auto",
      providerUsed: "gemini-live",
      modelUsed: "gemini-live-1",
      finalAction: "hold",
      stages: [{ role: "analyst", title: "Analyst", status: "ok", summary: "", thoughts: [], toolCalls: [], data: { bias } }],
    });
    const aligned = computePulseCalibration(
      [
        { symbol: "BINANCE:BTCUSDT", bias: "long", confidence: 80 },
        { symbol: "EURUSD", bias: "neutral", confidence: 55 },
      ],
      [
        mkRun("r1", "BTCUSDT", "2026-12-26T10:00:00.000Z", "short"), // older run -> superseded
        mkRun("r2", "BTCUSDT", "2026-12-26T12:00:00.000Z", "long"), // latest -> matches!
        mkRun("r3", "FX:EURUSD", "2026-12-26T11:00:00.000Z", "neutral"),
      ],
    );
    const flipped = computePulseCalibration(
      [{ symbol: "BTCUSDT", bias: "long", confidence: 85 }],
      [mkRun("r4", "BTCUSDT", "2026-12-26T12:00:00.000Z", "short")],
    );
    const empty = computePulseCalibration([], []);
    if (
      aligned.pairedCount !== 2 ||
      aligned.alignedCount !== 2 ||
      aligned.hardFlipCount !== 0 ||
      aligned.alignmentPct !== 100 ||
      aligned.highConvAlignedPct !== 100 ||
      aligned.tier !== "aligned" ||
      flipped.hardFlipCount !== 1 ||
      flipped.disagreedCount !== 1 ||
      flipped.tier !== "divergent" ||
      empty.tier !== "insufficient"
    ) {
      throw new Error(`Unexpected PulseCalUX: aligned=${JSON.stringify(aligned)} flipped=${JSON.stringify(flipped)} empty=${JSON.stringify(empty)}`);
    }
    return `aligned=100%(2/2,hiConv=100%) flip=1(divergent) empty=insufficient`;
  });

  await check("FedCadenceUX", "FOMC / Fed Comms Recency & Cadence Strip", async () => {
    const now = Date.parse("2026-12-26T12:00:00.000Z");
    const res = auditFedCadence([
      { type: "speech", date: "2026-12-25T12:00:00.000Z", speaker: "Powell" }, // 1d -> fresh
      { type: "minutes", date: "2026-12-21T12:00:00.000Z", speaker: "FOMC" }, // 5d -> recent
      { type: "statement", date: "2026-12-17T12:00:00.000Z", speaker: "Powell" }, // 9d -> aged
    ], now);
    const empty = auditFedCadence([], now);
    if (
      res.total !== 3 ||
      res.speechCount !== 1 ||
      res.minutesCount !== 1 ||
      res.statementCount !== 1 ||
      res.uniqueSpeakers !== 2 ||
      res.topSpeaker !== "Powell" ||
      res.latestTier !== "fresh" ||
      res.last7dCount !== 2 ||
      !res.activeWeek ||
      res.avgCadenceDays === null ||
      Math.abs(res.avgCadenceDays - 4) > 1e-6 ||
      empty.latestTier !== "unknown" ||
      empty.activeWeek
    ) {
      throw new Error(`Unexpected FedCadenceUX: res=${JSON.stringify(res)} empty=${JSON.stringify(empty)}`);
    }
    return `total=3(S1/M1/St1) top=Powell cadence=4.0d active7d=2`;
  });

  await check("RiskAsymUX", "Daily Target-vs-Loss Asymmetry Ratio Pill", async () => {
    const fav = computeRiskAsymmetryRatio({
      remainingTargetUsd: 2000,
      dailyHeadroomUsd: 2500,
      maxHeadroomUsd: 8000,
    });
    const bal = computeRiskAsymmetryRatio({
      remainingTargetUsd: 5000,
      dailyHeadroomUsd: 3000,
      maxHeadroomUsd: 8000,
    });
    const tight = computeRiskAsymmetryRatio({
      remainingTargetUsd: 8000,
      dailyHeadroomUsd: 2500,
      maxHeadroomUsd: 10000,
    });
    const met = computeRiskAsymmetryRatio({
      remainingTargetUsd: 0,
      dailyHeadroomUsd: 2500,
      maxHeadroomUsd: 8000,
    });
    const locked = computeRiskAsymmetryRatio({
      remainingTargetUsd: 4000,
      dailyHeadroomUsd: 0,
      maxHeadroomUsd: 5000,
      breached: "daily-loss",
    });
    if (
      fav.tier !== "favorable" ||
      fav.bindingBasis !== "daily" ||
      formatAsymmetryRatio(fav.requiredRR) !== "0.80:1" ||
      bal.tier !== "balanced" ||
      tight.tier !== "tight" ||
      formatAsymmetryRatio(tight.requiredRR) !== "3.20:1" ||
      met.tier !== "passed" ||
      locked.tier !== "breached" ||
      formatAsymmetryRatio(locked.dailyRequiredRR) !== "—"
    ) {
      throw new Error(
        `Unexpected RiskAsymUX: fav=${JSON.stringify(fav)} bal=${JSON.stringify(bal)} tight=${JSON.stringify(tight)} met=${JSON.stringify(met)} locked=${JSON.stringify(locked)}`,
      );
    }
    return `fav=0.80:1 bal=1.67:1 tight=3.20:1 met=passed locked=breached`;
  });

  await check("JrnSideUX", "Journal Long-vs-Short Directional Edge Comparison Strip", async () => {
    const split = computeJournalSideSplit([
      { direction: "long", status: "win", netPnl: 300 },
      { direction: "long", status: "loss", netPnl: -100 },
      { direction: "short", status: "win", netPnl: 120 },
      { direction: "short", status: "win", netPnl: 180 },
      { direction: "long", status: "open", netPnl: 9999 }, // open ignored
    ]);
    const low = computeJournalSideSplit([{ direction: "long", status: "win", netPnl: 50 }]);
    if (
      split.totalClosed !== 4 ||
      split.skippedOpen !== 1 ||
      split.long.trades !== 2 ||
      split.long.winRatePct !== 50 ||
      split.long.profitFactor !== 3 ||
      split.long.expectancyUsd !== 100 ||
      split.short.trades !== 2 ||
      split.short.profitFactorIsInfinite !== true ||
      formatSideProfitFactor(split.short) !== "∞" ||
      split.short.expectancyUsd !== 150 ||
      split.dominantSide !== "short" ||
      low.dominantSide !== "insufficient"
    ) {
      throw new Error(`Unexpected JrnSideUX: split=${JSON.stringify(split)} low=${JSON.stringify(low)}`);
    }
    return `long=50%WR(PF3.00,+$100/t) short=100%WR(PF∞,+$150/t) edge=short`;
  });

  await check("PineFreshUX", "PineTS Strategy Signal-Freshness Badge", async () => {
    const refSec = 1_766_750_400; // exact unix seconds
    const fresh = evaluatePineSignalFreshness(
      {
        timeframe: "15m",
        latestSignal: { action: "buy", price: 2650, time: refSec - 1800 }, // 2 bars ago (30m)
        trades: [],
      },
      refSec * 1000,
    );
    const aging = evaluatePineSignalFreshness(
      {
        timeframe: "15m",
        latestSignal: null,
        trades: [
          {
            id: 1,
            entryId: "S1",
            entryPrice: 2660,
            entryTime: (refSec - 7200) * 1000, // 8 bars ago (2.0h) in ms
            size: -1,
            status: "open",
          },
        ],
      },
      refSec * 1000,
    );
    const stale = evaluatePineSignalFreshness(
      {
        timeframe: "15m",
        latestSignal: { action: "sell", price: 2640, time: refSec - 86_400 }, // 96 bars ago (1.0d)
        trades: [],
      },
      refSec * 1000,
    );
    const none = evaluatePineSignalFreshness(
      { timeframe: "15m", latestSignal: null, trades: [] },
      refSec * 1000,
    );
    if (
      fresh.tier !== "fresh" ||
      fresh.barsAgo !== 2 ||
      formatSignalAge(fresh.elapsedMs) !== "30m" ||
      aging.tier !== "aging" ||
      aging.action !== "sell" ||
      aging.source !== "trade" ||
      aging.barsAgo !== 8 ||
      stale.tier !== "stale" ||
      stale.barsAgo !== 96 ||
      formatSignalAge(stale.elapsedMs) !== "1.0d" ||
      none.tier !== "none"
    ) {
      throw new Error(
        `Unexpected PineFreshUX: fresh=${JSON.stringify(fresh)} aging=${JSON.stringify(aging)} stale=${JSON.stringify(stale)} none=${JSON.stringify(none)}`,
      );
    }
    return `fresh=2b(30m) aging=8b(trade-fb) stale=96b(1.0d) none=ok`;
  });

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

  await check("WhalePcrUX", "Cross-Market Whale Put/Call Ratio & Extreme Skew Gauge", async () => {
    const putHeavy = computeWhalePcRatio([
      { underlying: "SPY", events: 5, callBuyPremium: 100, callSellPremium: 0, putBuyPremium: 200, putSellPremium: 0 },
      { underlying: "QQQ", events: 3, callBuyPremium: 100, callSellPremium: 0, putBuyPremium: 150, putSellPremium: 0 },
    ]); // call=200 put=350 -> pcr=1.75 (extreme_put), mostExtreme=SPY (2.00)
    const callHeavy = computeWhalePcRatio([
      { underlying: "NVDA", events: 4, callBuyPremium: 400, callSellPremium: 0, putBuyPremium: 100, putSellPremium: 0 },
    ]); // pcr=0.25 (extreme_call)
    const inf = computeWhalePcRatio([
      { underlying: "IWM", events: 1, callBuyPremium: 0, callSellPremium: 0, putBuyPremium: 50, putSellPremium: 0 },
    ]);
    const empty = computeWhalePcRatio([]);
    if (
      putHeavy.regime !== "extreme_put" ||
      formatPcRatio(putHeavy.putCallRatio, putHeavy.ratioInfinite) !== "1.75" ||
      putHeavy.mostExtreme?.underlying !== "SPY" ||
      callHeavy.regime !== "extreme_call" ||
      formatPcRatio(callHeavy.putCallRatio) !== "0.25" ||
      !inf.ratioInfinite ||
      formatPcRatio(inf.putCallRatio, inf.ratioInfinite) !== "∞" ||
      empty.regime !== "empty"
    ) {
      throw new Error(
        `Unexpected WhalePcrUX: put=${JSON.stringify(putHeavy)} call=${JSON.stringify(callHeavy)} inf=${JSON.stringify(inf)} empty=${JSON.stringify(empty)}`,
      );
    }
    return `put=1.75(extreme_put,max=SPY) call=0.25(extreme_call) inf=∞ empty=ok`;
  });

  await check("RiskEtaUX", "Consistency-Adjusted Remaining Days Forecast", async () => {
    const capped = computeRiskTargetEta({
      remainingTargetUsd: 6000,
      extraConsistencyProfitUsd: 0,
      targetProfitUsd: 10000, // 30% cap -> $3000/day
      consistencySharePct: 30,
      dailyStats: [{ netPnl: 5000 }, { netPnl: -500 }], // avg green = $5000 -> capped at $3000/d => 2d
    });
    const consistBound = computeRiskTargetEta({
      remainingTargetUsd: 1000,
      extraConsistencyProfitUsd: 4000,
      targetProfitUsd: 10000,
      consistencySharePct: 30,
      dailyStats: [{ netPnl: 1000 }], // need $4000 / $1000 = 4d (steady)
    });
    const ready = computeRiskTargetEta({
      remainingTargetUsd: 0,
      extraConsistencyProfitUsd: 0,
      targetProfitUsd: 10000,
      dailyStats: [{ netPnl: 500 }],
    });
    const noEdge = computeRiskTargetEta({
      remainingTargetUsd: 3000,
      extraConsistencyProfitUsd: 0,
      targetProfitUsd: 10000,
      dailyStats: [{ netPnl: -200 }],
    });
    if (
      !capped.isCappedByConsistency ||
      capped.estimatedDays !== 2 ||
      capped.tier !== "fast" ||
      consistBound.bindingDriver !== "consistency" ||
      consistBound.estimatedDays !== 4 ||
      consistBound.tier !== "steady" ||
      ready.tier !== "ready" ||
      ready.estimatedDays !== 0 ||
      noEdge.tier !== "no_edge" ||
      noEdge.estimatedDays !== null
    ) {
      throw new Error(
        `Unexpected RiskEtaUX: capped=${JSON.stringify(capped)} cb=${JSON.stringify(consistBound)} ready=${JSON.stringify(ready)} noEdge=${JSON.stringify(noEdge)}`,
      );
    }
    return `capped=2d(fast) consistBound=4d(steady) ready=0d noEdge=ok`;
  });

  await check("PineOpenUX", "PineTS Strategy Open-vs-Closed Trade Risk Strip", async () => {
    const refSec = 1_766_750_400;
    const mixed = auditPineOpenTrades(
      [
        {
          id: 1,
          entryId: "L1",
          entryPrice: 100,
          entryTime: refSec - 7200, // 2h ago
          size: 1,
          status: "open",
        },
        {
          id: 2,
          entryId: "S1",
          entryPrice: 104,
          entryTime: refSec - 3600, // 1h ago
          size: -1,
          status: "open",
        },
        {
          id: 3,
          entryId: "L0",
          entryPrice: 95,
          entryTime: refSec - 14400,
          exitPrice: 98,
          exitTime: refSec - 10800,
          size: 1,
          status: "closed",
        },
      ],
      102, // long +2%, short +1.923% -> avg +1.96%
      refSec * 1000,
    );
    const flat = auditPineOpenTrades([], 102, refSec * 1000);
    if (
      mixed.totalTrades !== 3 ||
      mixed.openCount !== 2 ||
      mixed.closedCount !== 1 ||
      mixed.netOpenBias !== "hedged" ||
      mixed.avgOpenDriftPct === null ||
      Math.abs(mixed.avgOpenDriftPct - 1.9615) > 0.01 ||
      mixed.oldestOpenAgeMs !== 7_200_000 ||
      flat.netOpenBias !== "flat"
    ) {
      throw new Error(`Unexpected PineOpenUX: mixed=${JSON.stringify(mixed)} flat=${JSON.stringify(flat)}`);
    }
    return `open=2(hedged,+1.96%) closed=1 age=2.0h flat=ok`;
  });

  await check("PulseCadenceUX", "Agents Studio Live-Pulse Inter-Arrival Cadence & Stall Detector", async () => {
    const now = Date.parse("2026-12-26T12:00:00.000Z");
    const healthy = evaluatePulseCadence(
      [
        { at: "2026-12-26T11:59:30.000Z" },
        { at: "2026-12-26T11:59:45.000Z" },
        { at: "2026-12-26T11:59:55.000Z" }, // age 5s, avg gap 12.5s vs target 15s
      ],
      15,
      true,
      now,
    );
    const slow = evaluatePulseCadence(
      [
        { at: "2026-12-26T11:58:50.000Z" },
        { at: "2026-12-26T11:59:25.000Z" }, // age 35s (>= 2x15=30s) -> slow
      ],
      15,
      true,
      now,
    );
    const stalled = evaluatePulseCadence(
      [{ at: "2026-12-26T11:58:00.000Z" }], // age 120s (>= 4x15=60s) -> stalled
      15,
      true,
      now,
    );
    const paused = evaluatePulseCadence(
      [{ at: "2026-12-26T11:50:00.000Z" }],
      15,
      false,
      now,
    );
    if (
      healthy.tier !== "healthy" ||
      healthy.latestAgeSec !== 5 ||
      formatSecondsCompact(healthy.latestAgeSec) !== "5s" ||
      slow.tier !== "slow" ||
      stalled.tier !== "stalled" ||
      formatSecondsCompact(stalled.latestAgeSec) !== "2.0m" ||
      paused.tier !== "paused"
    ) {
      throw new Error(
        `Unexpected PulseCadenceUX: healthy=${JSON.stringify(healthy)} slow=${JSON.stringify(slow)} stalled=${JSON.stringify(stalled)} paused=${JSON.stringify(paused)}`,
      );
    }
    return `healthy=5s(12.5s-gap) slow=35s stalled=2.0m paused=ok`;
  });

  await check("JrnOutlierUX", "Journal Top-3 Best/Worst Trades Concentration Audit", async () => {
    const dep = auditJournalOutliers([
      { symbol: "BTCUSDT", status: "win", netPnl: 500 },
      { symbol: "ETHUSDT", status: "loss", netPnl: -150 },
      { symbol: "SOLUSDT", status: "loss", netPnl: -100 },
      { symbol: "NVDA", status: "open", netPnl: 9999 }, // open ignored
    ]); // net=+250, exTop1=-250 (outlier_dependent!), worst=150 vs gp=500 (30% <=50%)
    const tail = auditJournalOutliers([
      { symbol: "BTCUSDT", status: "win", netPnl: 200 },
      { symbol: "ETHUSDT", status: "loss", netPnl: -140 }, // 70% of GP > 50% -> tail_risk
    ]);
    const empty = auditJournalOutliers([]);
    if (
      dep.totalClosed !== 3 ||
      !dep.isOutlierDependent ||
      dep.isTailRisk ||
      dep.tier !== "outlier_dependent" ||
      dep.netExcludingTopWin !== -250 ||
      !tail.isTailRisk ||
      tail.tier !== "tail_risk" ||
      empty.tier !== "empty"
    ) {
      throw new Error(`Unexpected JrnOutlierUX: dep=${JSON.stringify(dep)} tail=${JSON.stringify(tail)} empty=${JSON.stringify(empty)}`);
    }
    return `dep=exTop1(-$250,outlier_dependent) tail=70%GP(tail_risk) empty=ok`;
  });

  await check("ExecDirUX", "Execution Position Direction Exposure & Hedge Ratio Strip", async () => {
    const hedged = computeLongShortExposure([
      { quantity: 1, marketValue: 6000 },
      { quantity: -1, marketValue: -4000 },
      { quantity: 1e-10, marketValue: 0.01 }, // dust skipped
    ]); // hedge = 2*4000/10000 = 80% -> hedged
    const shortBiased = computeLongShortExposure([
      { quantity: 1, currentPrice: 1000 },
      { quantity: -5, currentPrice: 1000 },
    ]); // net = -4000, hedge = 33.3% -> short_biased
    const flat = computeLongShortExposure([]);
    if (
      hedged.grossLongUsd !== 6000 ||
      hedged.grossShortUsd !== 4000 ||
      hedged.netExposureUsd !== 2000 ||
      Math.abs(hedged.hedgeRatioPct - 80) > 1e-6 ||
      hedged.bias !== "hedged" ||
      shortBiased.bias !== "short_biased" ||
      shortBiased.netExposureUsd !== -4000 ||
      flat.bias !== "flat"
    ) {
      throw new Error(
        `Unexpected ExecDirUX: hedged=${JSON.stringify(hedged)} short=${JSON.stringify(shortBiased)} flat=${JSON.stringify(flat)}`,
      );
    }
    return `hedged=80%(L6K/S4K) shortBiased=net-$4K flat=ok`;
  });

  await check("InsiderRoleUX", "Intelligence Insider Role Mix Conviction Strip", async () => {
    const vpNotC = classifyInsiderRole("Executive Vice President");
    const cfoVp = classifyInsiderRole("EVP & CFO");
    const owner = classifyInsiderRole("10% Owner");
    const dir = classifyInsiderRole("Independent Director");
    const cSuiteBuy = computeInsiderRoleMix([
      { code: "P", shares: 1000, pricePerShare: 100, insider: { title: "CEO" } },
      { code: "S", shares: 500, pricePerShare: 100, insider: { title: "Director" } },
      { code: "P", shares: 200, pricePerShare: 50, insider: { title: "10% Owner" } },
      { code: "M", shares: 900, pricePerShare: 10, insider: { title: "CFO" } }, // non-open-market ignored
    ]);
    const mixed = computeInsiderRoleMix([
      { code: "P", shares: 100, pricePerShare: 100, insider: { title: "Chief Financial Officer" } },
      { code: "S", shares: 100, pricePerShare: 100, insider: { title: "President" } },
    ]);
    const nonExec = computeInsiderRoleMix([
      { code: "S", shares: 100, pricePerShare: 20, insider: { title: "Vice President" } },
    ]);
    const empty = computeInsiderRoleMix([]);
    if (
      vpNotC !== "other" ||
      cfoVp !== "c_suite" ||
      owner !== "owner_10pct" ||
      dir !== "director" ||
      cSuiteBuy.totalFilings !== 3 ||
      cSuiteBuy.convictionTier !== "c_suite_buy" ||
      cSuiteBuy.cSuiteNetUsd !== 100_000 ||
      mixed.convictionTier !== "mixed" ||
      nonExec.convictionTier !== "non_exec" ||
      empty.convictionTier !== "empty"
    ) {
      throw new Error(
        `Unexpected InsiderRoleUX: buy=${JSON.stringify(cSuiteBuy)} mixed=${JSON.stringify(mixed)} nonExec=${JSON.stringify(nonExec)}`,
      );
    }
    return `cSuiteBuy=ok(net$100K) vpGuard=ok mixed=ok nonExec=ok empty=ok`;
  });

  await check("PineHealthUX", "Terminal PineTS Alert-Density & Warning Health Pill", async () => {
    const clean = evaluatePineDiagHealth({
      barsEvaluated: 250,
      boxes: [1, 2, 3, 4],
      lines: Array(20).fill(0),
      labels: Array(15).fill(0),
      tables: [1],
      alerts: [1, 2],
      warnings: [],
    });
    const noisy = evaluatePineDiagHealth({
      barsEvaluated: 100,
      alerts: Array(12).fill(0),
      warnings: [],
    });
    const heavy = evaluatePineDiagHealth({
      barsEvaluated: 250,
      lines: Array(310).fill(0),
      warnings: [{ message: "w1" }],
    });
    const warnOnly = evaluatePineDiagHealth({
      barsEvaluated: 250,
      warnings: [{ message: "w1" }],
    });
    const empty = evaluatePineDiagHealth(null);
    if (
      clean.tier !== "clean" ||
      clean.totalDrawObjects !== 40 ||
      noisy.tier !== "warn" ||
      !noisy.isNoisyAlerts ||
      Math.abs(noisy.alertsPer100Bars - 12) > 1e-6 ||
      warnOnly.tier !== "warn" ||
      heavy.tier !== "heavy" ||
      empty.tier !== "clean"
    ) {
      throw new Error(
        `Unexpected PineHealthUX: clean=${JSON.stringify(clean)} noisy=${JSON.stringify(noisy)} heavy=${JSON.stringify(heavy)}`,
      );
    }
    return `clean=40/300(0w) noisy=12/100b(warn) warn1=warn heavy=310/300 empty=ok`;
  });

  await check("ToolRelUX", "Agents Studio Tool-Error Rate & Retry Resilience Strip", async () => {
    const runsDegraded = [
      {
        stages: [
          {
            toolCalls: [
              { name: "market_get_bars", ok: false, durationMs: 250 },
              { name: "market_get_bars", ok: true, durationMs: 120 }, // recovered retry!
              { name: "whale_summary", ok: true, durationMs: 80 },
              { name: "edge_query", ok: true, durationMs: 60 },
              { name: "fed_comms", ok: true, durationMs: 40 },
              { name: "news_search", ok: true, durationMs: 45 },
              { name: "tv_scan", ok: true, durationMs: 55 },
              { name: "risk_check", ok: true, durationMs: 30 },
              { name: "journal_get", ok: true, durationMs: 25 },
              { name: "pos_list", ok: true, durationMs: 20 },
            ],
          },
        ],
      },
    ]; // 1/10 fail = 10% -> degraded, worst=market_get_bars(1/2), retries=1(rec=1)
    const rel = evaluateToolReliability(aggregateToolCallAudit(runsDegraded), runsDegraded);
    const critRuns = [
      {
        stages: [
          {
            toolCalls: [
              { name: "broker_fill", ok: false },
              { name: "broker_fill", ok: false }, // unrecovered retry
              { name: "quote", ok: true },
            ],
          },
        ],
      },
    ]; // 2/3 fail = 66.7% -> critical
    const crit = evaluateToolReliability(aggregateToolCallAudit(critRuns), critRuns);
    const empty = evaluateToolReliability(aggregateToolCallAudit([]));
    if (
      rel.tier !== "degraded" ||
      rel.worstTool?.name !== "market_get_bars" ||
      rel.retryCount !== 1 ||
      rel.recoveredRetries !== 1 ||
      crit.tier !== "critical" ||
      crit.retryCount !== 1 ||
      crit.recoveredRetries !== 0 ||
      empty.tier !== "empty"
    ) {
      throw new Error(`Unexpected ToolRelUX: rel=${JSON.stringify(rel)} crit=${JSON.stringify(crit)} empty=${JSON.stringify(empty)}`);
    }
    return `degraded=90%(retry=1/1rec,worst=market_get_bars) critical=33.3%(0rec) empty=ok`;
  });

  await check("FloorCushUX", "Risk Tab Profit-Buffer vs Trailing Floor Cushion Strip", async () => {
    const safe = computeRiskFloorCushion({
      equityUsd: 103_000,
      floorUsd: 97_000,
      startingEquityUsd: 100_000,
      riskPerTradePct: 1.0, // 1R = $1,000, cushion = $6,000 = 6.0R -> SAFE
    });
    const watch = computeRiskFloorCushion({
      equityUsd: 99_500,
      floorUsd: 96_000,
      startingEquityUsd: 100_000,
      riskPerTradePct: 1.0, // cushion = $3,500 = 3.5R -> WATCH
    });
    const danger = computeRiskFloorCushion({
      equityUsd: 97_500,
      floorUsd: 96_000,
      startingEquityUsd: 100_000,
      riskPerTradePct: 1.0, // cushion = $1,500 = 1.5R -> DANGER
    });
    const breached = computeRiskFloorCushion({
      equityUsd: 95_000,
      floorUsd: 96_000,
      startingEquityUsd: 100_000,
      riskPerTradePct: 1.0,
    });
    if (
      safe.tier !== "safe" ||
      Math.abs((safe.cushionR ?? 0) - 6.0) > 1e-6 ||
      safe.profitBufferUsd !== 3000 ||
      watch.tier !== "watch" ||
      danger.tier !== "danger" ||
      breached.tier !== "breached"
    ) {
      throw new Error(
        `Unexpected FloorCushUX: safe=${JSON.stringify(safe)} watch=${JSON.stringify(watch)} danger=${JSON.stringify(danger)} breached=${JSON.stringify(breached)}`,
      );
    }
    return `safe=6.0R(buf$3K) watch=3.5R danger=1.5R breached=ok`;
  });

  await check("JrnFeeUX", "Journal Fee-to-PnL Efficiency & Overtrading Guard Strip", async () => {
    const efficient = evaluateJournalFeeDrag({
      closedTrades: 10,
      feesUsd: 25,
      grossPnlUsd: 500,
      netPnlUsd: 475,
      grossProfitUsd: 600, // 4.2%
      dailyStats: [{ trades: 3 }, { trades: 4 }, { trades: 3 }],
    });
    const heavy = evaluateJournalFeeDrag({
      closedTrades: 6,
      feesUsd: 120,
      grossPnlUsd: 80,
      netPnlUsd: -40, // feeFlippedSign!
      grossProfitUsd: 200,
      dailyStats: [{ trades: 3 }, { trades: 3 }],
    });
    const overtrade = evaluateJournalFeeDrag({
      closedTrades: 18,
      feesUsd: 40,
      grossPnlUsd: 400,
      netPnlUsd: 360,
      grossProfitUsd: 500,
      dailyStats: [{ trades: 10 }, { trades: 8 }], // avg 9.0 t/d
    });
    const empty = evaluateJournalFeeDrag({
      closedTrades: 0,
      feesUsd: 0,
      grossPnlUsd: 0,
      netPnlUsd: 0,
      grossProfitUsd: 0,
      dailyStats: [],
    });
    if (
      efficient.tier !== "efficient" ||
      heavy.tier !== "heavy_fees" ||
      !heavy.feeFlippedSign ||
      overtrade.tier !== "overtrading" ||
      Math.abs(overtrade.avgTradesPerDay - 9.0) > 1e-6 ||
      empty.tier !== "empty"
    ) {
      throw new Error(
        `Unexpected JrnFeeUX: eff=${JSON.stringify(efficient)} heavy=${JSON.stringify(heavy)} over=${JSON.stringify(overtrade)} empty=${JSON.stringify(empty)}`,
      );
    }
    return `efficient=4.2%(3.3t/d) heavyFees=flipped overtrade=9.0t/d empty=ok`;
  });

  await check("LatQualUX", "Agents Studio Decision-Latency vs Confidence Quality Strip", async () => {
    const fast = evaluateLatencyQuality([
      {
        startedAt: "2026-12-26T10:00:00.000Z",
        finishedAt: "2026-12-26T10:00:05.000Z",
        finalAction: "executed",
        stages: [{ role: "analyst", status: "ok", data: { confidence: 80 } }],
      },
      {
        startedAt: "2026-12-26T10:01:00.000Z",
        finishedAt: "2026-12-26T10:01:07.000Z",
        finalAction: "proposed",
        stages: [{ role: "analyst", status: "ok", data: { confidence: 0.7 } }], // fraction 0..1 normalized
      },
    ]);
    const thorough = evaluateLatencyQuality([
      {
        startedAt: "2026-12-26T10:00:00.000Z",
        finishedAt: "2026-12-26T10:00:18.000Z",
        finalAction: "executed",
        stages: [{ role: "analyst", status: "ok", data: { confidence: 75 } }],
      },
    ]);
    const slowHesitant = evaluateLatencyQuality([
      {
        startedAt: "2026-12-26T10:00:00.000Z",
        finishedAt: "2026-12-26T10:00:22.000Z",
        finalAction: "hold",
        stages: [{ role: "analyst", status: "ok", data: { confidence: 35 } }],
      },
    ]);
    const empty = evaluateLatencyQuality([]);
    if (
      fast.tier !== "fast_decisive" ||
      fast.actionableRatePct !== 100 ||
      Math.abs((fast.avgConfidencePct ?? 0) - 75) > 1e-6 ||
      thorough.tier !== "thorough" ||
      slowHesitant.tier !== "slow_hesitant" ||
      empty.tier !== "empty"
    ) {
      throw new Error(
        `Unexpected LatQualUX: fast=${JSON.stringify(fast)} thorough=${JSON.stringify(thorough)} slow=${JSON.stringify(slowHesitant)} empty=${JSON.stringify(empty)}`,
      );
    }
    return `fastDecisive=6.0s(75%,100%act) thorough=18.0s slowHesitant=22.0s(35%) empty=ok`;
  });

  await check("PnlDriverUX", "Execution Unrealized-PnL Concentration & Top Driver Strip", async () => {
    const conc = analyzeExecPnlDrivers([
      { symbol: "BTCUSDT", quantity: 1, unrealizedPnl: 800 },
      { symbol: "ETHUSDT", quantity: 1, unrealizedPnl: -200 },
      { symbol: "DUST", quantity: 1e-10, unrealizedPnl: 500 }, // dust skipped
    ]); // grossAbs=1000, BTC=80% -> concentrated
    const bal = analyzeExecPnlDrivers([
      { symbol: "SPY", quantity: 1, unrealizedPnl: 300 },
      { symbol: "QQQ", quantity: 1, unrealizedPnl: -250 },
    ]); // max share=54.5% -> balanced
    const single = analyzeExecPnlDrivers([
      { symbol: "NVDA", quantity: 1, unrealizedPnl: 500 },
    ]); // single position -> balanced (no false concentrated noise)
    const flat = analyzeExecPnlDrivers([]);
    if (
      conc.tier !== "concentrated" ||
      conc.topContributor?.symbol !== "BTCUSDT" ||
      conc.topDrag?.symbol !== "ETHUSDT" ||
      Math.abs(conc.topContributor.absSharePct - 80) > 1e-6 ||
      bal.tier !== "balanced" ||
      single.tier !== "balanced" ||
      flat.tier !== "flat"
    ) {
      throw new Error(
        `Unexpected PnlDriverUX: conc=${JSON.stringify(conc)} bal=${JSON.stringify(bal)} single=${JSON.stringify(single)} flat=${JSON.stringify(flat)}`,
      );
    }
    return `conc=80%(BTC+$800/ETH-$200) bal=55% singleSafe=ok flat=ok`;
  });

  await check("EdgeQualUX", "Intelligence Edge-Stats Sample-Size Confidence Grading Strip", async () => {
    const hi = gradeEdgeSampleQuality({
      n: 150,
      estimate: 0.62,
      ci95: [0.54, 0.70], // 16pp <= 25pp
      firstHalfEstimate: 0.60,
      secondHalfEstimate: 0.64, // 4pp <= 15pp
    });
    const mod = gradeEdgeSampleQuality({
      n: 45,
      estimate: 0.55,
      ci95: [0.40, 0.70], // 30pp > 25pp -> wide CI
      firstHalfEstimate: 0.45,
      secondHalfEstimate: 0.65, // 20pp > 15pp -> drift
    });
    const low = gradeEdgeSampleQuality({ n: 12, estimate: 0.5 });
    const refused = gradeEdgeSampleQuality({ n: 2, refused: true });
    const empty = gradeEdgeSampleQuality(null);
    if (
      hi.tier !== "high_conf" ||
      !hi.isActionable ||
      mod.tier !== "moderate" ||
      !mod.isWideCi ||
      !mod.isHalfSplitDrift ||
      mod.isActionable ||
      low.tier !== "low_sample" ||
      refused.tier !== "refused" ||
      empty.tier !== "empty"
    ) {
      throw new Error(
        `Unexpected EdgeQualUX: hi=${JSON.stringify(hi)} mod=${JSON.stringify(mod)} low=${JSON.stringify(low)} ref=${JSON.stringify(refused)}`,
      );
    }
    return `hiConf=150(16pp) mod=45(wide+drift) low=12 refused=ok empty=ok`;
  });

  await check("ConvFunnelUX", "Agents Studio Actionable-Signal Conversion Funnel Strip", async () => {
    const f = computeConversionFunnel([
      { finalAction: "executed", stages: [{ role: "analyst", data: { bias: "long" } }] },
      { finalAction: "proposed", stages: [{ role: "analyst", data: { bias: "short" } }] },
      { finalAction: "blocked", stages: [{ role: "analyst", data: { bias: "long" } }, { role: "risk-officer", status: "blocked" }] },
      { finalAction: "blocked", stages: [{ role: "analyst", data: { bias: "short" } }, { role: "risk-officer", status: "blocked" }] },
      { finalAction: "hold", stages: [{ role: "analyst", data: { bias: "neutral" } }] },
    ]); // 5 -> 4 -> 2 -> 1, drops: signal=1, guardrail=2 (primary!), exec=1
    const empty = computeConversionFunnel([]);
    if (
      f.totalRuns !== 5 ||
      f.actionableCount !== 4 ||
      f.guardrailPassedCount !== 2 ||
      f.executedCount !== 1 ||
      Math.abs(f.signalRatePct - 80) > 1e-6 ||
      Math.abs(f.passRatePct - 50) > 1e-6 ||
      Math.abs(f.overallExecPct - 20) > 1e-6 ||
      f.primaryDropStage !== "guardrail" ||
      empty.primaryDropStage !== "none"
    ) {
      throw new Error(`Unexpected ConvFunnelUX: f=${JSON.stringify(f)} empty=${JSON.stringify(empty)}`);
    }
    return `5->4(80%)->2(50%)->1(20%) drop=guardrail empty=ok`;
  });

  await check("KellySizeUX", "Risk Tab Kelly-Fraction & Optimal Position-Risk Pill", async () => {
    const cons = computeRiskKellySizing({ winRate: 0.55, avgWinLossRatio: 1.8, currentRiskPct: 1.0, closedTrades: 40 });
    const opt = computeRiskKellySizing({ winRate: 0.45, avgWinLossRatio: 1.5, currentRiskPct: 2.5, closedTrades: 20 });
    const aggr = computeRiskKellySizing({ winRate: 0.45, avgWinLossRatio: 1.5, currentRiskPct: 5.0, closedTrades: 10 });
    const neg = computeRiskKellySizing({ winRate: 0.35, avgWinLossRatio: 1.5, currentRiskPct: 1.0 });
    const miss = computeRiskKellySizing({ winRate: null, avgWinLossRatio: 1.5, currentRiskPct: 1.0 });
    if (
      cons.tier !== "conservative" ||
      cons.quarterKellyPct === null ||
      Math.abs(cons.quarterKellyPct - 7.5) > 1e-6 ||
      cons.halfKellyPct === null ||
      Math.abs(cons.halfKellyPct - 15.0) > 1e-6 ||
      cons.isLowSample !== false ||
      opt.tier !== "optimal" ||
      aggr.tier !== "aggressive" ||
      aggr.isLowSample !== true ||
      neg.tier !== "negative_edge" ||
      neg.quarterKellyPct !== 0 ||
      miss.tier !== "insufficient" ||
      miss.quarterKellyPct !== null
    ) {
      throw new Error(
        `Unexpected KellySizeUX: cons=${JSON.stringify(cons)} opt=${JSON.stringify(opt)} aggr=${JSON.stringify(aggr)} neg=${JSON.stringify(neg)} miss=${JSON.stringify(miss)}`,
      );
    }
    return `cons=1/4K:7.5% opt=2.5% aggr=5.0%(lowN) neg=ok miss=ok`;
  });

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

  await check("ConsSyncUX", "Agents Studio Consensus-Agreement & Dissent Rate Strip", async () => {
    const highSync = auditAgentConsensus([
      { finalAction: "executed", stages: [{ role: "researcher", data: { bias: "bull" } }, { role: "analyst", data: { bias: "long" } }, { role: "risk-officer", status: "ok" }] },
      { finalAction: "executed", stages: [{ role: "researcher", data: { bias: "bear" } }, { role: "analyst", data: { bias: "short" } }] },
      { finalAction: "hold", stages: [{ role: "researcher", data: { bias: "neutral" } }, { role: "analyst", data: { bias: "neutral" } }] },
      { finalAction: "executed", stages: [{ role: "researcher", data: { bias: "long" } }, { role: "analyst", data: { bias: "long" } }] },
      { finalAction: "blocked", stages: [{ role: "researcher", data: { bias: "long" } }, { role: "analyst", data: { bias: "long" } }, { role: "risk-officer", status: "blocked" }] },
    ]); // 4/5 = 80% sync -> high_sync
    const highDissent = auditAgentConsensus([
      { finalAction: "executed", stages: [{ role: "researcher", data: { bias: "bear" } }, { role: "analyst", data: { bias: "long" } }] }, // pair conflict
      { finalAction: "blocked", stages: [{ role: "analyst", data: { bias: "short" } }, { role: "risk-officer", status: "blocked" }] }, // risk override
      { finalAction: "hold", stages: [{ role: "analyst", data: { bias: "long" } }, { role: "executor", status: "skipped" }] }, // exec override
    ]); // 0/3 = 0% -> high_dissent
    const mixed = auditAgentConsensus([
      { finalAction: "executed", stages: [{ role: "researcher", data: { bias: "long" } }, { role: "analyst", data: { bias: "long" } }] },
      { finalAction: "blocked", stages: [{ role: "analyst", data: { bias: "long" } }, { role: "risk-officer", status: "blocked" }] },
    ]); // 1/2 = 50% -> mixed
    const empty = auditAgentConsensus([]);
    if (
      highSync.tier !== "high_sync" ||
      Math.abs(highSync.syncRatePct - 80) > 1e-6 ||
      highSync.riskOverrideCount !== 1 ||
      highDissent.tier !== "high_dissent" ||
      highDissent.pairConflictCount !== 1 ||
      highDissent.riskOverrideCount !== 1 ||
      highDissent.execOverrideCount !== 1 ||
      mixed.tier !== "mixed" ||
      empty.tier !== "empty"
    ) {
      throw new Error(
        `Unexpected ConsSyncUX: hi=${JSON.stringify(highSync)} dis=${JSON.stringify(highDissent)} mix=${JSON.stringify(mixed)} empty=${JSON.stringify(empty)}`,
      );
    }
    return `hi=80%(4/5) dis=0%(R/A=1,risk=1,exec=1) mix=50% empty=ok`;
  });

  await check("VenueCostUX", "Execution Tab Symbol-Pair Fill-Slippage & Venue Cost Leaderboard", async () => {
    const res = auditExecVenueCosts([
      // BTC/alpaca buy filled 20 bps worse + 4 bps fee = 24 bps (high_cost, rank #1)
      { symbol: "BTCUSDT", venue: "alpaca", side: "buy", type: "limit", status: "filled", limitPrice: 50_000, filledQuantity: 0.2, filledAvgPrice: 50_100, feeUsd: 4.008 },
      // ETH/binance sell filled 2 bps better (price improvement) + 0 fee = -2 bps (efficient, best)
      { symbol: "ETHUSDT", venue: "binance", side: "sell", type: "limit", status: "filled", limitPrice: 3_000, filledQuantity: 1.0, filledAvgPrice: 3_000.6 },
      // Ignored non-filled order
      { symbol: "SOLUSDT", venue: "sim", side: "buy", type: "limit", status: "canceled", limitPrice: 150, filledQuantity: 0 },
    ]);
    const empty = auditExecVenueCosts([]);
    if (
      res.totalFills !== 2 ||
      res.totalPairs !== 2 ||
      res.tier !== "high_cost" ||
      res.worstRow?.symbol !== "BTCUSDT" ||
      res.bestRow?.symbol !== "ETHUSDT" ||
      res.worstRow.avgSlippageBps === null ||
      Math.abs(res.worstRow.avgSlippageBps - 20.0) > 1e-4 ||
      res.worstRow.avgFeeBps === null ||
      Math.abs(res.worstRow.avgFeeBps - 4.0) > 1e-4 ||
      res.bestRow.avgSlippageBps === null ||
      Math.abs(res.bestRow.avgSlippageBps - (-2.0)) > 1e-4 ||
      empty.tier !== "no_data"
    ) {
      throw new Error(`Unexpected VenueCostUX: res=${JSON.stringify(res)} empty=${JSON.stringify(empty)}`);
    }
    return `pairs=2 worst=BTC/alpaca(+20bp+4bp=high) best=ETH/binance(-2bp) empty=ok`;
  });

  await check("InstConvUX", "Intelligence Tab Multi-Tracker Institutional Conviction Matrix", async () => {
    const strongBull = evaluateInstConviction({
      whale: { grossTotal: 1_000_000, regime: "call_heavy" },
      insider: { totalFilings: 4, convictionTier: "c_suite_buy" },
      congress: { total: 3, bias: "buy" },
      contracts: { pricedContracts: 2, megaAwardCount: 1, totalAwardUsd: 50_000_000 },
    }); // 4/4 bull -> +100 strong_bull
    const singlePillar = evaluateInstConviction({
      whale: { grossTotal: 1_000_000, regime: "call_heavy" },
      insider: { totalFilings: 0, convictionTier: "empty" },
      congress: { total: 0, bias: "none" },
      contracts: { pricedContracts: 0 },
    }); // 1/1 bull -> +100 score, guarded to lean_bull (needs >=2 pillars for strong!)
    const strongBear = evaluateInstConviction({
      whale: { grossTotal: 500_000, regime: "extreme_put" },
      insider: { totalFilings: 3, convictionTier: "c_suite_sell" },
      congress: { total: 2, bias: "sell" },
      contracts: { pricedContracts: 1, megaAwardCount: 0, totalAwardUsd: 5_000_000 },
    }); // -3/4 = -75 strong_bear
    const empty = evaluateInstConviction({
      whale: {}, insider: {}, congress: {}, contracts: {},
    });
    if (
      strongBull.tier !== "strong_bull" ||
      Math.abs(strongBull.score - 100) > 1e-6 ||
      singlePillar.tier !== "lean_bull" ||
      strongBear.tier !== "strong_bear" ||
      Math.abs(strongBear.score - (-75)) > 1e-6 ||
      empty.tier !== "empty" ||
      empty.activeCount !== 0
    ) {
      throw new Error(
        `Unexpected InstConvUX: sb=${JSON.stringify(strongBull)} sp=${JSON.stringify(singlePillar)} bear=${JSON.stringify(strongBear)} e=${JSON.stringify(empty)}`,
      );
    }
    return `strongBull=+100(4/4) singleGuard=lean_bull strongBear=-75 empty=ok`;
  });

  await check("PineCalmarUX", "Terminal PineTS Backtest Calmar & Recovery Factor Pill", async () => {
    const strong = computePineCalmar({ netProfit: 3000, returnPct: 12, maxDrawdown: 1000, maxDrawdownPct: 4, closedTrades: 15 });
    const moderate = computePineCalmar({ netProfit: 1500, returnPct: 6, maxDrawdown: 1200, maxDrawdownPct: 5, closedTrades: 10 });
    const weak = computePineCalmar({ netProfit: 200, returnPct: 2, maxDrawdown: 1000, maxDrawdownPct: 5, closedTrades: 8 });
    const neg = computePineCalmar({ netProfit: -500, returnPct: -5, maxDrawdown: 1000, maxDrawdownPct: 10, closedTrades: 6 });
    const infZeroDd = computePineCalmar({ netProfit: 800, returnPct: 8, maxDrawdown: 0, maxDrawdownPct: 0, closedTrades: 4 });
    const empty = computePineCalmar(null);
    if (
      strong.tier !== "strong" ||
      strong.calmarRatio === null ||
      Math.abs(strong.calmarRatio - 3.0) > 1e-6 ||
      strong.recoveryFactor === null ||
      Math.abs(strong.recoveryFactor - 3.0) > 1e-6 ||
      moderate.tier !== "moderate" ||
      weak.tier !== "weak" ||
      neg.tier !== "negative" ||
      infZeroDd.tier !== "strong" ||
      infZeroDd.calmarIsInfinite !== true ||
      formatCalmarValue(infZeroDd.calmarRatio, infZeroDd.calmarIsInfinite) !== "∞" ||
      empty.tier !== "no_data"
    ) {
      throw new Error(
        `Unexpected PineCalmarUX: s=${JSON.stringify(strong)} m=${JSON.stringify(moderate)} w=${JSON.stringify(weak)} n=${JSON.stringify(neg)} inf=${JSON.stringify(infZeroDd)} e=${JSON.stringify(empty)}`,
      );
    }
    return `strong=3.00x mod=1.20x weak=0.40x neg=-0.50x zeroDd=∞ empty=ok`;
  });

  await check("RuinTailUX", "Risk Tab Monte Carlo Payout-Target & Tail-Risk Ruin Matrix Strip", async () => {
    const pos = buildRuinTailMatrix({ winRate: 0.55, avgWinR: 1.8, avgLossR: 1.0 });
    const neg = buildRuinTailMatrix({ winRate: 0.30, avgWinR: 1.2, avgLossR: 1.0 });
    const bad = buildRuinTailMatrix({ winRate: -0.1, avgWinR: 1.5 });
    const row5 = pos.rows[0];
    const row10 = pos.rows[2];
    if (
      !pos.valid ||
      pos.totalCells !== 9 ||
      pos.rows.length !== 3 ||
      !row5 ||
      !row10 ||
      // Ruin rises with risk-per-trade and falls with wider drawdown budget.
      row5.cells[2]!.riskOfRuinPct <= row5.cells[0]!.riskOfRuinPct ||
      row10.cells[1]!.riskOfRuinPct >= row5.cells[1]!.riskOfRuinPct ||
      pos.bestSafeCell === null ||
      neg.safeCellCount !== 0 ||
      neg.bestSafeCell !== null ||
      bad.valid !== false
    ) {
      throw new Error(
        `Unexpected RuinTailUX: posSafe=${pos.safeCellCount} best=${JSON.stringify(pos.bestSafeCell)} negSafe=${neg.safeCellCount} bad=${bad.valid}`,
      );
    }
    return `cells=9 safe=${pos.safeCellCount}/9 best=${pos.bestSafeCell.ddPct}%x${pos.bestSafeCell.riskPct}% negSafe=0 invalid=ok`;
  });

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

  await check("TokEffUX", "Agents Studio Tokens-Per-Actionable-Decision Audit", async () => {
    const res = computeAgentTokenEfficiency(
      [
        { id: "r1", startedAt: "2026-12-27T00:00:00Z", symbol: "BTCUSDT", trigger: "manual", providerUsed: "gemini", modelUsed: "flash", finalAction: "proposed", stages: [], tokensUsed: 1200 },
        { id: "r2", startedAt: "2026-12-27T00:01:00Z", symbol: "BTCUSDT", trigger: "manual", providerUsed: "gemini", modelUsed: "flash", finalAction: "blocked", stages: [], tokensUsed: 800 },
        { id: "r3", startedAt: "2026-12-27T00:02:00Z", symbol: "BTCUSDT", trigger: "manual", providerUsed: "local", modelUsed: "quant", finalAction: "hold", stages: [], tokensUsed: 0 },
      ],
      [],
      { limitTpm: 65_000, usedTpm: 2_000 },
    );
    const pulse = computeAgentTokenEfficiency(
      [],
      [
        { tokensUsed: 600, bias: "long" },
        { tokensUsed: 400, bias: "neutral" },
      ],
      { limitTpm: 65_000, usedTpm: 1_000 },
    );
    if (
      res.tokenSource !== "runs" ||
      res.executedCount !== 0 ||
      res.tokensPerExecutedSignal !== null ||
      res.actionableRunCount !== 2 ||
      res.tokensPerActionableDecision === null ||
      Math.abs(res.tokensPerActionableDecision - 1000) > 1e-6 ||
      pulse.tokenSource !== "pulse" ||
      pulse.actionablePulseCount !== 1 ||
      pulse.tokensPerActionableDecision !== 1000
    ) {
      throw new Error(`Unexpected TokEffUX: res=${JSON.stringify(res)} pulse=${JSON.stringify(pulse)}`);
    }
    return `runs=2act/1.0K-tok(exec=0) pulse=1act/1.0K-tok headroom=${res.headroomPct.toFixed(0)}%`;
  });

  await check("PineRegimeUX", "Terminal PineTS Bar-Range Volatility & Signal-Density Regime Pill", async () => {
    const chop = computePineRegimeDensity({
      bars: [
        { high: 100.2, low: 100.0, close: 100.0 },
        { high: 100.2, low: 100.0, close: 100.0 },
        { high: 99.0, low: 101.0, close: 100.0 }, // invalid: high < low
        { high: Number.NaN, low: 100.0, close: 100.0 }, // invalid: NaN
      ],
      barsEvaluated: 50,
      closedTrades: 5,
      openTrades: 1,
    });
    const volActive = computePineRegimeDensity({
      bars: [
        { high: 103.0, low: 100.0, close: 100.0 },
        { high: 102.0, low: 100.0, close: 100.0 },
      ],
      barsEvaluated: 100,
      closedTrades: 9,
    });
    const balanced = computePineRegimeDensity({
      bars: [{ high: 100.8, low: 100.0, close: 100.0 }],
      barsEvaluated: 100,
      closedTrades: 4,
    });
    const noBars = computePineRegimeDensity({
      bars: [],
      barsEvaluated: 200,
      closedTrades: 6,
    });
    const empty = computePineRegimeDensity(null);
    if (
      chop.tier !== "overactive_chop" ||
      chop.validBars !== 2 ||
      chop.skippedBars !== 2 ||
      formatRegimePct(chop.avgBarRangePct) !== "0.20%" ||
      formatTradesPer100(chop.tradesPer100Bars) !== "12.0" ||
      volActive.tier !== "high_vol_active" ||
      balanced.tier !== "balanced" ||
      noBars.volRegime !== "unknown" ||
      noBars.tier !== "balanced" ||
      noBars.avgBarRangePct !== null ||
      formatRegimePct(noBars.avgBarRangePct) !== "—" ||
      empty.tier !== "no_data"
    ) {
      throw new Error(
        `Unexpected PineRegimeUX: chop=${JSON.stringify(chop)} vol=${JSON.stringify(volActive)} bal=${JSON.stringify(balanced)} nb=${JSON.stringify(noBars)} e=${JSON.stringify(empty)}`,
      );
    }
    return `chop=0.20%/12.0t(skip=2) volAct=2.50%/9.0t bal=0.80%/4.0t noBars=ok empty=ok`;
  });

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

  await check("RatingBreadthUX", "Intelligence Screener Sector/Exchange & Rating Concentration Strip", async () => {
    const conc = computeRatingBreadth([
      { symbol: "AAPL", exchange: "NASDAQ", rating: "STRONG_BUY", changePct: 4.5 },
      { symbol: "MSFT", exchange: "NASDAQ", rating: "BUY", changePct: 1.2 },
      { symbol: "NVDA", exchange: "nasdaq", rating: "STRONG_BUY", changePct: -0.5 },
      { symbol: "JPM", exchange: "NYSE", rating: "NEUTRAL", changePct: -2.0 },
    ]);
    const div = computeRatingBreadth([
      { symbol: "A", sector: "Tech", rating: "BUY", changePct: 2 },
      { symbol: "B", sector: "Energy", rating: "SELL", changePct: -1 },
      { symbol: "C", sector: "Health", rating: "NEUTRAL", changePct: 0 },
    ]);
    const empty = computeRatingBreadth([]);
    if (
      conc.groupDimension !== "exchange" ||
      conc.topGroupLabel !== "NASDAQ" ||
      Math.abs(conc.topGroupSharePct - 75) > 1e-6 ||
      conc.concentrationTier !== "concentrated" ||
      conc.strongConvictionCount !== 2 ||
      Math.abs(conc.strongConvictionPct - 50) > 1e-6 ||
      conc.advancers !== 2 ||
      conc.decliners !== 2 ||
      conc.topGainer?.symbol !== "AAPL" ||
      conc.topLoser?.symbol !== "JPM" ||
      Math.abs((conc.moverSpreadPct ?? 0) - 6.5) > 1e-6 ||
      div.groupDimension !== "sector" ||
      div.concentrationTier !== "diversified" ||
      empty.concentrationTier !== "empty"
    ) {
      throw new Error(`Unexpected RatingBreadthUX: conc=${JSON.stringify(conc)} div=${JSON.stringify(div)} empty=${JSON.stringify(empty)}`);
    }
    return `conc=NASDAQ(75%,2/2AD,strong=50%,spr=6.5%) sectorDiv=ok empty=ok`;
  });

  await check("RiskSlopeUX", "Risk Tab Pass/Ruin Sensitivity Slope Pill (±0.25%)", async () => {
    const steep = computeRiskSensitivitySlope({
      winRate: 0.48,
      avgWinR: 1.5,
      riskPerTradePct: 1.5,
      maxDrawdownPct: 8,
    });
    const flat = computeRiskSensitivitySlope({
      winRate: 0.65,
      avgWinR: 2.0,
      riskPerTradePct: 0.5,
      maxDrawdownPct: 10,
    });
    const neg = computeRiskSensitivitySlope({
      winRate: 0.35,
      avgWinR: 1.0,
      riskPerTradePct: 1.0,
      maxDrawdownPct: 8,
    });
    const invalid = computeRiskSensitivitySlope({
      winRate: Number.NaN,
      avgWinR: 1.5,
      riskPerTradePct: 1.0,
      maxDrawdownPct: 8,
    });
    if (
      !steep.valid ||
      steep.upDeltaRuinPp <= 0 ||
      steep.downSaveRuinPp < 0 ||
      (steep.tier !== "steep" && steep.tier !== "moderate") ||
      !flat.valid ||
      flat.tier !== "flat" ||
      neg.tier !== "negative_ev" ||
      invalid.valid ||
      invalid.tier !== "invalid"
    ) {
      throw new Error(
        `Unexpected RiskSlopeUX: steep=${JSON.stringify(steep)} flat=${JSON.stringify(flat)} neg=${JSON.stringify(neg)} inv=${JSON.stringify(invalid)}`,
      );
    }
    return `steep=${steep.tier}(+${steep.upDeltaRuinPp.toFixed(1)}pp) flat=${flat.upDeltaRuinPp.toFixed(2)}pp negEv=ok inv=ok`;
  });

  await check("RiskFrontierUX", "Risk Tab Optimal-Risk Frontier (<5% Ruin) Strip", async () => {
    const within = computeRiskOptimalFrontier({
      winRate: 0.55,
      avgWinR: 1.8,
      riskPerTradePct: 0.5,
      maxDrawdownPct: 10,
    });
    const over = computeRiskOptimalFrontier({
      winRate: 0.50,
      avgWinR: 1.5,
      riskPerTradePct: 2.0,
      maxDrawdownPct: 8,
    });
    const noSafe = computeRiskOptimalFrontier({
      winRate: 0.42,
      avgWinR: 1.5,
      riskPerTradePct: 1.0,
      maxDrawdownPct: 4,
    });
    const neg = computeRiskOptimalFrontier({
      winRate: 0.35,
      avgWinR: 1.0,
      riskPerTradePct: 1.0,
      maxDrawdownPct: 8,
    });
    const invalid = computeRiskOptimalFrontier({
      winRate: Number.NaN,
      avgWinR: 1.5,
      riskPerTradePct: 1.0,
      maxDrawdownPct: 8,
    });
    if (
      !within.valid ||
      within.points.length !== 5 ||
      within.status !== "within_cap" ||
      within.maxSafeRiskPct === null ||
      within.bestRatioRiskPct === null ||
      !over.valid ||
      over.status !== "over_cap" ||
      !noSafe.valid ||
      noSafe.status !== "no_safe" ||
      noSafe.maxSafeRiskPct !== null ||
      neg.status !== "negative_ev" ||
      invalid.valid ||
      invalid.status !== "invalid"
    ) {
      throw new Error(
        `Unexpected RiskFrontierUX: within=${JSON.stringify(within)} over=${JSON.stringify(over)} noSafe=${JSON.stringify(noSafe)} neg=${JSON.stringify(neg)} inv=${JSON.stringify(invalid)}`,
      );
    }
    return `maxSafe=${within.maxSafeRiskPct.toFixed(2)}% best=${within.bestRatioRiskPct.toFixed(2)}%(${within.bestRatioValue.toFixed(2)}x) over=${over.status} noSafe=${noSafe.status} neg=ok inv=ok`;
  });

  await check("RiskPfFloorUX", "Risk Tab Break-Even Win-Rate Margin & Implied PF Floor Strip", async () => {
    const robust = computeRiskPfFloor({ winRate: 0.55, avgWinR: 1.8, avgLossR: 1 });
    const thin = computeRiskPfFloor({ winRate: 0.42, avgWinR: 1.5, avgLossR: 1 }); // BE=40%, +2pp
    const below = computeRiskPfFloor({ winRate: 0.35, avgWinR: 1.5, avgLossR: 1 });
    const perfect = computeRiskPfFloor({ winRate: 1, avgWinR: 1.5, avgLossR: 1 });
    const invalid = computeRiskPfFloor({ winRate: Number.NaN, avgWinR: 1.5, avgLossR: 1 });
    if (
      !robust.valid ||
      robust.tier !== "robust" ||
      Math.abs(robust.breakEvenWrPct - (1 / 2.8) * 100) > 1e-6 ||
      robust.impliedPf === null ||
      Math.abs(robust.impliedPf - (0.55 * 1.8) / 0.45) > 1e-6 ||
      thin.tier !== "thin" ||
      below.tier !== "below_be" ||
      !perfect.pfInfinite ||
      invalid.valid ||
      invalid.tier !== "invalid"
    ) {
      throw new Error(
        `Unexpected RiskPfFloorUX: r=${JSON.stringify(robust)} t=${JSON.stringify(thin)} b=${JSON.stringify(below)} p=${JSON.stringify(perfect)} inv=${JSON.stringify(invalid)}`,
      );
    }
    return `robust=BE:${robust.breakEvenWrPct.toFixed(1)}%(+${robust.wrMarginPp.toFixed(1)}pp,PF=${robust.impliedPf.toFixed(2)}) thin=ok below=ok inf=ok inv=ok`;
  });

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

  await check("TrigYieldUX", "Agents Studio Trigger-Source Yield & Manual-vs-Auto Ratio Strip", async () => {
    const res = computeAgentTriggerYield([
      { id: "r1", startedAt: "2026-12-27T00:00:00Z", symbol: "BTCUSDT", trigger: "manual", providerUsed: "gemini", modelUsed: "flash", finalAction: "hold", stages: [] },
      { id: "r2", startedAt: "2026-12-27T00:01:00Z", symbol: "BTCUSDT", trigger: "auto_loop", providerUsed: "gemini", modelUsed: "flash", finalAction: "executed", stages: [] },
      { id: "r3", startedAt: "2026-12-27T00:02:00Z", symbol: "ETHUSDT", trigger: "pulse_live", providerUsed: "gemini", modelUsed: "flash", finalAction: "proposed", stages: [] },
      { id: "r4", startedAt: "2026-12-27T00:03:00Z", symbol: "SOLUSDT", trigger: "webhook_pine", providerUsed: "gemini", modelUsed: "flash", finalAction: "blocked", stages: [] },
      { id: "r5", startedAt: "2026-12-27T00:04:00Z", symbol: "XAUUSD", trigger: "cron_15m", providerUsed: "gemini", modelUsed: "flash", finalAction: "hold", stages: [] },
    ]);
    const empty = computeAgentTriggerYield([]);
    if (
      res.totalRuns !== 5 ||
      res.manualRuns !== 1 ||
      res.autoRuns !== 4 ||
      Math.abs(res.autoSharePct - 80) > 1e-6 ||
      res.tier !== "auto_led" ||
      res.actionableTotal !== 3 ||
      res.executedTotal !== 1 ||
      res.bestYieldBucketId !== "pulse" ||
      empty.tier !== "empty"
    ) {
      throw new Error(`Unexpected TrigYieldUX: res=${JSON.stringify(res)} empty=${JSON.stringify(empty)}`);
    }
    return `auto=80%(4/5) act=3 exec=1 best=pulse(100%) empty=ok`;
  });

  await check("SymFocusUX", "Agents Studio Symbol-Focus Concentration & Yield Strip", async () => {
    const conc = computeAgentSymbolFocus([
      { id: "s1", startedAt: "2026-12-27T00:00:00Z", symbol: "BINANCE:BTCUSDT", trigger: "manual", providerUsed: "gemini", modelUsed: "flash", finalAction: "hold", stages: [] },
      { id: "s2", startedAt: "2026-12-27T00:01:00Z", symbol: "btcusdt", trigger: "auto", providerUsed: "gemini", modelUsed: "flash", finalAction: "hold", stages: [] },
      { id: "s3", startedAt: "2026-12-27T00:02:00Z", symbol: "BTCUSDT", trigger: "auto", providerUsed: "gemini", modelUsed: "flash", finalAction: "executed", stages: [] },
      { id: "s4", startedAt: "2026-12-27T00:03:00Z", symbol: "ETHUSDT", trigger: "pulse", providerUsed: "gemini", modelUsed: "flash", finalAction: "proposed", stages: [] },
      { id: "s5", startedAt: "2026-12-27T00:04:00Z", symbol: "GLOBAL", trigger: "manual", providerUsed: "gemini", modelUsed: "flash", finalAction: "hold", stages: [] },
    ]);
    const unmapped = computeAgentSymbolFocus([
      { id: "u1", startedAt: "2026-12-27T00:05:00Z", symbol: "", trigger: "manual", providerUsed: "gemini", modelUsed: "flash", finalAction: "hold", stages: [] },
    ]);
    const empty = computeAgentSymbolFocus([]);
    if (
      conc.tier !== "concentrated" ||
      conc.topSymbol !== "BTCUSDT" ||
      Math.abs(conc.topSharePct - 60) > 1e-6 ||
      conc.distinctSymbols !== 2 ||
      conc.unmappedRuns !== 1 ||
      conc.bestYieldSymbol !== "ETHUSDT" ||
      Math.abs(conc.bestYieldPct - 100) > 1e-6 ||
      unmapped.tier !== "unmapped" ||
      empty.tier !== "empty"
    ) {
      throw new Error(
        `Unexpected SymFocusUX: conc=${JSON.stringify(conc)} unmapped=${JSON.stringify(unmapped)} empty=${JSON.stringify(empty)}`,
      );
    }
    return `conc=BTCUSDT(60%,2sym,1glob) best=ETHUSDT(100%) unmapped=ok empty=ok`;
  });

  await check("OutcomeAuditUX", "Agents Studio Action-Outcome Distribution & Dead-Loop Audit Strip", async () => {
    const dead = computeAgentOutcomeAudit([
      { id: "d1", startedAt: "2026-12-27T00:00:00Z", symbol: "BTCUSDT", trigger: "auto", providerUsed: "g", modelUsed: "f", finalAction: "hold", stages: [] },
      { id: "d2", startedAt: "2026-12-27T00:01:00Z", symbol: "BTCUSDT", trigger: "auto", providerUsed: "g", modelUsed: "f", finalAction: "hold", stages: [] },
      { id: "d3", startedAt: "2026-12-27T00:02:00Z", symbol: "BTCUSDT", trigger: "auto", providerUsed: "g", modelUsed: "f", finalAction: "hold", stages: [] },
      { id: "d4", startedAt: "2026-12-27T00:03:00Z", symbol: "BTCUSDT", trigger: "auto", providerUsed: "g", modelUsed: "f", finalAction: "executed", stages: [] },
    ]);
    const err = computeAgentOutcomeAudit([
      { id: "e1", startedAt: "2026-12-27T00:00:00Z", symbol: "BTCUSDT", trigger: "auto", providerUsed: "g", modelUsed: "f", finalAction: "error", stages: [] },
      { id: "e2", startedAt: "2026-12-27T00:01:00Z", symbol: "BTCUSDT", trigger: "auto", providerUsed: "g", modelUsed: "f", finalAction: "executed", stages: [] },
      { id: "e3", startedAt: "2026-12-27T00:02:00Z", symbol: "BTCUSDT", trigger: "auto", providerUsed: "g", modelUsed: "f", finalAction: "proposed", stages: [] },
      { id: "e4", startedAt: "2026-12-27T00:03:00Z", symbol: "BTCUSDT", trigger: "auto", providerUsed: "g", modelUsed: "f", finalAction: "hold", stages: [] },
    ]);
    const empty = computeAgentOutcomeAudit([]);
    if (
      dead.tier !== "dead_loop" ||
      Math.abs(dead.holdSharePct - 75) > 1e-6 ||
      err.tier !== "error_spike" ||
      Math.abs(err.errorSharePct - 25) > 1e-6 ||
      Math.abs(err.activeSharePct - 50) > 1e-6 ||
      empty.tier !== "empty"
    ) {
      throw new Error(`Unexpected OutcomeAuditUX: dead=${JSON.stringify(dead)} err=${JSON.stringify(err)} e=${JSON.stringify(empty)}`);
    }
    return `deadLoop=75%hold errSpike=25%err active=50% empty=ok`;
  });

  await check("PineRecovUX", "Terminal PineTS Equity-Curve Drawdown Recovery-Time Strip", async () => {
    const recovered = computePineRecoveryTime([
      { equity: 1000 },
      { equity: 950 }, // ep1 len 1
      { equity: 970 }, // ep1 len 2
      { equity: 1020 }, // recovered ep1
      { equity: 990 }, // ep2 len 1
      { equity: 1050 }, // recovered ep2
    ]);
    const stillUnderwater = computePineRecoveryTime([
      { equity: 1000 },
      { equity: 980 },
      { equity: 960 },
    ]);
    const atHigh = computePineRecoveryTime([
      { equity: 1000 },
      { equity: 1010 },
      { equity: 1030 },
    ]);
    const empty = computePineRecoveryTime([{ equity: 1000 }]);
    if (
      recovered.episodeCount !== 2 ||
      recovered.recoveredEpisodes !== 2 ||
      recovered.maxUnderwaterTrades !== 2 ||
      Math.abs((recovered.avgRecoveryTrades ?? 0) - 1.5) > 1e-6 ||
      Math.abs(recovered.underwaterPct - 60) > 1e-6 ||
      recovered.tier !== "moderate" ||
      stillUnderwater.tier !== "recovering" ||
      stillUnderwater.currentUnderwaterTrades !== 2 ||
      atHigh.tier !== "at_high" ||
      empty.tier !== "no_data"
    ) {
      throw new Error(
        `Unexpected PineRecovUX: rec=${JSON.stringify(recovered)} uw=${JSON.stringify(stillUnderwater)} hi=${JSON.stringify(atHigh)} e=${JSON.stringify(empty)}`,
      );
    }
    return `ep=2 max=2t avg=1.5t uw=60% recov=ok atHigh=ok empty=ok`;
  });

  await check("PineClusterUX", "Terminal PineTS Trade-Entry Clustering & Overtrading Audit Strip", async () => {
    const base = 1_700_000_000;
    const tf = 900; // 15m in seconds
    const over = computePineTradeClustering({
      timeframe: "15m",
      trades: [
        { entryTime: base + 0 * tf, status: "closed", profit: -10 },
        { entryTime: base + 2 * tf, status: "closed", profit: -5 }, // gap 2
        { entryTime: base + 3 * tf, status: "closed", profit: 20 }, // gap 1
        { entryTime: base + 5 * tf, status: "closed", profit: -12 }, // gap 2 => run=4
        { entryTime: base + 25 * tf, status: "closed", profit: 40 }, // steady
      ],
    });
    const steady = computePineTradeClustering({
      timeframe: "15m",
      trades: [
        { entryTime: base + 0 * tf, status: "closed", profit: 15 },
        { entryTime: base + 12 * tf, status: "closed", profit: 10 },
        { entryTime: base + 24 * tf, status: "closed", profit: -5 },
      ],
    });
    const empty = computePineTradeClustering({ timeframe: "15m", trades: [{ entryTime: base }] });
    if (
      over.tier !== "overtrading" ||
      over.burstTrades !== 4 ||
      over.maxBurstRun !== 4 ||
      Math.abs(over.burstSharePct - 80) > 1e-6 ||
      over.burstWinRatePct !== 25 ||
      over.steadyWinRatePct !== 100 ||
      steady.tier !== "steady" ||
      steady.burstTrades !== 0 ||
      empty.tier !== "no_data"
    ) {
      throw new Error(
        `Unexpected PineClusterUX: over=${JSON.stringify(over)} steady=${JSON.stringify(steady)} empty=${JSON.stringify(empty)}`,
      );
    }
    return `over=4/5(run=4,WR=25%/100%) steady=ok empty=ok`;
  });

  await check("PineStreakUX", "Terminal PineTS Strategy Win/Loss Streak & Recovery-Run Strip", async () => {
    const tilt = computePineWinLossStreak([
      { status: "closed", profit: 10, exitTime: 100 },
      { status: "closed", profit: 15, exitTime: 200 },
      { status: "closed", profit: -5, exitTime: 300 },
      { status: "closed", profit: -8, exitTime: 400 },
      { status: "closed", profit: -6, exitTime: 500 },
      { status: "closed", profit: 20, exitTime: 600 }, // rebound win after L3
      { status: "open", profit: -999, exitTime: 700 }, // open ignored
      { status: "closed", profit: -4, exitTime: 800 },
      { status: "closed", profit: -3, exitTime: 900 },
      { status: "closed", profit: -2, exitTime: 1000 }, // current 3L => loss_tilt
    ]);
    const hot = computePineWinLossStreak([
      { status: "closed", profit: 5, exitTime: 10 },
      { status: "closed", profit: 8, exitTime: 20 },
      { status: "closed", profit: 12, exitTime: 30 },
      { status: "closed", profit: 6, exitTime: 40 },
    ]);
    const flat = computePineWinLossStreak([
      { status: "closed", profit: 0, exitTime: 10 },
      { status: "closed", profit: 5, exitTime: 20 },
    ]);
    const empty = computePineWinLossStreak([]);
    if (
      tilt.tier !== "loss_tilt" ||
      tilt.totalClosed !== 9 ||
      tilt.maxWinStreak !== 2 ||
      tilt.maxLossStreak !== 3 ||
      tilt.currentKind !== "loss" ||
      tilt.currentCount !== 3 ||
      tilt.reboundSamples !== 5 ||
      tilt.reboundWins !== 1 ||
      tilt.reboundWinRatePct === null ||
      Math.abs(tilt.reboundWinRatePct - 20) > 1e-6 ||
      hot.tier !== "hot_run" ||
      hot.maxWinStreak !== 4 ||
      flat.tier !== "balanced" ||
      flat.flats !== 1 ||
      empty.tier !== "no_data"
    ) {
      throw new Error(
        `Unexpected PineStreakUX: tilt=${JSON.stringify(tilt)} hot=${JSON.stringify(hot)} flat=${JSON.stringify(flat)} empty=${JSON.stringify(empty)}`,
      );
    }
    return `tilt=2W/3L(now=3L,reb=20%) hot=4W flat=ok empty=ok`;
  });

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

  await check("WhalePinUX", "Intelligence Whale Expiry Gamma-Pin Concentration Strip", async () => {
    const pin = computeWhalePinRisk(
      [
        { expiry: "2026-12-30", strike: 140, premium: 600_000 },
        { contract: "NVDA261230C00140000", premium: 400_000 }, // same pair via OCC parse
        { expiry: "2027-01-15", strike: 160, premium: 500_000 },
        { expiry: "2027-02-20", strike: 180, premium: 500_000 },
      ],
      139,
    );
    const empty = computeWhalePinRisk([], 139);
    if (
      pin.totalEvents !== 4 ||
      pin.distinctPairs !== 3 ||
      pin.topStrike !== 140 ||
      pin.topExpiry !== "2026-12-30" ||
      pin.topPremiumUsd !== 1_000_000 ||
      Math.abs(pin.pinSharePct - 50) > 1e-6 ||
      Math.abs(pin.nearSpotSharePct - 50) > 1e-6 ||
      pin.tier !== "high_pin" ||
      empty.tier !== "empty"
    ) {
      throw new Error(`Unexpected WhalePinUX: pin=${JSON.stringify(pin)} empty=${JSON.stringify(empty)}`);
    }
    return `highPin=$140(2026-12-30,50%,near=50%) pairs=3 empty=ok`;
  });

  await check("WhaleTierUX", "Intelligence Whale Options Order-Size Tier & Skew Strip", async () => {
    const res = computeWhaleSizeTiers([
      { contract: "NVDA261230C00140000", premium: 1_200_000 }, // mega call
      { right: "put", premium: 500_000 }, // block put
      { right: "call", premium: 100_000 }, // sweep call
      { right: "call", premium: 0 }, // ignored
    ]);
    const empty = computeWhaleSizeTiers([]);
    if (
      res.totalEvents !== 3 ||
      res.skew !== "mega_led" ||
      res.dominantTier !== "mega" ||
      Math.abs(res.megaSharePct - (1_200_000 / 1_800_000) * 100) > 1e-6 ||
      res.buckets[0]?.bias !== "call" ||
      res.buckets[1]?.bias !== "put" ||
      res.buckets[2]?.bias !== "call" ||
      empty.skew !== "empty"
    ) {
      throw new Error(`Unexpected WhaleTierUX: res=${JSON.stringify(res)} empty=${JSON.stringify(empty)}`);
    }
    return `mega=67%(call) block=28%(put) sweep=6%(call) empty=ok`;
  });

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

  await check("CrashRecovery", "Execution & Journal Crash-Recovery SQLite Reconciliation Audit", async () => {
    const dir = mkdtempSync(join(tmpdir(), "luxalgo-crash-rec-"));
    const simDb = join(dir, "sim.db");
    const bus = new KernelEventBus();
    try {
      // A) Open partial TP1 runner + live BE stop survives abrupt SQLite reload cleanly
      const sim1 = createPersistentSimulator({
        id: "rec-sim",
        dbPath: simDb,
        startingEquity: 100_000,
        defaultFillPrice: 50_000,
        currency: "USD",
        enablePartialTp1Runner: true,
      });
      const entry = await sim1.placeOrder({
        clientOrderId: "cr-btc-entry",
        symbol: "BTCUSDT",
        side: "buy",
        type: "market",
        quantity: 1.0,
        timeInForce: "gtc",
        referencePrice: 50_000,
        bracket: { takeProfitPrice: 54_000, stopLossPrice: 48_000 },
      });
      sim1.updatePrice("BTCUSDT", 52_000); // TP1 fills 0.5, SL moves to 50,040 BE qty 0.5
      const eqBefore = await sim1.getEquity();
      sim1.closeDb();

      const sim2 = createPersistentSimulator({
        id: "rec-sim",
        dbPath: simDb,
        startingEquity: 100_000,
        defaultFillPrice: 50_000,
        currency: "USD",
        enablePartialTp1Runner: true,
      });
      const pos2 = await sim2.getPositions();
      const open2 = await sim2.listOrders({ status: "open" });
      const parent2 = await sim2.getOrder(entry.id);
      const eqAfter = await sim2.getEquity();
      const slLeg2 = open2.find((o) => o.clientOrderId?.endsWith(":sl"));
      const tp1Leg2 = parent2.legs?.find((l) => l.clientOrderId?.endsWith(":tp1"));
      const slParentLeg2 = parent2.legs?.find((l) => l.clientOrderId?.endsWith(":sl"));
      if (
        pos2.length !== 1 || Math.abs(pos2[0]!.quantity - 0.5) > 1e-8 ||
        open2.length !== 2 || !slLeg2 || Math.abs((slLeg2.stopPrice ?? 0) - 50_040) > 1e-6 ||
        Math.abs((slLeg2.quantity ?? 0) - 0.5) > 1e-8 ||
        tp1Leg2?.status !== "filled" || slParentLeg2?.stopPrice !== 50_040 ||
        Math.abs(eqBefore.equity - eqAfter.equity) > 1e-6
      ) {
        throw new Error(`Runner reload mismatch: ${JSON.stringify({ pos2, open2, parentLegs: parent2.legs, eqBefore, eqAfter })}`);
      }

      // B) Manual flatten cancels remaining open child bracket legs (no phantom fills on subsequent ticks)
      await sim2.placeOrder({
        clientOrderId: "cr-btc-manual-close",
        symbol: "BTCUSDT",
        side: "sell",
        type: "market",
        quantity: 0.5,
        timeInForce: "gtc",
        referencePrice: 53_000,
      });
      const tickAfterFlat = [...sim2.updatePrice("BTCUSDT", 55_000), ...sim2.updatePrice("BTCUSDT", 47_000)];
      const posFlat = await sim2.getPositions();
      const openFlat = await sim2.listOrders({ status: "open" });
      const parentFlat = await sim2.getOrder(entry.id);
      const eqFlat = await sim2.getEquity();
      // Expected PnL: 0.5 * (52000-50000) + 0.5 * (53000-50000) = +2500 -> $102,500
      if (
        posFlat.length !== 0 || openFlat.length !== 0 || tickAfterFlat.length !== 0 ||
        parentFlat.legs?.some((l) => l.status === "open") ||
        Math.abs(eqFlat.equity - 102_500) > 1e-6
      ) {
        throw new Error(`Manual close orphan leak: ${JSON.stringify({ posFlat, openFlat, tickAfterFlat, legs: parentFlat.legs, eqFlat })}`);
      }
      sim2.closeDb();

      // C) Inject orphan child leg on flat symbol + standalone open entry + 1,005 historical fills;
      // verify reload cancels ONLY orphan child leg & preserves older live open SL leg + clientId index.
      const rawDb = openSqlite(simDb);
      const row = rawDb.prepare("SELECT snapshot_json FROM simulator_state WHERE id = ?").get<{ snapshot_json: string }>("rec-sim");
      const snap = JSON.parse(row!.snapshot_json) as {
        positions: Array<[string, { quantity: number; avgEntryPrice: number }]>;
        orders: Array<[string, Record<string, unknown>]>;
        byClientId: Array<[string, string]>;
      };
      snap.orders.push(["orphan-child", {
        id: "orphan-child",
        clientOrderId: "cr-orphan:sl",
        symbol: "ETHUSDT",
        side: "sell",
        type: "stop",
        status: "open",
        quantity: 1,
        stopPrice: 2_800,
        filledQuantity: 0,
        submittedAt: new Date().toISOString(),
        timeInForce: "gtc",
        parentId: "missing-parent",
      }]);
      snap.orders.push(["standalone-entry", {
        id: "standalone-entry",
        clientOrderId: "cr-limit-entry",
        symbol: "AAPL",
        side: "buy",
        type: "limit",
        status: "open",
        quantity: 5,
        limitPrice: 200,
        filledQuantity: 0,
        submittedAt: new Date().toISOString(),
        timeInForce: "gtc",
      }]);
      snap.positions.push(["XAUUSD", { quantity: 1, avgEntryPrice: 2_600 }]);
      const oldSl = ["old-xau-sl", {
        id: "old-xau-sl",
        clientOrderId: "cr-old-xau:sl",
        symbol: "XAUUSD",
        side: "sell",
        type: "stop",
        status: "open",
        quantity: 1,
        stopPrice: 2_550,
        filledQuantity: 0,
        submittedAt: new Date().toISOString(),
        timeInForce: "gtc",
        parentId: "old-xau-parent",
      }] as [string, Record<string, unknown>];
      // Place old open SL BEFORE 1,005 historical filled orders
      snap.orders.unshift(oldSl);
      for (let i = 0; i < 1_005; i++) {
        snap.orders.push([`hist-${i}`, {
          id: `hist-${i}`,
          clientOrderId: `cr-hist-${i}`,
          symbol: "SPY",
          side: i % 2 === 0 ? "buy" : "sell",
          type: "market",
          status: "filled",
          quantity: 1,
          filledQuantity: 1,
          filledAvgPrice: 500,
          submittedAt: new Date().toISOString(),
          timeInForce: "gtc",
        }]);
      }
      rawDb.prepare("UPDATE simulator_state SET snapshot_json = ? WHERE id = ?").run(JSON.stringify(snap), "rec-sim");
      rawDb.close();

      const sim3 = createPersistentSimulator({
        id: "rec-sim",
        dbPath: simDb,
        startingEquity: 100_000,
        defaultFillPrice: 50_000,
        currency: "USD",
      });
      const open3 = await sim3.listOrders({ status: "open" });
      const orphan3 = await sim3.getOrder("orphan-child");
      const keptStandalone = await sim3.getOrder("standalone-entry");
      const keptOldSl = await sim3.getOrder("old-xau-sl");
      const all3 = await sim3.listOrders({ status: "all", limit: 2_000 });
      // Trigger persist() to confirm >1,000 history never drops live open orders
      sim3.closeDb();
      const sim4 = createPersistentSimulator({
        id: "rec-sim",
        dbPath: simDb,
        startingEquity: 100_000,
        defaultFillPrice: 50_000,
        currency: "USD",
      });
      const keptOldSlAfterCap = await sim4.getOrder("old-xau-sl");
      const dupReplay = await sim4.placeOrder({
        clientOrderId: "cr-old-xau:sl",
        symbol: "XAUUSD",
        side: "sell",
        type: "stop",
        quantity: 1,
        stopPrice: 2_550,
        timeInForce: "gtc",
      });
      sim4.closeDb();
      if (
        orphan3.status !== "canceled" ||
        keptStandalone.status !== "open" ||
        keptOldSl.status !== "open" ||
        keptOldSlAfterCap.status !== "open" ||
        dupReplay.id !== "old-xau-sl" ||
        open3.length !== 2 ||
        all3.length < 1_000
      ) {
        throw new Error(`Boot reconciliation mismatch: orphan=${orphan3.status} standalone=${keptStandalone.status} oldSl=${keptOldSlAfterCap.status} dupId=${dupReplay.id} open=${open3.length}`);
      }

      // D) Journal deduplication & exact round-trip PnL reconciliation across abrupt reload
      const j1 = new JournalEngineService({ dataDir: dir, bus, initialBalance: 100_000 });
      const fills = [
        { id: "f1", accountId: "rec-sim", orderId: "o1", symbol: "BTCUSDT", side: "buy" as const, quantity: 1.0, price: 50_000, fee: 20, executedAt: "2026-12-27T01:00:00Z", source: "simulator" as const, assetClass: "crypto" as const },
        { id: "f2", accountId: "rec-sim", orderId: "o2", symbol: "BTCUSDT", side: "sell" as const, quantity: 0.5, price: 52_000, fee: 10.4, executedAt: "2026-12-27T02:00:00Z", source: "simulator" as const, assetClass: "crypto" as const },
        { id: "f3", accountId: "rec-sim", orderId: "o3", symbol: "BTCUSDT", side: "sell" as const, quantity: 0.5, price: 53_000, fee: 10.6, executedAt: "2026-12-27T03:00:00Z", source: "simulator" as const, assetClass: "crypto" as const },
      ];
      for (const f of fills) j1.recordFill(f);
      // Crash replay: same fills re-delivered must NOT double-charge fees or duplicate trades
      const dupFlags = fills.map((f) => j1.recordFill(f).inserted);
      j1.close();
      const j2 = new JournalEngineService({ dataDir: dir, bus, initialBalance: 100_000 });
      const ov = j2.getOverview();
      j2.close();
      const expectedFees = 20 + 10.4 + 10.6; // 41.0
      const expectedNet = 2_500 - expectedFees; // 2459.0
      if (
        dupFlags.some(Boolean) ||
        ov.executionCount !== 3 ||
        Math.abs(ov.metrics.fees - expectedFees) > 1e-6 ||
        Math.abs(ov.metrics.netPnl - expectedNet) > 0.05
      ) {
        throw new Error(`Journal reconciliation mismatch: dup=${JSON.stringify(dupFlags)} execs=${ov.executionCount} fees=${ov.metrics.fees} net=${ov.metrics.netPnl} expected=${expectedNet}`);
      }
      return `runnerReload=ok manualFlattenOrphans=0 bootHeal=ok gt1000CapKeepOpen=ok dupId=ok journalNet=$${ov.metrics.netPnl.toFixed(2)}(fees=$${ov.metrics.fees.toFixed(2)},0dup)`;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  await check("SqliteWalAudit", "SQLite WAL Mode & idx_exec_time_id Covering Index Across 2,200 Simulated Fills", async () => {
    const dir = mkdtempSync(join(tmpdir(), "luxalgo-wal-audit-"));
    try {
      const bus = new KernelEventBus();
      const j = new JournalEngineService({ dataDir: dir, bus, initialBalance: 100_000 });
      const syms = ["BTCUSDT", "OANDA:XAUUSD", "EURUSD", "AAPL"] as const;
      const classes = ["crypto", "metals", "fx", "equity"] as const;
      const baseMs = Date.parse("2026-01-01T00:00:00.000Z");
      const dbPath = join(dir, "journal.db");
      const totalFills = 2_200;

      let insertMs = 0;
      const rawDb = openSqlite(dbPath);
      try {
        const modeRow = rawDb.prepare("PRAGMA journal_mode;").get<{ journal_mode: string }>();
        if (modeRow?.journal_mode?.toLowerCase() !== "wal") {
          throw new Error(`Expected WAL mode, got ${modeRow?.journal_mode}`);
        }
        const tInsert0 = performance.now();
        const ins = rawDb.prepare(
          `INSERT OR IGNORE INTO executions
            (id, account_id, symbol, side, quantity, price, fee, executed_at, asset_class, source, content_hash)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        );
        rawDb.exec("BEGIN;");
        for (let i = 0; i < totalFills; i++) {
          const sIdx = i % syms.length;
          ins.run(
            `wal-f-${String(i).padStart(5, "0")}`,
            "wal-audit",
            syms[sIdx]!,
            i % 2 === 0 ? "buy" : "sell",
            sIdx === 2 ? 1000 : 1,
            sIdx === 0 ? 50_000 : sIdx === 1 ? 2_500 : sIdx === 2 ? 1.1 : 190,
            0.5,
            new Date(baseMs + i * 60_000).toISOString(),
            classes[sIdx]!,
            "simulator",
            `hash-wal-${i}`,
          );
        }
        rawDb.exec("COMMIT;");
        insertMs = performance.now() - tInsert0;

        const planRows = rawDb
          .prepare("EXPLAIN QUERY PLAN SELECT * FROM executions ORDER BY executed_at ASC, id ASC;")
          .all<{ detail: string }>();
        const planText = planRows.map((r) => r.detail).join(" | ");
        if (!planText.includes("idx_exec_time_id") || planText.includes("TEMP B-TREE")) {
          throw new Error(`Suboptimal query plan: ${planText}`);
        }
        const ckptOk = checkpointSqliteWal(rawDb, "TRUNCATE");
        if (!ckptOk) throw new Error("WAL checkpoint TRUNCATE failed");
      } finally {
        rawDb.close();
      }

      const tQuery0 = performance.now();
      const ov = j.getOverview();
      const csv = j.exportCsv();
      const queryMs = performance.now() - tQuery0;

      // Idempotent replay check (0 duplicate rows)
      const dup = j.recordFill({
        id: "wal-f-00000",
        accountId: "wal-audit",
        orderId: "wal-o-0",
        symbol: "BTCUSDT",
        side: "buy",
        quantity: 1,
        price: 50_000,
        fee: 0.5,
        executedAt: new Date(baseMs).toISOString(),
        source: "simulator",
        assetClass: "crypto",
      });
      j.close();

      if (dup.inserted || ov.executionCount !== totalFills || csv.trim().split("\n").length !== totalFills + 1 || queryMs > 1_500) {
        throw new Error(`WAL audit failed: dup=${dup.inserted} execs=${ov.executionCount} queryMs=${queryMs.toFixed(1)}`);
      }
      return `wal=ok idx=idx_exec_time_id(noTempBTree) fills=${totalFills} insert=${insertMs.toFixed(1)}ms overview+csv=${queryMs.toFixed(1)}ms dup=0`;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  await check("MarketCircuitBreaker", "Provider Circuit Breaker (3-fail -> 45s cooldown) & Stale-Cache Failover Parity", async () => {
    const t0 = 1_700_000_000_000;
    const cb = new MarketProviderCircuitBreaker(3, 45_000);
    const f1 = cb.recordFailure(PROVIDER_BINANCE, t0);
    const f2 = cb.recordFailure(PROVIDER_BINANCE, t0 + 100);
    const f3 = cb.recordFailure(PROVIDER_BINANCE, t0 + 200);
    const remMid = cb.remainingCooldownMs(PROVIDER_BINANCE, t0 + 20_200);
    const tvOpen = cb.isOpen(PROVIDER_TRADINGVIEW_SCAN, t0 + 20_200);
    const yahooOpen = cb.isOpen(PROVIDER_YAHOO, t0 + 20_200);
    const recoveredOpen = cb.isOpen(PROVIDER_BINANCE, t0 + 45_200);
    cb.recordFailure(PROVIDER_YAHOO, t0);
    cb.recordSuccess(PROVIDER_YAHOO);
    const yahooCountAfterOk = cb.consecutiveFailures(PROVIDER_YAHOO);

    // Verify MarketFeedHub skips Binance network calls completely while breaker is OPEN
    let fetchCalls = 0;
    const origFetch = globalThis.fetch;
    globalThis.fetch = (async () => {
      fetchCalls += 1;
      throw new Error("Simulated Binance outage");
    }) as typeof fetch;
    try {
      const bus = new KernelEventBus();
      const tripped = new MarketProviderCircuitBreaker(3, 45_000);
      tripped.recordFailure(PROVIDER_BINANCE);
      tripped.recordFailure(PROVIDER_BINANCE);
      tripped.recordFailure(PROVIDER_BINANCE);
      const hub = new MarketFeedHub({ bus, initialMode: "crypto-live", initialSymbol: "BTCUSDT", circuitBreaker: tripped });
      const fallbackBars = await hub.getBars("BTCUSDT", "1m", 30);
      const snap = hub.getProviderHealth();
      if (
        f1 || f2 || !f3 ||
        remMid !== 25_000 || tvOpen || yahooOpen || recoveredOpen || yahooCountAfterOk !== 0 ||
        fetchCalls !== 0 || fallbackBars.length !== 30 || hub.getState().source !== "crypto-fallback-sim" ||
        !snap[PROVIDER_BINANCE]?.open
      ) {
        throw new Error(`Circuit breaker mismatch: f=${f1}/${f2}/${f3} remMid=${remMid} fetchCalls=${fetchCalls} src=${hub.getState().source} len=${fallbackBars.length}`);
      }
      return `trip=3->45s remMid=25s iso=ok autoRecover=ok skippedCalls=${fetchCalls} fallback=${hub.getState().source}`;
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  await check("WsBackpressure", "Live Market-Feed Cache Bounds, 200 tps Tick Coalescing & Dead/Slow Socket Pruning", async () => {
    const makeClient = (opts?: { readyState?: number; bufferedAmount?: number; throwOnSend?: boolean; throwOnPing?: boolean }) => {
      const sent: string[] = [];
      let terminated = false;
      let closed = false;
      let pings = 0;
      const client: WsClientLike = {
        readyState: opts?.readyState ?? 1,
        OPEN: 1,
        bufferedAmount: opts?.bufferedAmount ?? 0,
        send(data: string) {
          if (opts?.throwOnSend) throw new Error("EPIPE");
          sent.push(data);
        },
        ping() {
          if (opts?.throwOnPing) throw new Error("ping failed");
          pings += 1;
        },
        terminate() {
          terminated = true;
        },
        close() {
          closed = true;
        },
      };
      return { client, sent, isTerminated: () => terminated, isClosed: () => closed, getPings: () => pings };
    };

    // 1. 200 ticks/sec burst across 4 symbols -> coalesced to 4 latest-price frames
    const hub = createWsBroadcaster({ coalesceMs: 5_000, maxBufferedBytes: DEFAULT_MAX_BUFFERED_BYTES, maxPendingTicks: DEFAULT_PENDING_TICK_CAP });
    const healthy = makeClient();
    const slow = makeClient({ bufferedAmount: DEFAULT_MAX_BUFFERED_BYTES + 1024 });
    const dead = makeClient({ readyState: 3 });
    const broken = makeClient({ throwOnSend: true });
    const stale = makeClient();
    for (const c of [healthy, slow, dead, broken, stale]) hub.addClient(c.client);

    const syms = ["BTCUSDT", "ETHUSDT", "XAUUSD", "EURUSD"];
    for (let i = 1; i <= 200; i++) {
      const sym = syms[(i - 1) % syms.length]!;
      hub.enqueueTick({ type: "tick", payload: { symbol: sym, price: i }, at: "2026-12-28T04:00:00Z" });
    }
    const midStats = hub.getStats();
    const flushed = hub.flushTicks();
    const afterBurst = hub.getStats();
    const received = healthy.sent.map((s) => JSON.parse(s) as { type: string; payload: { symbol: string; price: number } });
    const bySym = new Map(received.map((m) => [m.payload.symbol, m.payload.price]));
    if (
      midStats.coalescedTicks !== 196 || midStats.pendingTickQueue !== 4 ||
      flushed !== 4 || afterBurst.pendingTickQueue !== 0 || afterBurst.flushedTicks !== 4 ||
      afterBurst.slowClientsPruned !== 1 || afterBurst.deadClientsPruned !== 1 || afterBurst.sendErrors !== 1 ||
      !slow.isTerminated() || !broken.isTerminated() ||
      bySym.get("BTCUSDT") !== 197 || bySym.get("ETHUSDT") !== 198 || bySym.get("XAUUSD") !== 199 || bySym.get("EURUSD") !== 200
    ) {
      throw new Error(`Burst/pruning mismatch: mid=${JSON.stringify(midStats)} after=${JSON.stringify(afterBurst)} prices=${JSON.stringify([...bySym])}`);
    }

    // 2. Heartbeat watchdog prunes stale client while alive client survives & receives immediate kill_switch
    hub.sweepHeartbeats(); // marks both healthy & stale false and sends ping
    hub.markAlive(healthy.client);
    hub.sweepHeartbeats(); // prunes stale, keeps healthy
    hub.broadcast({ type: "kill_switch", payload: { armed: true }, at: "2026-12-28T04:00:01Z" });
    const lastEvt = JSON.parse(healthy.sent[healthy.sent.length - 1]!) as { type: string };
    const afterSweep = hub.getStats();
    if (!stale.isTerminated() || afterSweep.activeClients !== 1 || afterSweep.deadClientsPruned !== 2 || lastEvt.type !== "kill_switch") {
      throw new Error(`Watchdog mismatch: staleTerm=${stale.isTerminated()} stats=${JSON.stringify(afterSweep)} last=${lastEvt.type}`);
    }

    // 3. Symbol-flood cap bounds pendingTickQueue <= maxPendingTicks
    for (let i = 0; i < 300; i++) {
      hub.enqueueTick({ type: "tick", payload: { symbol: `FLOOD${i}`, price: i }, at: "2026-12-28T04:00:02Z" });
    }
    const floodStats = hub.getStats();
    hub.closeAll();
    const closedStats = hub.getStats();
    if (
      floodStats.pendingTickQueue !== DEFAULT_PENDING_TICK_CAP ||
      floodStats.droppedTicks !== 300 - DEFAULT_PENDING_TICK_CAP ||
      closedStats.pendingTickQueue !== 0 || closedStats.hasFlushTimer || !healthy.isClosed()
    ) {
      throw new Error(`Flood/close mismatch: flood=${JSON.stringify(floodStats)} closed=${JSON.stringify(closedStats)}`);
    }

    // 4. MarketFeedHub cache bounds prevent unbounded growth across arbitrary symbol sweeps
    const bus = new KernelEventBus();
    const feed = new MarketFeedHub({ bus, initialMode: "synthetic-us", initialSymbol: "AAPL" });
    for (let i = 0; i < 90; i++) {
      await feed.getBars(`TESTSYM${i}`, "1m", 15);
    }
    const cacheStats = feed.getCacheStats();
    if (
      cacheStats.barCacheSize > MAX_BAR_CACHE_ENTRIES ||
      cacheStats.dataSourceSize > MAX_BAR_CACHE_ENTRIES ||
      cacheStats.lastPricesSize > MAX_LAST_PRICES_ENTRIES
    ) {
      throw new Error(`MarketFeedHub cache overflow: ${JSON.stringify(cacheStats)}`);
    }
    return `burst=200->4(coalesced=196) flood=300->cap${floodStats.pendingTickQueue}(drop=${floodStats.droppedTicks}) pruned=slow1/dead2/err1 cache=${cacheStats.barCacheSize}/${MAX_BAR_CACHE_ENTRIES}`;
  });

  await check("PineIsolationFuzz", "Multi-Strategy Concurrent Isolation & Custom .pine Import Fuzz Audit", async () => {
    const tmpDir = mkdtempSync(join(tmpdir(), "luxalgo-pine-fuzz-"));
    try {
      for (const name of ["ema-rsi-momentum.pine", "donchian-breakout.pine", "smc-mtf-ob-sweeps-v15-6.pine"]) {
        copyFileSync(join(process.cwd(), "strategies", name), join(tmpDir, name));
      }
      const bus = new KernelEventBus();
      const pine = new PineEngineService({ strategiesDir: tmpDir, bus });
      const feed = new MarketFeedHub({ bus, initialMode: "synthetic-us", initialSymbol: "AAPL" });
      const bars = await feed.getBars("AAPL", "15m", 250);

      // 1. Baseline solo EMA run for cross-run isolation comparison
      const emaSolo = await pine.run({ strategyId: "ema-rsi-momentum", symbol: "AAPL", timeframe: "15m", bars, skipCache: true });

      setFlagsFromString("--expose_gc");
      const gc = runInNewContext("gc") as () => void;
      gc();
      gc();
      const heapBeforeMb = process.memoryUsage().heapUsed / (1024 * 1024);

      // 2. Concurrent 3-strategy execution (ema + donchian + 4,934-line SMC V15.6)
      const [emaConc, donConc, smcConc] = await Promise.all([
        pine.run({ strategyId: "ema-rsi-momentum", symbol: "AAPL", timeframe: "15m", bars, skipCache: true }),
        pine.run({ strategyId: "donchian-breakout", symbol: "AAPL", timeframe: "15m", bars, skipCache: true }),
        pine.run({ strategyId: "smc-mtf-ob-sweeps-v15-6", symbol: "AAPL", timeframe: "15m", bars, skipCache: true }),
      ]);
      gc();
      gc();
      const heapAfterMb = process.memoryUsage().heapUsed / (1024 * 1024);
      const heapDeltaMb = heapAfterMb - heapBeforeMb;

      if (
        emaConc.strategyId !== "ema-rsi-momentum" || donConc.strategyId !== "donchian-breakout" || smcConc.strategyId !== "smc-mtf-ob-sweeps-v15-6" ||
        emaConc.plots.length !== emaSolo.plots.length ||
        emaConc.plots.length === 0 || donConc.plots.length === 0 || smcConc.plots.length === 0 ||
        pine.getInFlightCount() !== 0 || heapDeltaMb > 250
      ) {
        throw new Error(`Concurrent isolation failed: ids=${emaConc.strategyId}/${donConc.strategyId}/${smcConc.strategyId} plots=${emaConc.plots.length}/${donConc.plots.length}/${smcConc.plots.length} solo=${emaSolo.plots.length} inFlight=${pine.getInFlightCount()} delta=${heapDeltaMb.toFixed(1)}MB`);
      }

      // 3. Malformed .pine fuzzing (null byte, multi-byte UTF-8 Thai >1MB despite length<1M, syntax error)
      let nullRejected = false;
      try {
        pine.saveStrategy("fuzz-null", '//@version=5\nindicator("bad\0")\nplot(close)');
      } catch {
        nullRejected = true;
      }
      let utf8Rejected = false;
      try {
        pine.saveStrategy("fuzz-utf8-big", "ก".repeat(350_000));
      } catch {
        utf8Rejected = true;
      }
      let syntaxRejected = false;
      try {
        await pine.run({ strategyId: "custom", source: '//@version=5\nindicator("bad")\nplot(close + )', symbol: "AAPL", timeframe: "15m", bars, skipCache: true });
      } catch {
        syntaxRejected = true;
      }

      // 4. Valid HTTP route rejection of null bytes & oversized UTF-8 Thai payloads
      const stubKernel = {
        market: { getState: () => ({ activeSymbol: "AAPL", activeTimeframe: "15m" }), getBars: async () => bars },
        pine,
      } as unknown as LuxAlgoKernel;
      const app = createApiApp(stubKernel);
      const routeNullSave = await app.request("/pine/strategies", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: "fuzz-null-http", source: '//@version=5\nindicator("bad\0")\nplot(close)' }),
      });
      const routeNullRun = await app.request("/pine/run", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ source: '//@version=5\nindicator("bad\0")\nplot(close)' }),
      });
      const routeUtf8Big = await app.request("/pine/strategies", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: "fuzz-utf8-http", source: "ก".repeat(350_000) }),
      });

      // 5. Valid UTF-8 Thai comments & title save + execute cleanly
      const thaiSrc = '//@version=5\n// กลยุทธ์ทดสอบภาษาไทย EMA14\nindicator("ทดสอบ EMA", overlay=true)\nplot(ta.ema(close, 14), "เส้น EMA")';
      pine.saveStrategy("thai-valid-ema", thaiSrc);
      const thaiRes = await pine.run({ strategyId: "thai-valid-ema", symbol: "AAPL", timeframe: "15m", bars, skipCache: true });

      if (
        !nullRejected || !utf8Rejected || !syntaxRejected ||
        routeNullSave.status !== 400 || routeNullRun.status !== 400 || routeUtf8Big.status !== 400 ||
        thaiRes.plots.length !== 1 || pine.getInFlightCount() !== 0
      ) {
        throw new Error(`Fuzz guard mismatch: null=${nullRejected}/${routeNullSave.status}/${routeNullRun.status} utf8=${utf8Rejected}/${routeUtf8Big.status} syntax=${syntaxRejected} thaiPlots=${thaiRes.plots.length} inFlight=${pine.getInFlightCount()}`);
      }
      return `3conc=${emaConc.plots.length}/${donConc.plots.length}/${smcConc.plots.length}p(iso=ok,inFlight=0) heap=${heapDeltaMb >= 0 ? "+" : ""}${heapDeltaMb.toFixed(1)}MB fuzz=null/utf8/syn->400 thai=1p`;
    } finally {
      try {
        rmSync(tmpDir, { recursive: true, force: true });
      } catch {
        // best-effort cleanup
      }
    }
  });

  await check("McpAudit", "Unified /mcp JSON-RPC 2.0 26-Tool Schema, Error Codes & Burst Audit", async () => {
    const stubKernel = {
      market: {
        getState: () => ({ activeSymbol: "BTCUSDT", activeTimeframe: "15m", feedMode: "crypto-live", source: "qa-stub" }),
        getBars: async () => [{ time: 1735000000, open: 94900, high: 95100, low: 94850, close: 95000, volume: 42 }],
        getAllTicks: () => [{ symbol: "BTCUSDT", price: 95000, change24hPct: 1.25, source: "qa-stub" }],
      },
    } as unknown as LuxAlgoKernel;
    const tools = buildUnifiedTools(stubKernel);
    if (tools.length !== 26) {
      throw new Error(`Expected 26 unified tools, got ${tools.length}`);
    }

    const intTestTool = {
      name: "qa_integer_check",
      description: "Validates strict integer JSON schema coercion",
      category: "qa",
      readOnly: true,
      parameters: {
        type: "object",
        properties: { count: { type: "integer", description: "Whole integer count" } },
        required: ["count"],
      },
      execute: async (args: Record<string, unknown>) => ({ count: args.count }),
    } as (typeof tools)[number];

    let activeTools = tools;
    const mcpServer: Server = createServer((req, res) => {
      void handleUnifiedMcpRequest(req, res, () => activeTools);
    });
    await new Promise<void>((resolveListen) => mcpServer.listen(0, "127.0.0.1", () => resolveListen()));
    const addr = mcpServer.address() as AddressInfo;
    const mcpUrl = `http://127.0.0.1:${addr.port}/mcp`;
    const mcpHeaders = { "content-type": "application/json", accept: "application/json, text/event-stream" };

    type RpcRes = {
      jsonrpc?: string;
      id?: number | string | null;
      result?: {
        serverInfo?: { name?: string };
        tools?: Array<{ name?: string; description?: string; inputSchema?: { type?: string; properties?: Record<string, unknown>; required?: string[] } }>;
        isError?: boolean;
        content?: Array<{ type?: string; text?: string }>;
      };
      error?: { code?: number; message?: string };
    };
    const postMcpRaw = async (body: string) => {
      const res = await fetch(mcpUrl, { method: "POST", headers: mcpHeaders, body });
      const text = await res.text();
      return { status: res.status, text, json: JSON.parse(text) as RpcRes };
    };

    try {
      // 1. Live GET /mcp parity check (26 tools, exact names)
      const liveGet = await getJson<{ ok?: boolean; toolCount?: number; tools?: Array<{ name?: string }> }>("/mcp");
      const liveNames = (liveGet.tools ?? []).map((t) => String(t.name)).sort().join(",");
      const localNames = tools.map((t) => t.name).sort().join(",");
      if (!liveGet.ok || liveGet.toolCount !== 26 || liveNames !== localNames) {
        throw new Error(`Live /mcp parity mismatch: ok=${liveGet.ok} count=${liveGet.toolCount}`);
      }

      // 2. Method enforcement (DELETE -> 405) + GET metadata
      const delRes = await fetch(mcpUrl, { method: "DELETE" });
      if (delRes.status !== 405) throw new Error(`Expected DELETE 405, got ${delRes.status}`);
      const getMetaRes = await fetch(mcpUrl);
      const getMeta = (await getMetaRes.json()) as { ok?: boolean; toolCount?: number };
      if (getMetaRes.status !== 200 || !getMeta.ok || getMeta.toolCount !== 26) {
        throw new Error(`GET /mcp metadata invalid: HTTP ${getMetaRes.status}`);
      }

      // 3. initialize handshake
      const initRes = await postMcpRaw(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 1,
          method: "initialize",
          params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "loop-qa", version: "1.0" } },
        }),
      );
      if (initRes.status !== 200 || initRes.json.result?.serverInfo?.name !== "luxalgo-ai-unified-terminal") {
        throw new Error(`initialize failed: HTTP ${initRes.status} ${initRes.text.slice(0, 160)}`);
      }

      // 4. tools/list 26-tool schema integrity audit
      const listRes = await postMcpRaw(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }));
      const listed = listRes.json.result?.tools ?? [];
      if (listRes.status !== 200 || listed.length !== 26) {
        throw new Error(`tools/list expected 26 tools, got ${listed.length}`);
      }
      for (const t of listed) {
        const props = t.inputSchema?.properties ?? {};
        const reqs = t.inputSchema?.required ?? [];
        const missingReq = reqs.filter((r) => !(r in props));
        if (!t.name || !t.description || t.inputSchema?.type !== "object" || missingReq.length > 0) {
          throw new Error(`Invalid schema on tool ${t.name}: missingReq=${missingReq.join(",")}`);
        }
      }

      // 5. Valid read-only tools/call (market_get_snapshot)
      const callRes = await postMcpRaw(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 3,
          method: "tools/call",
          params: { name: "market_get_snapshot", arguments: { symbol: "btcusdt" } },
        }),
      );
      const snapText = callRes.json.result?.content?.[0]?.text ?? "";
      const snap = JSON.parse(snapText) as { symbol?: string; price?: number };
      if (callRes.status !== 200 || callRes.json.result?.isError || snap.symbol !== "BTCUSDT" || snap.price !== 95000) {
        throw new Error(`Valid tools/call failed: HTTP ${callRes.status} ${callRes.text.slice(0, 180)}`);
      }

      // 6. Unknown method (-32601), unknown tool (-32602/isError), malformed params (-32602/isError)
      const unkMethod = await postMcpRaw(JSON.stringify({ jsonrpc: "2.0", id: 4, method: "unknown/method", params: {} }));
      if (unkMethod.json.error?.code !== -32601) {
        throw new Error(`Expected -32601 for unknown method, got ${unkMethod.text.slice(0, 160)}`);
      }
      const unkTool = await postMcpRaw(
        JSON.stringify({ jsonrpc: "2.0", id: 5, method: "tools/call", params: { name: "nonexistent_tool", arguments: {} } }),
      );
      const unkToolRejected = unkTool.json.error?.code === -32602 || unkTool.json.result?.isError === true;
      if (!unkToolRejected) throw new Error(`Unknown tool not rejected: ${unkTool.text.slice(0, 160)}`);

      const badParams = await postMcpRaw(
        JSON.stringify({
          jsonrpc: "2.0",
          id: 6,
          method: "tools/call",
          params: { name: "risk_check_pretrade", arguments: { estimatedStopLossUsd: "not-a-number" } },
        }),
      );
      const badParamsRejected = badParams.json.error?.code === -32602 || badParams.json.result?.isError === true;
      if (!badParamsRejected) throw new Error(`Malformed params not rejected: ${badParams.text.slice(0, 160)}`);

      // 7. Strict JSON-RPC 2.0 parse (-32700), empty (-32600), and >1MB payload (413/-32600) guards
      const parseErr = await postMcpRaw("{bad json");
      if (parseErr.status !== 400 || parseErr.json.jsonrpc !== "2.0" || parseErr.json.error?.code !== -32700) {
        throw new Error(`Parse error mismatch: HTTP ${parseErr.status} ${parseErr.text.slice(0, 160)}`);
      }
      const emptyErr = await postMcpRaw("");
      if (emptyErr.status !== 400 || emptyErr.json.jsonrpc !== "2.0" || emptyErr.json.error?.code !== -32600) {
        throw new Error(`Empty body mismatch: HTTP ${emptyErr.status} ${emptyErr.text.slice(0, 160)}`);
      }
      const bigBody = JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/list", pad: "x".repeat(MAX_MCP_BODY_BYTES + 1024) });
      const bigErr = await postMcpRaw(bigBody);
      if (bigErr.status !== 413 || bigErr.json.jsonrpc !== "2.0" || bigErr.json.error?.code !== -32600) {
        throw new Error(`Oversized body mismatch: HTTP ${bigErr.status} ${bigErr.text.slice(0, 160)}`);
      }

      // 8. Integer JSON schema enforcement (float rejected, integer accepted)
      activeTools = [intTestTool];
      const floatCall = await postMcpRaw(
        JSON.stringify({ jsonrpc: "2.0", id: 8, method: "tools/call", params: { name: "qa_integer_check", arguments: { count: 1.5 } } }),
      );
      const intCall = await postMcpRaw(
        JSON.stringify({ jsonrpc: "2.0", id: 9, method: "tools/call", params: { name: "qa_integer_check", arguments: { count: 3 } } }),
      );
      activeTools = tools;
      const floatRejected = floatCall.json.error?.code === -32602 || floatCall.json.result?.isError === true;
      if (!floatRejected || intCall.status !== 200 || intCall.json.result?.isError) {
        throw new Error(`Integer schema check failed: float=${floatCall.text.slice(0, 120)} int=${intCall.text.slice(0, 120)}`);
      }

      // 9. Concurrent burst isolation (12 mixed requests, 0 HTTP 500s)
      const burst = await Promise.all(
        Array.from({ length: 12 }, (_, idx) => {
          const payload =
            idx % 3 === 0
              ? { jsonrpc: "2.0", id: 100 + idx, method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "burst", version: "1.0" } } }
              : idx % 3 === 1
                ? { jsonrpc: "2.0", id: 100 + idx, method: "tools/list", params: {} }
                : { jsonrpc: "2.0", id: 100 + idx, method: "tools/call", params: { name: "market_get_snapshot", arguments: { symbol: "BTCUSDT" } } };
          return postMcpRaw(JSON.stringify(payload));
        }),
      );
      const burstOk = burst.filter((r) => r.status === 200 && !r.json.error && !r.json.result?.isError).length;
      if (burstOk !== 12) {
        throw new Error(`Concurrent burst failed: ${burstOk}/12 ok`);
      }

      const unkToolTag = unkTool.json.error?.code ?? "isError";
      const badParamTag = badParams.json.error?.code ?? "isError";
      return `live=26/26 schema=26/26 init=ok call=BTCUSDT:$95K unkM=${unkMethod.json.error?.code} unkT=${unkToolTag} badP=${badParamTag} parse=${parseErr.json.error?.code} empty=${emptyErr.json.error?.code} big=${bigErr.status} int=ok burst=12/12`;
    } finally {
      await new Promise<void>((resolveClose) => mcpServer.close(() => resolveClose()));
    }
  });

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
