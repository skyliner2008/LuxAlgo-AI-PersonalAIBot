/**
 * Core AI, memory, multi-asset replay & Gemini Live hardening checks (Checks 17-20)
 * split from `scripts/chaos/core-ai-live-checks.ts` (Wave 78, Cycle 453).
 */
import { join } from "node:path";
import {
  LIVE_TOOL_CALL_TIMEOUT_MS,
  MARKET_VIEW_HALF_LIFE_DAYS,
  applySlippageToFillPrice,
  computeDynamicStopUpdate,
  computeHtfBiasFromEmas,
  computeRecencyWeight,
  computeVolatilityScaleFactor,
  countConsecutiveLosses,
  evaluateCircuitBreaker,
  evaluatePortfolioCorrelationGuard,
  evaluateQuantRegimeSignal,
  executeToolWithTimeout,
  extractBiasSignature,
  findSupersededMemoryIds,
  flushAudioBufferOnBargeIn,
  rankAgentMemories,
  resolveAssetSlippageBps,
  resolveBaselineAtrPct,
} from "../../packages/llm-router/src/index.js";
import {
  BREAKEVEN_RUNNER_BUFFER_BPS,
  PARTIAL_TP_FRACTION,
  computeBreakevenRunnerStop,
  computePartialTp1Level,
  createPersistentSimulator,
  splitQuantityForPartialTp,
} from "../../packages/engines/execution/src/persistent-simulator.js";
import type { ChaosCheckEntry } from "./replay-checks.js";

export async function runCoreAiAndLivePart2Checks(tempRoot: string): Promise<ChaosCheckEntry[]> {
  // Extra Check 17: 5-Layer Memory Recency Weighting & Contradiction-Supersede Parity (TS == Kotlin)
  let memoryPolicyPassed = false;
  let memoryPolicyDetail = "";
  try {
    const nowMs = 1_700_000_000_000;
    const dayMs = 86_400_000;
    const w0 = computeRecencyWeight(nowMs, nowMs, MARKET_VIEW_HALF_LIFE_DAYS, false);
    const w7 = computeRecencyWeight(nowMs - 7 * dayMs, nowMs, MARKET_VIEW_HALF_LIFE_DAYS, false);
    const w14 = computeRecencyWeight(nowMs - 14 * dayMs, nowMs, MARKET_VIEW_HALF_LIFE_DAYS, false);
    const wCore = computeRecencyWeight(nowMs - 60 * dayMs, nowMs, MARKET_VIEW_HALF_LIFE_DAYS, true);
    if (
      Math.abs(w0 - 1.0) > 1e-6 ||
      Math.abs(w7 - 0.5) > 1e-6 ||
      Math.abs(w14 - 0.25) > 1e-6 ||
      Math.abs(wCore - 1.0) > 1e-6
    ) {
      throw new Error(`Recency decay mismatch: w0=${w0} w7=${w7} w14=${w14} wCore=${wCore}`);
    }
    const sigLong = extractBiasSignature("BTCUSDT 15m LONG breakout bias");
    const sigThShort = extractBiasSignature("ทอง 15m ขาลงหลุดแนวรับ");
    const sigMixed = extractBiasSignature("Wait for long above 100 or short below 90 on BTCUSDT 15m");
    const sigNegated = extractBiasSignature("Avoid shorting BTCUSDT 15m into strong momentum");
    if (
      sigLong?.key !== "BTCUSDT|15m" ||
      sigLong.bias !== "LONG" ||
      sigThShort?.key !== "XAUUSD|15m" ||
      sigThShort.bias !== "SHORT" ||
      sigMixed !== null ||
      sigNegated !== null
    ) {
      throw new Error(`Bias signature mismatch: ${JSON.stringify({ sigLong, sigThShort, sigMixed, sigNegated })}`);
    }
    const existing = [
      { id: "m-playbook", createdAt: new Date(nowMs - 30 * dayMs).toISOString(), category: "playbook" as const, symbol: "BTCUSDT", content: "BTCUSDT 15m SHORT rule in playbook stays protected", source: "coach" as const },
      { id: "m-old-short", createdAt: new Date(nowMs - 14 * dayMs).toISOString(), category: "regime" as const, symbol: "BTCUSDT", content: "BTCUSDT 15m SHORT bias under EMA200", source: "coach" as const },
      { id: "m-other-tf", createdAt: new Date(nowMs - 2 * dayMs).toISOString(), category: "regime" as const, symbol: "BTCUSDT", content: "BTCUSDT 4h SHORT macro bias", source: "coach" as const },
      { id: "m-other-sym", createdAt: new Date(nowMs - 1 * dayMs).toISOString(), category: "reflection" as const, symbol: "XAUUSD", content: "XAUUSD 15m SHORT rejection", source: "coach" as const },
    ];
    const superseded = findSupersededMemoryIds(
      { category: "regime", symbol: "BTCUSDT", content: "BINANCE:BTCUSDT 15m LONG momentum flipped" },
      existing,
    );
    if (superseded.length !== 1 || superseded[0] !== "m-old-short") {
      throw new Error(`Expected only m-old-short superseded, got: ${JSON.stringify(superseded)}`);
    }
    const ranked = rankAgentMemories(
      [
        existing[0]!,
        existing[1]!,
        { id: "m-fresh", createdAt: new Date(nowMs - 3_600_000).toISOString(), category: "regime" as const, symbol: "BTCUSDT", content: "BTCUSDT 15m LONG fresh shift", source: "coach" as const },
      ],
      { symbol: "BTCUSDT", nowMs, limit: 3 },
    );
    if (ranked[0]?.note.id !== "m-playbook" || ranked[1]?.note.id !== "m-fresh" || ranked[2]?.note.id !== "m-old-short") {
      throw new Error(`Unexpected ranking order: ${JSON.stringify(ranked.map((r) => ({ id: r.note.id, s: r.score })))}`);
    }
    memoryPolicyPassed = true;
    memoryPolicyDetail = `decay=1.0/0.5/0.25 core=1.0 supersede=[${superseded.join(",")}] rank=${ranked.map((r) => r.note.id).join(">")}.`;
  } catch (e) {
    memoryPolicyDetail = e instanceof Error ? e.message : String(e);
  }

  // Extra Check 18: End-to-End 4-Asset Strategy Replay Parity Suite (BTC / XAU / EURUSD / AAPL)
  let multiAssetReplayPassed = false;
  let multiAssetReplayDetail = "";
  try {
    const assets = [
      { raw: "BINANCE:BTCUSDT", side: "buy" as const, entry: 50_000, expBps: 3.0, expFill: 50_015.0, atrPct: 9.0, expScale: 0.5, ema: [50_000, 49_500, 48_000] as const, expHtf: "long" },
      { raw: "OANDA:XAUUSD", side: "sell" as const, entry: 2_600, expBps: 2.5, expFill: 2_599.35, atrPct: 1.5, expScale: 1.0, ema: [2_600, 2_620, 2_650] as const, expHtf: "short" },
      { raw: "EUR/USD", side: "buy" as const, entry: 1.08, expBps: 1.0, expFill: 1.080108, atrPct: 0.6, expScale: 1.0, ema: [1.08, 1.082, 1.085] as const, expHtf: "short" },
      { raw: "AAPL", side: "buy" as const, entry: 220, expBps: 2.0, expFill: 220.044, atrPct: 12.0, expScale: 0.25, ema: [220, 218, 221] as const, expHtf: "neutral" },
    ];
    for (const a of assets) {
      const bps = resolveAssetSlippageBps(a.raw);
      const fill = applySlippageToFillPrice(a.entry, a.side, bps);
      const scale = computeVolatilityScaleFactor({ atrPct: a.atrPct, baselineAtrPct: resolveBaselineAtrPct(a.raw) });
      const htf = computeHtfBiasFromEmas(a.ema[0], a.ema[1], a.ema[2]);
      if (Math.abs(bps - a.expBps) > 1e-6 || Math.abs(fill - a.expFill) > 1e-6 || Math.abs(scale - a.expScale) > 1e-6 || htf !== a.expHtf) {
        throw new Error(`Asset ${a.raw} parity mismatch: bps=${bps} fill=${fill} scale=${scale} htf=${htf}`);
      }
    }
    const btcAligned = evaluateQuantRegimeSignal({ pineAction: "buy", tvRating: "BUY", tvRsi: 55, tvAdx: 28, htfBias: "long", whaleMatchesSymbol: false, bullWhales: 0, bearWhales: 0 }, true);
    const eurOpposed = evaluateQuantRegimeSignal({ pineAction: "buy", tvRating: "NEUTRAL", tvRsi: 55, tvAdx: 24, htfBias: "short", whaleMatchesSymbol: false, bullWhales: 0, bearWhales: 0 }, true);
    const chopBars = Array.from({ length: 30 }, (_, i) => ({ time: 1_700_000_000 + i * 60, open: 220, high: 221, low: 219, close: i % 2 === 0 ? 220.4 : 219.6, volume: 100 }));
    const aaplChop = evaluateQuantRegimeSignal({ pineAction: "buy", tvRating: "NEUTRAL", tvRsi: 50, tvAdx: 12, htfBias: "neutral", whaleMatchesSymbol: false, bullWhales: 0, bearWhales: 0, bars: chopBars }, true);
    if (btcAligned.htfAlignment !== "aligned" || btcAligned.confidence < 75 || eurOpposed.htfAlignment !== "opposed" || eurOpposed.confidence >= 60 || !aaplChop.chopDampened) {
      throw new Error(`Regime parity failed: btc=${btcAligned.confidence} eur=${eurOpposed.confidence} aaplChop=${aaplChop.chopDampened}`);
    }
    const btcBe = computeDynamicStopUpdate({ side: "long", entryPrice: 50_015, currentPrice: 51_115, currentStopLoss: 48_500, atrValue: 1_000 });
    const btcTrail = computeDynamicStopUpdate({ side: "long", entryPrice: 50_015, currentPrice: 52_515, currentStopLoss: btcBe.nextStopLoss, atrValue: 1_000 });
    const btcHold = computeDynamicStopUpdate({ side: "long", entryPrice: 50_015, currentPrice: 51_800, currentStopLoss: btcTrail.nextStopLoss, atrValue: 1_000 });
    const xauBe = computeDynamicStopUpdate({ side: "short", entryPrice: 2_599.35, currentPrice: 2_577.35, currentStopLoss: 2_640, atrValue: 20 });
    const xauTrail = computeDynamicStopUpdate({ side: "short", entryPrice: 2_599.35, currentPrice: 2_549.35, currentStopLoss: xauBe.nextStopLoss, atrValue: 20 });
    const xauHold = computeDynamicStopUpdate({ side: "short", entryPrice: 2_599.35, currentPrice: 2_560, currentStopLoss: xauTrail.nextStopLoss, atrValue: 20 });
    const eurTrail = computeDynamicStopUpdate({ side: "long", entryPrice: 1.080108, currentPrice: 1.090108, currentStopLoss: 1.074, atrValue: 0.005 });
    if (
      btcBe.mode !== "breakeven" || Math.abs((btcBe.nextStopLoss ?? 0) - 50_055.012) > 1e-6 ||
      btcTrail.mode !== "trailing" || Math.abs((btcTrail.nextStopLoss ?? 0) - 51_315.0) > 1e-6 ||
      btcHold.mode !== "unchanged" || Math.abs((btcHold.nextStopLoss ?? 0) - 51_315.0) > 1e-6 ||
      xauBe.mode !== "breakeven" || Math.abs((xauBe.nextStopLoss ?? 0) - 2_597.27052) > 1e-6 ||
      xauTrail.mode !== "trailing" || Math.abs((xauTrail.nextStopLoss ?? 0) - 2_573.35) > 1e-6 ||
      xauHold.mode !== "unchanged" || Math.abs((xauHold.nextStopLoss ?? 0) - 2_573.35) > 1e-6 ||
      eurTrail.mode !== "trailing" || Math.abs((eurTrail.nextStopLoss ?? 0) - 1.084108) > 1e-6
    ) {
      throw new Error("Dynamic stop parity mismatch");
    }
    const openBook = [
      { symbol: "BTCUSDT", side: "long" as const, notionalUsd: 25_000 },
      { symbol: "XAUUSD", side: "short" as const, notionalUsd: 20_000 },
      { symbol: "EURUSD", side: "long" as const, notionalUsd: 15_000 },
      { symbol: "AAPL", side: "long" as const, notionalUsd: 25_000 },
    ];
    const ethBlk = evaluatePortfolioCorrelationGuard({ equity: 100_000, symbol: "ETHUSDT", side: "long", proposedNotionalUsd: 10_000, positions: openBook });
    const msftBlk = evaluatePortfolioCorrelationGuard({ equity: 100_000, symbol: "MSFT", side: "long", proposedNotionalUsd: 20_000, positions: openBook });
    const xauHedge = evaluatePortfolioCorrelationGuard({ equity: 100_000, symbol: "XAUUSD", side: "long", proposedNotionalUsd: 10_000, positions: openBook });
    if (ethBlk.reason !== "CORRELATED_CLUSTER_CONFLICT" || msftBlk.reason !== "PORTFOLIO_GROSS_EXPOSURE_CAP" || !xauHedge.allowed) {
      throw new Error(`Correlation cap mismatch: eth=${ethBlk.reason} msft=${msftBlk.reason} xau=${xauHedge.allowed}`);
    }
    const streak = countConsecutiveLosses([-400, -350, -500, 900]);
    const cbCool = evaluateCircuitBreaker({ equity: 98_750, dailyStartEquity: 100_000, consecutiveLosses: streak, lastLossAtMs: 1_000_000, nowMs: 1_600_000 });
    const cbClear = evaluateCircuitBreaker({ equity: 98_750, dailyStartEquity: 100_000, consecutiveLosses: streak, lastLossAtMs: 1_000_000, nowMs: 3_100_000 });
    const cbDaily = evaluateCircuitBreaker({ equity: 94_900, dailyStartEquity: 100_000, consecutiveLosses: 0 });
    if (streak !== 3 || !cbCool.blocked || cbCool.cooldownRemainingMs !== 1_200_000 || cbClear.blocked || cbDaily.reason !== "DAILY_LOSS_LIMIT") {
      throw new Error(`Circuit breaker mismatch: streak=${streak} cool=${cbCool.cooldownRemainingMs} clear=${cbClear.blocked} daily=${cbDaily.reason}`);
    }
    const replaySim = createPersistentSimulator({
      id: "replay-sim",
      dbPath: join(tempRoot, "replay-sim.db"),
      startingEquity: 100_000,
      defaultFillPrice: 100,
      currency: "USD",
      enableLiquiditySlippage: true,
    });
    try {
      await replaySim.placeOrder({ clientOrderId: "r-btc", symbol: "BTCUSDT", side: "buy", type: "market", quantity: 0.2, referencePrice: 50_000, bracket: { takeProfitPrice: 52_000, stopLossPrice: 48_500 } });
      await replaySim.placeOrder({ clientOrderId: "r-xau", symbol: "XAUUSD", side: "sell", type: "market", quantity: 5, referencePrice: 2_600, bracket: { takeProfitPrice: 2_540, stopLossPrice: 2_630 } });
      await replaySim.placeOrder({ clientOrderId: "r-eur", symbol: "EURUSD", side: "buy", type: "market", quantity: 10_000, referencePrice: 1.08, bracket: { takeProfitPrice: 1.09, stopLossPrice: 1.074 } });
      await replaySim.placeOrder({ clientOrderId: "r-aapl", symbol: "AAPL", side: "buy", type: "market", quantity: 40, referencePrice: 220, bracket: { takeProfitPrice: 228, stopLossPrice: 214 } });
      replaySim.updatePrice("BTCUSDT", 52_100);
      replaySim.updatePrice("XAUUSD", 2_635);
      replaySim.updatePrice("EURUSD", 1.091);
      replaySim.updatePrice("AAPL", 229);
      const remPos = await replaySim.getPositions();
      const remOpen = await replaySim.listOrders({ status: "open" });
      const eq = await replaySim.getEquity();
      if (remPos.length !== 0 || remOpen.length !== 0 || !Number.isFinite(eq.equity) || !Number.isFinite(eq.cash)) {
        throw new Error(`Replay OCO cleanup failed: pos=${remPos.length} openOrders=${remOpen.length} eq=${eq.equity}`);
      }
      multiAssetReplayPassed = true;
      multiAssetReplayDetail = `4/4 assets (BTC/XAU/EURUSD/AAPL) <=1e-6 parity, pos=0 openLegs=0 dust=0 eq=$${eq.equity.toFixed(2)}.`;
    } finally {
      replaySim.closeDb();
    }
  } catch (e) {
    multiAssetReplayDetail = e instanceof Error ? e.message : String(e);
  }

  // Extra Check 19: Partial Take-Profit (TP1 50%) & Breakeven (+8bp) Runner Parity (TS == Kotlin)
  let partialTpPassed = false;
  let partialTpDetail = "";
  try {
    const btcTp1 = computePartialTp1Level("buy", 50_000, 54_000, PARTIAL_TP_FRACTION);
    const btcBe = computeBreakevenRunnerStop("buy", 50_000, BREAKEVEN_RUNNER_BUFFER_BPS);
    const xauTp1 = computePartialTp1Level("sell", 2_600, 2_520, PARTIAL_TP_FRACTION);
    const xauBe = computeBreakevenRunnerStop("sell", 2_600, BREAKEVEN_RUNNER_BUFFER_BPS);
    const [q1, q2] = splitQuantityForPartialTp(0.33333333, PARTIAL_TP_FRACTION);
    if (
      Math.abs(btcTp1 - 52_000) > 1e-6 ||
      Math.abs(btcBe - 50_040) > 1e-6 ||
      Math.abs(xauTp1 - 2_560) > 1e-6 ||
      Math.abs(xauBe - 2_597.92) > 1e-6 ||
      Math.abs(q1 + q2 - 0.33333333) > 1e-8
    ) {
      throw new Error(`Partial TP math mismatch: btc=${btcTp1}/${btcBe} xau=${xauTp1}/${xauBe} split=${q1}+${q2}`);
    }
    const pSim = createPersistentSimulator({
      id: "partial-tp-sim",
      dbPath: join(tempRoot, "partial-tp-sim.db"),
      startingEquity: 100_000,
      defaultFillPrice: 100,
      currency: "USD",
      enablePartialTp1Runner: true,
    });
    try {
      await pSim.placeOrder({ clientOrderId: "pt-btc", symbol: "BTCUSDT", side: "buy", type: "market", quantity: 1.0, referencePrice: 50_000, bracket: { takeProfitPrice: 54_000, stopLossPrice: 48_000 } });
      pSim.updatePrice("BTCUSDT", 52_050);
      const btcPosMid = (await pSim.getPositions()).find((p) => p.symbol === "BTCUSDT");
      const btcSlMid = (await pSim.listOrders({ status: "open" })).find((o) => o.clientOrderId === "pt-btc:sl");
      if (!btcPosMid || Math.abs(btcPosMid.quantity - 0.5) > 1e-6 || !btcSlMid || Math.abs(btcSlMid.quantity - 0.5) > 1e-6 || Math.abs((btcSlMid.stopPrice ?? 0) - 50_040) > 1e-6) {
        throw new Error(`BTC TP1 mid-state mismatch: pos=${JSON.stringify(btcPosMid)} sl=${JSON.stringify(btcSlMid)}`);
      }
      pSim.updatePrice("BTCUSDT", 54_050);
      await pSim.placeOrder({ clientOrderId: "pt-xau", symbol: "XAUUSD", side: "sell", type: "market", quantity: 10, referencePrice: 2_600, bracket: { takeProfitPrice: 2_520, stopLossPrice: 2_640 } });
      pSim.updatePrice("XAUUSD", 2_559);
      const xauSlMid = (await pSim.listOrders({ status: "open" })).find((o) => o.clientOrderId === "pt-xau:sl");
      if (!xauSlMid || Math.abs(xauSlMid.quantity - 5) > 1e-6 || Math.abs((xauSlMid.stopPrice ?? 0) - 2_597.92) > 1e-6) {
        throw new Error(`XAU TP1 BE stop mismatch: ${JSON.stringify(xauSlMid)}`);
      }
      pSim.updatePrice("XAUUSD", 2_598);
      await pSim.placeOrder({ clientOrderId: "pt-eur", symbol: "EURUSD", side: "buy", type: "market", quantity: 10_000, referencePrice: 1.08, bracket: { takeProfitPrice: 1.10, stopLossPrice: 1.07 } });
      pSim.updatePrice("EURUSD", 1.069);

      const endPos = await pSim.getPositions();
      const endOpen = await pSim.listOrders({ status: "open" });
      const eq = await pSim.getEquity();
      if (endPos.length !== 0 || endOpen.length !== 0 || !Number.isFinite(eq.equity)) {
        throw new Error(`Partial TP cleanup failed: pos=${endPos.length} open=${endOpen.length} eq=${eq.equity}`);
      }
      partialTpPassed = true;
      partialTpDetail = `BTC tp1=52000 be=50040->TP2, XAU tp1=2560 be=2597.92->BE, EUR SL->cancelBoth pos=0 open=0 eq=$${eq.equity.toFixed(2)}.`;
    } finally {
      pSim.closeDb();
    }
  } catch (e) {
    partialTpDetail = e instanceof Error ? e.message : String(e);
  }

  // Extra Check 20: Gemini Live 10s Tool-Call Timeout & Barge-In Buffer Flush Parity (TS == Kotlin)
  let liveHardeningPassed = false;
  let liveHardeningDetail = "";
  try {
    if (LIVE_TOOL_CALL_TIMEOUT_MS !== 10_000) {
      throw new Error(`Expected LIVE_TOOL_CALL_TIMEOUT_MS=10000, got ${LIVE_TOOL_CALL_TIMEOUT_MS}`);
    }
    const okRes = await executeToolWithTimeout("market_get_snapshot", async () => ({ price: 50_000 }), 200);
    const timeoutRes = await executeToolWithTimeout(
      "pine_run_strategy",
      () => new Promise((resolve) => setTimeout(() => resolve({ late: true }), 200)),
      40,
    );
    const errRes = await executeToolWithTimeout("whale_summary", async () => {
      throw new Error("boom");
    }, 200);
    const audioQueue = ["chunk1", "chunk2", "chunk3", "chunk4"];
    const dropped = flushAudioBufferOnBargeIn(audioQueue);
    const toErr = timeoutRes.result as { ok?: boolean; error?: string; tool?: string; timeoutMs?: number };
    const exErr = errRes.result as { ok?: boolean; error?: string; message?: string };
    if (
      !okRes.ok || okRes.timedOut ||
      timeoutRes.ok || !timeoutRes.timedOut || toErr.error !== "tool_timeout" || toErr.tool !== "pine_run_strategy" ||
      errRes.ok || errRes.timedOut || exErr.error !== "tool_error" || exErr.message !== "boom" ||
      dropped !== 4 || audioQueue.length !== 0
    ) {
      throw new Error(`Live hardening mismatch: ${JSON.stringify({ okRes, timeoutRes, errRes, dropped, len: audioQueue.length })}`);
    }
    liveHardeningPassed = true;
    liveHardeningDetail = `timeoutCap=${LIVE_TOOL_CALL_TIMEOUT_MS}ms ok=pass slow=tool_timeout(40ms) err=tool_error bargeInFlush=${dropped}->0.`;
  } catch (e) {
    liveHardeningDetail = e instanceof Error ? e.message : String(e);
  }

  return [
    {
      id: "memory-recency-contradiction-supersede",
      name: "5-Layer Memory Recency Weighting & Contradiction-Supersede Parity (TS == Kotlin)",
      passed: memoryPolicyPassed,
      durationMs: 0,
      detail: memoryPolicyDetail,
    },
    {
      id: "multi-asset-replay-parity",
      name: "End-to-End 4-Asset Strategy Replay Parity Suite (BTC/XAU/EURUSD/AAPL)",
      passed: multiAssetReplayPassed,
      durationMs: 0,
      detail: multiAssetReplayDetail,
    },
    {
      id: "partial-tp1-breakeven-runner",
      name: "Partial Take-Profit (TP1 50%) & Breakeven (+8bp) Runner Parity (TS == Kotlin)",
      passed: partialTpPassed,
      durationMs: 0,
      detail: partialTpDetail,
    },
    {
      id: "gemini-live-tool-timeout-barge-in",
      name: "Gemini Live 10s Tool Timeout & Barge-In Buffer Flush Parity (TS == Kotlin)",
      passed: liveHardeningPassed,
      durationMs: 0,
      detail: liveHardeningDetail,
    },
  ];
}
