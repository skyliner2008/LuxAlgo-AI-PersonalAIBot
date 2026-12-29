/**
 * Tool-Audit, Matrix, Export, Provider, Stage-Latency, Endpoint & Memory-Audit
 * UX checks extracted from `scripts/qa/agents-ops-ux-audit.ts` (Wave 87, Cycle 497).
 */
import { aggregateToolCallAudit, filterToolAuditRows } from "../../apps/terminal/web/src/toolCallAudit.js";
import { buildAgentHealthMatrix } from "../../apps/terminal/web/src/agentHealthMatrix.js";
import { buildAgentRunsExportFilename, formatAgentRunsCsv } from "../../apps/terminal/web/src/agentRunsExport.js";
import { computeAgentProviderAudit, formatRunLatencyCompact } from "../../apps/terminal/web/src/agentProviderAudit.js";
import { computeAgentStageLatency } from "../../apps/terminal/web/src/agentStageLatency.js";
import { computeEndpointAudit } from "../../apps/terminal/web/src/execEndpointAudit.js";
import { auditAgentMemory } from "../../apps/terminal/web/src/agentMemoryAudit.js";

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
