import { createServer } from "node:http";
import { existsSync, readFileSync, statSync } from "node:fs";
import { extname, join, resolve } from "node:path";
import { getRequestListener } from "@hono/node-server";
import { Hono } from "hono";
import { WebSocketServer, type WebSocket } from "ws";
import type { TerminalWsEvent } from "@luxalgo-ai/shared";
import { createApiApp } from "./api.js";
import { LuxAlgoKernel, resolveDefaultKernelConfig } from "./kernel.js";
import { handleUnifiedMcpRequest } from "./mcp.js";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
};

async function main(): Promise<void> {
  const rootDir = resolve(import.meta.dirname, "../../..");
  const envFile = join(rootDir, ".env");
  if (existsSync(envFile) && typeof process.loadEnvFile === "function") {
    try {
      process.loadEnvFile(envFile);
    } catch {
      // ignore invalid optional .env
    }
  }

  const host = process.env.HOST ?? "127.0.0.1";
  const port = Number(process.env.PORT ?? 4000) || 4000;
  const isProd = process.env.NODE_ENV === "production" || process.argv.includes("--prod");

  const kernel = new LuxAlgoKernel(resolveDefaultKernelConfig());
  await kernel.start();

  const rootApp = new Hono();
  rootApp.route("/api", createApiApp(kernel));
  const apiListener = getRequestListener(rootApp.fetch);

  const distWebDir = resolve(import.meta.dirname, "../dist/web");
  let viteMiddleware: ((req: import("node:http").IncomingMessage, res: import("node:http").ServerResponse, next: () => void) => void) | null = null;
  let viteServer: { close: () => Promise<void> } | null = null;

  const httpServer = createServer((req, res) => {
    const urlPath = (req.url ?? "/").split("?")[0] ?? "/";

    // Baseline production hardening headers
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "SAMEORIGIN");
    res.setHeader("Referrer-Policy", "no-referrer");

    // Unified Streamable HTTP MCP Gateway (/mcp) exposing all 9 LuxAlgo engines
    if (urlPath === "/mcp") {
      void handleUnifiedMcpRequest(req, res, () => kernel.getTools());
      return;
    }

    if (urlPath.startsWith("/api/")) {
      void apiListener(req, res);
      return;
    }

    if (!isProd && viteMiddleware) {
      viteMiddleware(req, res, () => {
        res.statusCode = 404;
        res.end("Not Found");
      });
      return;
    }

    const safeRel = urlPath === "/" ? "index.html" : urlPath.replace(/^\/+/, "");
    let filePath = join(distWebDir, safeRel);
    if (!existsSync(filePath) || statSync(filePath).isDirectory()) {
      filePath = join(distWebDir, "index.html");
    }
    if (!existsSync(filePath)) {
      res.statusCode = 503;
      res.end("Frontend not built yet. Run `pnpm build` first.");
      return;
    }
    const ext = extname(filePath);
    res.setHeader("Content-Type", MIME[ext] ?? "application/octet-stream");
    if (urlPath.startsWith("/assets/")) {
      res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
    } else {
      res.setHeader("Cache-Control", "no-cache");
    }
    res.end(readFileSync(filePath));
  });

  if (!isProd) {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      configFile: resolve(import.meta.dirname, "../vite.config.ts"),
      server: {
        middlewareMode: true,
        hmr: {
          server: httpServer,
          path: "/__vite_hmr",
        },
      },
      appType: "spa",
    });
    viteMiddleware = vite.middlewares;
    viteServer = vite;
  }

  const wss = new WebSocketServer({ noServer: true });
  const clients = new Set<WebSocket>();
  const aliveFlags = new WeakMap<WebSocket, boolean>();

  httpServer.on("upgrade", (req, socket, head) => {
    const urlPath = (req.url ?? "/").split("?")[0];
    if (urlPath === "/ws") {
      wss.handleUpgrade(req, socket, head, (ws) => {
        wss.emit("connection", ws, req);
      });
    }
  });

  wss.on("connection", (ws) => {
    clients.add(ws);
    aliveFlags.set(ws, true);
    ws.on("pong", () => {
      aliveFlags.set(ws, true);
    });
    ws.on("message", (data) => {
      aliveFlags.set(ws, true);
      try {
        const parsed = JSON.parse(String(data)) as { type?: string };
        if (parsed?.type === "ping" && ws.readyState === ws.OPEN) {
          ws.send(JSON.stringify({ type: "pong", at: new Date().toISOString() }));
        }
      } catch {
        // ignore non-JSON client frames
      }
    });
    ws.on("close", () => clients.delete(ws));
    ws.on("error", () => clients.delete(ws));
  });

  const wsPingInterval = setInterval(() => {
    for (const ws of clients) {
      if (aliveFlags.get(ws) === false) {
        clients.delete(ws);
        ws.terminate();
        continue;
      }
      aliveFlags.set(ws, false);
      if (ws.readyState === ws.OPEN) {
        try {
          ws.ping();
        } catch {
          clients.delete(ws);
          ws.terminate();
        }
      }
    }
  }, 30_000);
  wsPingInterval.unref();

  const broadcast = (event: TerminalWsEvent): void => {
    if (clients.size === 0) return;
    const raw = JSON.stringify(event);
    for (const ws of clients) {
      if (ws.readyState === ws.OPEN) {
        ws.send(raw);
      }
    }
  };

  kernel.bus.on("tick", (payload) => broadcast({ type: "tick", payload, at: new Date().toISOString() }));
  kernel.bus.on("barClosed", (payload) =>
    broadcast({ type: "bar_closed", payload: { symbol: payload.symbol, timeframe: payload.timeframe, bar: payload.bar }, at: new Date().toISOString() }),
  );
  kernel.bus.on("fill", (payload) => broadcast({ type: "fill", payload, at: new Date().toISOString() }));
  kernel.bus.on("executionUpdated", (payload) => broadcast({ type: "execution_update", payload, at: new Date().toISOString() }));
  kernel.bus.on("pineSignal", (payload) =>
    broadcast({
      type: "pine_signal",
      payload: {
        strategyId: payload.strategyId,
        symbol: payload.symbol,
        timeframe: payload.timeframe,
        action: payload.action,
        price: payload.price,
        time: payload.time,
        message: payload.message,
      },
      at: new Date().toISOString(),
    }),
  );
  kernel.bus.on("journalUpdated", (payload) => broadcast({ type: "journal_update", payload, at: new Date().toISOString() }));
  kernel.bus.on("riskUpdated", (payload) => broadcast({ type: "risk_update", payload, at: new Date().toISOString() }));
  kernel.bus.on("killSwitch", (payload) => broadcast({ type: "kill_switch", payload, at: new Date().toISOString() }));
  kernel.bus.on("decisionMark", (payload) => broadcast({ type: "decision_mark", payload, at: new Date().toISOString() }));
  kernel.bus.on("modeChanged", (payload) => broadcast({ type: "mode_changed", payload, at: new Date().toISOString() }));
  kernel.bus.on("liveInsight", (payload) => broadcast({ type: "live_insight", payload, at: new Date().toISOString() }));
  kernel.bus.on("liveStatus", (payload) => broadcast({ type: "live_status", payload, at: new Date().toISOString() }));
  kernel.bus.on("alertTriggered", (payload) => broadcast({ type: "alert_triggered", payload, at: new Date().toISOString() }));
  kernel.bus.on("alertsUpdated", (payload) => broadcast({ type: "alerts_update", payload, at: new Date().toISOString() }));

  await new Promise<void>((resolveListen) => {
    httpServer.listen(port, host, () => resolveListen());
  });

  console.log(`\n🚀 LuxAlgo-AI Unified Super-App (ALL 9 ENGINES) running at http://${host}:${port}`);
  console.log(`   REST API:    http://${host}:${port}/api/health`);
  console.log(`   WebSocket:   ws://${host}:${port}/ws`);
  console.log(`   Unified MCP: http://${host}:${port}/mcp (${kernel.getTools().length} tools across 9 repos)`);
  console.log(`   Mode:        ${isProd ? "production" : "development (single-port Vite middleware)"}\n`);

  const shutdown = async (): Promise<void> => {
    console.log("\nShutting down LuxAlgo-AI Unified Terminal...");
    clearInterval(wsPingInterval);
    for (const ws of clients) ws.close();
    wss.close();
    if (viteServer) await viteServer.close();
    httpServer.close();
    await kernel.stop();
    process.exit(0);
  };

  process.once("SIGINT", () => void shutdown());
  process.once("SIGTERM", () => void shutdown());
}

void main();
