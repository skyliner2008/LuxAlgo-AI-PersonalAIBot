/**
 * Agents Studio, Memory, Alerts & Shell UX audit checks extracted from `scripts/loop-engineering-qa.ts`
 * (Wave 71, Cycle 418): 14 pure client-helper checks.
 */
import { join } from "node:path";
import { summarizeAgentConfidence } from "../../apps/terminal/web/src/agentConfidence.js";
import { aggregateToolCallAudit, filterToolAuditRows } from "../../apps/terminal/web/src/toolCallAudit.js";
import { buildAgentHealthMatrix } from "../../apps/terminal/web/src/agentHealthMatrix.js";
import { buildAgentRunsExportFilename, formatAgentRunsCsv } from "../../apps/terminal/web/src/agentRunsExport.js";
import { computeAgentProviderAudit, formatRunLatencyCompact } from "../../apps/terminal/web/src/agentProviderAudit.js";
import { computeAgentStageLatency } from "../../apps/terminal/web/src/agentStageLatency.js";
import { computeEndpointAudit } from "../../apps/terminal/web/src/execEndpointAudit.js";
import { auditAgentMemory } from "../../apps/terminal/web/src/agentMemoryAudit.js";
import { countAlertsByStatus, filterAndSortAlerts, formatAlertPrice, formatAlertsCsv, validateAlertTarget } from "../../apps/terminal/web/src/alertsPanelHelper.js";
import { KEYBOARD_SHORTCUT_GROUPS, filterAndRankPaletteItems, resolveGlobalHotkey } from "../../apps/terminal/web/src/commandPalette.js";
import { buildMemoryExportFilename, countMemoryByCategory, filterAgentMemory, formatMemoryBriefMarkdown } from "../../apps/terminal/web/src/agentMemoryFilter.js";
import { countAgentRunsByAction, extractStageTelemetry, filterAgentRuns, listDistinctRunSymbols, summarizeRunDurationMs } from "../../apps/terminal/web/src/agentTrace.js";
import { computePercentile, formatLatencyCompact, summarizeAgentMetrics } from "../../apps/terminal/web/src/agentMetrics.js";

export async function runUXCheck(): Promise<string> {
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
}

export async function runAgentsUXCheck(): Promise<string> {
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
}

export async function runShortcutsUXCheck(): Promise<string> {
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
}

export async function runAlertsUXCheck(): Promise<string> {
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
}

export async function runMemoryFilterUXCheck(): Promise<string> {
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
}

export async function runAgentMetricsUXCheck(): Promise<string> {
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
}

export async function runAgentConfUXCheck(): Promise<string> {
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
}

export async function runToolAuditUXCheck(): Promise<string> {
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
}

export async function runAgentMatrixUXCheck(): Promise<string> {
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
}

export async function runAgentExportUXCheck(): Promise<string> {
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
}

export async function runProviderAuditUXCheck(): Promise<string> {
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
}

export async function runStageLatUXCheck(): Promise<string> {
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
}

export async function runEndpointAuditUXCheck(): Promise<string> {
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
}

export async function runMemAuditUXCheck(): Promise<string> {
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
}
