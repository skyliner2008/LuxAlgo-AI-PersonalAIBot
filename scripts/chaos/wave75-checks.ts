/**
 * Wave 75 deterministic cross-platform execution & scaling parity checks (Checks 70+)
 * wired via `scripts/chaos/wave67-checks.ts`.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPersistentSimulator } from "../../packages/engines/execution/src/persistent-simulator.js";
import { evaluatePortfolioVolBudget, evaluateVolTargetScaler } from "../../packages/llm-router/src/index.js";
import { evaluatePreTradeAdmission } from "../../packages/llm-router/src/order-admission.js";
import type { ChaosCheckEntry } from "./replay-checks.js";

export async function runWave75ParityChecks(): Promise<ChaosCheckEntry[]> {
  // Check 70: TrailingStopRatchet Paper Execution Integration & OCO SL Sync Replay (TS == Kotlin <= 1e-6)
  let ratchet70Passed = false;
  let ratchet70Detail = "";
  const dir = mkdtempSync(join(tmpdir(), "luxalgo-ratchet-70-"));
  const dbPath = join(dir, "sim.db");
  try {
    const sim = createPersistentSimulator({
      id: "ratchet-70",
      dbPath,
      startingEquity: 100_000,
      defaultFillPrice: 100,
      currency: "USD",
    });
    const entryOrder = await sim.placeOrder({
      clientOrderId: "r70-entry",
      symbol: "BTCUSDT",
      side: "buy",
      type: "market",
      quantity: 1,
      timeInForce: "gtc",
      referencePrice: 100,
      bracket: {
        takeProfitPrice: 115,
        stopLossPrice: 98,
      },
    });
    const initialLegs = (await sim.getOrder(entryOrder.id)).legs ?? [];
    const slInitial = initialLegs.find((l) => l.type === "stop");
    if (!slInitial || Math.abs((slInitial.stopPrice ?? 0) - 98.0) > 1e-6) {
      throw new Error(`Expected initial SL 98.0, got ${slInitial?.stopPrice}`);
    }

    // Step 1: 101.8 (0.9R) -> HOLD, HWM updated to 101.8
    sim.updatePrice("BTCUSDT", 101.8);
    const s1 = sim.applyTrailingRatchet("BTCUSDT", 1.6);
    if (s1.length !== 1 || s1[0]!.action !== "HOLD" || s1[0]!.updated || Math.abs(s1[0]!.nextStopPrice - 98.0) > 1e-6 || Math.abs(s1[0]!.nextHighWaterPrice - 101.8) > 1e-6) {
      throw new Error(`Step 1 mismatch: ${JSON.stringify(s1)}`);
    }

    // Step 2: 102.0 (1.0R) -> BREAKEVEN_LOCK (+8bp = 100.08), parent bracket legs synced
    sim.updatePrice("BTCUSDT", 102.0);
    const s2 = sim.applyTrailingRatchet("BTCUSDT", 1.6);
    const parentAfterBe = await sim.getOrder(entryOrder.id);
    const slLegAfterBe = parentAfterBe.legs?.find((l) => l.id === slInitial.id);
    if (
      s2.length !== 1 || s2[0]!.action !== "BREAKEVEN_LOCK" || !s2[0]!.updated || !s2[0]!.breakevenLocked ||
      Math.abs(s2[0]!.nextStopPrice - 100.08) > 1e-6 ||
      Math.abs((slLegAfterBe?.stopPrice ?? 0) - 100.08) > 1e-6
    ) {
      throw new Error(`Step 2 mismatch: ${JSON.stringify({ s2, slLegAfterBe })}`);
    }

    // Restart persistence check: reopen same SQLite DB and verify 1R anchor + HWM + SL survived
    sim.closeDb();
    const sim2 = createPersistentSimulator({
      id: "ratchet-70",
      dbPath,
      startingEquity: 100_000,
      defaultFillPrice: 100,
      currency: "USD",
    });

    // Step 3: 103.4 (1.7R) -> ATR_TRAIL 2 steps (100.08 + 0.8 = 100.88), parent leg synced
    sim2.updatePrice("BTCUSDT", 103.4);
    const s3 = sim2.applyTrailingRatchet("BTCUSDT", 1.6);
    const parentAfterTrail = await sim2.getOrder(entryOrder.id);
    const slLegAfterTrail = parentAfterTrail.legs?.find((l) => l.id === slInitial.id);
    if (
      s3.length !== 1 || s3[0]!.action !== "ATR_TRAIL" || !s3[0]!.updated ||
      Math.abs(s3[0]!.nextStopPrice - 100.88) > 1e-6 ||
      Math.abs((slLegAfterTrail?.stopPrice ?? 0) - 100.88) > 1e-6
    ) {
      sim2.closeDb();
      throw new Error(`Step 3 mismatch after restart: ${JSON.stringify({ s3, slLegAfterTrail })}`);
    }

    // Step 4: Pullback to 101.5 -> HOLD (non-widening), HWM stays 103.4, position still open
    sim2.updatePrice("BTCUSDT", 101.5);
    const s4 = sim2.applyTrailingRatchet("BTCUSDT", 1.6);
    const openPosMid = await sim2.getPositions();
    if (
      s4.length !== 1 || s4[0]!.action !== "HOLD" || s4[0]!.updated ||
      Math.abs(s4[0]!.nextStopPrice - 100.88) > 1e-6 ||
      Math.abs(s4[0]!.nextHighWaterPrice - 103.4) > 1e-6 ||
      openPosMid.length !== 1
    ) {
      sim2.closeDb();
      throw new Error(`Step 4 mismatch: ${JSON.stringify({ s4, openPosMid })}`);
    }

    // Step 5: Pullback hits ratcheted SL at 100.80 -> SL fills, sibling TP auto-canceled, 0 dust
    const fills = sim2.updatePrice("BTCUSDT", 100.8);
    const endPos = await sim2.getPositions();
    const endOpen = await sim2.listOrders({ status: "open" });
    const endEq = await sim2.getEquity();
    const parentEnd = await sim2.getOrder(entryOrder.id);
    const tpEnd = parentEnd.legs?.find((l) => l.type === "limit");
    sim2.closeDb();

    if (
      fills.length === 1 && fills[0]!.id === slInitial.id &&
      endPos.length === 0 && endOpen.length === 0 &&
      tpEnd?.status === "canceled" &&
      Math.abs(endEq.equity - 100_000.8) <= 1e-6
    ) {
      ratchet70Passed = true;
      ratchet70Detail = `L:98->100.08(BE,sync)->restart->100.88(trail,sync)->pull101.5(HOLD)->fill@100.80 tp=canceled pos=0 open=0 eq=$100000.80`;
    } else {
      ratchet70Detail = JSON.stringify({ fills: fills.length, endPos: endPos.length, endOpen: endOpen.length, tpStatus: tpEnd?.status, eq: endEq.equity });
    }
  } catch (e) {
    ratchet70Detail = e instanceof Error ? e.message : String(e);
  } finally {
    try {
      rmSync(dir, { recursive: true, force: true });
    } catch {
      // ignore Windows cleanup race
    }
  }

  // Check 71: Dynamic Volatility-Target Leverage Scaler Parity (TS == Kotlin <= 1e-6)
  let vol71Passed = false;
  let vol71Detail = "";
  try {
    const calm = evaluateVolTargetScaler({ realizedAnnualVolPct: 10.0, targetAnnualVolPct: 15.0 });
    const exactBnd = evaluateVolTargetScaler({ realizedAnnualVolPct: 15.0, targetAnnualVolPct: 15.0 });
    const scaled = evaluateVolTargetScaler({ realizedAnnualVolPct: 30.0, targetAnnualVolPct: 15.0, baseRiskMultiplier: 0.8 });
    const floored = evaluateVolTargetScaler({ realizedAnnualVolPct: 120.0, targetAnnualVolPct: 15.0, baseRiskMultiplier: 0.8 });
    const maxCap = evaluateVolTargetScaler({ realizedAnnualVolPct: 5.0, targetAnnualVolPct: 15.0, maxScale: 2.5 });
    const fromRet = evaluateVolTargetScaler({
      realizedDailyReturns: [0.02, -0.02, 0.02, -0.02, 0.0, Number.NaN],
      targetAnnualVolPct: 16.0,
      annualizationPeriods: 256.0,
    });
    const warmup = evaluateVolTargetScaler({ realizedDailyReturns: [0.01, -0.01, 0.02] });
    const zeroVol = evaluateVolTargetScaler({ realizedAnnualVolPct: 0.0 });
    const invNeg = evaluateVolTargetScaler({ realizedAnnualVolPct: -5.0 });
    const reduceEx = evaluateVolTargetScaler({ realizedAnnualVolPct: -5.0, baseRiskMultiplier: 0, isReduceOnly: true });
    const stopEx = evaluateVolTargetScaler({ realizedAnnualVolPct: 120.0, isStopExit: true });

    if (
      calm.allowed && calm.band === "CLEAR_FULL" && !calm.scaledDown && Math.abs(calm.rawScale - 1.5) <= 1e-6 && calm.scaleFactor === 1.0 && calm.riskMultiplier === 1.0 &&
      exactBnd.allowed && exactBnd.band === "CLEAR_FULL" && exactBnd.scaleFactor === 1.0 &&
      scaled.allowed && scaled.band === "VOL_SCALED_DOWN" && scaled.scaledDown && !scaled.floorClamped && scaled.reason === "VOL_TARGET_SCALED_DOWN" && Math.abs(scaled.scaleFactor - 0.5) <= 1e-6 && Math.abs(scaled.riskMultiplier - 0.4) <= 1e-6 &&
      floored.allowed && floored.band === "VOL_FLOOR_CLAMPED" && floored.scaledDown && floored.floorClamped && floored.reason === "VOL_TARGET_FLOOR_CLAMPED" && Math.abs(floored.scaleFactor - 0.25) <= 1e-6 && Math.abs(floored.riskMultiplier - 0.2) <= 1e-6 &&
      maxCap.allowed && maxCap.band === "CLEAR_FULL" && maxCap.scaleFactor === 1.0 &&
      fromRet.allowed && fromRet.band === "VOL_SCALED_DOWN" && fromRet.samplesUsed === 5 && Math.abs(fromRet.realizedAnnualVolPct - 32.0) <= 1e-6 && Math.abs(fromRet.scaleFactor - 0.5) <= 1e-6 &&
      warmup.allowed && warmup.band === "WARMUP_DEFAULT" && warmup.samplesUsed === 3 && warmup.scaleFactor === 1.0 &&
      zeroVol.allowed && zeroVol.band === "CLEAR_FULL" && zeroVol.scaleFactor === 1.0 &&
      !invNeg.allowed && invNeg.band === "INVALID_VOL_INPUT" && invNeg.reason === "INVALID_VOLATILITY_INPUT" && invNeg.riskMultiplier === 0.0 &&
      reduceEx.allowed && reduceEx.exemptedExit && reduceEx.band === "EXIT_EXEMPT" && reduceEx.riskMultiplier === 1.0 &&
      stopEx.allowed && stopEx.exemptedExit && stopEx.band === "EXIT_EXEMPT" && stopEx.riskMultiplier === 1.0
    ) {
      vol71Passed = true;
      vol71Detail = `calm10=1.0x(noUp) 30%=0.5x(0.4x) 120%=0.25x(floor) max2.5->1.0x ret=32%/0.5x warm=ok inv=blk exit=1.0x`;
    } else {
      vol71Detail = JSON.stringify({
        calm: [calm.band, calm.scaleFactor],
        scaled: [scaled.band, scaled.scaleFactor, scaled.riskMultiplier],
        floored: [floored.band, floored.scaleFactor],
        fromRet: [fromRet.samplesUsed, fromRet.realizedAnnualVolPct, fromRet.scaleFactor],
        invNeg: invNeg.band,
      });
    }
  } catch (e) {
    vol71Detail = e instanceof Error ? e.message : String(e);
  }

  // Check 72: VolTargetScaler 16-Stage Admission Pipeline Integration & Replay Audit (TS == Kotlin <= 1e-6)
  let pipe72Passed = false;
  let pipe72Detail = "";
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
    const block5Events = [ev(-40, "bull"), ev(-35, "bear"), ev(-25, "bull"), ev(-18, "bear"), ev(-12, "bull"), ev(-5, "bear")];
    const block5TailEvents = [evTail(-40, "bull"), evTail(-35, "bear"), evTail(-25, "bull"), evTail(-18, "bear"), evTail(-12, "bull"), evTail(-5, "bear")];
    const spreadTaper = { liveSpreadBps: 6.0, baselineSpreadsBps: [2, 2, 2] };
    const spreadBlock = { liveSpreadBps: 10.0, baselineSpreadsBps: [2, 2, 2] };
    const perpTaper = { assetClass: "crypto" as const, side: "long" as const, expectedHoldHours: 24, expectedTpBps: 80, fundingRateBpsPer8h: 5 };
    const depthCap = { tier: "TIER_3" as const, orderNotionalUsd: 20_000, topOfBookDepthUsd: 100_000, autoCapToMaxDepth: true };
    const vtScaleHalf = { realizedAnnualVolPct: 30.0, targetAnnualVolPct: 15.0 };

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
    const combo15 = evaluatePreTradeAdmission({
      ...baseInput,
      macroEvents: [{ kind: "CPI", timestampMs: tRollBuf + 30 * min }],
      rolloverAuction: { assetClass: "fx" },
      spreadVelocity: spreadTaper,
      regimeFlip: { events: taper3Events },
      carryCost: perpTaper,
      depthImpact: depthCap,
    });
    const vtScaledOnly = evaluatePreTradeAdmission({ ...baseInput, volTarget: vtScaleHalf });
    const vtFloorOnly = evaluatePreTradeAdmission({ ...baseInput, volTarget: { realizedAnnualVolPct: 120.0, targetAnnualVolPct: 15.0 } });
    const vtCalmOnly = evaluatePreTradeAdmission({ ...baseInput, volTarget: { realizedAnnualVolPct: 10.0, targetAnnualVolPct: 15.0, maxScale: 2.0 } });
    const vtReturns = evaluatePreTradeAdmission({
      ...baseInput,
      volTarget: {
        realizedDailyReturns: [0.02, -0.02, 0.02, -0.02, 0.0, Number.NaN],
        targetAnnualVolPct: 16.0,
        annualizationPeriods: 256.0,
      },
    });
    const vtWarmup = evaluatePreTradeAdmission({ ...baseInput, volTarget: { realizedDailyReturns: [0.01, -0.01, 0.02] } });
    const vtInvBlk = evaluatePreTradeAdmission({ ...baseInput, volTarget: { realizedAnnualVolPct: -5.0 } });
    const stopEx = evaluatePreTradeAdmission({ ...baseInput, volTarget: { realizedAnnualVolPct: -5.0 }, isStopExit: true });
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
      carryCost: { assetClass: "fx", side: "long", expectedHoldHours: 24, expectedTpBps: 25, overnightSwapBpsPerNight: 4, isTripleSwapDay: true },
      depthImpact: { tier: "TIER_3", orderNotionalUsd: 20_000, topOfBookDepthUsd: 0 },
      isReduceOnly: true,
    });
    const legacy9 = evaluatePreTradeAdmission(baseInput);
    const expectedReduceStages = "SESSION_BLACKOUT,MACRO_EVENT_BLACKOUT,ROLLOVER_AUCTION,SPREAD_VELOCITY,REGIME_FLIP,VOL_TARGET,DAILY_ACTIVITY_LOCK";

    if (
      combo16.allowed && combo16.evaluatedStages.length === 16 &&
      combo16.eventBlackoutBand === "BUFFER_TAPER" && combo16.rolloverAuctionBand === "BUFFER_TAPER" &&
      combo16.spreadVelocityBand === "VELOCITY_SPIKE_TAPER" && combo16.regimeFlipBand === "WHIPSAW_TAPER" &&
      combo16.volTargetBand === "VOL_SCALED_DOWN" && combo16.carryBand === "CARRY_EDGE_TAPER" && combo16.depthImpactBand === "DEPTH_CAPPED" &&
      Math.abs(combo16.finalOrderNotionalUsd - 15_000) <= 1e-6 &&
      Math.abs(combo16.effectiveRiskMultiplier - 0.01171875) <= 1e-6 &&
      Math.abs(combo16.effectiveRiskPerTradePct - 0.0234375) <= 1e-6 &&
      combo15.allowed && combo15.evaluatedStages.length === 15 && combo15.volTargetBand === null &&
      Math.abs(combo15.effectiveRiskMultiplier - 0.0234375) <= 1e-6 &&
      vtScaledOnly.allowed && vtScaledOnly.evaluatedStages.length === 10 && vtScaledOnly.volTargetBand === "VOL_SCALED_DOWN" &&
      Math.abs(vtScaledOnly.effectiveRiskPerTradePct - 1.0) <= 1e-6 &&
      vtFloorOnly.allowed && vtFloorOnly.evaluatedStages.length === 10 && vtFloorOnly.volTargetBand === "VOL_FLOOR_CLAMPED" &&
      Math.abs(vtFloorOnly.effectiveRiskPerTradePct - 0.5) <= 1e-6 &&
      vtCalmOnly.allowed && vtCalmOnly.evaluatedStages.length === 10 && vtCalmOnly.volTargetBand === "CLEAR_FULL" &&
      Math.abs(vtCalmOnly.effectiveRiskMultiplier - 1.0) <= 1e-6 &&
      vtReturns.allowed && vtReturns.evaluatedStages.length === 10 && vtReturns.volTargetBand === "VOL_SCALED_DOWN" &&
      Math.abs(vtReturns.effectiveRiskPerTradePct - 1.0) <= 1e-6 &&
      vtWarmup.allowed && vtWarmup.evaluatedStages.length === 10 && vtWarmup.volTargetBand === "WARMUP_DEFAULT" &&
      Math.abs(vtWarmup.effectiveRiskMultiplier - 1.0) <= 1e-6 &&
      !vtInvBlk.allowed && vtInvBlk.rejectedStage === "VOL_TARGET" && vtInvBlk.reason === "INVALID_VOLATILITY_INPUT" &&
      vtInvBlk.volTargetBand === "INVALID_VOL_INPUT" && vtInvBlk.evaluatedStages.length === 2 && vtInvBlk.finalOrderNotionalUsd === 0 &&
      stopEx.allowed && stopEx.evaluatedStages.length === 10 && stopEx.volTargetBand === "EXIT_EXEMPT" && stopEx.effectiveRiskMultiplier === 1.0 &&
      reduceEx.allowed && reduceEx.exemptedReduceOnly && reduceEx.volTargetBand === "EXIT_EXEMPT" &&
      reduceEx.carryBand === null && reduceEx.depthImpactBand === null &&
      reduceEx.effectiveRiskMultiplier === 1.0 && reduceEx.finalOrderNotionalUsd === 20_000 &&
      reduceEx.evaluatedStages.join(",") === expectedReduceStages &&
      legacy9.allowed && legacy9.evaluatedStages.length === 9 && legacy9.volTargetBand === null &&
      block5Events.length === 6
    ) {
      pipe72Passed = true;
      pipe72Detail = `combo16=0.01171875x($15K/0.0234375%) vt0.5=1.0% vtFloor=0.5% calm=1.0x(noUp) ret=0.5x vtInv@2 stopEx=1.0x@10 reduceOnly=1.0x@7 compat=9/15`;
    } else {
      pipe72Detail = JSON.stringify({
        combo16: [combo16.allowed, combo16.evaluatedStages.length, combo16.volTargetBand, combo16.effectiveRiskMultiplier, combo16.effectiveRiskPerTradePct],
        vtInvBlk: [vtInvBlk.rejectedStage, vtInvBlk.reason, vtInvBlk.evaluatedStages.length],
        stopEx: [stopEx.allowed, stopEx.evaluatedStages.length, stopEx.volTargetBand],
        reduce: [reduceEx.allowed, reduceEx.evaluatedStages.length, reduceEx.volTargetBand],
      });
    }
  } catch (e) {
    pipe72Detail = e instanceof Error ? e.message : String(e);
  }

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
      id: "trailing-ratchet-execution-oco-sync-replay",
      name: "TrailingStopRatchet Paper Execution, Restart & OCO SL Sync Replay (TS == Kotlin)",
      passed: ratchet70Passed,
      durationMs: 0,
      detail: ratchet70Detail,
    },
    {
      id: "vol-target-leverage-scaler-parity",
      name: "Dynamic Volatility-Target Leverage Scaler Parity (TS == Kotlin)",
      passed: vol71Passed,
      durationMs: 0,
      detail: vol71Detail,
    },
    {
      id: "vol-target-16-stage-admission-replay",
      name: "VolTargetScaler 16-Stage Admission Pipeline Replay Audit (TS == Kotlin)",
      passed: pipe72Passed,
      durationMs: 0,
      detail: pipe72Detail,
    },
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
