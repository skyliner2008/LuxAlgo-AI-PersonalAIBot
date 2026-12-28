/**
 * Trailing-stop, rate-limit, blackout, reconnect lifecycle & admission checks (Checks 30-39)
 * extracted from `scripts/run-chaos-tests.ts` (Wave 74, Cycle 432).
 */
import {
  GeminiLiveSessionManager,
  LIVE_RECONNECT_MAX_ATTEMPTS,
  LIVE_RECONNECT_MAX_MS,
  computeLiveReconnectDelayMs,
  computeHalfKellyRiskCap,
  evaluateDailyTradeCapAndProfitLock,
  evaluateAtrStopAndMinRrGuard,
  evaluateOrderRateLimitAndIdempotency,
  evaluatePostLossRecoveryGuard,
  evaluatePreTradeAdmission,
  evaluateSessionBlackoutGuard,
  evaluateVolatilityLiquidityGuard,
} from "../../packages/llm-router/src/index.js";
import {
  evaluateQuantizedTrailingStop,
} from "../../packages/engines/execution/src/persistent-simulator.js";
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

  // Check 35: Daily Max-Trades (12/UTC day) & Profit-Target Lockout (+3%) Parity (TS == Kotlin)
  let dailyLockPassed = false;
  let dailyLockDetail = "";
  try {
    const dayStart = 20_000 * 86_400_000;
    const prevDayEnd = dayStart - 1_000;
    const nowMs = dayStart + 3_600_000;
    const elevenToday = [...Array.from({ length: 11 }, (_, i) => dayStart + i * 60_000), prevDayEnd - 5_000, prevDayEnd];
    const okEleven = evaluateDailyTradeCapAndProfitLock({ equity: 101_000, dailyStartEquity: 100_000, dailyTradeTimestampsMs: elevenToday, nowMs });
    const twelveToday = [...elevenToday, dayStart + 11 * 60_000];
    const capHit = evaluateDailyTradeCapAndProfitLock({ equity: 101_000, dailyStartEquity: 100_000, dailyTradeTimestampsMs: twelveToday, nowMs });
    const capReduce = evaluateDailyTradeCapAndProfitLock({ equity: 101_000, dailyStartEquity: 100_000, dailyTradeTimestampsMs: twelveToday, nowMs, isReduceOnly: true });
    const profitLock = evaluateDailyTradeCapAndProfitLock({ equity: 103_000, dailyStartEquity: 100_000, dailyTradeTimestampsMs: [nowMs - 60_000], nowMs });
    const profitOptOut = evaluateDailyTradeCapAndProfitLock({ equity: 103_000, dailyStartEquity: 100_000, dailyTradeTimestampsMs: [nowMs - 60_000], nowMs, profitTargetPct: null });
    const profitReduce = evaluateDailyTradeCapAndProfitLock({ equity: 103_000, dailyStartEquity: 100_000, dailyTradeTimestampsMs: [nowMs - 60_000], nowMs, isReduceOnly: true });
    const nextDay = evaluateDailyTradeCapAndProfitLock({ equity: 100_000, dailyStartEquity: 100_000, dailyTradeTimestampsMs: twelveToday, nowMs: dayStart + 86_400_000 + 1_000 });
    if (
      !okEleven.allowed || okEleven.tradesToday !== 11 || okEleven.remainingTrades !== 1 || okEleven.utcDayIndex !== 20_000 || Math.abs(okEleven.dailyReturnPct - 1.0) > 1e-6 ||
      capHit.allowed || capHit.reason !== "DAILY_MAX_TRADES_REACHED" || capHit.remainingTrades !== 0 ||
      !capReduce.allowed || !capReduce.exemptedReduceOnly ||
      profitLock.allowed || profitLock.reason !== "DAILY_PROFIT_TARGET_LOCKED" || Math.abs(profitLock.dailyReturnPct - 3.0) > 1e-6 ||
      !profitOptOut.allowed || !profitReduce.allowed || !profitReduce.exemptedReduceOnly ||
      !nextDay.allowed || nextDay.tradesToday !== 0 || nextDay.remainingTrades !== 12 || nextDay.utcDayIndex !== 20_001
    ) {
      throw new Error(`Daily activity lock mismatch: ${JSON.stringify({ okEleven, capHit, profitLock, nextDay })}`);
    }
    dailyLockPassed = true;
    dailyLockDetail = `cap=12/UTC(11->ok,12->lock,reduceOnly=exempt) profit=+3%(lock,optOut=ok) utcRollover=0/12.`;
  } catch (e) {
    dailyLockDetail = e instanceof Error ? e.message : String(e);
  }

  // Check 36: Bounded Half-Kelly Adaptive Risk-Sizing Cap Parity (TS == Kotlin)
  let kellyPassed = false;
  let kellyDetail = "";
  try {
    const lowSample = computeHalfKellyRiskCap({ winRate: 0.55, avgWinR: 2.0, avgLossR: 1.0, sampleSize: 19 });
    const negExp = computeHalfKellyRiskCap({ winRate: 0.35, avgWinR: 1.5, avgLossR: 1.0, sampleSize: 30 });
    const mid = computeHalfKellyRiskCap({ winRate: 0.42, avgWinR: 1.5, avgLossR: 1.0, sampleSize: 40 });
    const floorHit = computeHalfKellyRiskCap({ winRate: 0.502, avgWinR: 1.0, avgLossR: 1.0, sampleSize: 25 });
    const ceilHit = computeHalfKellyRiskCap({ winRate: 0.60, avgWinR: 2.0, avgLossR: 1.0, sampleSize: 50 });
    const invalid = computeHalfKellyRiskCap({ winRate: Number.NaN, avgWinR: 1.5, avgLossR: 1.0, sampleSize: 30 });
    if (
      lowSample.mode !== "FALLBACK_LOW_SAMPLE" || !lowSample.usedFallback || Math.abs(lowSample.effectiveRiskPct - 0.75) > 1e-6 ||
      negExp.mode !== "FALLBACK_NEGATIVE_EXPECTANCY" || !negExp.usedFallback || Math.abs(negExp.effectiveRiskPct - 0.75) > 1e-6 ||
      mid.mode !== "HALF_KELLY" || mid.usedFallback || mid.clampedToFloor || mid.clampedToCeiling || Math.abs(mid.effectiveRiskPct - 1.6666666667) > 1e-6 ||
      floorHit.mode !== "HALF_KELLY" || !floorHit.clampedToFloor || Math.abs(floorHit.effectiveRiskPct - 0.25) > 1e-6 ||
      ceilHit.mode !== "HALF_KELLY" || !ceilHit.clampedToCeiling || Math.abs(ceilHit.effectiveRiskPct - 2.0) > 1e-6 ||
      invalid.mode !== "FALLBACK_INVALID_STATS" || Math.abs(invalid.effectiveRiskPct - 0.75) > 1e-6
    ) {
      throw new Error(`Half-Kelly mismatch: ${JSON.stringify({ lowSample, negExp, mid, floorHit, ceilHit, invalid })}`);
    }
    kellyPassed = true;
    kellyDetail = `lowN=19->0.75% negExp->0.75% mid=${mid.effectiveRiskPct.toFixed(4)}% floor=0.25% ceil=2.00%.`;
  } catch (e) {
    kellyDetail = e instanceof Error ? e.message : String(e);
  }

  // Check 37: Unified 9-Stage Pre-Trade Order-Admission Pipeline Parity (TS == Kotlin)
  let admissionPassed = false;
  let admissionDetail = "";
  try {
    const admNow = 20_000 * 86_400_000 + 3_600_000;
    const baseAdm = {
      symbol: "BTCUSDT",
      side: "long" as const,
      timeframe: "15m",
      entryPrice: 50_000,
      stopLossPrice: 49_500,
      takeProfitPrice: 52_000,
      proposedNotionalUsd: 10_000,
      equity: 100_000,
      dailyStartEquity: 100_000,
      intradayHighWaterMark: 100_000,
      dailyLossLimitUsd: 5_000,
      baseRiskPerTradePct: 1.0,
      sessionStartMs: 20_000 * 86_400_000,
      nowMs: admNow,
      quoteTimestampMs: admNow - 5_000,
      spreadBps: 5.0,
    };
    const clean = evaluatePreTradeAdmission(baseAdm);
    const throttled = evaluatePreTradeAdmission({ ...baseAdm, equity: 97_400 });
    const newsSc = evaluatePreTradeAdmission({ ...baseAdm, newsEventTimestampsMs: [admNow], quoteTimestampMs: admNow - 999_999, spreadBps: 999 });
    const reduceExit = evaluatePreTradeAdmission({ ...baseAdm, newsEventTimestampsMs: [admNow], quoteTimestampMs: admNow - 999_999, stopLossPrice: 49_990, isReduceOnly: true });
    const stopFail = evaluatePreTradeAdmission({ ...baseAdm, stopLossPrice: 49_900 });
    const marginFail = evaluatePreTradeAdmission({ ...baseAdm, requestedLeverage: 10.0 });
    const corrFail = evaluatePreTradeAdmission({ ...baseAdm, positions: [{ symbol: "ETHUSDT", side: "long", notionalUsd: 20_000 }] });
    if (
      !clean.allowed || clean.evaluatedStages.length !== 9 || Math.abs(clean.netRr - 3.86 / 1.14) > 1e-6 ||
      !throttled.allowed || Math.abs(throttled.effectiveRiskMultiplier - 0.5) > 1e-6 || Math.abs(throttled.effectiveRiskPerTradePct - 0.5) > 1e-6 ||
      newsSc.allowed || newsSc.rejectedStage !== "SESSION_BLACKOUT" || newsSc.evaluatedStages.length !== 1 ||
      !reduceExit.allowed || !reduceExit.exemptedReduceOnly || reduceExit.evaluatedStages.length !== 2 ||
      stopFail.allowed || stopFail.rejectedStage !== "ATR_STOP_RR" || stopFail.reason !== "STOP_BELOW_FLOOR" || stopFail.evaluatedStages.length !== 6 ||
      marginFail.allowed || marginFail.rejectedStage !== "MARGIN_LIQUIDATION" || marginFail.reason !== "LEVERAGE_CAP_EXCEEDED" || marginFail.evaluatedStages.length !== 7 ||
      corrFail.allowed || corrFail.rejectedStage !== "CORRELATION_EXPOSURE" || corrFail.reason !== "CORRELATED_CLUSTER_CONFLICT" || corrFail.evaluatedStages.length !== 8
    ) {
      throw new Error(`Order admission mismatch: ${JSON.stringify({ clean, throttled, newsSc, reduceExit, stopFail, marginFail, corrFail })}`);
    }
    admissionPassed = true;
    admissionDetail = `stages=9/9 hwmThrottle=0.5x priority=blackout(1)->stop(6)->margin(7)->corr(8) reduceOnly=exempt netRr=${clean.netRr.toFixed(4)}.`;
  } catch (e) {
    admissionDetail = e instanceof Error ? e.message : String(e);
  }

  // Check 38: Post-Loss Streak Cooldown & Recovery Sizing Ramp Parity (TS == Kotlin)
  let recoveryPassed = false;
  let recoveryDetail = "";
  try {
    const recDay = 20_000 * 86_400_000;
    const prevDay = [
      { closedAtMs: recDay - 600_000, netPnlUsd: -100 },
      { closedAtMs: recDay - 300_000, netPnlUsd: -100 },
      { closedAtMs: recDay - 60_000, netPnlUsd: -100 },
    ];
    const utcReset = evaluatePostLossRecoveryGuard({ trades: prevDay, nowMs: recDay + 60_000 });
    const t1 = recDay + 600_000;
    const t2 = recDay + 900_000;
    const t3 = recDay + 1_200_000;
    const tBe = recDay + 1_260_000;
    const threeLosses = [
      { closedAtMs: t3, netPnlUsd: -120 },
      { closedAtMs: t1, netPnlUsd: -80 },
      { closedAtMs: tBe, netPnlUsd: 0 },
      { closedAtMs: t2, netPnlUsd: -90 },
    ];
    const inCd = evaluatePostLossRecoveryGuard({ trades: threeLosses, nowMs: t3 + 600_000 });
    const reduceEx = evaluatePostLossRecoveryGuard({ trades: threeLosses, nowMs: t3 + 600_000, isReduceOnly: true });
    const ramp = evaluatePostLossRecoveryGuard({ trades: threeLosses, nowMs: t3 + 1_800_000 });
    const recovered = evaluatePostLossRecoveryGuard({
      trades: [...threeLosses, { closedAtMs: t3 + 1_900_000, netPnlUsd: 150 }],
      nowMs: t3 + 2_000_000,
    });
    if (
      !utcReset.allowed || utcReset.mode !== "NORMAL" || utcReset.consecutiveLosses !== 0 || Math.abs(utcReset.riskMultiplier - 1.0) > 1e-6 ||
      inCd.allowed || inCd.reason !== "POST_LOSS_STREAK_COOLDOWN" || inCd.mode !== "COOLDOWN" || inCd.consecutiveLosses !== 3 || inCd.cooldownRemainingMs !== 1_200_000 || Math.abs(inCd.riskMultiplier) > 1e-6 ||
      !reduceEx.allowed || reduceEx.mode !== "REDUCE_ONLY_EXEMPT" || !reduceEx.exemptedReduceOnly || !reduceEx.inCooldown ||
      !ramp.allowed || ramp.mode !== "RECOVERY_RAMP" || ramp.inCooldown || !ramp.inRecoveryRamp || Math.abs(ramp.riskMultiplier - 0.5) > 1e-6 ||
      !recovered.allowed || recovered.mode !== "NORMAL" || recovered.consecutiveLosses !== 0 || recovered.inRecoveryRamp || Math.abs(recovered.riskMultiplier - 1.0) > 1e-6
    ) {
      throw new Error(`Post-loss recovery mismatch: ${JSON.stringify({ utcReset, inCd, reduceEx, ramp, recovered })}`);
    }
    recoveryPassed = true;
    recoveryDetail = `streak=3->30m(rem=1200s) reduceOnly=exempt ramp=0.5x winReset=1.0x utcReset=0/NORMAL.`;
  } catch (e) {
    recoveryDetail = e instanceof Error ? e.message : String(e);
  }

  // Check 39: Volatility-Spike Risk Taper (>2x->0.70x, >3x->0.45x) & Bar Participation Cap (<=5%) Parity
  let volLiqPassed = false;
  let volLiqDetail = "";
  try {
    const bNorm = evaluateVolatilityLiquidityGuard({ symbol: "BTCUSDT", proposedNotionalUsd: 10_000, atrPct: 3.6, rollingBarNotionalUsd: 500_000 });
    const bElev = evaluateVolatilityLiquidityGuard({ symbol: "BTCUSDT", proposedNotionalUsd: 10_000, atrPct: 4.5, rollingBarNotionalUsd: 500_000 });
    const bExt = evaluateVolatilityLiquidityGuard({ symbol: "BTCUSDT", proposedNotionalUsd: 10_000, atrPct: 6.3, rollingBarNotionalUsd: 500_000 });
    const bCap = evaluateVolatilityLiquidityGuard({ symbol: "BTCUSDT", proposedNotionalUsd: 20_000, atrPct: 1.8, rollingBarNotionalUsd: 200_000 });
    const bClamp = evaluateVolatilityLiquidityGuard({ symbol: "BTCUSDT", proposedNotionalUsd: 20_000, atrPct: 1.8, rollingBarNotionalUsd: 200_000, autoClampNotional: true });
    const bRed = evaluateVolatilityLiquidityGuard({ symbol: "BTCUSDT", proposedNotionalUsd: 20_000, atrPct: 6.3, rollingBarNotionalUsd: 200_000, isReduceOnly: true });
    if (
      !bNorm.allowed || bNorm.volatilityRegime !== "NORMAL" || Math.abs(bNorm.volatilityMultiplier - 1.0) > 1e-6 ||
      !bElev.allowed || bElev.volatilityRegime !== "ELEVATED_VOLATILITY" || Math.abs(bElev.volatilityMultiplier - 0.7) > 1e-6 || Math.abs(bElev.finalNotionalUsd - 7_000) > 1e-6 ||
      !bExt.allowed || bExt.volatilityRegime !== "EXTREME_VOLATILITY" || Math.abs(bExt.volatilityMultiplier - 0.45) > 1e-6 || Math.abs(bExt.finalNotionalUsd - 4_500) > 1e-6 ||
      bCap.allowed || bCap.reason !== "BAR_PARTICIPATION_CAP_EXCEEDED" || Math.abs((bCap.barParticipationPct ?? -1) - 10.0) > 1e-6 ||
      !bClamp.allowed || !bClamp.clampedToLiquidityCap || Math.abs(bClamp.finalNotionalUsd - 10_000) > 1e-6 ||
      !bRed.allowed || !bRed.exemptedReduceOnly || Math.abs(bRed.finalNotionalUsd - 20_000) > 1e-6
    ) {
      throw new Error(`Volatility/liquidity mismatch: ${JSON.stringify({ bNorm, bElev, bExt, bCap, bClamp, bRed })}`);
    }
    volLiqPassed = true;
    volLiqDetail = `2.0x=1.00x 2.5x=0.70x($7K) 3.5x=0.45x($4.5K) barCap=5%(10%->block,clamp=$10K) reduceOnly=exempt.`;
  } catch (e) {
    volLiqDetail = e instanceof Error ? e.message : String(e);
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
    {
      id: "daily-trade-cap-profit-lock",
      name: "Daily Max-Trades (12/UTC) & Profit-Target Lockout (+3%) Parity (TS == Kotlin)",
      passed: dailyLockPassed,
      durationMs: 0,
      detail: dailyLockDetail,
    },
    {
      id: "half-kelly-adaptive-risk-cap",
      name: "Bounded Half-Kelly Adaptive Risk-Sizing Cap Parity (TS == Kotlin)",
      passed: kellyPassed,
      durationMs: 0,
      detail: kellyDetail,
    },
    {
      id: "unified-pre-trade-admission",
      name: "Unified 9-Stage Pre-Trade Order-Admission Pipeline Parity (TS == Kotlin)",
      passed: admissionPassed,
      durationMs: 0,
      detail: admissionDetail,
    },
    {
      id: "post-loss-recovery-guard",
      name: "Post-Loss Streak Cooldown (3L/30m) & Recovery Ramp (0.5x) Parity (TS == Kotlin)",
      passed: recoveryPassed,
      durationMs: 0,
      detail: recoveryDetail,
    },
    {
      id: "volatility-liquidity-guard",
      name: "Volatility-Spike Taper (>2x/0.7x, >3x/0.45x) & Bar Participation Cap (<=5%) Parity (TS == Kotlin)",
      passed: volLiqPassed,
      durationMs: 0,
      detail: volLiqDetail,
    },
  ];
}
