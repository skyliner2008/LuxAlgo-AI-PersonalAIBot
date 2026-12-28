/**
 * PineTS heap-retention, sandbox size/loop stress, and rapid symbol/TF cache
 * LRU/live-tick superseding audits extracted from `scripts/loop-engineering-qa.ts`
 * (Cycle 400):
 *  - `PineTSHeap`: SMC V15.6 post-run heap retention (`disposePineContext`)
 *  - `PineTSStress`: >1MB size guard, infinite-loop guard & 3x concurrent SMC drift
 *  - `PineTSCache`: 50x rapid switches, LRU hot-hit, 25x 1m ticks & compact cache cap
 */
import { join } from "node:path";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { PineEngineService } from "../../packages/engines/pine/src/index.js";
import { KernelEventBus } from "../../packages/shared/src/index.js";

export async function runPineTsHeapAudit(): Promise<string> {
  setFlagsFromString("--expose_gc");
  const gc = runInNewContext("gc") as () => void;
  const bus = new KernelEventBus();
  const eng = new PineEngineService({ strategiesDir: join(process.cwd(), "strategies"), bus });
  const tfMs = 15 * 60_000;
  const base = Date.now() - 250 * tfMs;
  let price = 2650;
  const bars = Array.from({ length: 250 }, (_, i) => {
    const open = price;
    const close = open + Math.sin(i * 0.23) * 4.5 + Math.cos(i * 0.09) * 3.0;
    price = close;
    return {
      time: base + i * tfMs,
      open,
      high: Math.max(open, close) + 2.5,
      low: Math.min(open, close) - 2.5,
      close,
      volume: 1000 + (i % 7) * 200,
    };
  });
  gc();
  const beforeMb = process.memoryUsage().heapUsed / (1024 * 1024);
  const res1 = await eng.run({
    strategyId: "smc-mtf-ob-sweeps-v15-6",
    symbol: "OANDA:XAUUSD",
    timeframe: "15m",
    bars,
    skipCache: true,
  });
  gc();
  gc();
  const after1Mb = process.memoryUsage().heapUsed / (1024 * 1024);
  const delta1Mb = after1Mb - beforeMb;
  if (res1.plots.length === 0) {
    throw new Error("SMC V15.6 returned 0 plots after disposePineContext");
  }
  if (delta1Mb >= 200) {
    throw new Error(
      `SMC V15.6 retained too much heap after disposal: before=${beforeMb.toFixed(1)}MB after=${after1Mb.toFixed(1)}MB delta=+${delta1Mb.toFixed(1)}MB (limit <200MB; pre-fix baseline was ~993MB)`,
    );
  }
  return `before=${beforeMb.toFixed(1)}MB after=${after1Mb.toFixed(1)}MB delta=${delta1Mb >= 0 ? "+" : ""}${delta1Mb.toFixed(1)}MB (<200MB, vs ~993MB pre-fix) plots=${res1.plots.length} boxes=${res1.boxes?.length ?? 0} lines=${res1.lines?.length ?? 0} labels=${res1.labels?.length ?? 0}`;
}

export async function runPineTsStressAudit(): Promise<string> {
  setFlagsFromString("--expose_gc");
  const gc = runInNewContext("gc") as () => void;
  const bus = new KernelEventBus();
  const eng = new PineEngineService({ strategiesDir: join(process.cwd(), "strategies"), bus });
  const tfMs = 15 * 60_000;
  const base = Date.now() - 250 * tfMs;
  let price = 2650;
  const bars = Array.from({ length: 250 }, (_, i) => {
    const open = price;
    const close = open + Math.sin(i * 0.23) * 4.5 + Math.cos(i * 0.09) * 3.0;
    price = close;
    return {
      time: base + i * tfMs,
      open,
      high: Math.max(open, close) + 2.5,
      low: Math.min(open, close) - 2.5,
      close,
      volume: 1000 + (i % 7) * 200,
    };
  });

  // 1) Oversized >1 MB custom script rejected immediately
  let sizeRejected = false;
  try {
    await eng.run({
      source: "//@version=6\nindicator('Huge')\nplot(close)\n" + "//".padEnd(1_050_000, "x"),
      symbol: "BTCUSDT",
      timeframe: "15m",
      bars,
    });
  } catch (e) {
    sizeRejected = String(e).includes("maximum allowed size");
  }
  if (!sizeRejected) throw new Error("Expected >1MB custom script to be rejected");

  // 2) Infinite-loop custom script stopped by maxLoops/timeoutMs sandbox guard
  let loopBlocked = false;
  try {
    await eng.run({
      source: "//@version=6\nindicator('InfLoop')\nx = 0\nwhile true\n    x := x + 1\nplot(x)\n",
      symbol: "BTCUSDT",
      timeframe: "15m",
      bars: bars.slice(0, 20),
      maxLoops: 15_000,
      timeoutMs: 3_000,
      skipCache: true,
    });
  } catch {
    loopBlocked = true;
  }
  if (!loopBlocked) throw new Error("Expected infinite loop custom script to hit sandbox guard");

  // 3) Invalid syntax leaves zero leaked inFlightRuns entries
  let syntaxFailed = false;
  try {
    await eng.run({
      source: "//@version=6\nindicator('Bad')\nplot(undefined_var_xyz",
      symbol: "BTCUSDT",
      timeframe: "15m",
      bars: bars.slice(0, 20),
    });
  } catch {
    syntaxFailed = true;
  }
  await new Promise((r) => setTimeout(r, 10));
  if (!syntaxFailed || eng.getInFlightCount() !== 0) {
    throw new Error(`Expected syntax failure w/ 0 leaked inFlightRuns, got failed=${syntaxFailed} inFlight=${eng.getInFlightCount()}`);
  }

  // 4) 3x SMC V15.6 runs (1 sequential + 2 overlapping concurrent) stay flat (<250MB total drift)
  gc();
  const startMb = process.memoryUsage().heapUsed / (1024 * 1024);
  await eng.run({ strategyId: "smc-mtf-ob-sweeps-v15-6", symbol: "OANDA:XAUUSD", timeframe: "15m", bars, skipCache: true });
  const [r2, r3] = await Promise.all([
    eng.run({ strategyId: "smc-mtf-ob-sweeps-v15-6", symbol: "OANDA:XAUUSD", timeframe: "15m", bars, skipCache: true }),
    eng.run({ strategyId: "smc-mtf-ob-sweeps-v15-6", symbol: "OANDA:XAUUSD", timeframe: "15m", bars, skipCache: true }),
  ]);
  gc();
  gc();
  const endMb = process.memoryUsage().heapUsed / (1024 * 1024);
  const driftMb = endMb - startMb;
  if (r2.plots.length === 0 || r3.plots.length === 0 || eng.getInFlightCount() !== 0) {
    throw new Error(`Concurrent SMC runs failed or leaked inFlightRuns=${eng.getInFlightCount()}`);
  }
  if (driftMb >= 250) {
    throw new Error(`Cumulative 3x SMC heap drift too high: +${driftMb.toFixed(1)}MB (limit <250MB)`);
  }
  return `sizeGuard=ok loopGuard=ok inFlight=0 3xSMC(1+2conc) drift=${driftMb >= 0 ? "+" : ""}${driftMb.toFixed(1)}MB(<250MB)`;
}

export async function runPineTsCacheSwitchAudit(): Promise<string> {
  setFlagsFromString("--expose_gc");
  const gc = runInNewContext("gc") as () => void;
  const bus = new KernelEventBus();
  const eng = new PineEngineService({ strategiesDir: join(process.cwd(), "strategies"), bus });
  const makeBars = (count: number, tfMinutes: number, seed: number, lastTickShift = 0) => {
    const tfMs = tfMinutes * 60_000;
    const base = 1_766_000_000_000 - count * tfMs;
    let price = 1000 + seed * 37;
    return Array.from({ length: count }, (_, i) => {
      const open = price;
      const delta = Math.sin((i + seed) * 0.25) * 6 + Math.cos((i + seed) * 0.11) * 4;
      const close = open + delta + (i === count - 1 ? lastTickShift : 0);
      price = close;
      return {
        time: base + i * tfMs,
        open,
        high: Math.max(open, close) + 3,
        low: Math.min(open, close) - 3,
        close,
        volume: 500 + ((i + seed) % 9) * 120 + (i === count - 1 ? Math.abs(lastTickShift) * 10 : 0),
      };
    });
  };

  gc();
  const startMb = process.memoryUsage().heapUsed / (1024 * 1024);

  // 1) 50 consecutive symbol/TF switches stay strictly capped with 0 leaked inFlightRuns
  const symbols = ["BTCUSDT", "ETHUSDT", "SOLUSDT", "OANDA:XAUUSD", "OANDA:XAGUSD", "EURUSD", "GBPUSD", "USDJPY", "AAPL", "MSFT", "NVDA", "SPY"];
  const tfs: Array<{ tf: "1m" | "5m" | "15m" | "1h" | "4h"; mins: number }> = [
    { tf: "1m", mins: 1 },
    { tf: "5m", mins: 5 },
    { tf: "15m", mins: 15 },
    { tf: "1h", mins: 60 },
    { tf: "4h", mins: 240 },
  ];
  for (let i = 0; i < 50; i++) {
    const sym = symbols[i % symbols.length]!;
    const tfEntry = tfs[i % tfs.length]!;
    const bars = makeBars(60, tfEntry.mins, i);
    const res = await eng.run({ strategyId: "ema-rsi-momentum", symbol: sym, timeframe: tfEntry.tf, bars });
    if (res.plots.length === 0) throw new Error(`Empty plots on rapid switch #${i} (${sym} ${tfEntry.tf})`);
    const st = eng.getCacheStats();
    if (st.resultCacheSize > st.maxResultCacheEntries || st.inFlightRuns !== 0) {
      throw new Error(`Cache cap or inFlight violated at switch #${i}: cache=${st.resultCacheSize}/${st.maxResultCacheEntries} inFlight=${st.inFlightRuns}`);
    }
  }

  // 2) True LRU promotion: touching oldest entry keeps it warm when a 7th distinct symbol arrives
  const lruEng = new PineEngineService({ strategiesDir: join(process.cwd(), "strategies"), bus });
  const lruBars = makeBars(60, 15, 3);
  const lruSyms = ["LRU0", "LRU1", "LRU2", "LRU3", "LRU4", "LRU5"];
  for (const s of lruSyms) {
    await lruEng.run({ strategyId: "ema-rsi-momentum", symbol: s, timeframe: "15m", bars: lruBars });
  }
  const beforeTouchHits = lruEng.getCacheStats().cacheHits;
  await lruEng.run({ strategyId: "ema-rsi-momentum", symbol: "LRU0", timeframe: "15m", bars: lruBars });
  if (lruEng.getCacheStats().cacheHits !== beforeTouchHits + 1) {
    throw new Error("Expected LRU0 re-read to be a cache hit promoting it to MRU");
  }
  await lruEng.run({ strategyId: "ema-rsi-momentum", symbol: "LRU6", timeframe: "15m", bars: lruBars });
  const hitsBeforeCheck = lruEng.getCacheStats().cacheHits;
  await lruEng.run({ strategyId: "ema-rsi-momentum", symbol: "LRU0", timeframe: "15m", bars: lruBars });
  if (lruEng.getCacheStats().cacheHits !== hitsBeforeCheck + 1) {
    throw new Error("Expected MRU-promoted LRU0 to survive eviction after LRU6 insert");
  }
  const missesBeforeEvicted = lruEng.getCacheStats().cacheMisses;
  await lruEng.run({ strategyId: "ema-rsi-momentum", symbol: "LRU1", timeframe: "15m", bars: lruBars });
  if (lruEng.getCacheStats().cacheMisses !== missesBeforeEvicted + 1) {
    throw new Error("Expected oldest un-touched entry LRU1 to have been evicted by LRU");
  }

  // 3) 25 consecutive 1m live-tick invalidations supersede only BTCUSDT 1m, keeping XAUUSD 15m & EURUSD 1h warm
  const xauBars = makeBars(60, 15, 11);
  const eurBars = makeBars(60, 60, 22);
  await eng.run({ strategyId: "ema-rsi-momentum", symbol: "OANDA:XAUUSD", timeframe: "15m", bars: xauBars });
  await eng.run({ strategyId: "ema-rsi-momentum", symbol: "EURUSD", timeframe: "1h", bars: eurBars });
  const btcBase = makeBars(60, 1, 5, 0);
  const firstBtc = await eng.run({ strategyId: "ema-rsi-momentum", symbol: "BTCUSDT", timeframe: "1m", bars: btcBase });
  const supersedesBefore = eng.getCacheStats().slotSupersedes;
  let lastBtcClosePlot: number | null | undefined;
  for (let t = 1; t <= 25; t++) {
    const tickBars = makeBars(60, 1, 5, t * 4);
    const r = await eng.run({ strategyId: "ema-rsi-momentum", symbol: "BTCUSDT", timeframe: "1m", bars: tickBars });
    lastBtcClosePlot = r.plots[0]?.data?.at(-1)?.value;
    const st = eng.getCacheStats();
    if (st.resultCacheSize > st.maxResultCacheEntries || st.inFlightRuns !== 0) {
      throw new Error(`Tick #${t} violated cap/inFlight: cache=${st.resultCacheSize}/${st.maxResultCacheEntries} inFlight=${st.inFlightRuns}`);
    }
  }
  const supersedesDelta = eng.getCacheStats().slotSupersedes - supersedesBefore;
  if (supersedesDelta < 25) {
    throw new Error(`Expected >=25 1m live-tick slot supersedes, got ${supersedesDelta}`);
  }
  if (lastBtcClosePlot === firstBtc.plots[0]?.data?.at(-1)?.value) {
    throw new Error("Expected 1m live-tick mutation to produce updated plot value");
  }
  const hitsBeforePeers = eng.getCacheStats().cacheHits;
  await eng.run({ strategyId: "ema-rsi-momentum", symbol: "OANDA:XAUUSD", timeframe: "15m", bars: xauBars });
  await eng.run({ strategyId: "ema-rsi-momentum", symbol: "EURUSD", timeframe: "1h", bars: eurBars });
  const peerHits = eng.getCacheStats().cacheHits - hitsBeforePeers;
  if (peerHits !== 2) {
    throw new Error(`Expected peer symbols (XAUUSD 15m, EURUSD 1h) to remain warm across 25 BTC 1m ticks, got hits=${peerHits}/2`);
  }

  // 4) Compacted >200KB source cache stays strictly capped (<=16) across 18 unique scripts
  const padBlock = `// ${"x".repeat(120)}\n`;
  const basePad = padBlock.repeat(1_700); // ~209 KB of comments stripped to ~48 bytes
  const compactBars = makeBars(20, 15, 7);
  for (let k = 0; k < 18; k++) {
    await eng.run({
      source: `//@version=6\nindicator('Pad${k}')\n${basePad}// unique-pad-${k}\nplot(close)\n`,
      symbol: "BTCUSDT",
      timeframe: "15m",
      bars: compactBars,
    });
  }
  await new Promise((r) => setTimeout(r, 10));
  const finalStats = eng.getCacheStats();
  if (finalStats.compactedSourceCacheSize > finalStats.maxCompactedSourceCacheEntries) {
    throw new Error(`compactedSourceCache exceeded cap: ${finalStats.compactedSourceCacheSize}/${finalStats.maxCompactedSourceCacheEntries}`);
  }
  if (finalStats.resultCacheSize > finalStats.maxResultCacheEntries || finalStats.inFlightRuns !== 0) {
    throw new Error(`Final cache/inFlight invariant failed: cache=${finalStats.resultCacheSize}/${finalStats.maxResultCacheEntries} inFlight=${finalStats.inFlightRuns}`);
  }

  gc();
  gc();
  const endMb = process.memoryUsage().heapUsed / (1024 * 1024);
  const deltaMb = endMb - startMb;
  if (deltaMb >= 200) {
    throw new Error(`Steady-state heap delta after 50 switches + 25 ticks + 18 compacted runs too high: +${deltaMb.toFixed(1)}MB (limit <200MB)`);
  }
  return `switches=50/50 lruHotHit=ok ticks=25 supersedes=${supersedesDelta} peersWarm=${peerHits}/2 compactCap=${finalStats.compactedSourceCacheSize}/${finalStats.maxCompactedSourceCacheEntries} cache=${finalStats.resultCacheSize}/${finalStats.maxResultCacheEntries} inFlight=${finalStats.inFlightRuns} heapDelta=${deltaMb >= 0 ? "+" : ""}${deltaMb.toFixed(1)}MB(<200MB)`;
}

export async function runPineTsStrategyRotationAudit(): Promise<string> {
  setFlagsFromString("--expose_gc");
  const gc = runInNewContext("gc") as () => void;
  const bus = new KernelEventBus();
  const eng = new PineEngineService({ strategiesDir: join(process.cwd(), "strategies"), bus });
  const tfMs = 15 * 60_000;
  const base = 1_766_500_000_000 - 250 * tfMs;
  let price = 2650;
  const bars = Array.from({ length: 250 }, (_, i) => {
    const open = price;
    const close = open + Math.sin(i * 0.21) * 5.0 + Math.cos(i * 0.08) * 3.0;
    price = close;
    return {
      time: base + i * tfMs,
      open,
      high: Math.max(open, close) + 2.5,
      low: Math.min(open, close) - 2.5,
      close,
      volume: 900 + (i % 8) * 150,
    };
  });

  const installedIds = new Set(eng.listStrategies().map((s) => s.id));
  const trackedBuiltIns = ["donchian-breakout", "ema-rsi-momentum", "smc-mtf-ob-sweeps-v15-6"];
  for (const id of trackedBuiltIns) {
    if (!installedIds.has(id)) {
      throw new Error(`Missing required built-in strategy: ${id}`);
    }
  }
  const hasFinalVariant = installedIds.has("smc_multi-tf_order_blocks_sweeps_v15_6_final");
  const rotation: Array<{ label: string; req: Parameters<PineEngineService["run"]>[0] }> = [
    { label: "donchian-breakout", req: { strategyId: "donchian-breakout", symbol: "AAPL", timeframe: "15m", bars } },
    { label: "ema-rsi-momentum", req: { strategyId: "ema-rsi-momentum", symbol: "BTCUSDT", timeframe: "15m", bars } },
    { label: "smc-mtf-ob-sweeps-v15-6", req: { strategyId: "smc-mtf-ob-sweeps-v15-6", symbol: "OANDA:XAUUSD", timeframe: "15m", bars } },
    ...(hasFinalVariant
      ? [{ label: "smc-v15-6-final", req: { strategyId: "smc_multi-tf_order_blocks_sweeps_v15_6_final", symbol: "OANDA:XAGUSD", timeframe: "15m" as const, bars } }]
      : []),
    {
      label: "custom-bb-meanrev",
      req: {
        source: "//@version=6\nindicator('CustomBB', overlay=true)\nbasis = ta.sma(close, 20)\ndev = 2.0 * ta.stdev(close, 20)\nplot(basis + dev, 'Upper')\nplot(basis - dev, 'Lower')\n",
        symbol: "EURUSD",
        timeframe: "15m",
        bars,
      },
    },
    ...["NVDA", "MSFT", "SOLUSDT", "GBPUSD"].map((sym, idx) => ({
      label: `custom-rot-${idx}`,
      req: {
        source: `//@version=6\nindicator('CustomRot${idx}', overlay=true)\nplot(ta.ema(close, ${10 + idx * 5}), 'EMA${idx}')\n`,
        symbol: sym,
        timeframe: "15m" as const,
        bars,
      },
    })),
  ];

  gc();
  const beforeMb = process.memoryUsage().heapUsed / (1024 * 1024);
  for (const step of rotation) {
    const res = await eng.run(step.req);
    if (res.plots.length === 0) {
      throw new Error(`Rotation step ${step.label} returned 0 plots`);
    }
    const st = eng.getCacheStats();
    if (st.resultCacheSize > st.maxResultCacheEntries || st.inFlightRuns !== 0) {
      throw new Error(`Rotation ${step.label} violated cache/inFlight bound: cache=${st.resultCacheSize}/${st.maxResultCacheEntries} inFlight=${st.inFlightRuns}`);
    }
  }

  // Re-run last MRU entry asserting cache hit and eviction occurred (> maxResultCacheEntries=6)
  const hitsBefore = eng.getCacheStats().cacheHits;
  await eng.run(rotation[rotation.length - 1]!.req);
  const stAfter = eng.getCacheStats();
  if (stAfter.cacheHits !== hitsBefore + 1) {
    throw new Error(`Expected MRU hit after rotation, got hits=${stAfter.cacheHits} (prev=${hitsBefore})`);
  }
  const minEvictions = rotation.length - stAfter.maxResultCacheEntries;
  if (stAfter.cacheEvictions < minEvictions || stAfter.inFlightRuns !== 0) {
    throw new Error(`Expected >=${minEvictions} evictions & inFlight=0, got evictions=${stAfter.cacheEvictions} inFlight=${stAfter.inFlightRuns}`);
  }

  gc();
  gc();
  const afterMb = process.memoryUsage().heapUsed / (1024 * 1024);
  const deltaMb = afterMb - beforeMb;
  if (deltaMb >= 200) {
    throw new Error(`Strategy rotation heap delta too high: +${deltaMb.toFixed(1)}MB (limit <200MB)`);
  }
  return `rotated=${rotation.length}(builtins=${hasFinalVariant ? 4 : 3}+custom) cache=${stAfter.resultCacheSize}/${stAfter.maxResultCacheEntries} evictions=${stAfter.cacheEvictions} mruHit=ok inFlight=0 heapDelta=${deltaMb >= 0 ? "+" : ""}${deltaMb.toFixed(1)}MB(<200MB)`;
}
