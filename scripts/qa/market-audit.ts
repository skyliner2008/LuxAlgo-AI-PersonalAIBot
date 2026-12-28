/**
 * Market-feed & WebSocket backpressure QA audits extracted from
 * `scripts/loop-engineering-qa.ts` (Cycle 390):
 *  - `MarketStress`: 5x6 multi-TF & symbol switch matrix + bar sanitizer
 *  - `MarketCircuitBreaker`: 3-fail -> 45s cooldown & stale-cache failover parity
 *  - `WsBackpressure`: cache bounds, 200 tps tick coalescing & dead/slow socket pruning
 */
import {
  DEFAULT_MAX_BUFFERED_BYTES,
  DEFAULT_PENDING_TICK_CAP,
  createWsBroadcaster,
  type WsClientLike,
} from "../../apps/terminal/server/ws-broadcaster.js";
import {
  MAX_BAR_CACHE_ENTRIES,
  MAX_LAST_PRICES_ENTRIES,
  MarketFeedHub,
  MarketProviderCircuitBreaker,
  PROVIDER_BINANCE,
  PROVIDER_TRADINGVIEW_SCAN,
  PROVIDER_YAHOO,
  sanitizeMarketBars,
} from "../../packages/engines/market-feed/src/index.js";
import { KernelEventBus, timeframeToMs, type Timeframe } from "../../packages/shared/src/index.js";

export async function runMarketStressMatrixAudit(): Promise<string> {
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
}

export async function runMarketCircuitBreakerAudit(): Promise<string> {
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
}

export async function runWsBackpressureAudit(): Promise<string> {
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
}
