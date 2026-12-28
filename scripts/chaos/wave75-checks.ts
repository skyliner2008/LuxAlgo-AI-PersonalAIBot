/**
 * Wave 75 deterministic cross-platform execution & scaling parity checks (Checks 70+)
 * wired via `scripts/chaos/wave67-checks.ts`.
 */
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPersistentSimulator } from "../../packages/engines/execution/src/persistent-simulator.js";
import { evaluateVolTargetScaler } from "../../packages/llm-router/src/index.js";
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
  ];
}
