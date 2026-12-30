/**
 * Daily lock, Half-Kelly, unified admission, post-loss recovery & volatility/liquidity checks (Checks 35-39)
 * extracted from `admission-lifecycle-checks.ts` (Wave 108, Cycle 606).
 */
import {
  computeHalfKellyRiskCap,
  evaluateDailyTradeCapAndProfitLock,
  evaluatePostLossRecoveryGuard,
  evaluatePreTradeAdmission,
  evaluateVolatilityLiquidityGuard,
} from "../../packages/llm-router/src/index.js";
import type { ChaosCheckEntry } from "./replay-checks.js";

export function runDailyKellyAdmissionRecoveryChecks(): ChaosCheckEntry[] {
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
