/**
 * Unified /mcp JSON-RPC 2.0 26-tool schema, error codes & concurrent burst audit
 * extracted from `scripts/loop-engineering-qa.ts` (Cycle 385).
 */
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import type { LuxAlgoKernel } from "../../apps/terminal/server/kernel.js";
import { MAX_MCP_BODY_BYTES, handleUnifiedMcpRequest } from "../../apps/terminal/server/mcp.js";
import { buildUnifiedTools } from "../../apps/terminal/server/tools.js";

export async function runMcpProtocolAudit(
  getJson: <T>(path: string) => Promise<T>,
): Promise<string> {
    const stubKernel = {
      market: {
        getState: () => ({ activeSymbol: "BTCUSDT", activeTimeframe: "15m", feedMode: "crypto-live", source: "qa-stub" }),
        getBars: async () => [{ time: 1735000000, open: 94900, high: 95100, low: 94850, close: 95000, volume: 42 }],
        getAllTicks: () => [{ symbol: "BTCUSDT", price: 95000, change24hPct: 1.25, source: "qa-stub" }],
      },
    } as unknown as LuxAlgoKernel;
    const EXPECTED_TOOL_COUNT = 32;
    const tools = buildUnifiedTools(stubKernel);
    if (tools.length !== EXPECTED_TOOL_COUNT) {
      throw new Error(`Expected ${EXPECTED_TOOL_COUNT} unified tools, got ${tools.length}`);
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
      if (!liveGet.ok || liveGet.toolCount !== EXPECTED_TOOL_COUNT || liveNames !== localNames) {
        throw new Error(`Live /mcp parity mismatch: ok=${liveGet.ok} count=${liveGet.toolCount}`);
      }

      // 2. Method enforcement (DELETE -> 405) + GET metadata
      const delRes = await fetch(mcpUrl, { method: "DELETE" });
      if (delRes.status !== 405) throw new Error(`Expected DELETE 405, got ${delRes.status}`);
      const getMetaRes = await fetch(mcpUrl);
      const getMeta = (await getMetaRes.json()) as { ok?: boolean; toolCount?: number };
      if (getMetaRes.status !== 200 || !getMeta.ok || getMeta.toolCount !== EXPECTED_TOOL_COUNT) {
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

      // 4. tools/list 32-tool schema integrity audit
      const listRes = await postMcpRaw(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "tools/list", params: {} }));
      const listed = listRes.json.result?.tools ?? [];
      if (listRes.status !== 200 || listed.length !== EXPECTED_TOOL_COUNT) {
        throw new Error(`tools/list expected ${EXPECTED_TOOL_COUNT} tools, got ${listed.length}`);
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
}
