/**
 * Trailing-stop, rate-limit, blackout, reconnect lifecycle & admission checks (Checks 30-39)
 * extracted from `scripts/run-chaos-tests.ts` (Wave 74, Cycle 432).
 */
import {
  GeminiLiveSessionManager,
  LIVE_RECONNECT_MAX_ATTEMPTS,
  LIVE_RECONNECT_MAX_MS,
  computeLiveReconnectDelayMs,
  evaluateAtrStopAndMinRrGuard,
  evaluateOrderRateLimitAndIdempotency,
  evaluateSessionBlackoutGuard,
} from "../../packages/llm-router/src/index.js";
import {
  evaluateQuantizedTrailingStop,
} from "../../packages/engines/execution/src/persistent-simulator.js";
import { runDailyKellyAdmissionRecoveryChecks } from "./admission-recovery-checks.js";
import type { ChaosCheckEntry } from "./replay-checks.js";

export async function runAdmissionAndLifecycleChecks(): Promise<ChaosCheckEntry[]> {
  // Extra Check 30: Cross-Platform Trailing-Stop Activation & Step-Increment Quantization (TS == Kotlin)
  let trailQuantPassed = false;
  let trailQuantDetail = "";
  try {
    const near = (a: number, b: number) => Math.abs(a - b) <= 1e-6;
    const preAct = evaluateQuantizedTrailingStop({ side: "buy", entryPrice: 50_000, highWaterPrice: 50_000, currentPrice: 50_450, currentStopPrice: 49_500, trailDistance: 400, activationDistance: 500, minStepIncrement: 100, tickSize: 0.01 });
    const moved = evaluateQuantizedTrailingStop({ side: "buy", entryPrice: 50_000, highWaterPrice: preAct.nextHighWaterPrice, currentPrice: 50_550, currentStopPrice: preAct.nextStopPrice, trailDistance: 400, activationDistance: 500, minStepIncrement: 100, tickSize: 0.01 });
    const subStep = evaluateQuantizedTrailingStop({ side: "buy", entryPrice: 50_000, highWaterPrice: moved.nextHighWaterPrice, currentPrice: 50_599, currentStopPrice: moved.nextStopPrice, trailDistance: 400, activationDistance: 500, minStepIncrement: 100, tickSize: 0.01 });
    const pullback = evaluateQuantizedTrailingStop({ side: "buy", entryPrice: 50_000, highWaterPrice: subStep.nextHighWaterPrice, currentPrice: 50_300, currentStopPrice: subStep.nextStopPrice, trailDistance: 400, activationDistance: 500, minStepIncrement: 100, tickSize: 0.01 });
    const shPre = evaluateQuantizedTrailingStop({ side: "sell", entryPrice: 2_500, highWaterPrice: 2_500, currentPrice: 2_485, currentStopPrice: 2_520, trailDistance: 15, activationDistance: 20, minStepIncrement: 5, tickSize: 0.01 });
    const shMove = evaluateQuantizedTrailingStop({ side: "sell", entryPrice: 2_500, highWaterPrice: shPre.nextHighWaterPrice, currentPrice: 2_478, currentStopPrice: shPre.nextStopPrice, trailDistance: 15, activationDistance: 20, minStepIncrement: 5, tickSize: 0.01 });
    const shSub = evaluateQuantizedTrailingStop({ side: "sell", entryPrice: 2_500, highWaterPrice: shMove.nextHighWaterPrice, currentPrice: 2_476, currentStopPrice: shMove.nextStopPrice, trailDistance: 15, activationDistance: 20, minStepIncrement: 5, tickSize: 0.01 });
    const shRev = evaluateQuantizedTrailingStop({ side: "sell", entryPrice: 2_500, highWaterPrice: shSub.nextHighWaterPrice, currentPrice: 2_496, currentStopPrice: shSub.nextStopPrice, trailDistance: 15, activationDistance: 20, minStepIncrement: 5, tickSize: 0.01 });
    const fx = evaluateQuantizedTrailingStop({ side: "buy", entryPrice: 1.1, highWaterPrice: 1.1, currentPrice: 1.1014, currentStopPrice: 1.098, trailDistance: 0.001, activationDistance: 0.001, minStepIncrement: 0.00025, tickSize: 0.00001 });
    if (
      preAct.activated || preAct.updated || !near(preAct.nextStopPrice, 49_500) ||
      !moved.activated || !moved.updated || moved.quantizedStepsMoved !== 6 || !near(moved.nextStopPrice, 50_100) ||
      subStep.updated || !near(subStep.nextStopPrice, 50_100) ||
      pullback.updated || !near(pullback.nextHighWaterPrice, 50_599) || !near(pullback.nextStopPrice, 50_100) ||
      shPre.activated || !shMove.updated || shMove.quantizedStepsMoved !== 5 || !near(shMove.nextStopPrice, 2_495) ||
      shSub.updated || shRev.updated || !near(shRev.nextHighWaterPrice, 2_476) || !near(shRev.nextStopPrice, 2_495) ||
      !fx.updated || fx.quantizedStepsMoved !== 9 || !near(fx.nextStopPrice, 1.10025)
    ) {
      throw new Error(`Trailing quantization mismatch: ${JSON.stringify({ preAct, moved, subStep, shMove, shSub, fx })}`);
    }
    trailQuantPassed = true;
    trailQuantDetail = `btcLong=49500->50100(6steps,noSubThrash) xauShort=2520->2495(5steps) fx=1.10025(9steps).`;
  } catch (e) {
    trailQuantDetail = e instanceof Error ? e.message : String(e);
  }

  // Extra Check 31: Cross-Platform Order Rate-Limit & Duplicate-Intent Idempotency Guard (TS == Kotlin)
  let rateLimitPassed = false;
  let rateLimitDetail = "";
  try {
    const t0 = 1_700_000_000_000;
    const history = [
      { symbol: "BTCUSDT", side: "buy", price: 50_000, timestampMs: t0 },
      { symbol: "BTCUSDT", side: "buy", price: 50_100, timestampMs: t0 + 10_000 },
      { symbol: "BTCUSDT", side: "buy", price: 50_200, timestampMs: t0 + 20_000, clientIntentId: "intent-abc" },
    ];
    const dupPrice = evaluateOrderRateLimitAndIdempotency({ symbol: "BTCUSDT", side: "buy", price: 50_200, nowMs: t0 + 30_000, recentIntents: history });
    const dupId = evaluateOrderRateLimitAndIdempotency({ symbol: "BTCUSDT", side: "sell", price: 49_000, nowMs: t0 + 25_000, recentIntents: history, clientIntentId: "intent-abc" });
    const burst = evaluateOrderRateLimitAndIdempotency({ symbol: "BINANCE:BTCUSDT", side: "buy", price: 50_500, nowMs: t0 + 40_000, recentIntents: history });
    const otherSym = evaluateOrderRateLimitAndIdempotency({ symbol: "ETHUSDT", side: "buy", price: 3_000, nowMs: t0 + 40_000, recentIntents: history });
    const rolled = evaluateOrderRateLimitAndIdempotency({ symbol: "BTCUSDT", side: "buy", price: 50_500, nowMs: t0 + 60_000, recentIntents: history });
    const afterDedupe = evaluateOrderRateLimitAndIdempotency({
      symbol: "BTCUSDT",
      side: "buy",
      price: 50_200,
      nowMs: t0 + 35_000,
      recentIntents: [
        { symbol: "BTCUSDT", side: "buy", price: 50_000, timestampMs: t0 },
        { symbol: "BTCUSDT", side: "buy", price: 50_200, timestampMs: t0 + 20_000 },
      ],
    });
    if (
      dupPrice.allowed || dupPrice.reason !== "DUPLICATE_ORDER_INTENT" || dupPrice.retryAfterMs !== 5_000 ||
      dupId.allowed || dupId.reason !== "DUPLICATE_CLIENT_INTENT_ID" || dupId.retryAfterMs !== 10_000 ||
      burst.allowed || burst.reason !== "ORDER_RATE_LIMIT_EXCEEDED" || burst.symbolOrdersInWindow !== 3 || burst.retryAfterMs !== 20_000 ||
      !otherSym.allowed || otherSym.symbolOrdersInWindow !== 0 ||
      !rolled.allowed || rolled.symbolOrdersInWindow !== 2 ||
      !afterDedupe.allowed
    ) {
      throw new Error(`Order rate-limit mismatch: ${JSON.stringify({ dupPrice, dupId, burst, otherSym, rolled, afterDedupe })}`);
    }
    rateLimitPassed = true;
    rateLimitDetail = `burst=3/60s(prefixSafe) dedupe=15s(id+price) eth=isolated rollover=ok.`;
  } catch (e) {
    rateLimitDetail = e instanceof Error ? e.message : String(e);
  }

  // Extra Check 32: Cross-Platform News-Blackout (±15m) & FX Rollover (21:55-22:05 UTC) Guard (TS == Kotlin)
  let blackoutPassed = false;
  let blackoutDetail = "";
  try {
    const fomcMs = 1_798_048_800_000; // 2026-12-23T18:00:00Z
    const events = [fomcMs];
    const exactStart = evaluateSessionBlackoutGuard({ symbol: "BTCUSDT", nowMs: fomcMs - 900_000, newsEventTimestampsMs: events });
    const beforeStart = evaluateSessionBlackoutGuard({ symbol: "BTCUSDT", nowMs: fomcMs - 900_001, newsEventTimestampsMs: events });
    const insideAfter = evaluateSessionBlackoutGuard({ symbol: "BTCUSDT", nowMs: fomcMs + 300_000, newsEventTimestampsMs: events });
    const reduceExempt = evaluateSessionBlackoutGuard({ symbol: "BTCUSDT", nowMs: fomcMs + 300_000, newsEventTimestampsMs: events, isReduceOnly: true });
    const afterEnd = evaluateSessionBlackoutGuard({ symbol: "BTCUSDT", nowMs: fomcMs + 900_001, newsEventTimestampsMs: events });
    const fxRollMs = 1_798_063_080_000; // 2026-12-23T21:58:00Z
    const fxBlocked = evaluateSessionBlackoutGuard({ symbol: "EURUSD", nowMs: fxRollMs });
    const btc247 = evaluateSessionBlackoutGuard({ symbol: "BTCUSDT", nowMs: fxRollMs });
    const fxReduce = evaluateSessionBlackoutGuard({ symbol: "EURUSD", nowMs: fxRollMs, isReduceOnly: true });
    const fxAfter = evaluateSessionBlackoutGuard({ symbol: "EURUSD", nowMs: 1_798_063_501_000 });
    if (
      exactStart.allowed || exactStart.reason !== "NEWS_BLACKOUT_WINDOW" || exactStart.remainingBlackoutMs !== 1_800_000 ||
      !beforeStart.allowed ||
      insideAfter.allowed || insideAfter.remainingBlackoutMs !== 600_000 ||
      !reduceExempt.allowed || !reduceExempt.exemptedReduceOnly || !reduceExempt.inNewsBlackout ||
      !afterEnd.allowed ||
      fxBlocked.allowed || fxBlocked.reason !== "FX_ROLLOVER_BLACKOUT" || fxBlocked.remainingBlackoutMs !== 420_000 ||
      !btc247.allowed ||
      !fxReduce.allowed || !fxReduce.exemptedReduceOnly || !fxReduce.inFxRollover ||
      !fxAfter.allowed
    ) {
      throw new Error(`Session blackout mismatch: ${JSON.stringify({ exactStart, insideAfter, reduceExempt, fxBlocked, btc247, fxAfter })}`);
    }
    blackoutPassed = true;
    blackoutDetail = `news=+-15m(rem=1800s/600s) fxRoll=21:55-22:05Z(rem=420s) btc247=ok reduceOnly=exempt.`;
  } catch (e) {
    blackoutDetail = e instanceof Error ? e.message : String(e);
  }

  // Check 33: Dynamic ATR Stop-Floor / Cap & Min Net R:R Gate Parity (TS == Kotlin)
  let atrStopRrPassed = false;
  let atrStopRrDetail = "";
  try {
    const tightCrypto = evaluateAtrStopAndMinRrGuard({
      symbol: "BINANCE:BTCUSDT", side: "long",
      entryPrice: 50_000, stopLossPrice: 49_900, takeProfitPrice: 51_000,
    });
    const clampedCrypto = evaluateAtrStopAndMinRrGuard({
      symbol: "BTCUSDT", side: "buy",
      entryPrice: 50_000, stopLossPrice: 49_900, takeProfitPrice: 51_000,
      autoClampStop: true,
    });
    const tightFx = evaluateAtrStopAndMinRrGuard({
      symbol: "EURUSD", side: "short",
      entryPrice: 1.10, stopLossPrice: 1.10055, takeProfitPrice: 1.0978,
    });
    const feeEatenFx = evaluateAtrStopAndMinRrGuard({
      symbol: "FX:EURUSD", side: "short",
      entryPrice: 1.10, stopLossPrice: 1.1022, takeProfitPrice: 1.0956,
    });
    const wideReject = evaluateAtrStopAndMinRrGuard({
      symbol: "BTCUSDT", side: "long",
      entryPrice: 50_000, stopLossPrice: 47_000, takeProfitPrice: 60_000,
    });
    const wideClamp = evaluateAtrStopAndMinRrGuard({
      symbol: "BTCUSDT", side: "long",
      entryPrice: 50_000, stopLossPrice: 47_000, takeProfitPrice: 60_000,
      autoClampStop: true,
    });
    const atrWide = evaluateAtrStopAndMinRrGuard({
      symbol: "BTCUSDT", side: "long",
      entryPrice: 50_000, stopLossPrice: 49_500, takeProfitPrice: 52_000,
      atrValue: 500, atrMultiplier: 1.5, autoClampStop: true,
    });
    const badGeom = evaluateAtrStopAndMinRrGuard({
      symbol: "BTCUSDT", side: "long",
      entryPrice: 50_000, stopLossPrice: 50_100, takeProfitPrice: 52_000,
    });
    if (
      tightCrypto.allowed || tightCrypto.reason !== "STOP_BELOW_FLOOR" || Math.abs(tightCrypto.minStopPct - 0.25) > 1e-6 ||
      !clampedCrypto.allowed || !clampedCrypto.clamped || Math.abs(clampedCrypto.effectiveStopPrice - 49_875) > 1e-6 ||
      Math.abs(clampedCrypto.netRr - 1.86 / 0.39) > 1e-6 ||
      tightFx.allowed || tightFx.reason !== "STOP_BELOW_FLOOR" || Math.abs(tightFx.minStopPct - 0.10) > 1e-6 ||
      feeEatenFx.allowed || feeEatenFx.reason !== "RR_BELOW_MIN_NET" || Math.abs(feeEatenFx.grossRr - 2.0) > 1e-6 ||
      Math.abs(feeEatenFx.netRr - 1.0) > 1e-6 ||
      wideReject.allowed || wideReject.reason !== "STOP_ABOVE_CAP" ||
      !wideClamp.allowed || !wideClamp.clamped || Math.abs(wideClamp.effectiveStopPrice - 47_500) > 1e-6 ||
      Math.abs(wideClamp.netRr - 19.86 / 5.14) > 1e-6 ||
      !atrWide.allowed || !atrWide.clamped || Math.abs(atrWide.effectiveStopPct - 1.5) > 1e-6 ||
      Math.abs(atrWide.netRr - 3.86 / 1.64) > 1e-6 ||
      badGeom.allowed || badGeom.reason !== "INVALID_ORDER_GEOMETRY"
    ) {
      throw new Error(`ATR stop/R:R mismatch: ${JSON.stringify({ tightCrypto, clampedCrypto, feeEatenFx, wideClamp, atrWide, badGeom })}`);
    }
    atrStopRrPassed = true;
    atrStopRrDetail = `floors=0.25%/0.10% cap=5% fxNetRR=2.0->1.0(blocked<1.5) atrExpand=1.0->1.5% netRr=${atrWide.netRr.toFixed(4)}.`;
  } catch (e) {
    atrStopRrDetail = e instanceof Error ? e.message : String(e);
  }

  // Check 34: Live Engine Reconnect Backoff (1s->30s), Orphan-Timer & TPM Refund Lifecycle Audit
  let liveLifecyclePassed = false;
  let liveLifecycleDetail = "";
  try {
    const delays = [0, 1, 2, 3, 4, 5, 6].map((i) => computeLiveReconnectDelayMs(i, { randomValue: 0.5 }));
    const expected = [1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000];
    const jitterLow = computeLiveReconnectDelayMs(2, { randomValue: 0.0 });
    const jitterHigh = computeLiveReconnectDelayMs(2, { randomValue: 1.0 });
    const capHigh = computeLiveReconnectDelayMs(10, { randomValue: 1.0 });
    if (
      delays.some((d, idx) => d !== expected[idx]) ||
      jitterLow !== 3_200 || jitterHigh !== 4_800 ||
      capHigh !== LIVE_RECONNECT_MAX_MS || LIVE_RECONNECT_MAX_ATTEMPTS !== 5
    ) {
      throw new Error(`Reconnect backoff mismatch: ${JSON.stringify({ delays, jitterLow, jitterHigh, capHigh })}`);
    }
    const mgr = new GeminiLiveSessionManager({ getTools: () => [] });
    const turnRes = await mgr.runLiveTurn({
      settings: {
        provider: "gemini-live",
        geminiApiKey: "",
        liveModel: "gemini-live-1",
        liveTransport: "live-interactions",
        liveVoice: "Fola",
        liveThinkingLevel: "minimal",
        liveOutputMode: "text+audio",
        liveTpmLimit: 65_000,
        realtimePulseEnabled: false,
        realtimePulseIntervalSec: 15,
      } as Parameters<GeminiLiveSessionManager["runLiveTurn"]>[0]["settings"],
      systemInstruction: "Audit",
      prompt: "Ping BTCUSDT",
      tools: [],
    });
    const tpmAfterFail = mgr.tpm.getStatus(15);
    const lcAfterFail = mgr.getLifecycleState();
    const epochBefore = lcAfterFail.sessionEpoch;
    await mgr.disconnect();
    const lcAfterDisc = mgr.getLifecycleState();
    if (
      turnRes.providerUsed !== "local-quant" ||
      tpmAfterFail.usedTpm !== 0 ||
      lcAfterFail.hasReconnectTimer || lcAfterFail.hasPendingTurnTimers ||
      lcAfterDisc.sessionEpoch <= epochBefore ||
      lcAfterDisc.hasReconnectTimer || lcAfterDisc.hasPendingTurnTimers ||
      lcAfterDisc.connected || lcAfterDisc.connecting || lcAfterDisc.reconnectAttempts !== 0
    ) {
      throw new Error(`Live lifecycle mismatch: ${JSON.stringify({ turnRes: turnRes.providerUsed, usedTpm: tpmAfterFail.usedTpm, lcAfterFail, lcAfterDisc })}`);
    }
    liveLifecyclePassed = true;
    liveLifecycleDetail = `backoff=1s->2s->4s->8s->16s->30s(cap) jitter=3200..4800ms maxAtt=5 failTpmRefund=0 timers=0 epochBump=ok.`;
  } catch (e) {
    liveLifecycleDetail = e instanceof Error ? e.message : String(e);
  }

  return [
    {
      id: "trailing-stop-quantization",
      name: "Trailing-Stop Activation & Step-Increment Quantization Parity (TS == Kotlin)",
      passed: trailQuantPassed,
      durationMs: 0,
      detail: trailQuantDetail,
    },
    {
      id: "order-rate-limit-idempotency",
      name: "Order Rate-Limit (3/60s) & Duplicate-Intent Idempotency (15s) Parity (TS == Kotlin)",
      passed: rateLimitPassed,
      durationMs: 0,
      detail: rateLimitDetail,
    },
    {
      id: "session-blackout-rollover-guard",
      name: "News-Blackout (±15m) & FX Rollover (21:55-22:05 UTC) Guard (TS == Kotlin)",
      passed: blackoutPassed,
      durationMs: 0,
      detail: blackoutDetail,
    },
    {
      id: "atr-stop-floor-cap-min-rr",
      name: "Dynamic ATR Stop-Floor/Cap & Min Net R:R Gate Parity (TS == Kotlin)",
      passed: atrStopRrPassed,
      durationMs: 0,
      detail: atrStopRrDetail,
    },
    {
      id: "live-engine-reconnect-lifecycle",
      name: "Gemini Live Reconnect Backoff (1s->30s), Orphan-Timer & TPM Refund Audit",
      passed: liveLifecyclePassed,
      durationMs: 0,
      detail: liveLifecycleDetail,
    },
    ...runDailyKellyAdmissionRecoveryChecks(),
  ];
}
