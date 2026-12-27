import type { IncomingMessage, ServerResponse } from "node:http";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import type { ToolSpec } from "@luxalgo-ai/llm-router";

export const MAX_MCP_BODY_BYTES = 1_000_000;

function writeJsonRpcError(
  res: ServerResponse,
  statusCode: number,
  code: number,
  message: string,
  closeConnection = false,
): void {
  res.statusCode = statusCode;
  res.setHeader("Content-Type", "application/json");
  if (closeConnection) {
    res.setHeader("Connection", "close");
  }
  res.end(JSON.stringify({ jsonrpc: "2.0", error: { code, message }, id: null }));
}

function jsonSchemaPropToZod(prop: Record<string, unknown>, isRequired: boolean): z.ZodTypeAny {
  let base: z.ZodTypeAny;
  if (Array.isArray(prop.enum) && prop.enum.length > 0 && prop.enum.every((v) => typeof v === "string")) {
    base = z.enum(prop.enum as [string, ...string[]]);
  } else if (prop.type === "integer") {
    base = z.number().int();
  } else if (prop.type === "number") {
    base = z.number();
  } else if (prop.type === "boolean") {
    base = z.boolean();
  } else if (prop.type === "array") {
    base = z.array(z.unknown());
  } else if (prop.type === "object") {
    base = z.record(z.string(), z.unknown());
  } else {
    base = z.string();
  }
  if (typeof prop.description === "string") {
    base = base.describe(prop.description);
  }
  return isRequired ? base : base.optional();
}

function createUnifiedMcpServer(getTools: () => ToolSpec[]): McpServer {
  const server = new McpServer({
    name: "luxalgo-ai-unified-terminal",
    version: "0.2.0",
  });

  for (const spec of getTools()) {
    const shape: Record<string, z.ZodTypeAny> = {};
    const requiredSet = new Set(spec.parameters.required ?? []);
    for (const [key, raw] of Object.entries(spec.parameters.properties ?? {})) {
      if (raw && typeof raw === "object") {
        shape[key] = jsonSchemaPropToZod(raw as Record<string, unknown>, requiredSet.has(key));
      }
    }

    server.registerTool(
      spec.name,
      {
        title: `[${spec.category}] ${spec.name}`,
        description: spec.description,
        inputSchema: shape,
      },
      async (args: Record<string, unknown>) => {
        try {
          const result = await spec.execute(args ?? {});
          return {
            content: [{ type: "text" as const, text: JSON.stringify(result, null, 2) }],
          };
        } catch (err) {
          return {
            isError: true,
            content: [{ type: "text" as const, text: err instanceof Error ? err.message : String(err) }],
          };
        }
      },
    );
  }

  return server;
}

/**
 * Stateless Streamable HTTP MCP handler mounted at POST /mcp on the unified :4000 server.
 * Lets external MCP clients (Antigravity, Claude Desktop, Cursor) query & control all 9 LuxAlgo engines!
 */
export async function handleUnifiedMcpRequest(
  req: IncomingMessage,
  res: ServerResponse,
  getTools: () => ToolSpec[],
): Promise<void> {
  if (req.method === "GET") {
    res.statusCode = 200;
    res.setHeader("Content-Type", "application/json");
    res.end(
      JSON.stringify({
        ok: true,
        name: "luxalgo-ai-unified-terminal",
        transport: "streamable-http",
        endpoint: "/mcp",
        toolCount: getTools().length,
        tools: getTools().map((t) => ({ name: t.name, category: t.category, readOnly: t.readOnly })),
      }),
    );
    return;
  }

  if (req.method !== "POST") {
    res.statusCode = 405;
    res.setHeader("Allow", "GET, POST");
    res.end("Method Not Allowed");
    return;
  }

  const chunks: Buffer[] = [];
  let totalBytes = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    totalBytes += buf.byteLength;
    if (totalBytes > MAX_MCP_BODY_BYTES) {
      writeJsonRpcError(res, 413, -32600, "Request body exceeds 1MB MCP limit.", true);
      req.resume();
      return;
    }
    chunks.push(buf);
  }
  if (chunks.length === 0) {
    writeJsonRpcError(res, 400, -32600, "Invalid Request: expected JSON-RPC 2.0 object payload.");
    return;
  }
  const rawBody = Buffer.concat(chunks).toString("utf8").trim();
  if (!rawBody) {
    writeJsonRpcError(res, 400, -32600, "Invalid Request: expected JSON-RPC 2.0 object payload.");
    return;
  }
  let parsedBody: unknown;
  try {
    parsedBody = JSON.parse(rawBody);
  } catch {
    writeJsonRpcError(res, 400, -32700, "Parse error: invalid JSON-RPC payload.");
    return;
  }
  if (
    parsedBody === null ||
    typeof parsedBody !== "object" ||
    (Array.isArray(parsedBody) && parsedBody.length === 0)
  ) {
    writeJsonRpcError(res, 400, -32600, "Invalid Request: expected JSON-RPC 2.0 object payload.");
    return;
  }

  const server = createUnifiedMcpServer(getTools);
  const transport = new StreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });

  try {
    await server.connect(transport);
    await transport.handleRequest(req, res, parsedBody);
  } catch (err) {
    if (!res.headersSent) {
      writeJsonRpcError(res, 500, -32603, err instanceof Error ? err.message : "Internal MCP error");
    }
  } finally {
    await transport.close();
    await server.close();
  }
}
