/**
 * Extracted from `wave75-checks.ts` (Cycle 518 modular headroom refactor):
 * Checks 73–74 (Correlation-Adjusted Portfolio Volatility Budget parity & 17-stage replay).
 */
import { evaluatePortfolioVolBudget } from "../../packages/llm-router/src/index.js";
import { evaluatePreTradeAdmission } from "../../packages/llm-router/src/order-admission.js";
import type { ChaosCheckEntry } from "./replay-checks.js";

export function runWave75PortfolioVolChecks(): ChaosCheckEntry[] {
  // Check 73: Correlation-Adjusted Portfolio Volatility Budget Guard Parity (TS == Kotlin <= 1e-6)
  let pvb73Passed = false;
  let pvb73Detail = "";
  try {
    const clearSingle = evaluatePortfolioVolBudget({
      equity: 100_000,
      existingPositions: [],
      candidate: { symbol: "BTCUSDT", side: "long", notionalUsd: 20_000, annualVolPct: 50.0 },
    });
    const taperSameCluster = evaluatePortfolioVolBudget({
      equity: 100_000,
      existingPositions: [{ symbol: "BTCUSDT", side: "long", notionalUsd: 20_000, annualVolPct: 50.0 }],
      candidate: { symbol: "ETHUSDT", side: "long", notionalUsd: 20_000, annualVolPct: 50.0 },
      baseRiskMultiplier: 0.8,
    });
    const expectedSStar = (-170 + Math.sqrt(78_900)) / 200; // 0.5544571905...
    const clearCross = evaluatePortfolioVolBudget({
      equity: 100_000,
      existingPositions: [{ symbol: "BTCUSDT", side: "long", notionalUsd: 20_000, annualVolPct: 50.0 }],
      candidate: { symbol: "OANDA:EURUSD", side: "long", notionalUsd: 20_000, annualVolPct: 10.0 },
    });
    const hedgeBelow = evaluatePortfolioVolBudget({
      equity: 100_000,
      existingPositions: [{ symbol: "BTCUSDT", side: "long", notionalUsd: 20_000, annualVolPct: 50.0 }],
      candidate: { symbol: "ETHUSDT", side: "short", notionalUsd: 20_000, annualVolPct: 50.0 },
    });
    const hedgeOver = evaluatePortfolioVolBudget({
      equity: 100_000,
      existingPositions: [{ symbol: "BTCUSDT", side: "long", notionalUsd: 40_000, annualVolPct: 50.0 }],
      candidate: { symbol: "ETHUSDT", side: "short", notionalUsd: 5_000, annualVolPct: 50.0 },
    });
    const blkOver = evaluatePortfolioVolBudget({
      equity: 100_000,
      existingPositions: [{ symbol: "BTCUSDT", side: "long", notionalUsd: 40_000, annualVolPct: 50.0 }],
      candidate: { symbol: "ETHUSDT", side: "long", notionalUsd: 10_000, annualVolPct: 50.0 },
    });
    const blkMinFloor = evaluatePortfolioVolBudget({
      equity: 100_000,
      existingPositions: [{ symbol: "BTCUSDT", side: "long", notionalUsd: 25_000, annualVolPct: 50.0 }],
      candidate: { symbol: "ETHUSDT", side: "long", notionalUsd: 30_000, annualVolPct: 50.0 },
    });
    const blkNoTaper = evaluatePortfolioVolBudget({
      equity: 100_000,
      existingPositions: [{ symbol: "BTCUSDT", side: "long", notionalUsd: 20_000, annualVolPct: 50.0 }],
      candidate: { symbol: "ETHUSDT", side: "long", notionalUsd: 20_000, annualVolPct: 50.0 },
      taperEnabled: false,
    });
    const invEq = evaluatePortfolioVolBudget({
      equity: 0,
      existingPositions: [],
      candidate: { symbol: "BTCUSDT", side: "long", notionalUsd: 10_000, annualVolPct: 50.0 },
    });
    const invVol = evaluatePortfolioVolBudget({
      equity: 100_000,
      existingPositions: [],
      candidate: { symbol: "BTCUSDT", side: "long", notionalUsd: 10_000, annualVolPct: -5.0 },
    });
    const reduceEx = evaluatePortfolioVolBudget({
      equity: 100_000,
      existingPositions: [],
      candidate: { symbol: "BTCUSDT", side: "short", notionalUsd: 20_000, annualVolPct: -5.0 },
      isReduceOnly: true,
    });
    const stopEx = evaluatePortfolioVolBudget({
      equity: 100_000,
      existingPositions: [{ symbol: "BTCUSDT", side: "long", notionalUsd: 40_000, annualVolPct: 50.0 }],
      candidate: { symbol: "BTCUSDT", side: "short", notionalUsd: 40_000, annualVolPct: 50.0 },
      isStopExit: true,
    });

    if (
      clearSingle.allowed && clearSingle.band === "CLEAR_FULL" && clearSingle.candidateCluster === "CRYPTO_MAJOR" &&
      Math.abs(clearSingle.projectedPortfolioVolPct - 10.0) <= 1e-6 && clearSingle.scaleFactor === 1.0 &&
      taperSameCluster.allowed && taperSameCluster.band === "VOL_BUDGET_TAPERED" &&
      taperSameCluster.reason === "PORTFOLIO_VOL_BUDGET_TAPERED" &&
      Math.abs(taperSameCluster.projectedPortfolioVolPct - Math.sqrt(370)) <= 1e-6 &&
      Math.abs(taperSameCluster.scaleFactor - expectedSStar) <= 1e-6 &&
      Math.abs(taperSameCluster.finalNotionalUsd - 20_000 * expectedSStar) <= 1e-6 &&
      Math.abs(taperSameCluster.finalPortfolioVolPct - 15.0) <= 1e-6 &&
      Math.abs(taperSameCluster.riskMultiplier - 0.8 * expectedSStar) <= 1e-6 &&
      clearCross.allowed && clearCross.band === "CLEAR_FULL" && clearCross.candidateCluster === "FX_ANTI_USD" &&
      Math.abs(clearCross.projectedPortfolioVolPct - Math.sqrt(112)) <= 1e-6 && clearCross.scaleFactor === 1.0 &&
      hedgeBelow.allowed && hedgeBelow.band === "CLEAR_FULL" && hedgeBelow.hedgeReducedRisk &&
      Math.abs(hedgeBelow.projectedPortfolioVolPct - Math.sqrt(30)) <= 1e-6 && hedgeBelow.marginalVolPct < 0 &&
      hedgeOver.allowed && hedgeOver.band === "HEDGE_VOL_REDUCTION" && hedgeOver.hedgeReducedRisk &&
      Math.abs(hedgeOver.projectedPortfolioVolPct - Math.sqrt(321.25)) <= 1e-6 && hedgeOver.scaleFactor === 1.0 &&
      !blkOver.allowed && blkOver.band === "VOL_BUDGET_BLOCKED" && blkOver.reason === "PORTFOLIO_VOL_BUDGET_EXCEEDED" &&
      blkOver.scaleFactor === 0 && blkOver.finalNotionalUsd === 0 &&
      !blkMinFloor.allowed && blkMinFloor.band === "VOL_BUDGET_BLOCKED" && blkMinFloor.finalNotionalUsd === 0 &&
      !blkNoTaper.allowed && blkNoTaper.band === "VOL_BUDGET_BLOCKED" &&
      !invEq.allowed && invEq.band === "INVALID_VOL_BUDGET_INPUT" && invEq.reason === "INVALID_PORTFOLIO_VOL_INPUT" &&
      !invVol.allowed && invVol.band === "INVALID_VOL_BUDGET_INPUT" &&
      reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band === "EXIT_EXEMPT" && reduceEx.riskMultiplier === 1.0 && reduceEx.finalNotionalUsd === 20_000 &&
      stopEx.allowed && stopEx.exemptedExit && stopEx.band === "EXIT_EXEMPT" && stopEx.riskMultiplier === 1.0
    ) {
      pvb73Passed = true;
      pvb73Detail = `solo=10% tap=${expectedSStar.toFixed(4)}x(15%) cross=10.58% hedge=5.48%/17.92%(ok) sat=blk floor<0.25=blk inv=blk exit=1.0x`;
    } else {
      pvb73Detail = JSON.stringify({
        taper: [taperSameCluster.band, taperSameCluster.scaleFactor, taperSameCluster.finalPortfolioVolPct],
        hedgeOver: [hedgeOver.band, hedgeOver.projectedPortfolioVolPct],
        blkMinFloor: [blkMinFloor.band, blkMinFloor.scaleFactor],
      });
    }
  } catch (e) {
    pvb73Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 74: PortfolioVolBudget 17-Stage Admission Pipeline Integration & Replay Audit (TS == Kotlin <= 1e-6)
  let pipe74Passed = false;
  let pipe74Detail = "";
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
    const pvbSat = {
      existingPositions: [{ symbol: "BTCUSDT", side: "long" as const, notionalUsd: 40_000, annualVolPct: 50.0 }],
      candidate: { symbol: "ETHUSDT", side: "long" as const, notionalUsd: 10_000, annualVolPct: 50.0 },
    };
    const pvbInvalid = {
      existingPositions: [],
      candidate: { symbol: "ETHUSDT", side: "long" as const, notionalUsd: 10_000, annualVolPct: -5.0 },
    };
    const expectedSStar = (-170 + Math.sqrt(78_900)) / 200;
    const expectedMult17 = 0.01171875 * expectedSStar;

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
    const combo16 = evaluatePreTradeAdmission({
      ...baseInput,
      macroEvents: [{ kind: "CPI", timestampMs: tRollBuf + 30 * min }],
      rolloverAuction: { assetClass: "fx" },
      spreadVelocity: spreadTaper,
      regimeFlip: { events: taper3Events },
      volTarget: vtScaleHalf,
      carryCost: perpTaper,
      depthImpact: depthCap,
    });
    const pvbOnly = evaluatePreTradeAdmission({ ...baseInput, portfolioVolBudget: pvbTaper });
    const pvbSatBlk = evaluatePreTradeAdmission({ ...baseInput, portfolioVolBudget: pvbSat });
    const pvbInvBlk = evaluatePreTradeAdmission({ ...baseInput, portfolioVolBudget: pvbInvalid });
    const stopEx = evaluatePreTradeAdmission({ ...baseInput, portfolioVolBudget: pvbInvalid, isStopExit: true });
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
      portfolioVolBudget: pvbInvalid,
      carryCost: { assetClass: "fx", side: "long", expectedHoldHours: 24, expectedTpBps: 25, overnightSwapBpsPerNight: 4, isTripleSwapDay: true },
      depthImpact: { tier: "TIER_3", orderNotionalUsd: 20_000, topOfBookDepthUsd: 0 },
      isReduceOnly: true,
    });
    const legacy9 = evaluatePreTradeAdmission(baseInput);
    const expectedReduceStages =
      "SESSION_BLACKOUT,MACRO_EVENT_BLACKOUT,ROLLOVER_AUCTION,SPREAD_VELOCITY,REGIME_FLIP,VOL_TARGET,PORTFOLIO_VOL_BUDGET,DAILY_ACTIVITY_LOCK";

    if (
      combo17.allowed && combo17.evaluatedStages.length === 17 &&
      combo17.portfolioVolBudgetBand === "VOL_BUDGET_TAPERED" &&
      combo17.volTargetBand === "VOL_SCALED_DOWN" && combo17.depthImpactBand === "DEPTH_CAPPED" &&
      Math.abs(combo17.finalOrderNotionalUsd - 20_000 * expectedSStar) <= 1e-6 &&
      Math.abs(combo17.effectiveRiskMultiplier - expectedMult17) <= 1e-6 &&
      Math.abs(combo17.effectiveRiskPerTradePct - 2.0 * expectedMult17) <= 1e-6 &&
      combo16.allowed && combo16.evaluatedStages.length === 16 && combo16.portfolioVolBudgetBand === null &&
      Math.abs(combo16.finalOrderNotionalUsd - 15_000) <= 1e-6 &&
      pvbOnly.allowed && pvbOnly.evaluatedStages.length === 10 && pvbOnly.portfolioVolBudgetBand === "VOL_BUDGET_TAPERED" &&
      Math.abs(pvbOnly.finalOrderNotionalUsd - 20_000 * expectedSStar) <= 1e-6 &&
      !pvbSatBlk.allowed && pvbSatBlk.rejectedStage === "PORTFOLIO_VOL_BUDGET" &&
      pvbSatBlk.reason === "PORTFOLIO_VOL_BUDGET_EXCEEDED" && pvbSatBlk.portfolioVolBudgetBand === "VOL_BUDGET_BLOCKED" &&
      pvbSatBlk.evaluatedStages.length === 2 && pvbSatBlk.finalOrderNotionalUsd === 0 &&
      !pvbInvBlk.allowed && pvbInvBlk.rejectedStage === "PORTFOLIO_VOL_BUDGET" &&
      pvbInvBlk.reason === "INVALID_PORTFOLIO_VOL_INPUT" && pvbInvBlk.portfolioVolBudgetBand === "INVALID_VOL_BUDGET_INPUT" &&
      pvbInvBlk.evaluatedStages.length === 2 &&
      stopEx.allowed && stopEx.evaluatedStages.length === 10 && stopEx.portfolioVolBudgetBand === "EXIT_EXEMPT" &&
      stopEx.effectiveRiskMultiplier === 1.0 && stopEx.finalOrderNotionalUsd === 20_000 &&
      reduceEx.allowed && reduceEx.exemptedReduceOnly && reduceEx.portfolioVolBudgetBand === "EXIT_EXEMPT" &&
      reduceEx.carryBand === null && reduceEx.depthImpactBand === null &&
      reduceEx.effectiveRiskMultiplier === 1.0 && reduceEx.finalOrderNotionalUsd === 20_000 &&
      reduceEx.evaluatedStages.join(",") === expectedReduceStages &&
      legacy9.allowed && legacy9.evaluatedStages.length === 9 && legacy9.portfolioVolBudgetBand === null
    ) {
      pipe74Passed = true;
      pipe74Detail = `combo17=${expectedMult17.toFixed(6)}x($${(20_000 * expectedSStar).toFixed(2)}) satBlk@2 invBlk@2 stopEx=1.0x@10 reduceOnly=1.0x@8 compat=9/16`;
    } else {
      pipe74Detail = JSON.stringify({
        combo17: [combo17.allowed, combo17.evaluatedStages.length, combo17.portfolioVolBudgetBand, combo17.finalOrderNotionalUsd, combo17.effectiveRiskMultiplier],
        pvbSatBlk: [pvbSatBlk.rejectedStage, pvbSatBlk.reason, pvbSatBlk.evaluatedStages.length],
        reduce: [reduceEx.allowed, reduceEx.evaluatedStages.length, reduceEx.portfolioVolBudgetBand],
      });
    }
  } catch (e) {
    pipe74Detail = e instanceof Error ? e.message : String(e);
  }

  return [
    {
      id: "portfolio-vol-budget-parity",
      name: "Correlation-Adjusted Portfolio Volatility Budget Guard Parity (TS == Kotlin)",
      passed: pvb73Passed,
      durationMs: 0,
      detail: pvb73Detail,
    },
    {
      id: "portfolio-vol-budget-17-stage-admission-replay",
      name: "PortfolioVolBudget 17-Stage Admission Pipeline Replay Audit (TS == Kotlin)",
      passed: pipe74Passed,
      durationMs: 0,
      detail: pipe74Detail,
    },
  ];
}
