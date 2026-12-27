/**
 * Multi-strategy PineTS concurrent isolation & custom .pine import fuzz audit
 * extracted from `scripts/loop-engineering-qa.ts` (Cycle 385).
 */
import { copyFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { createApiApp } from "../../apps/terminal/server/api.js";
import type { LuxAlgoKernel } from "../../apps/terminal/server/kernel.js";
import { MarketFeedHub } from "../../packages/engines/market-feed/src/index.js";
import { PineEngineService } from "../../packages/engines/pine/src/index.js";
import { KernelEventBus } from "../../packages/shared/src/index.js";

export async function runPineIsolationFuzzAudit(): Promise<string> {
    const tmpDir = mkdtempSync(join(tmpdir(), "luxalgo-pine-fuzz-"));
    try {
      for (const name of ["ema-rsi-momentum.pine", "donchian-breakout.pine", "smc-mtf-ob-sweeps-v15-6.pine"]) {
        copyFileSync(join(process.cwd(), "strategies", name), join(tmpDir, name));
      }
      const bus = new KernelEventBus();
      const pine = new PineEngineService({ strategiesDir: tmpDir, bus });
      const feed = new MarketFeedHub({ bus, initialMode: "synthetic-us", initialSymbol: "AAPL" });
      const bars = await feed.getBars("AAPL", "15m", 250);

      // 1. Baseline solo EMA run for cross-run isolation comparison
      const emaSolo = await pine.run({ strategyId: "ema-rsi-momentum", symbol: "AAPL", timeframe: "15m", bars, skipCache: true });

      setFlagsFromString("--expose_gc");
      const gc = runInNewContext("gc") as () => void;
      gc();
      gc();
      const heapBeforeMb = process.memoryUsage().heapUsed / (1024 * 1024);

      // 2. Concurrent 3-strategy execution (ema + donchian + 4,934-line SMC V15.6)
      const [emaConc, donConc, smcConc] = await Promise.all([
        pine.run({ strategyId: "ema-rsi-momentum", symbol: "AAPL", timeframe: "15m", bars, skipCache: true }),
        pine.run({ strategyId: "donchian-breakout", symbol: "AAPL", timeframe: "15m", bars, skipCache: true }),
        pine.run({ strategyId: "smc-mtf-ob-sweeps-v15-6", symbol: "AAPL", timeframe: "15m", bars, skipCache: true }),
      ]);
      gc();
      gc();
      const heapAfterMb = process.memoryUsage().heapUsed / (1024 * 1024);
      const heapDeltaMb = heapAfterMb - heapBeforeMb;

      if (
        emaConc.strategyId !== "ema-rsi-momentum" || donConc.strategyId !== "donchian-breakout" || smcConc.strategyId !== "smc-mtf-ob-sweeps-v15-6" ||
        emaConc.plots.length !== emaSolo.plots.length ||
        emaConc.plots.length === 0 || donConc.plots.length === 0 || smcConc.plots.length === 0 ||
        pine.getInFlightCount() !== 0 || heapDeltaMb > 250
      ) {
        throw new Error(`Concurrent isolation failed: ids=${emaConc.strategyId}/${donConc.strategyId}/${smcConc.strategyId} plots=${emaConc.plots.length}/${donConc.plots.length}/${smcConc.plots.length} solo=${emaSolo.plots.length} inFlight=${pine.getInFlightCount()} delta=${heapDeltaMb.toFixed(1)}MB`);
      }

      // 3. Malformed .pine fuzzing (null byte, multi-byte UTF-8 Thai >1MB despite length<1M, syntax error)
      let nullRejected = false;
      try {
        pine.saveStrategy("fuzz-null", '//@version=5\nindicator("bad\0")\nplot(close)');
      } catch {
        nullRejected = true;
      }
      let utf8Rejected = false;
      try {
        pine.saveStrategy("fuzz-utf8-big", "ก".repeat(350_000));
      } catch {
        utf8Rejected = true;
      }
      let syntaxRejected = false;
      try {
        await pine.run({ strategyId: "custom", source: '//@version=5\nindicator("bad")\nplot(close + )', symbol: "AAPL", timeframe: "15m", bars, skipCache: true });
      } catch {
        syntaxRejected = true;
      }

      // 4. Valid HTTP route rejection of null bytes & oversized UTF-8 Thai payloads
      const stubKernel = {
        market: { getState: () => ({ activeSymbol: "AAPL", activeTimeframe: "15m" }), getBars: async () => bars },
        pine,
      } as unknown as LuxAlgoKernel;
      const app = createApiApp(stubKernel);
      const routeNullSave = await app.request("/pine/strategies", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: "fuzz-null-http", source: '//@version=5\nindicator("bad\0")\nplot(close)' }),
      });
      const routeNullRun = await app.request("/pine/run", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ source: '//@version=5\nindicator("bad\0")\nplot(close)' }),
      });
      const routeUtf8Big = await app.request("/pine/strategies", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ id: "fuzz-utf8-http", source: "ก".repeat(350_000) }),
      });

      // 5. Valid UTF-8 Thai comments & title save + execute cleanly
      const thaiSrc = '//@version=5\n// กลยุทธ์ทดสอบภาษาไทย EMA14\nindicator("ทดสอบ EMA", overlay=true)\nplot(ta.ema(close, 14), "เส้น EMA")';
      pine.saveStrategy("thai-valid-ema", thaiSrc);
      const thaiRes = await pine.run({ strategyId: "thai-valid-ema", symbol: "AAPL", timeframe: "15m", bars, skipCache: true });

      if (
        !nullRejected || !utf8Rejected || !syntaxRejected ||
        routeNullSave.status !== 400 || routeNullRun.status !== 400 || routeUtf8Big.status !== 400 ||
        thaiRes.plots.length !== 1 || pine.getInFlightCount() !== 0
      ) {
        throw new Error(`Fuzz guard mismatch: null=${nullRejected}/${routeNullSave.status}/${routeNullRun.status} utf8=${utf8Rejected}/${routeUtf8Big.status} syntax=${syntaxRejected} thaiPlots=${thaiRes.plots.length} inFlight=${pine.getInFlightCount()}`);
      }
      return `3conc=${emaConc.plots.length}/${donConc.plots.length}/${smcConc.plots.length}p(iso=ok,inFlight=0) heap=${heapDeltaMb >= 0 ? "+" : ""}${heapDeltaMb.toFixed(1)}MB fuzz=null/utf8/syn->400 thai=1p`;
    } finally {
      try {
        rmSync(tmpDir, { recursive: true, force: true });
      } catch {
        // best-effort cleanup
      }
    }
}
