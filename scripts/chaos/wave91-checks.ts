/**
 * Wave 91 deterministic cross-platform risk-sizing parity checks (Checks 101-102).
 * Wired via `runWave88ParityChecks()` (Wave 91, Cycle 516–517).
 */
import {
  evaluateDrawdownVelocityGuard,
  evaluatePreTradeAdmission,
  evaluateTailCvarGuard,
} from "../../packages/llm-router/src/index.js";
import type { ChaosCheckEntry } from "./replay-checks.js";
import { runWave93ParityChecks } from "./wave93-checks.js";

export async function runWave91ParityChecks(): Promise<ChaosCheckEntry[]> {
  // Check 101: Tail-Risk CVaR / Expected-Shortfall Sizing Guard Parity (TS == Kotlin)
  let tc101Passed = false;
  let tc101Detail = "";
  try {
    const warmup = evaluateTailCvarGuard({ returnsPct: [-8.0, 1.0, 0.5], baseRiskMultiplier: 0.8 });
    const clear3 = evaluateTailCvarGuard({ returnsPct: [1.0, -3.0, 0.5, 1.2, -1.0], baseRiskMultiplier: 0.8 });
    const taper4 = evaluateTailCvarGuard({ returnsPct: [1.0, -4.0, 0.5, 1.2, -1.0], baseRiskMultiplier: 0.8 });
    const block6 = evaluateTailCvarGuard({ returnsPct: [1.0, -6.0, 0.5, 1.2, -1.0], baseRiskMultiplier: 0.8 });
    const capped = evaluateTailCvarGuard({ returnsPct: [1.0, -4.0, 0.5, 1.2, -1.0], taperScale: 1.8 });
    const invRet = evaluateTailCvarGuard({ returnsPct: [1.0, Number.NaN, 0.5, 1.2, -1.0] });
    const invConf = evaluateTailCvarGuard({ returnsPct: [1.0, -2.0, 0.5, 1.2, -1.0], confidence: 1.0 });
    const invBounds = evaluateTailCvarGuard({ returnsPct: [1.0, -2.0, 0.5, 1.2, -1.0], taperCvarPct: 6.0, blockCvarPct: 5.0 });
    const reduceEx = evaluateTailCvarGuard({ returnsPct: [Number.NaN], isReduceOnly: true });
    const stopEx = evaluateTailCvarGuard({ returnsPct: [-9.0, -8.0, -7.0, -6.0, -5.0], isStopExit: true });
    if (
      warmup.allowed && warmup.band === "CVAR_WARMUP" && warmup.reason === null && Math.abs(warmup.riskMultiplier - 0.8) <= 1e-6 &&
      clear3.allowed && clear3.band === "CLEAR_TAIL_CVAR" && clear3.reason === null && clear3.tailCount === 1 && Math.abs(clear3.cvarLossPct - 3.0) <= 1e-6 && Math.abs(clear3.riskMultiplier - 0.8) <= 1e-6 &&
      taper4.allowed && taper4.band === "CVAR_ELEVATED_TAPER_HALF" && taper4.reason === "CVAR_ELEVATED_TAPER" && Math.abs(taper4.cvarLossPct - 4.0) <= 1e-6 && Math.abs(taper4.riskMultiplier - 0.4) <= 1e-6 &&
      !block6.allowed && block6.band === "CVAR_EXTREME_BLOCKED" && block6.reason === "CVAR_EXTREME_BLOCKED" && Math.abs(block6.cvarLossPct - 6.0) <= 1e-6 && block6.riskMultiplier === 0 &&
      capped.allowed && capped.scaleFactor === 1.0 &&
      !invRet.allowed && invRet.band === "INVALID_CVAR_INPUT" &&
      !invConf.allowed && invConf.band === "INVALID_CVAR_INPUT" &&
      !invBounds.allowed && invBounds.band === "INVALID_CVAR_INPUT" &&
      reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band === "EXIT_EXEMPT" && reduceEx.riskMultiplier === 1.0 &&
      stopEx.allowed && stopEx.exemptedExit && stopEx.band === "EXIT_EXEMPT" && stopEx.riskMultiplier === 1.0
    ) {
      tc101Passed = true;
      tc101Detail = "warmup=0.8x clear3%=0.8x taper4%=0.4x blk6%=0x cap1.8->1.0x inv=3xblk exit=1.0x";
    } else {
      tc101Detail = JSON.stringify({ warmup, clear3, taper4, block6 });
    }
  } catch (e) {
    tc101Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 102: TailCvarGuard 31-Stage Admission Pipeline Replay Audit (TS == Kotlin)
  let pipe102Passed = false;
  let pipe102Detail = "";
  try {
    const min = 60_000;
    const hr = 3_600_000;
    const tRollBuf = 1_784_152_320_000;
    const sat1200 = 1_784_376_000_000;
    const ev = (offsetMin: number, dir: "bull" | "bear") => ({ timestampMs: tRollBuf + offsetMin * min, direction: dir });
    const evSat = (offsetMin: number, dir: "bull" | "bear") => ({ timestampMs: sat1200 + offsetMin * min, direction: dir });
    const churnEntry = (offsetMin: number, symbol = "BINANCE:BTCUSDT") => ({ symbol, timestampMs: tRollBuf + offsetMin * min });
    const baseInput = {
      symbol: "BINANCE:BTCUSDT", side: "long" as const, timeframe: "15m",
      entryPrice: 50_000, stopLossPrice: 49_500, takeProfitPrice: 52_000,
      proposedNotionalUsd: 20_000, equity: 100_000, dailyStartEquity: 98_000,
      intradayHighWaterMark: 100_000, baseRiskPerTradePct: 2.0,
      sessionStartMs: tRollBuf - 3_600_000, nowMs: tRollBuf, quoteTimestampMs: tRollBuf - 1_000,
      profitTargetPct: null,
    };
    const tcTaper = { returnsPct: [1.0, -4.0, 0.5, 1.2, -1.0] };
    const tcBlock = { returnsPct: [1.0, -6.0, 0.5, 1.2, -1.0] };
    const tcInvalid = { returnsPct: [Number.NaN] };
    const expectedSStar = (-170 + Math.sqrt(78_900)) / 200;
    const expectedMult30 = 0.01171875 * expectedSStar * 0.5625 * Math.pow(0.5, 11);
    const expectedMult31 = expectedMult30 * 0.5;
    const full30 = {
      ...baseInput,
      macroEvents: [{ kind: "CPI" as const, timestampMs: tRollBuf + 30 * min }],
      rolloverAuction: { assetClass: "fx" as const },
      spreadVelocity: { liveSpreadBps: 6.0, baselineSpreadsBps: [2, 2, 2] },
      regimeFlip: { events: [ev(-40, "bull"), ev(-30, "bear"), ev(-20, "bull"), ev(-10, "bear")] },
      volTarget: { realizedAnnualVolPct: 30.0, targetAnnualVolPct: 15.0 },
      portfolioVolBudget: {
        existingPositions: [{ symbol: "BTCUSDT", side: "long" as const, notionalUsd: 20_000, annualVolPct: 50.0 }],
        candidate: { symbol: "ETHUSDT", side: "long" as const, notionalUsd: 20_000, annualVolPct: 50.0 },
      },
      adaptiveKelly: { winRate: 0.55, payoffRatio: 1.8, closedTrades: 20, drawdownPct: 5.0 },
      lossStreak: { closedTradePnls: [50, -10, 0, -20, -5] },
      weekendGap: {},
      slippageBudget: { entrySlippageBps: 15, exitSlippageBps: 15, expectedTpEdgeBps: 100, roundTripFeeBps: 4 },
      marginBuffer: { postOrderMarginUsedUsd: 65_000, liquidationPrice: 48_000 },
      signalFreshness: { signalTimestampMs: tRollBuf - 180_000 },
      profitLock: { intradayPeakEquity: 100_500 },
      orderChurn: { recentEntries: [churnEntry(-50), churnEntry(-40), churnEntry(-20), churnEntry(-10)] },
      positionHold: { openPositions: [{ symbol: "BINANCE:BTCUSDT", side: "long" as const, openedAtMs: tRollBuf - 60 * hr }] },
      atrShock: { currentAtr: 275, baselineAtrs: [120, 90, 140, 100] },
      directionalBeta: { existingPositions: [{ notionalUsd: 100_000, side: "long" as const, beta: 1.0 }], candidateNotionalUsd: 25_000, candidateSide: "long" as const, candidateBeta: 2.0 },
      volumeParticipation: { rollingBarDollarVolumeUsd: 600_000 },
      sectorCluster: { activeCluster: "CRYPTO_MAJOR", existingPositions: [{ cluster: "CRYPTO_MAJOR", notionalUsd: 30_000 }] },
      carryCost: { assetClass: "crypto" as const, side: "long" as const, expectedHoldHours: 24, expectedTpBps: 80, fundingRateBpsPer8h: 5 },
      depthImpact: { tier: "TIER_3" as const, orderNotionalUsd: 20_000, topOfBookDepthUsd: 100_000, autoCapToMaxDepth: true },
    };
    const combo31 = evaluatePreTradeAdmission({ ...full30, tailCvar: tcTaper });
    const combo30NoTc = evaluatePreTradeAdmission(full30);
    const tcOnly = evaluatePreTradeAdmission({ ...baseInput, tailCvar: tcTaper });
    const tcBlk = evaluatePreTradeAdmission({ ...baseInput, tailCvar: tcBlock });
    const tcInvBlk = evaluatePreTradeAdmission({ ...baseInput, tailCvar: tcInvalid });
    const stopEx = evaluatePreTradeAdmission({ ...baseInput, tailCvar: tcInvalid, isStopExit: true });
    const reduceEx = evaluatePreTradeAdmission({
      ...baseInput, symbol: "OANDA:EURUSD", sessionStartMs: sat1200 - 3_600_000, nowMs: sat1200, quoteTimestampMs: sat1200 - 1_000,
      macroEvents: [{ kind: "FOMC", timestampMs: sat1200 }], rolloverAuction: { assetClass: "fx" },
      spreadVelocity: { liveSpreadBps: 10.0, baselineSpreadsBps: [2, 2, 2] },
      regimeFlip: { events: [evSat(-40, "bull"), evSat(-35, "bear"), evSat(-25, "bull"), evSat(-18, "bear"), evSat(-12, "bull"), evSat(-5, "bear")] },
      volTarget: { realizedAnnualVolPct: -5.0 },
      portfolioVolBudget: { existingPositions: [], candidate: { symbol: "ETHUSDT", side: "long", notionalUsd: 10_000, annualVolPct: -5.0 } },
      adaptiveKelly: { winRate: 1.2, payoffRatio: 2.0, closedTrades: 15, drawdownPct: 0.0 },
      lossStreak: { closedTradePnls: [10, Number.NaN] }, weekendGap: {},
      slippageBudget: { entrySlippageBps: Number.NaN, exitSlippageBps: 5, expectedTpEdgeBps: 100 },
      marginBuffer: { postOrderMarginUsedUsd: Number.NaN, liquidationPrice: 48_000 },
      signalFreshness: { signalTimestampMs: Number.NaN }, profitLock: { intradayPeakEquity: Number.NaN },
      orderChurn: { recentEntries: [{ symbol: "BINANCE:BTCUSDT", timestampMs: Number.NaN }] },
      positionHold: { openPositions: [{ symbol: "BINANCE:BTCUSDT", side: "long", openedAtMs: Number.NaN }] },
      atrShock: { currentAtr: Number.NaN, baselineAtrs: [100, 100, 100] },
      directionalBeta: { existingPositions: [{ notionalUsd: 10_000, side: "long", beta: Number.NaN }], candidateNotionalUsd: 10_000, candidateSide: "long" },
      volumeParticipation: { rollingBarDollarVolumeUsd: 0 }, sectorCluster: { activeCluster: "   ", existingPositions: [] },
      tailCvar: tcInvalid,
      carryCost: { assetClass: "fx", side: "long", expectedHoldHours: 24, expectedTpBps: 25, overnightSwapBpsPerNight: 4, isTripleSwapDay: true },
      depthImpact: { tier: "TIER_3", orderNotionalUsd: 20_000, topOfBookDepthUsd: 0 },
      isReduceOnly: true,
    });
    const legacy9 = evaluatePreTradeAdmission(baseInput);
    if (
      combo31.allowed && combo31.evaluatedStages.length === 31 && combo31.tailCvarBand === "CVAR_ELEVATED_TAPER_HALF" &&
      Math.abs(combo31.finalOrderNotionalUsd - 20_000 * expectedSStar) <= 1e-6 &&
      Math.abs(combo31.effectiveRiskMultiplier - expectedMult31) <= 1e-6 &&
      Math.abs(combo31.effectiveRiskPerTradePct - 2.0 * expectedMult31) <= 1e-6 &&
      combo30NoTc.allowed && combo30NoTc.evaluatedStages.length === 30 && combo30NoTc.tailCvarBand === null &&
      Math.abs(combo30NoTc.effectiveRiskMultiplier - expectedMult30) <= 1e-6 &&
      tcOnly.allowed && tcOnly.evaluatedStages.length === 10 && tcOnly.tailCvarBand === "CVAR_ELEVATED_TAPER_HALF" && Math.abs(tcOnly.effectiveRiskPerTradePct - 1.0) <= 1e-6 &&
      !tcBlk.allowed && tcBlk.rejectedStage === "TAIL_CVAR" && tcBlk.reason === "CVAR_EXTREME_BLOCKED" && tcBlk.evaluatedStages.length === 2 && tcBlk.finalOrderNotionalUsd === 0 &&
      !tcInvBlk.allowed && tcInvBlk.rejectedStage === "TAIL_CVAR" && tcInvBlk.reason === "INVALID_CVAR_PARAMS" && tcInvBlk.evaluatedStages.length === 2 &&
      stopEx.allowed && stopEx.evaluatedStages.length === 10 && stopEx.tailCvarBand === "EXIT_EXEMPT" && stopEx.effectiveRiskMultiplier === 1.0 &&
      reduceEx.allowed && reduceEx.exemptedReduceOnly && reduceEx.tailCvarBand === "EXIT_EXEMPT" && reduceEx.carryBand === null && reduceEx.depthImpactBand === null &&
      reduceEx.effectiveRiskMultiplier === 1.0 && reduceEx.finalOrderNotionalUsd === 20_000 && reduceEx.evaluatedStages.length === 22 &&
      legacy9.allowed && legacy9.evaluatedStages.length === 9 && legacy9.tailCvarBand === null
    ) {
      pipe102Passed = true;
      pipe102Detail = `combo31=${expectedMult31.toFixed(6)}x($${(20_000 * expectedSStar).toFixed(2)}) tcOnly=1.0%@10 blk/inv=blk@2 stopEx=1.0x@10 reduceOnly=1.0x@22 compat=9/30`;
    } else {
      pipe102Detail = JSON.stringify({ combo31: combo31.evaluatedStages.length, tcBlk: tcBlk.reason, reduce: reduceEx.evaluatedStages.length });
    }
  } catch (e) {
    pipe102Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 103: Intraday Drawdown-Velocity & Equity-Slope Shock Guard Parity (TS == Kotlin)
  let dv103Passed = false;
  let dv103Detail = "";
  try {
    const clear = evaluateDrawdownVelocityGuard({ peakEquity: 100_000, currentEquity: 97_000, elapsedHours: 2.0, baseRiskMultiplier: 0.8 });
    const profit = evaluateDrawdownVelocityGuard({ peakEquity: 100_000, currentEquity: 102_500, elapsedHours: 1.0 });
    const taper = evaluateDrawdownVelocityGuard({ peakEquity: 100_000, currentEquity: 96_000, elapsedHours: 2.0, baseRiskMultiplier: 0.8 });
    const blocked = evaluateDrawdownVelocityGuard({ peakEquity: 100_000, currentEquity: 93_000, elapsedHours: 2.0, baseRiskMultiplier: 0.8 });
    const capped = evaluateDrawdownVelocityGuard({ peakEquity: 100_000, currentEquity: 96_000, elapsedHours: 2.0, taperScale: 1.8 });
    const invPeak = evaluateDrawdownVelocityGuard({ peakEquity: 0, currentEquity: 90_000, elapsedHours: 1.0 });
    const invWin = evaluateDrawdownVelocityGuard({ peakEquity: 100_000, currentEquity: 98_000, elapsedHours: 0 });
    const invBounds = evaluateDrawdownVelocityGuard({ peakEquity: 100_000, currentEquity: 98_000, elapsedHours: 1.0, taperPctPerHour: 4.0, blockPctPerHour: 3.0 });
    const reduceEx = evaluateDrawdownVelocityGuard({ peakEquity: Number.NaN, currentEquity: -1, elapsedHours: 0, isReduceOnly: true });
    const stopEx = evaluateDrawdownVelocityGuard({ peakEquity: 100_000, currentEquity: 80_000, elapsedHours: 0.5, isStopExit: true });
    if (
      clear.allowed && clear.band === "CLEAR_DD_VELOCITY" && clear.reason === null && Math.abs(clear.drawdownPct - 3.0) <= 1e-6 && Math.abs(clear.velocityPctPerHour - 1.5) <= 1e-6 && Math.abs(clear.riskMultiplier - 0.8) <= 1e-6 &&
      profit.allowed && profit.band === "CLEAR_DD_VELOCITY" && profit.drawdownPct === 0 && profit.velocityPctPerHour === 0 &&
      taper.allowed && taper.band === "DD_VELOCITY_TAPER_HALF" && taper.reason === "DD_VELOCITY_TAPER" && Math.abs(taper.velocityPctPerHour - 2.0) <= 1e-6 && Math.abs(taper.riskMultiplier - 0.4) <= 1e-6 &&
      !blocked.allowed && blocked.band === "DD_VELOCITY_BLOCKED" && blocked.reason === "DD_VELOCITY_BLOCKED" && Math.abs(blocked.velocityPctPerHour - 3.5) <= 1e-6 && blocked.riskMultiplier === 0 &&
      capped.allowed && capped.scaleFactor === 1.0 &&
      !invPeak.allowed && invPeak.band === "INVALID_DD_VELOCITY_INPUT" &&
      !invWin.allowed && invWin.band === "INVALID_DD_VELOCITY_INPUT" &&
      !invBounds.allowed && invBounds.band === "INVALID_DD_VELOCITY_INPUT" &&
      reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band === "EXIT_EXEMPT" && reduceEx.riskMultiplier === 1.0 &&
      stopEx.allowed && stopEx.exemptedExit && stopEx.band === "EXIT_EXEMPT" && stopEx.riskMultiplier === 1.0
    ) {
      dv103Passed = true;
      dv103Detail = "clear1.5%/h=0.8x profit=0% taper2%/h=0.4x blk3.5%/h=0x cap1.8->1.0x inv=3xblk exit=1.0x";
    } else {
      dv103Detail = JSON.stringify({ clear, taper, blocked });
    }
  } catch (e) {
    dv103Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 104: DrawdownVelocityGuard 32-Stage Admission Pipeline Replay Audit (TS == Kotlin)
  let pipe104Passed = false;
  let pipe104Detail = "";
  try {
    const min = 60_000;
    const hr = 3_600_000;
    const tRollBuf = 1_784_152_320_000;
    const sat1200 = 1_784_376_000_000;
    const ev = (offsetMin: number, dir: "bull" | "bear") => ({ timestampMs: tRollBuf + offsetMin * min, direction: dir });
    const evSat = (offsetMin: number, dir: "bull" | "bear") => ({ timestampMs: sat1200 + offsetMin * min, direction: dir });
    const churnEntry = (offsetMin: number, symbol = "BINANCE:BTCUSDT") => ({ symbol, timestampMs: tRollBuf + offsetMin * min });
    const baseInput = {
      symbol: "BINANCE:BTCUSDT", side: "long" as const, timeframe: "15m",
      entryPrice: 50_000, stopLossPrice: 49_500, takeProfitPrice: 52_000,
      proposedNotionalUsd: 20_000, equity: 100_000, dailyStartEquity: 98_000,
      intradayHighWaterMark: 100_000, baseRiskPerTradePct: 2.0,
      sessionStartMs: tRollBuf - 3_600_000, nowMs: tRollBuf, quoteTimestampMs: tRollBuf - 1_000,
      profitTargetPct: null,
    };
    const dvTaper = { peakEquity: 100_000, currentEquity: 96_000, elapsedHours: 2.0 };
    const dvBlock = { peakEquity: 100_000, currentEquity: 93_000, elapsedHours: 2.0 };
    const dvInvalid = { peakEquity: 0, currentEquity: 90_000, elapsedHours: 1.0 };
    const expectedSStar = (-170 + Math.sqrt(78_900)) / 200;
    const expectedMult31 = 0.01171875 * expectedSStar * 0.5625 * Math.pow(0.5, 12);
    const expectedMult32 = expectedMult31 * 0.5;
    const full31 = {
      ...baseInput,
      macroEvents: [{ kind: "CPI" as const, timestampMs: tRollBuf + 30 * min }],
      rolloverAuction: { assetClass: "fx" as const },
      spreadVelocity: { liveSpreadBps: 6.0, baselineSpreadsBps: [2, 2, 2] },
      regimeFlip: { events: [ev(-40, "bull"), ev(-30, "bear"), ev(-20, "bull"), ev(-10, "bear")] },
      volTarget: { realizedAnnualVolPct: 30.0, targetAnnualVolPct: 15.0 },
      portfolioVolBudget: {
        existingPositions: [{ symbol: "BTCUSDT", side: "long" as const, notionalUsd: 20_000, annualVolPct: 50.0 }],
        candidate: { symbol: "ETHUSDT", side: "long" as const, notionalUsd: 20_000, annualVolPct: 50.0 },
      },
      adaptiveKelly: { winRate: 0.55, payoffRatio: 1.8, closedTrades: 20, drawdownPct: 5.0 },
      lossStreak: { closedTradePnls: [50, -10, 0, -20, -5] },
      weekendGap: {},
      slippageBudget: { entrySlippageBps: 15, exitSlippageBps: 15, expectedTpEdgeBps: 100, roundTripFeeBps: 4 },
      marginBuffer: { postOrderMarginUsedUsd: 65_000, liquidationPrice: 48_000 },
      signalFreshness: { signalTimestampMs: tRollBuf - 180_000 },
      profitLock: { intradayPeakEquity: 100_500 },
      orderChurn: { recentEntries: [churnEntry(-50), churnEntry(-40), churnEntry(-20), churnEntry(-10)] },
      positionHold: { openPositions: [{ symbol: "BINANCE:BTCUSDT", side: "long" as const, openedAtMs: tRollBuf - 60 * hr }] },
      atrShock: { currentAtr: 275, baselineAtrs: [120, 90, 140, 100] },
      directionalBeta: { existingPositions: [{ notionalUsd: 100_000, side: "long" as const, beta: 1.0 }], candidateNotionalUsd: 25_000, candidateSide: "long" as const, candidateBeta: 2.0 },
      volumeParticipation: { rollingBarDollarVolumeUsd: 600_000 },
      sectorCluster: { activeCluster: "CRYPTO_MAJOR", existingPositions: [{ cluster: "CRYPTO_MAJOR", notionalUsd: 30_000 }] },
      tailCvar: { returnsPct: [1.0, -4.0, 0.5, 1.2, -1.0] },
      carryCost: { assetClass: "crypto" as const, side: "long" as const, expectedHoldHours: 24, expectedTpBps: 80, fundingRateBpsPer8h: 5 },
      depthImpact: { tier: "TIER_3" as const, orderNotionalUsd: 20_000, topOfBookDepthUsd: 100_000, autoCapToMaxDepth: true },
    };
    const combo32 = evaluatePreTradeAdmission({ ...full31, drawdownVelocity: dvTaper });
    const combo31NoDv = evaluatePreTradeAdmission(full31);
    const dvOnly = evaluatePreTradeAdmission({ ...baseInput, drawdownVelocity: dvTaper });
    const dvBlk = evaluatePreTradeAdmission({ ...baseInput, drawdownVelocity: dvBlock });
    const dvInvBlk = evaluatePreTradeAdmission({ ...baseInput, drawdownVelocity: dvInvalid });
    const stopEx = evaluatePreTradeAdmission({ ...baseInput, drawdownVelocity: dvInvalid, isStopExit: true });
    const reduceEx = evaluatePreTradeAdmission({
      ...baseInput, symbol: "OANDA:EURUSD", sessionStartMs: sat1200 - 3_600_000, nowMs: sat1200, quoteTimestampMs: sat1200 - 1_000,
      macroEvents: [{ kind: "FOMC", timestampMs: sat1200 }], rolloverAuction: { assetClass: "fx" },
      spreadVelocity: { liveSpreadBps: 10.0, baselineSpreadsBps: [2, 2, 2] },
      regimeFlip: { events: [evSat(-40, "bull"), evSat(-35, "bear"), evSat(-25, "bull"), evSat(-18, "bear"), evSat(-12, "bull"), evSat(-5, "bear")] },
      volTarget: { realizedAnnualVolPct: -5.0 },
      portfolioVolBudget: { existingPositions: [], candidate: { symbol: "ETHUSDT", side: "long", notionalUsd: 10_000, annualVolPct: -5.0 } },
      adaptiveKelly: { winRate: 1.2, payoffRatio: 2.0, closedTrades: 15, drawdownPct: 0.0 },
      lossStreak: { closedTradePnls: [10, Number.NaN] }, weekendGap: {},
      slippageBudget: { entrySlippageBps: Number.NaN, exitSlippageBps: 5, expectedTpEdgeBps: 100 },
      marginBuffer: { postOrderMarginUsedUsd: Number.NaN, liquidationPrice: 48_000 },
      signalFreshness: { signalTimestampMs: Number.NaN }, profitLock: { intradayPeakEquity: Number.NaN },
      orderChurn: { recentEntries: [{ symbol: "BINANCE:BTCUSDT", timestampMs: Number.NaN }] },
      positionHold: { openPositions: [{ symbol: "BINANCE:BTCUSDT", side: "long", openedAtMs: Number.NaN }] },
      atrShock: { currentAtr: Number.NaN, baselineAtrs: [100, 100, 100] },
      directionalBeta: { existingPositions: [{ notionalUsd: 10_000, side: "long", beta: Number.NaN }], candidateNotionalUsd: 10_000, candidateSide: "long" },
      volumeParticipation: { rollingBarDollarVolumeUsd: 0 }, sectorCluster: { activeCluster: "   ", existingPositions: [] },
      tailCvar: { returnsPct: [Number.NaN] }, drawdownVelocity: dvInvalid,
      carryCost: { assetClass: "fx", side: "long", expectedHoldHours: 24, expectedTpBps: 25, overnightSwapBpsPerNight: 4, isTripleSwapDay: true },
      depthImpact: { tier: "TIER_3", orderNotionalUsd: 20_000, topOfBookDepthUsd: 0 },
      isReduceOnly: true,
    });
    const legacy9 = evaluatePreTradeAdmission(baseInput);
    if (
      combo32.allowed && combo32.evaluatedStages.length === 32 && combo32.drawdownVelocityBand === "DD_VELOCITY_TAPER_HALF" &&
      Math.abs(combo32.finalOrderNotionalUsd - 20_000 * expectedSStar) <= 1e-6 &&
      Math.abs(combo32.effectiveRiskMultiplier - expectedMult32) <= 1e-6 &&
      Math.abs(combo32.effectiveRiskPerTradePct - 2.0 * expectedMult32) <= 1e-6 &&
      combo31NoDv.allowed && combo31NoDv.evaluatedStages.length === 31 && combo31NoDv.drawdownVelocityBand === null &&
      Math.abs(combo31NoDv.effectiveRiskMultiplier - expectedMult31) <= 1e-6 &&
      dvOnly.allowed && dvOnly.evaluatedStages.length === 10 && dvOnly.drawdownVelocityBand === "DD_VELOCITY_TAPER_HALF" && Math.abs(dvOnly.effectiveRiskPerTradePct - 1.0) <= 1e-6 &&
      !dvBlk.allowed && dvBlk.rejectedStage === "DRAWDOWN_VELOCITY" && dvBlk.reason === "DD_VELOCITY_BLOCKED" && dvBlk.evaluatedStages.length === 2 && dvBlk.finalOrderNotionalUsd === 0 &&
      !dvInvBlk.allowed && dvInvBlk.rejectedStage === "DRAWDOWN_VELOCITY" && dvInvBlk.reason === "INVALID_DD_VELOCITY_PARAMS" && dvInvBlk.evaluatedStages.length === 2 &&
      stopEx.allowed && stopEx.evaluatedStages.length === 10 && stopEx.drawdownVelocityBand === "EXIT_EXEMPT" && stopEx.effectiveRiskMultiplier === 1.0 &&
      reduceEx.allowed && reduceEx.exemptedReduceOnly && reduceEx.drawdownVelocityBand === "EXIT_EXEMPT" && reduceEx.carryBand === null && reduceEx.depthImpactBand === null &&
      reduceEx.effectiveRiskMultiplier === 1.0 && reduceEx.finalOrderNotionalUsd === 20_000 && reduceEx.evaluatedStages.length === 23 &&
      legacy9.allowed && legacy9.evaluatedStages.length === 9 && legacy9.drawdownVelocityBand === null
    ) {
      pipe104Passed = true;
      pipe104Detail = `combo32=${expectedMult32.toFixed(6)}x($${(20_000 * expectedSStar).toFixed(2)}) dvOnly=1.0%@10 blk/inv=blk@2 stopEx=1.0x@10 reduceOnly=1.0x@23 compat=9/31`;
    } else {
      pipe104Detail = JSON.stringify({ combo32: combo32.evaluatedStages.length, dvBlk: dvBlk.reason, reduce: reduceEx.evaluatedStages.length });
    }
  } catch (e) {
    pipe104Detail = e instanceof Error ? e.message : String(e);
  }

  return [
    { id: "tail-cvar-guard-parity", name: "Tail-Risk CVaR / Expected-Shortfall Sizing Guard Parity (TS == Kotlin)", passed: tc101Passed, durationMs: 0, detail: tc101Detail },
    { id: "tail-cvar-31-stage-admission-replay", name: "TailCvarGuard 31-Stage Admission Pipeline Replay Audit (TS == Kotlin)", passed: pipe102Passed, durationMs: 0, detail: pipe102Detail },
    { id: "drawdown-velocity-guard-parity", name: "Intraday Drawdown-Velocity & Equity-Slope Shock Guard Parity (TS == Kotlin)", passed: dv103Passed, durationMs: 0, detail: dv103Detail },
    { id: "drawdown-velocity-32-stage-admission-replay", name: "DrawdownVelocityGuard 32-Stage Admission Pipeline Replay Audit (TS == Kotlin)", passed: pipe104Passed, durationMs: 0, detail: pipe104Detail },
    ...(await runWave93ParityChecks()),
  ];
}
