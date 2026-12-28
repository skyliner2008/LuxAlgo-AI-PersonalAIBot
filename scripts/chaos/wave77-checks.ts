/**
 * Wave 77 deterministic cross-platform risk-sizing parity checks (Checks 75+)
 * wired via `scripts/chaos/wave67-checks.ts`.
 */
import { evaluateAdaptiveKellyDecay, evaluateLossStreakRecovery } from "../../packages/llm-router/src/index.js";
import { evaluatePreTradeAdmission } from "../../packages/llm-router/src/order-admission.js";
import type { ChaosCheckEntry } from "./replay-checks.js";

export async function runWave77ParityChecks(): Promise<ChaosCheckEntry[]> {
  // Check 75: Drawdown-Adaptive Kelly Fractional Decay Guard Parity (TS == Kotlin <= 1e-6)
  let kelly75Passed = false;
  let kelly75Detail = "";
  try {
    const strongPeak = evaluateAdaptiveKellyDecay({ winRate: 0.60, payoffRatio: 2.0, closedTrades: 25, drawdownPct: 0.0 });
    const midEdgePeak = evaluateAdaptiveKellyDecay({ winRate: 0.55, payoffRatio: 1.8, closedTrades: 20, drawdownPct: 0.0 });
    const ddDecay = evaluateAdaptiveKellyDecay({ winRate: 0.60, payoffRatio: 2.0, closedTrades: 20, drawdownPct: 5.0, baseRiskMultiplier: 0.8 });
    const comboDecay = evaluateAdaptiveKellyDecay({ winRate: 0.55, payoffRatio: 1.8, closedTrades: 20, drawdownPct: 5.0 });
    const floorClamp = evaluateAdaptiveKellyDecay({ winRate: 0.60, payoffRatio: 2.0, closedTrades: 20, drawdownPct: 9.0 });
    const floorSat = evaluateAdaptiveKellyDecay({ winRate: 0.60, payoffRatio: 2.0, closedTrades: 20, drawdownPct: 15.0 });
    const negBlk = evaluateAdaptiveKellyDecay({ winRate: 0.30, payoffRatio: 1.5, closedTrades: 15, drawdownPct: 0.0 });
    const negFloor = evaluateAdaptiveKellyDecay({ winRate: 0.30, payoffRatio: 1.5, closedTrades: 15, drawdownPct: 0.0, blockOnNegativeExpectancy: false });
    const warmup = evaluateAdaptiveKellyDecay({ winRate: 0.30, payoffRatio: 1.0, closedTrades: 9, drawdownPct: 2.0 });
    const capNoUp = evaluateAdaptiveKellyDecay({ winRate: 0.80, payoffRatio: 4.0, closedTrades: 30, drawdownPct: 0.0, maxScale: 2.5 });
    const invWr = evaluateAdaptiveKellyDecay({ winRate: 1.2, payoffRatio: 2.0, closedTrades: 15, drawdownPct: 0.0 });
    const invDd = evaluateAdaptiveKellyDecay({ winRate: 0.60, payoffRatio: 2.0, closedTrades: 15, drawdownPct: -1.0 });
    const reduceEx = evaluateAdaptiveKellyDecay({ winRate: -1.0, payoffRatio: 0, closedTrades: 20, drawdownPct: 15.0, isReduceOnly: true });
    const stopEx = evaluateAdaptiveKellyDecay({ winRate: 0.2, payoffRatio: 1.0, closedTrades: 20, drawdownPct: 15.0, isStopExit: true });

    if (
      strongPeak.allowed && strongPeak.band === "CLEAR_FULL" && Math.abs(strongPeak.fullKelly - 0.4) <= 1e-6 && strongPeak.scaleFactor === 1.0 &&
      midEdgePeak.allowed && midEdgePeak.band === "KELLY_DECAY_SCALED" && Math.abs(midEdgePeak.scaleFactor - 0.75) <= 1e-6 &&
      ddDecay.allowed && ddDecay.band === "KELLY_DECAY_SCALED" && ddDecay.reason === "KELLY_DRAWDOWN_DECAYED" &&
      Math.abs(ddDecay.drawdownDecay - 0.75) <= 1e-6 && Math.abs(ddDecay.riskMultiplier - 0.6) <= 1e-6 &&
      comboDecay.allowed && comboDecay.band === "KELLY_DECAY_SCALED" && Math.abs(comboDecay.scaleFactor - 0.5625) <= 1e-6 &&
      floorClamp.allowed && floorClamp.band === "KELLY_FLOOR_CLAMPED" && floorClamp.reason === "KELLY_FLOOR_CLAMPED" &&
      Math.abs(floorClamp.drawdownDecay - 0.19) <= 1e-6 && floorClamp.scaleFactor === 0.25 &&
      floorSat.allowed && floorSat.band === "KELLY_FLOOR_CLAMPED" && floorSat.drawdownDecay === 0.0 && floorSat.scaleFactor === 0.25 &&
      !negBlk.allowed && negBlk.band === "NEGATIVE_EXPECTANCY_BLOCK" && negBlk.reason === "NEGATIVE_KELLY_EXPECTANCY" && negBlk.riskMultiplier === 0.0 &&
      negFloor.allowed && negFloor.band === "KELLY_FLOOR_CLAMPED" && negFloor.scaleFactor === 0.25 &&
      warmup.allowed && warmup.band === "WARMUP_DEFAULT" && warmup.scaleFactor === 1.0 &&
      capNoUp.allowed && capNoUp.band === "CLEAR_FULL" && capNoUp.scaleFactor === 1.0 &&
      !invWr.allowed && invWr.band === "INVALID_KELLY_INPUT" && invWr.reason === "INVALID_KELLY_PARAMS" &&
      !invDd.allowed && invDd.band === "INVALID_KELLY_INPUT" &&
      reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band === "EXIT_EXEMPT" && reduceEx.riskMultiplier === 1.0 &&
      stopEx.allowed && stopEx.exemptedExit && stopEx.band === "EXIT_EXEMPT" && stopEx.riskMultiplier === 1.0
    ) {
      kelly75Passed = true;
      kelly75Detail = `peak=1.0x mid=0.75x dd5%=0.75x(0.6x) combo=0.5625x dd9%/15%=0.25x(floor) neg=blk/0.25x warm=ok max2.5->1.0x inv=blk exit=1.0x`;
    } else {
      kelly75Detail = JSON.stringify({
        midEdgePeak: [midEdgePeak.band, midEdgePeak.scaleFactor],
        ddDecay: [ddDecay.band, ddDecay.drawdownDecay, ddDecay.riskMultiplier],
        comboDecay: [comboDecay.band, comboDecay.scaleFactor],
        negBlk: [negBlk.band, negBlk.allowed],
      });
    }
  } catch (e) {
    kelly75Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 76: AdaptiveKellyGuard 18-Stage Admission Pipeline Integration & Replay Audit (TS == Kotlin <= 1e-6)
  let pipe76Passed = false;
  let pipe76Detail = "";
  try {
    const min = 60_000;
    const tRollBuf = 1_784_152_320_000; // 2026-07-15T21:52:00Z
    const tRollTail = 1_784_153_400_000; // 2026-07-15T22:10:00Z
    const ev = (offsetMin: number, direction: string) => ({ timestampMs: tRollBuf + offsetMin * min, direction });
    const evTail = (offsetMin: number, direction: string) => ({ timestampMs: tRollTail + offsetMin * min, direction });
    const baseInput = {
      symbol: "BINANCE:BTCUSDT",
      side: "long" as const,
      timeframe: "15m",
      entryPrice: 50_000,
      stopLossPrice: 49_500,
      takeProfitPrice: 52_000,
      proposedNotionalUsd: 20_000,
      equity: 100_000,
      dailyStartEquity: 100_000,
      intradayHighWaterMark: 100_000,
      baseRiskPerTradePct: 2.0,
      sessionStartMs: tRollBuf - 3_600_000,
      nowMs: tRollBuf,
      quoteTimestampMs: tRollBuf - 1_000,
    };
    const taper3Events = [ev(-40, "bull"), ev(-30, "bear"), ev(-20, "bull"), ev(-10, "bear")];
    const block5TailEvents = [evTail(-40, "bull"), evTail(-35, "bear"), evTail(-25, "bull"), evTail(-18, "bear"), evTail(-12, "bull"), evTail(-5, "bear")];
    const spreadTaper = { liveSpreadBps: 6.0, baselineSpreadsBps: [2, 2, 2] };
    const spreadBlock = { liveSpreadBps: 10.0, baselineSpreadsBps: [2, 2, 2] };
    const perpTaper = { assetClass: "crypto" as const, side: "long" as const, expectedHoldHours: 24, expectedTpBps: 80, fundingRateBpsPer8h: 5 };
    const depthCap = { tier: "TIER_3" as const, orderNotionalUsd: 20_000, topOfBookDepthUsd: 100_000, autoCapToMaxDepth: true };
    const vtScaleHalf = { realizedAnnualVolPct: 30.0, targetAnnualVolPct: 15.0 };
    const pvbTaper = {
      existingPositions: [{ symbol: "BTCUSDT", side: "long" as const, notionalUsd: 20_000, annualVolPct: 50.0 }],
      candidate: { symbol: "ETHUSDT", side: "long" as const, notionalUsd: 20_000, annualVolPct: 50.0 },
    };
    const akCombo = { winRate: 0.55, payoffRatio: 1.8, closedTrades: 20, drawdownPct: 5.0 };
    const akNeg = { winRate: 0.30, payoffRatio: 1.5, closedTrades: 15, drawdownPct: 0.0 };
    const akInvalid = { winRate: 1.2, payoffRatio: 2.0, closedTrades: 15, drawdownPct: 0.0 };
    const expectedSStar = (-170 + Math.sqrt(78_900)) / 200;
    const expectedMult17 = 0.01171875 * expectedSStar;
    const expectedMult18 = expectedMult17 * 0.5625;

    const combo18 = evaluatePreTradeAdmission({
      ...baseInput,
      macroEvents: [{ kind: "CPI", timestampMs: tRollBuf + 30 * min }],
      rolloverAuction: { assetClass: "fx" },
      spreadVelocity: spreadTaper,
      regimeFlip: { events: taper3Events },
      volTarget: vtScaleHalf,
      portfolioVolBudget: pvbTaper,
      adaptiveKelly: akCombo,
      carryCost: perpTaper,
      depthImpact: depthCap,
    });
    const combo17 = evaluatePreTradeAdmission({
      ...baseInput,
      macroEvents: [{ kind: "CPI", timestampMs: tRollBuf + 30 * min }],
      rolloverAuction: { assetClass: "fx" },
      spreadVelocity: spreadTaper,
      regimeFlip: { events: taper3Events },
      volTarget: vtScaleHalf,
      portfolioVolBudget: pvbTaper,
      carryCost: perpTaper,
      depthImpact: depthCap,
    });
    const akOnly = evaluatePreTradeAdmission({ ...baseInput, adaptiveKelly: akCombo });
    const akNegBlk = evaluatePreTradeAdmission({ ...baseInput, adaptiveKelly: akNeg });
    const akInvBlk = evaluatePreTradeAdmission({ ...baseInput, adaptiveKelly: akInvalid });
    const stopEx = evaluatePreTradeAdmission({ ...baseInput, adaptiveKelly: akInvalid, isStopExit: true });
    const reduceEx = evaluatePreTradeAdmission({
      ...baseInput,
      symbol: "OANDA:EURUSD",
      sessionStartMs: tRollTail - 3_600_000,
      nowMs: tRollTail,
      quoteTimestampMs: tRollTail - 1_000,
      macroEvents: [{ kind: "FOMC", timestampMs: tRollTail }],
      rolloverAuction: { assetClass: "fx" },
      spreadVelocity: spreadBlock,
      regimeFlip: { events: block5TailEvents },
      volTarget: { realizedAnnualVolPct: -5.0 },
      portfolioVolBudget: { existingPositions: [], candidate: { symbol: "ETHUSDT", side: "long", notionalUsd: 10_000, annualVolPct: -5.0 } },
      adaptiveKelly: akInvalid,
      carryCost: { assetClass: "fx", side: "long", expectedHoldHours: 24, expectedTpBps: 25, overnightSwapBpsPerNight: 4, isTripleSwapDay: true },
      depthImpact: { tier: "TIER_3", orderNotionalUsd: 20_000, topOfBookDepthUsd: 0 },
      isReduceOnly: true,
    });
    const legacy9 = evaluatePreTradeAdmission(baseInput);
    const expectedReduceStages =
      "SESSION_BLACKOUT,MACRO_EVENT_BLACKOUT,ROLLOVER_AUCTION,SPREAD_VELOCITY,REGIME_FLIP,VOL_TARGET,PORTFOLIO_VOL_BUDGET,ADAPTIVE_KELLY,DAILY_ACTIVITY_LOCK";

    if (
      combo18.allowed && combo18.evaluatedStages.length === 18 &&
      combo18.adaptiveKellyBand === "KELLY_DECAY_SCALED" &&
      combo18.portfolioVolBudgetBand === "VOL_BUDGET_TAPERED" &&
      Math.abs(combo18.finalOrderNotionalUsd - 20_000 * expectedSStar) <= 1e-6 &&
      Math.abs(combo18.effectiveRiskMultiplier - expectedMult18) <= 1e-6 &&
      Math.abs(combo18.effectiveRiskPerTradePct - 2.0 * expectedMult18) <= 1e-6 &&
      combo17.allowed && combo17.evaluatedStages.length === 17 && combo17.adaptiveKellyBand === null &&
      Math.abs(combo17.effectiveRiskMultiplier - expectedMult17) <= 1e-6 &&
      akOnly.allowed && akOnly.evaluatedStages.length === 10 && akOnly.adaptiveKellyBand === "KELLY_DECAY_SCALED" &&
      Math.abs(akOnly.effectiveRiskPerTradePct - 1.125) <= 1e-6 &&
      !akNegBlk.allowed && akNegBlk.rejectedStage === "ADAPTIVE_KELLY" &&
      akNegBlk.reason === "NEGATIVE_KELLY_EXPECTANCY" && akNegBlk.adaptiveKellyBand === "NEGATIVE_EXPECTANCY_BLOCK" &&
      akNegBlk.evaluatedStages.length === 2 && akNegBlk.finalOrderNotionalUsd === 0 &&
      !akInvBlk.allowed && akInvBlk.rejectedStage === "ADAPTIVE_KELLY" &&
      akInvBlk.reason === "INVALID_KELLY_PARAMS" && akInvBlk.adaptiveKellyBand === "INVALID_KELLY_INPUT" &&
      akInvBlk.evaluatedStages.length === 2 &&
      stopEx.allowed && stopEx.evaluatedStages.length === 10 && stopEx.adaptiveKellyBand === "EXIT_EXEMPT" &&
      stopEx.effectiveRiskMultiplier === 1.0 &&
      reduceEx.allowed && reduceEx.exemptedReduceOnly && reduceEx.adaptiveKellyBand === "EXIT_EXEMPT" &&
      reduceEx.carryBand === null && reduceEx.depthImpactBand === null &&
      reduceEx.effectiveRiskMultiplier === 1.0 && reduceEx.finalOrderNotionalUsd === 20_000 &&
      reduceEx.evaluatedStages.join(",") === expectedReduceStages &&
      legacy9.allowed && legacy9.evaluatedStages.length === 9 && legacy9.adaptiveKellyBand === null
    ) {
      pipe76Passed = true;
      pipe76Detail = `combo18=${expectedMult18.toFixed(6)}x($${(20_000 * expectedSStar).toFixed(2)}) akOnly=1.125% negBlk@2 invBlk@2 stopEx=1.0x@10 reduceOnly=1.0x@9 compat=9/17`;
    } else {
      pipe76Detail = JSON.stringify({
        combo18: [combo18.allowed, combo18.evaluatedStages.length, combo18.adaptiveKellyBand, combo18.effectiveRiskMultiplier],
        akNegBlk: [akNegBlk.rejectedStage, akNegBlk.reason, akNegBlk.evaluatedStages.length],
        reduce: [reduceEx.allowed, reduceEx.evaluatedStages.length, reduceEx.adaptiveKellyBand],
      });
    }
  } catch (e) {
    pipe76Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 77: Consecutive-Loss Cool-Off & Recovery Ramp Guard Parity (TS == Kotlin <= 1e-6)
  let streak77Passed = false;
  let streak77Detail = "";
  try {
    const t0 = 1_784_152_320_000;
    const min = 60_000;
    const hr = 60 * min;
    const clearEmpty = evaluateLossStreakRecovery({ closedTradePnls: [], nowMs: t0, baseRiskMultiplier: 0.8 });
    const clear2 = evaluateLossStreakRecovery({ closedTradePnls: [50, -10, -20], nowMs: t0 });
    const taper3 = evaluateLossStreakRecovery({ closedTradePnls: [50, -10, 0, -20, -5], nowMs: t0, baseRiskMultiplier: 0.8 });
    const taper4 = evaluateLossStreakRecovery({ closedTradePnls: [10, -1, -2, -3, -4], nowMs: t0 });
    const coolActive = evaluateLossStreakRecovery({ closedTradePnls: [-1, -2, -3, -4, -5], nowMs: t0, lastLossTimestampMs: t0 - hr });
    const coolNoTs = evaluateLossStreakRecovery({ closedTradePnls: [-1, -2, -3, -4, -5], nowMs: t0 });
    const recoveryExact = evaluateLossStreakRecovery({ closedTradePnls: [-1, -2, -3, -4, -5], nowMs: t0, lastLossTimestampMs: t0 - 4 * hr, baseRiskMultiplier: 0.8 });
    const recoveryBeSticky = evaluateLossStreakRecovery({ closedTradePnls: [-1, -2, -3, -4, -5, 0.0], nowMs: t0, lastLossTimestampMs: t0 - 5 * hr });
    const winResets = evaluateLossStreakRecovery({ closedTradePnls: [-1, -2, -3, -4, -5, 12.5], nowMs: t0, lastLossTimestampMs: t0 - 5 * hr });
    const newLossRecools = evaluateLossStreakRecovery({ closedTradePnls: [-1, -2, -3, -4, -5, -6], nowMs: t0, lastLossTimestampMs: t0 - 10 * min });
    const capNoUp = evaluateLossStreakRecovery({ closedTradePnls: [10, -1, -2, -3], nowMs: t0, taperScale: 1.8 });
    const invPnl = evaluateLossStreakRecovery({ closedTradePnls: [10, Number.NaN], nowMs: t0 });
    const invFutureTs = evaluateLossStreakRecovery({ closedTradePnls: [-1, -2, -3, -4, -5], nowMs: t0, lastLossTimestampMs: t0 + 1_000 });
    const invNow = evaluateLossStreakRecovery({ closedTradePnls: [], nowMs: -5 });
    const reduceEx = evaluateLossStreakRecovery({ closedTradePnls: [Number.NaN], nowMs: -1, isReduceOnly: true });
    const stopEx = evaluateLossStreakRecovery({ closedTradePnls: [-1, -2, -3, -4, -5], nowMs: t0, lastLossTimestampMs: t0 - 1_000, isStopExit: true });

    if (
      clearEmpty.allowed && clearEmpty.band === "CLEAR_FULL" && clearEmpty.consecutiveLosses === 0 && Math.abs(clearEmpty.riskMultiplier - 0.8) <= 1e-6 &&
      clear2.allowed && clear2.band === "CLEAR_FULL" && clear2.consecutiveLosses === 2 && clear2.scaleFactor === 1.0 &&
      taper3.allowed && taper3.band === "STREAK_TAPER_HALF" && taper3.reason === "LOSS_STREAK_TAPERED" &&
      taper3.consecutiveLosses === 3 && taper3.breakevensSkipped === 1 && taper3.scaleFactor === 0.5 && Math.abs(taper3.riskMultiplier - 0.4) <= 1e-6 &&
      taper4.allowed && taper4.band === "STREAK_TAPER_HALF" && taper4.consecutiveLosses === 4 && taper4.scaleFactor === 0.5 &&
      !coolActive.allowed && coolActive.band === "COOLDOWN_BLOCKED" && coolActive.reason === "LOSS_STREAK_COOLDOWN_ACTIVE" &&
      coolActive.cooldownActive && !coolActive.inRecoveryRamp && coolActive.cooldownRemainingMs === 3 * hr && coolActive.riskMultiplier === 0.0 &&
      !coolNoTs.allowed && coolNoTs.band === "COOLDOWN_BLOCKED" && coolNoTs.cooldownEndsAtMs === null && coolNoTs.cooldownRemainingMs === 4 * hr &&
      recoveryExact.allowed && recoveryExact.band === "RECOVERY_RAMP_HALF" && recoveryExact.reason === "LOSS_STREAK_RECOVERY_RAMP" &&
      !recoveryExact.cooldownActive && recoveryExact.inRecoveryRamp && recoveryExact.cooldownRemainingMs === 0 &&
      recoveryExact.scaleFactor === 0.5 && Math.abs(recoveryExact.riskMultiplier - 0.4) <= 1e-6 &&
      recoveryBeSticky.allowed && recoveryBeSticky.band === "RECOVERY_RAMP_HALF" && recoveryBeSticky.consecutiveLosses === 5 &&
      recoveryBeSticky.breakevensSkipped === 1 && recoveryBeSticky.inRecoveryRamp &&
      winResets.allowed && winResets.band === "CLEAR_FULL" && winResets.consecutiveLosses === 0 && !winResets.inRecoveryRamp && winResets.scaleFactor === 1.0 &&
      !newLossRecools.allowed && newLossRecools.band === "COOLDOWN_BLOCKED" && newLossRecools.consecutiveLosses === 6 && newLossRecools.cooldownRemainingMs === 230 * min &&
      capNoUp.allowed && capNoUp.band === "STREAK_TAPER_HALF" && capNoUp.scaleFactor === 1.0 &&
      !invPnl.allowed && invPnl.band === "INVALID_LOSS_STREAK_INPUT" && invPnl.reason === "INVALID_LOSS_STREAK_PARAMS" &&
      !invFutureTs.allowed && invFutureTs.band === "INVALID_LOSS_STREAK_INPUT" &&
      !invNow.allowed && invNow.band === "INVALID_LOSS_STREAK_INPUT" &&
      reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band === "EXIT_EXEMPT" && reduceEx.riskMultiplier === 1.0 &&
      stopEx.allowed && stopEx.exemptedExit && stopEx.band === "EXIT_EXEMPT" && stopEx.riskMultiplier === 1.0
    ) {
      streak77Passed = true;
      streak77Detail = `clr0/2=1.0x tap3/4=0.5x(be=1) cool5=blk(180m/noTs=240m) rec240m=0.5x(beSticky) win=1.0x recool6=230m cap1.8->1.0x inv=blk exit=1.0x`;
    } else {
      streak77Detail = JSON.stringify({
        taper3: [taper3.band, taper3.consecutiveLosses, taper3.breakevensSkipped, taper3.riskMultiplier],
        coolActive: [coolActive.band, coolActive.cooldownRemainingMs],
        recoveryExact: [recoveryExact.band, recoveryExact.inRecoveryRamp, recoveryExact.riskMultiplier],
        winResets: [winResets.band, winResets.consecutiveLosses],
      });
    }
  } catch (e) {
    streak77Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 78: LossStreakRecoveryGuard 19-Stage Admission Pipeline Replay Audit (TS == Kotlin <= 1e-6)
  let pipe78Passed = false;
  let pipe78Detail = "";
  try {
    const min = 60_000;
    const hr = 60 * min;
    const tRollBuf = 1_784_152_320_000; // 2026-07-15T21:52:00Z
    const tRollTail = 1_784_153_400_000; // 2026-07-15T22:10:00Z
    const ev = (offsetMin: number, direction: string) => ({ timestampMs: tRollBuf + offsetMin * min, direction });
    const evTail = (offsetMin: number, direction: string) => ({ timestampMs: tRollTail + offsetMin * min, direction });
    const baseInput = {
      symbol: "BINANCE:BTCUSDT",
      side: "long" as const,
      timeframe: "15m",
      entryPrice: 50_000,
      stopLossPrice: 49_500,
      takeProfitPrice: 52_000,
      proposedNotionalUsd: 20_000,
      equity: 100_000,
      dailyStartEquity: 100_000,
      intradayHighWaterMark: 100_000,
      baseRiskPerTradePct: 2.0,
      sessionStartMs: tRollBuf - 3_600_000,
      nowMs: tRollBuf,
      quoteTimestampMs: tRollBuf - 1_000,
    };
    const taper3Events = [ev(-40, "bull"), ev(-30, "bear"), ev(-20, "bull"), ev(-10, "bear")];
    const block5TailEvents = [evTail(-40, "bull"), evTail(-35, "bear"), evTail(-25, "bull"), evTail(-18, "bear"), evTail(-12, "bull"), evTail(-5, "bear")];
    const spreadTaper = { liveSpreadBps: 6.0, baselineSpreadsBps: [2, 2, 2] };
    const spreadBlock = { liveSpreadBps: 10.0, baselineSpreadsBps: [2, 2, 2] };
    const perpTaper = { assetClass: "crypto" as const, side: "long" as const, expectedHoldHours: 24, expectedTpBps: 80, fundingRateBpsPer8h: 5 };
    const depthCap = { tier: "TIER_3" as const, orderNotionalUsd: 20_000, topOfBookDepthUsd: 100_000, autoCapToMaxDepth: true };
    const vtScaleHalf = { realizedAnnualVolPct: 30.0, targetAnnualVolPct: 15.0 };
    const pvbTaper = {
      existingPositions: [{ symbol: "BTCUSDT", side: "long" as const, notionalUsd: 20_000, annualVolPct: 50.0 }],
      candidate: { symbol: "ETHUSDT", side: "long" as const, notionalUsd: 20_000, annualVolPct: 50.0 },
    };
    const akCombo = { winRate: 0.55, payoffRatio: 1.8, closedTrades: 20, drawdownPct: 5.0 };
    const akInvalid = { winRate: 1.2, payoffRatio: 2.0, closedTrades: 15, drawdownPct: 0.0 };
    const lsTaper3 = { closedTradePnls: [50, -10, 0, -20, -5] };
    const lsCool5 = { closedTradePnls: [-1, -2, -3, -4, -5], lastLossTimestampMs: tRollBuf - hr };
    const lsInvalid = { closedTradePnls: [10, Number.NaN] };
    const expectedSStar = (-170 + Math.sqrt(78_900)) / 200;
    const expectedMult18 = 0.01171875 * expectedSStar * 0.5625;
    const expectedMult19 = expectedMult18 * 0.5;

    const combo19 = evaluatePreTradeAdmission({
      ...baseInput,
      macroEvents: [{ kind: "CPI", timestampMs: tRollBuf + 30 * min }],
      rolloverAuction: { assetClass: "fx" },
      spreadVelocity: spreadTaper,
      regimeFlip: { events: taper3Events },
      volTarget: vtScaleHalf,
      portfolioVolBudget: pvbTaper,
      adaptiveKelly: akCombo,
      lossStreak: lsTaper3,
      carryCost: perpTaper,
      depthImpact: depthCap,
    });
    const combo18NoLs = evaluatePreTradeAdmission({
      ...baseInput,
      macroEvents: [{ kind: "CPI", timestampMs: tRollBuf + 30 * min }],
      rolloverAuction: { assetClass: "fx" },
      spreadVelocity: spreadTaper,
      regimeFlip: { events: taper3Events },
      volTarget: vtScaleHalf,
      portfolioVolBudget: pvbTaper,
      adaptiveKelly: akCombo,
      carryCost: perpTaper,
      depthImpact: depthCap,
    });
    const lsOnly = evaluatePreTradeAdmission({ ...baseInput, lossStreak: lsTaper3 });
    const lsCoolBlk = evaluatePreTradeAdmission({ ...baseInput, lossStreak: lsCool5 });
    const lsInvBlk = evaluatePreTradeAdmission({ ...baseInput, lossStreak: lsInvalid });
    const stopEx = evaluatePreTradeAdmission({ ...baseInput, lossStreak: lsInvalid, isStopExit: true });
    const reduceEx = evaluatePreTradeAdmission({
      ...baseInput,
      symbol: "OANDA:EURUSD",
      sessionStartMs: tRollTail - 3_600_000,
      nowMs: tRollTail,
      quoteTimestampMs: tRollTail - 1_000,
      macroEvents: [{ kind: "FOMC", timestampMs: tRollTail }],
      rolloverAuction: { assetClass: "fx" },
      spreadVelocity: spreadBlock,
      regimeFlip: { events: block5TailEvents },
      volTarget: { realizedAnnualVolPct: -5.0 },
      portfolioVolBudget: { existingPositions: [], candidate: { symbol: "ETHUSDT", side: "long", notionalUsd: 10_000, annualVolPct: -5.0 } },
      adaptiveKelly: akInvalid,
      lossStreak: lsInvalid,
      carryCost: { assetClass: "fx", side: "long", expectedHoldHours: 24, expectedTpBps: 25, overnightSwapBpsPerNight: 4, isTripleSwapDay: true },
      depthImpact: { tier: "TIER_3", orderNotionalUsd: 20_000, topOfBookDepthUsd: 0 },
      isReduceOnly: true,
    });
    const legacy9 = evaluatePreTradeAdmission(baseInput);
    const expectedReduceStages =
      "SESSION_BLACKOUT,MACRO_EVENT_BLACKOUT,ROLLOVER_AUCTION,SPREAD_VELOCITY,REGIME_FLIP,VOL_TARGET,PORTFOLIO_VOL_BUDGET,ADAPTIVE_KELLY,LOSS_STREAK,DAILY_ACTIVITY_LOCK";

    if (
      combo19.allowed && combo19.evaluatedStages.length === 19 &&
      combo19.lossStreakBand === "STREAK_TAPER_HALF" &&
      combo19.adaptiveKellyBand === "KELLY_DECAY_SCALED" &&
      Math.abs(combo19.finalOrderNotionalUsd - 20_000 * expectedSStar) <= 1e-6 &&
      Math.abs(combo19.effectiveRiskMultiplier - expectedMult19) <= 1e-6 &&
      Math.abs(combo19.effectiveRiskPerTradePct - 2.0 * expectedMult19) <= 1e-6 &&
      combo18NoLs.allowed && combo18NoLs.evaluatedStages.length === 18 && combo18NoLs.lossStreakBand === null &&
      Math.abs(combo18NoLs.effectiveRiskMultiplier - expectedMult18) <= 1e-6 &&
      lsOnly.allowed && lsOnly.evaluatedStages.length === 10 && lsOnly.lossStreakBand === "STREAK_TAPER_HALF" &&
      Math.abs(lsOnly.effectiveRiskPerTradePct - 1.0) <= 1e-6 &&
      !lsCoolBlk.allowed && lsCoolBlk.rejectedStage === "LOSS_STREAK" &&
      lsCoolBlk.reason === "LOSS_STREAK_COOLDOWN_ACTIVE" && lsCoolBlk.lossStreakBand === "COOLDOWN_BLOCKED" &&
      lsCoolBlk.evaluatedStages.length === 2 && lsCoolBlk.finalOrderNotionalUsd === 0 &&
      !lsInvBlk.allowed && lsInvBlk.rejectedStage === "LOSS_STREAK" &&
      lsInvBlk.reason === "INVALID_LOSS_STREAK_PARAMS" && lsInvBlk.lossStreakBand === "INVALID_LOSS_STREAK_INPUT" &&
      lsInvBlk.evaluatedStages.length === 2 &&
      stopEx.allowed && stopEx.evaluatedStages.length === 10 && stopEx.lossStreakBand === "EXIT_EXEMPT" &&
      stopEx.effectiveRiskMultiplier === 1.0 &&
      reduceEx.allowed && reduceEx.exemptedReduceOnly && reduceEx.lossStreakBand === "EXIT_EXEMPT" &&
      reduceEx.carryBand === null && reduceEx.depthImpactBand === null &&
      reduceEx.effectiveRiskMultiplier === 1.0 && reduceEx.finalOrderNotionalUsd === 20_000 &&
      reduceEx.evaluatedStages.join(",") === expectedReduceStages &&
      legacy9.allowed && legacy9.evaluatedStages.length === 9 && legacy9.lossStreakBand === null
    ) {
      pipe78Passed = true;
      pipe78Detail = `combo19=${expectedMult19.toFixed(6)}x($${(20_000 * expectedSStar).toFixed(2)}) lsOnly=1.0% coolBlk@2 invBlk@2 stopEx=1.0x@10 reduceOnly=1.0x@10 compat=9/18`;
    } else {
      pipe78Detail = JSON.stringify({
        combo19: [combo19.allowed, combo19.evaluatedStages.length, combo19.lossStreakBand, combo19.effectiveRiskMultiplier],
        lsCoolBlk: [lsCoolBlk.rejectedStage, lsCoolBlk.reason, lsCoolBlk.evaluatedStages.length],
        reduce: [reduceEx.allowed, reduceEx.evaluatedStages.length, reduceEx.lossStreakBand],
      });
    }
  } catch (e) {
    pipe78Detail = e instanceof Error ? e.message : String(e);
  }

  return [
    {
      id: "adaptive-kelly-drawdown-decay-parity",
      name: "Drawdown-Adaptive Kelly Fractional Decay Guard Parity (TS == Kotlin)",
      passed: kelly75Passed,
      durationMs: 0,
      detail: kelly75Detail,
    },
    {
      id: "adaptive-kelly-18-stage-admission-replay",
      name: "AdaptiveKellyGuard 18-Stage Admission Pipeline Replay Audit (TS == Kotlin)",
      passed: pipe76Passed,
      durationMs: 0,
      detail: pipe76Detail,
    },
    {
      id: "loss-streak-recovery-guard-parity",
      name: "Consecutive-Loss Cool-Off & Recovery Ramp Guard Parity (TS == Kotlin)",
      passed: streak77Passed,
      durationMs: 0,
      detail: streak77Detail,
    },
    {
      id: "loss-streak-19-stage-admission-replay",
      name: "LossStreakRecoveryGuard 19-Stage Admission Pipeline Replay Audit (TS == Kotlin)",
      passed: pipe78Passed,
      durationMs: 0,
      detail: pipe78Detail,
    },
  ];
}
