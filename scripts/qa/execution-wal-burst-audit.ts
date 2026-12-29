/**
 * Concurrent SQLite WAL burst stress audit extracted from
 * `scripts/qa/execution-audit.ts` (Wave 104, Cycle 586) —
 * strict acyclic DAG, zero behavior drift.
 */
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApiApp } from "../../apps/terminal/server/api.js";
import { LuxAlgoKernel } from "../../apps/terminal/server/kernel.js";
import { openSqlite } from "../../packages/shared/src/index.js";

export async function runConcurrentWalBurstAudit(): Promise<string> {
  const dir = mkdtempSync(join(tmpdir(), "luxalgo-wal-burst-"));
  const dataDir = join(dir, "data");
  const strategiesDir = join(dir, "strategies");
  const kernel = new LuxAlgoKernel({
    rootDir: process.cwd(),
    dataDir,
    strategiesDir,
    defaultFeedMode: "synthetic-us",
    defaultSymbol: "AAPL",
    defaultTimeframe: "15m",
    startingEquity: 100_000,
  });
  const app = createApiApp(kernel);
  // Prevent background live Gemini reflection calls from spawning during isolated burst close fills
  kernel.agents.updateSettings({ autoReflectOnClose: false });
  let busyHits = 0;
  let err500Hits = 0;

  const call = async (path: string, init?: RequestInit): Promise<{ status: number; body: string }> => {
    const res = await app.request(path, init);
    const body = await res.text();
    if (res.status >= 500) err500Hits++;
    if (/SQLITE_BUSY|database is locked/i.test(body)) busyHits++;
    return { status: res.status, body };
  };

  try {
    // Relax order frequency caps for isolated concurrency stress (still enforces OCO & Journal invariants)
    const gRes = await call("/execution/guardrails", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        allowAnySymbol: true,
        maxOrdersPerDay: 200,
        dedupeWindowSec: 0,
        cooldownSec: 0,
        unlimitedPositionSize: true,
        noDailyLossLimit: true,
      }),
    });
    if (gRes.status >= 400) throw new Error(`Guardrail patch failed: HTTP ${gRes.status} ${gRes.body.slice(0, 160)}`);

    const syms = ["AAPL", "MSFT", "NVDA", "SPY"] as const;
    const burstReqs: Array<Promise<{ status: number; body: string }>> = [];

    // 4 concurrent bracket market orders on distinct symbols
    for (const sym of syms) {
      burstReqs.push(
        call("/execution/order", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            symbol: sym,
            action: "buy",
            orderType: "market",
            quantity: 1,
            price: 100,
            takeProfit: 110,
            stopLoss: 90,
            signalId: `burst-${sym}-entry`,
            bypassRiskGate: true,
          }),
        }),
      );
    }
    // 10 concurrent alert creations (triggers hit on AAPL/MSFT/NVDA/SPY in phase 2)
    for (let i = 0; i < 10; i++) {
      const sym = syms[i % syms.length]!;
      const isBelow = i % 2 === 1;
      burstReqs.push(
        call("/alerts", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            symbol: sym,
            targetPrice: isBelow ? 95 : 105,
            condition: isBelow ? "below" : "above",
            note: `WAL burst alert ${i}`,
          }),
        }),
      );
    }
    // 10 concurrent market-bar reads + 4 execution snapshots + 4 journal overviews
    for (let i = 0; i < 10; i++) {
      burstReqs.push(call(`/market/bars?symbol=${syms[i % syms.length]}&timeframe=15m&limit=20`));
    }
    for (let i = 0; i < 4; i++) {
      burstReqs.push(call("/execution/snapshot"));
      burstReqs.push(call("/journal/overview"));
    }

    const phase1 = await Promise.all(burstReqs);
    const orderResults = phase1.slice(0, 4);
    for (let i = 0; i < orderResults.length; i++) {
      const parsed = JSON.parse(orderResults[i]!.body) as { ok?: boolean };
      if (orderResults[i]!.status !== 200 || !parsed.ok) {
        throw new Error(`Order ${syms[i]} failed: HTTP ${orderResults[i]!.status} ${orderResults[i]!.body.slice(0, 180)}`);
      }
    }

    const midSnap = await kernel.execution.getSnapshot();
    if (midSnap.positions.length !== 4 || midSnap.openOrders.length !== 8) {
      throw new Error(`Expected 4 open positions & 8 OCO legs after burst, got pos=${midSnap.positions.length} open=${midSnap.openOrders.length}`);
    }

    // Phase 2: Emit ticks hitting TP (+12 on AAPL/MSFT) & SL (-12 on NVDA/SPY) + concurrent reads
    const now = Date.now();
    const tickPrices: Array<[string, number]> = [
      ["AAPL", 112],
      ["MSFT", 112],
      ["NVDA", 88],
      ["SPY", 88],
    ];
    for (const [sym, px] of tickPrices) {
      kernel.bus.emit("tick", {
        symbol: sym,
        timeframe: "15m",
        price: px,
        time: now,
        change24hPct: px >= 100 ? 12 : -12,
        bar: { time: now, open: 100, high: Math.max(100, px), low: Math.min(100, px), close: px, volume: 100 },
        source: "qa-wal-burst",
      });
    }
    await Promise.all([
      call("/execution/snapshot"),
      call("/journal/overview"),
      call("/alerts"),
      call("/execution/snapshot"),
      call("/journal/overview"),
      call("/alerts"),
    ]);

    const endSnap = await kernel.execution.getSnapshot();
    const endJournal = kernel.journal.getOverview();
    const alerts = kernel.listAlerts();
    const triggeredCount = alerts.filter((a) => a.triggered).length;

    // Verify all SQLite DBs in dataDir are running in WAL mode
    let dbCount = 0;
    if (existsSync(dataDir)) {
      for (const fn of readdirSync(dataDir)) {
        if (!fn.endsWith(".db")) continue;
        dbCount++;
        const db = openSqlite(join(dataDir, fn));
        try {
          const row = db.prepare("PRAGMA journal_mode;").get<{ journal_mode: string }>();
          if (row?.journal_mode?.toLowerCase() !== "wal") {
            throw new Error(`Expected WAL mode for ${fn}, got ${row?.journal_mode}`);
          }
        } finally {
          db.close();
        }
      }
    }

    if (
      err500Hits > 0 || busyHits > 0 ||
      endSnap.positions.length !== 0 || endSnap.openOrders.length !== 0 ||
      endJournal.executionCount !== 8 ||
      Math.abs(endSnap.equity.equity - 100_000) > 0.05 ||
      triggeredCount < 4 || dbCount < 1
    ) {
      throw new Error(
        `WAL burst invariants failed: err500=${err500Hits} busy=${busyHits} pos=${endSnap.positions.length} open=${endSnap.openOrders.length} execs=${endJournal.executionCount} eq=${endSnap.equity.equity} trig=${triggeredCount} dbs=${dbCount}`,
      );
    }

    return `reqs=38(p1=32+p2=6) err500=0 busy=0 dbs=${dbCount}(WAL) pos=0 open=0 execs=8 alertsTrig=${triggeredCount}/10 eq=$${endSnap.equity.equity.toFixed(2)}`;
  } finally {
    await kernel.stop();
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore Windows cleanup race
    }
  }
}
