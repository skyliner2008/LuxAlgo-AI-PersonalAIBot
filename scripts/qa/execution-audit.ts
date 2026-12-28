/**
 * Execution simulator & SQLite journal crash-recovery / WAL audits extracted
 * from `scripts/loop-engineering-qa.ts` (Cycle 390):
 *  - `CrashRecovery`: partial TP1 runner reload, orphan bracket cleanup, >1,000 cap & dedup
 *  - `SqliteWalAudit`: WAL mode + `idx_exec_time_id` covering index across 2,200 fills
 */
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApiApp } from "../../apps/terminal/server/api.js";
import { LuxAlgoKernel } from "../../apps/terminal/server/kernel.js";
import { createPersistentSimulator } from "../../packages/engines/execution/src/persistent-simulator.js";
import { JournalEngineService } from "../../packages/engines/journal/src/index.js";
import { KernelEventBus, checkpointSqliteWal, openSqlite } from "../../packages/shared/src/index.js";

export async function runCrashRecoveryAudit(): Promise<string> {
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
}

export async function runSqliteWalFillAudit(): Promise<string> {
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
}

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
