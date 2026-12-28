/**
 * Wave 77 deterministic cross-platform risk-sizing parity checks (Checks 75+)
 * wired via `scripts/chaos/wave67-checks.ts`.
 */
import { evaluateAdaptiveKellyDecay } from "../../packages/llm-router/src/index.js";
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
  ];
}
