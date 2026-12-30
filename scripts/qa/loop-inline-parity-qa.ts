/**
 * Inline System, WebSocket, Live-Voice Reconnect, Hybrid Memory, and History-Stitch QA checks
 * extracted from `scripts/loop-engineering-qa.ts` (Wave 117, Cycle 651) — strict acyclic DAG, zero test drop.
 */
import { summarizeEngineHealth } from "../../apps/terminal/web/src/diagnostics.js";
import type { SystemDiagnosticsView } from "../../apps/terminal/web/src/types.js";

type CheckFn = (category: string, name: string, fn: () => Promise<string>) => Promise<void>;
type GetJsonFn = <T = Record<string, unknown>>(path: string, timeoutMs?: number) => Promise<T>;

export async function runSystemDiagnosticsAudit(getJson: GetJsonFn): Promise<string> {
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
}

export async function runLiveWsConnectAudit(baseUrl: string): Promise<string> {
  const wsUrl = baseUrl.replace(/^http/, "ws") + "/ws";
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
}

export async function runInlineMarketMemoryReconnectQa(check: CheckFn): Promise<void> {
  await check("AgentsE2E", "Gemini Live Transient-Drop Reconnect & Turn-Continuity Recap Parity", async () => {
    const { isTransientLiveNetworkDrop, buildReconnectSystemInstruction } = await import("../../packages/llm-router/src/live-lifecycle.js");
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
    const { expandMemorySymbolAliases, rankAgentMemories } = await import("../../packages/llm-router/src/memory-policy.js");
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
    const { stitchOlderMarketBars } = await import("../../packages/engines/market-feed/src/feed-utils.js");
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
}
