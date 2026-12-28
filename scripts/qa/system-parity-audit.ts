/**
 * Extracted Parity, Resilience, ApiValidation & ChartMemo checks (Wave 73, Cycle 426).
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createApiApp } from "../../apps/terminal/server/api.js";
import { LuxAlgoKernel } from "../../apps/terminal/server/kernel.js";
import { JournalEngineService } from "../../packages/engines/journal/src/index.js";
import { KernelEventBus, checkpointAllSqliteWal, checkpointSqliteWal, openSqlite } from "../../packages/shared/src/index.js";
import { computeWsBackoffMs, isWsFeedStale } from "../../apps/terminal/web/src/wsReconnect.js";
import { createOverlayLayerCache, serializeDecisionMarksSignature } from "../../apps/terminal/web/src/chartOverlayCache.js";

export async function runCrossPlatformParityAudit(): Promise<string> {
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
}

export async function runWsResilienceAudit(): Promise<string> {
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
}

export async function runApiValidationAudit(): Promise<string> {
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
}

export async function runChartMemoAudit(): Promise<string> {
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
}
