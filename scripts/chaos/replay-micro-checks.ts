/**
 * Pure deterministic cross-platform microstructure, TIF, deleverage & TPM/cascade checks
 * (Checks 44-47) extracted from `scripts/chaos/replay-checks.ts` (Cycle 544).
 */
import { DAILY_RPD_COOLDOWN_MS, GeminiLiveSessionManager, TpmBudgetGovernor, classifyWebTaskCascade, earliestGeminiRetrySec, evaluateClusterNetDeltaGuard, evaluateForcedDeleverageWaterfall, evaluatePreTradeAdmission, executeToolWithTimeout, isGeminiModelOnCooldown, noteGeminiModelCooldown, resetGeminiModelCooldowns } from "../../packages/llm-router/src/index.js";
import { MAX_SCALED_SLIPPAGE_BPS, computeScaledSlippage, evaluateOrderFillAndTif } from "../../packages/engines/execution/src/persistent-simulator.js";
import type { ChaosCheckEntry } from "./replay-checks.js";

export async function runReplayMicroAndTpmChecks(): Promise<ChaosCheckEntry[]> {
  // Check 44: Cross-Platform Friday Microstructure, Slippage (<=50bp) & Cluster-Delta Replay Audit (TS == Kotlin)
  let microReplayPassed = false;
  let microReplayDetail = "";
  try {
    const friStart = 1_797_626_700_000;   // 2026-12-18T20:45:00.000Z (Fri)
    const friOverlap = 1_797_631_080_000; // 2026-12-18T21:58:00.000Z (Fri)
    const friAfter = 1_797_631_200_001;   // 2026-12-18T22:00:00.001Z (Fri)
    const baseGold = {
      symbol: "XAUUSD",
      side: "long" as const,
      timeframe: "15m",
      entryPrice: 2_600,
      stopLossPrice: 2_574,
      takeProfitPrice: 2_678,
      proposedNotionalUsd: 10_000,
      equity: 100_000,
      dailyStartEquity: 100_000,
      intradayHighWaterMark: 100_000,
      baseRiskPerTradePct: 1.0,
      sessionStartMs: friStart - 3_600_000,
      nowMs: friStart,
      quoteTimestampMs: friStart - 1_000,
    };
    const goldFriBlock = evaluatePreTradeAdmission(baseGold);
    const eurFriExit = evaluatePreTradeAdmission({ ...baseGold, symbol: "EURUSD", entryPrice: 1.1, stopLossPrice: 1.09, takeProfitPrice: 1.13, isReduceOnly: true });
    const fxOverlapAdm = evaluatePreTradeAdmission({ ...baseGold, symbol: "EURUSD", entryPrice: 1.1, stopLossPrice: 1.09, takeProfitPrice: 1.13, nowMs: friOverlap, quoteTimestampMs: friOverlap - 1_000 });
    const cryptoPositions = [
      { symbol: "BTCUSDT", side: "long" as const, notionalUsd: 20_000 },
      { symbol: "ETHUSDT", side: "long" as const, notionalUsd: 10_000 },
    ];
    const btcDeltaBlock = evaluateClusterNetDeltaGuard({ equity: 100_000, symbol: "SOLUSDT", side: "long", proposedNotionalUsd: 10_000, positions: cryptoPositions });
    const btcDeltaFit = evaluateClusterNetDeltaGuard({ equity: 100_000, symbol: "SOLUSDT", side: "long", proposedNotionalUsd: btcDeltaBlock.headroomUsd, positions: cryptoPositions });
    const btcSlip = computeScaledSlippage({ symbol: "BTCUSDT", price: 50_000, side: "buy", spreadBps: 12.0, orderNotionalUsd: btcDeltaBlock.headroomUsd, rollingBarNotionalUsd: 100_000 });
    const btcStressCap = computeScaledSlippage({ symbol: "BTCUSDT", price: 50_000, side: "buy", spreadBps: 90.0, orderNotionalUsd: 40_000, rollingBarNotionalUsd: 100_000 });
    const fxPositions = [{ symbol: "EURUSD", side: "long" as const, notionalUsd: 20_000 }];
    const fxUsdBlock = evaluateClusterNetDeltaGuard({ equity: 100_000, symbol: "USDJPY", side: "short", proposedNotionalUsd: 15_000, positions: fxPositions });
    const fxUsdHedge = evaluateClusterNetDeltaGuard({ equity: 100_000, symbol: "USDJPY", side: "long", proposedNotionalUsd: 10_000, positions: fxPositions });
    const goldPostAdm = evaluatePreTradeAdmission({ ...baseGold, nowMs: friAfter, quoteTimestampMs: friAfter - 1_000 });
    const expectedGoldNetRr = 2.87 / 1.13;
    if (
      goldFriBlock.allowed || goldFriBlock.rejectedStage !== "SESSION_BLACKOUT" || goldFriBlock.reason !== "FRIDAY_WEEKEND_GAP_GUARD" ||
      !eurFriExit.allowed || !eurFriExit.exemptedReduceOnly ||
      fxOverlapAdm.allowed || fxOverlapAdm.rejectedStage !== "SESSION_BLACKOUT" || fxOverlapAdm.reason !== "FX_ROLLOVER_BLACKOUT" ||
      btcDeltaBlock.allowed || Math.abs(btcDeltaBlock.headroomUsd - 5_000) > 1e-6 ||
      !btcDeltaFit.allowed || Math.abs(btcDeltaFit.projectedNetDeltaUsd - 35_000) > 1e-6 ||
      Math.abs(btcSlip.effectiveSlippageBps - 12.5) > 1e-6 || Math.abs((btcSlip.adjustedFillPrice ?? 0) - 50_062.5) > 1e-6 ||
      !btcStressCap.capped || Math.abs(btcStressCap.rawTotalSlippageBps - 86.5) > 1e-6 ||
      Math.abs(btcStressCap.effectiveSlippageBps - MAX_SCALED_SLIPPAGE_BPS) > 1e-6 || Math.abs((btcStressCap.adjustedFillPrice ?? 0) - 50_250.0) > 1e-6 ||
      fxUsdBlock.allowed || fxUsdBlock.deltaCluster !== "FX_USD" || Math.abs(fxUsdBlock.projectedNetDeltaUsd + 35_000) > 1e-6 ||
      !fxUsdHedge.allowed || !fxUsdHedge.isRiskReducing || Math.abs(fxUsdHedge.projectedNetDeltaUsd + 10_000) > 1e-6 ||
      !goldPostAdm.allowed || goldPostAdm.evaluatedStages.length !== 9 || Math.abs(goldPostAdm.netRr - expectedGoldNetRr) > 1e-6
    ) {
      throw new Error(`Microstructure replay mismatch: ${JSON.stringify({ goldFriBlock, fxOverlapAdm, btcDeltaBlock, btcSlip, btcStressCap, fxUsdBlock, fxUsdHedge, goldPostAdm })}`);
    }
    microReplayPassed = true;
    microReplayDetail = `fri=GAP->ROLLOVER btcFit=$5K(12.5bp,$50062.5) cap=86.5->50bp($50250) fxUsd=-$35K->-$10K goldReopen=9/9(rr=${goldPostAdm.netRr.toFixed(4)}).`;
  } catch (e) {
    microReplayDetail = e instanceof Error ? e.message : String(e);
  }

  // Check 45: Cross-Platform Partial-Fill & Limit/Stop Time-In-Force (GTC/IOC/FOK) Parity (TS == Kotlin)
  let tifPassed = false;
  let tifDetail = "";
  try {
    const gapImprove = evaluateOrderFillAndTif({ side: "buy", orderType: "limit", timeInForce: "GTC", requestedQty: 10, limitPrice: 100, barOpen: 99, barHigh: 102, barLow: 98, availableLiquidityQty: 10 });
    const gtcPart = evaluateOrderFillAndTif({ side: "buy", orderType: "limit", timeInForce: "GTC", requestedQty: 10, limitPrice: 100, barOpen: 101, barHigh: 103, barLow: 99, availableLiquidityQty: 4 });
    const iocPart = evaluateOrderFillAndTif({ side: "buy", orderType: "limit", timeInForce: "IOC", requestedQty: 10, limitPrice: 100, barOpen: 101, barHigh: 103, barLow: 99, availableLiquidityQty: 4 });
    const fokReject = evaluateOrderFillAndTif({ side: "buy", orderType: "limit", timeInForce: "FOK", requestedQty: 10, limitPrice: 100, barOpen: 101, barHigh: 103, barLow: 99, availableLiquidityQty: 4 });
    const missGtc = evaluateOrderFillAndTif({ side: "sell", orderType: "limit", timeInForce: "GTC", requestedQty: 10, limitPrice: 105, barOpen: 100, barHigh: 104, barLow: 99 });
    const missIoc = evaluateOrderFillAndTif({ side: "sell", orderType: "limit", timeInForce: "IOC", requestedQty: 10, limitPrice: 105, barOpen: 100, barHigh: 104, barLow: 99 });
    const missFok = evaluateOrderFillAndTif({ side: "sell", orderType: "limit", timeInForce: "FOK", requestedQty: 10, limitPrice: 105, barOpen: 100, barHigh: 104, barLow: 99 });
    const stopGap = evaluateOrderFillAndTif({ side: "sell", orderType: "stop", timeInForce: "IOC", requestedQty: 5, limitPrice: 95, barOpen: 92, barHigh: 96, barLow: 90, availableLiquidityQty: 10 });
    const badOrder = evaluateOrderFillAndTif({ side: "buy", orderType: "limit", timeInForce: "GTC", requestedQty: -1, limitPrice: 100, barOpen: 100, barHigh: 101, barLow: 99 });
    if (
      gapImprove.status !== "FILLED" || Math.abs((gapImprove.fillPrice ?? 0) - 99) > 1e-6 || gapImprove.filledQty !== 10 ||
      gtcPart.status !== "PARTIAL_RESTING" || gtcPart.filledQty !== 4 || gtcPart.restingQty !== 6 || gtcPart.canceledQty !== 0 || Math.abs(gtcPart.fillRatio - 0.4) > 1e-6 ||
      iocPart.status !== "PARTIAL_CANCELED" || iocPart.filledQty !== 4 || iocPart.restingQty !== 0 || iocPart.canceledQty !== 6 ||
      fokReject.status !== "REJECTED_FOK" || fokReject.filledQty !== 0 || fokReject.canceledQty !== 10 || fokReject.fillPrice !== null ||
      missGtc.status !== "UNFILLED_RESTING" || missGtc.restingQty !== 10 ||
      missIoc.status !== "UNFILLED_CANCELED" || missIoc.canceledQty !== 10 ||
      missFok.status !== "REJECTED_FOK" || missFok.canceledQty !== 10 ||
      stopGap.status !== "FILLED" || Math.abs((stopGap.fillPrice ?? 0) - 92) > 1e-6 ||
      badOrder.status !== "INVALID_ORDER"
    ) {
      throw new Error(`Order fill/TIF mismatch: ${JSON.stringify({ gapImprove, gtcPart, iocPart, fokReject, missGtc, missIoc, missFok, stopGap, badOrder })}`);
    }
    tifPassed = true;
    tifDetail = `gapBuy=99 GTC=4/6rest IOC=4/6cxl FOK=0/10rej stopGap=92 bad=INVALID.`;
  } catch (e) {
    tifDetail = e instanceof Error ? e.message : String(e);
  }

  // Check 46: Cross-Platform Margin-Maintenance Auto-Deleverage & Forced-Liquidation Waterfall Parity (TS == Kotlin)
  let deleveragePassed = false;
  let deleverageDetail = "";
  try {
    const positions = [
      { id: "p1", symbol: "BTCUSDT", side: "long" as const, notionalUsd: 30_000, unrealizedPnlUsd: -1_200 },
      { id: "p2", symbol: "AAPL", side: "long" as const, notionalUsd: 20_000, unrealizedPnlUsd: -400 },
      { id: "p3", symbol: "EURUSD", side: "short" as const, notionalUsd: 20_000, unrealizedPnlUsd: 100 },
    ];
    const healthy = evaluateForcedDeleverageWaterfall({ equity: 18_000, positions });
    const warning = evaluateForcedDeleverageWaterfall({ equity: 13_000, positions });
    const oneStep = evaluateForcedDeleverageWaterfall({ equity: 9_000, positions });
    const twoStep = evaluateForcedDeleverageWaterfall({ equity: 5_000, positions });
    const fullLiq = evaluateForcedDeleverageWaterfall({ equity: 500, positions });
    const tied = evaluateForcedDeleverageWaterfall({
      equity: 1_000,
      positions: [
        { id: "small", symbol: "EURUSD", side: "long", notionalUsd: 20_000, unrealizedPnlUsd: 0 },
        { id: "big", symbol: "AAPL", side: "long", notionalUsd: 20_000, unrealizedPnlUsd: 0 },
      ],
    });
    if (
      healthy.status !== "HEALTHY" || healthy.actions.length !== 0 ||
      warning.status !== "MARGIN_CALL_WARNING" || warning.actions.length !== 0 ||
      oneStep.status !== "DELEVERAGE_REQUIRED" || oneStep.actions.map((a) => a.positionId).join(",") !== "p1" ||
      oneStep.remainingPositionsCount !== 2 || Math.abs((oneStep.postDeleverageMarginRatioPct ?? 0) - 75.0) > 1e-6 ||
      twoStep.status !== "DELEVERAGE_REQUIRED" || twoStep.actions.map((a) => a.positionId).join(",") !== "p1,p2" ||
      twoStep.remainingPositionsCount !== 1 || Math.abs((twoStep.postDeleverageMarginRatioPct ?? 0) - 250.0) > 1e-6 ||
      fullLiq.status !== "FULL_LIQUIDATION" || fullLiq.remainingPositionsCount !== 0 || fullLiq.postDeleverageMarginRatioPct !== null ||
      tied.actions[0]?.positionId !== "big" || tied.actions[0]?.reason !== "HIGHEST_MARGIN_RELEASE"
    ) {
      throw new Error(`Forced deleverage mismatch: ${JSON.stringify({ healthy, warning, oneStep, twoStep, fullLiq, tied })}`);
    }
    deleveragePassed = true;
    deleverageDetail = `healthy=$18K warn=$13K 1step=[p1]->75% 2step=[p1,p2]->250%(p3kept) full=$500 tie=big.`;
  } catch (e) {
    deleverageDetail = e instanceof Error ? e.message : String(e);
  }

  // Check 47: Web Gemini Live 65K TPM Sliding-Window, Reconcile, Model-Cascade & Timer-Leak Stress Audit
  let tpmCascadePassed = false;
  let tpmCascadeDetail = "";
  try {
    const t0 = 1_800_000_000_000;
    const gov = new TpmBudgetGovernor(65_000);
    let admitted = 0;
    let firstCompactAt = -1;
    let firstBlockedAt = -1;
    let blockWaitMs = 0;
    for (let i = 0; i < 62; i++) {
      const now = t0 + i * 200;
      const chk = gov.canSpend(1_000, now);
      if (chk.compactMode && firstCompactAt === -1) firstCompactAt = i;
      if (!chk.allowed) {
        if (firstBlockedAt === -1) {
          firstBlockedAt = i;
          blockWaitMs = chk.waitMs;
        }
        continue;
      }
      gov.record(1_000, "request", now);
      admitted += 1;
    }
    const satStatus = gov.getStatus(15, t0 + 12_400);
    const midRoll = gov.getStatus(15, t0 + 62_000);
    const fullRoll = gov.getStatus(15, t0 + 75_000);

    const ovGov = new TpmBudgetGovernor(65_000);
    ovGov.record(2_000, "request", t0);
    ovGov.record(500, "request", t0 + 100);
    const afterOv = ovGov.reconcile(2_000, 400, t0 + 200);
    const afterNeg = ovGov.reconcile(500, -500, t0 + 300);

    resetGeminiModelCooldowns();
    const deep = classifyWebTaskCascade("Run 360 SMC order block strategy analysis with FVG & liquidity sweep");
    noteGeminiModelCooldown("gemini-3.5-flash-lite", "HTTP 429 rate_limit", t0);
    noteGeminiModelCooldown("gemini-3.1-flash-lite", "HTTP 503 overloaded", t0);
    noteGeminiModelCooldown("gemini-helium", "Quota exceeded per day (RPD)", t0);
    noteGeminiModelCooldown("gemini-4-hydrogen", "Request timed out", t0);
    const authCd = noteGeminiModelCooldown("gemma-4-31b-it", "HTTP 401 API_KEY_INVALID", t0);
    const availAt10s = deep.filter((m) => isGeminiModelOnCooldown(m, t0 + 10_000) === null);
    const retryAt10s = earliestGeminiRetrySec(deep, undefined, t0 + 10_000);
    const at30sFlash31 = isGeminiModelOnCooldown("gemini-3.1-flash-lite", t0 + 30_001);
    const at30sFlash35 = isGeminiModelOnCooldown("gemini-3.5-flash-lite", t0 + 30_001);
    const at60sFlash35 = isGeminiModelOnCooldown("gemini-3.5-flash-lite", t0 + 60_001);
    const at60sHyd = isGeminiModelOnCooldown("gemini-4-hydrogen", t0 + 60_001);
    const at60sHelium = isGeminiModelOnCooldown("gemini-helium", t0 + 60_001);
    const at15mHelium = isGeminiModelOnCooldown("gemini-helium", t0 + DAILY_RPD_COOLDOWN_MS + 1);
    resetGeminiModelCooldowns();

    const activeResFn = (process as NodeJS.Process & { getActiveResourcesInfo?: () => string[] }).getActiveResourcesInfo;
    const countTimers = () => (activeResFn ? activeResFn.call(process).filter((r) => r === "Timeout").length : 0);
    const timersBefore = countTimers();
    for (let i = 0; i < 20; i++) {
      const fast = await executeToolWithTimeout("qa_fast", async () => i, 5_000);
      if (!fast.ok || fast.result !== i) throw new Error(`Fast tool failed on iteration ${i}`);
    }
    const boom = await executeToolWithTimeout("qa_boom", async () => { throw new Error("boom"); }, 5_000);
    const slow = await executeToolWithTimeout("qa_slow", () => new Promise(() => {}), 25);
    const timersAfter = countTimers();
    const liveMgr = new GeminiLiveSessionManager({ tpmLimit: 65_000, getTools: () => [] });
    await liveMgr.disconnect();
    const lc = liveMgr.getLifecycleState();

    if (
      admitted !== 58 || firstCompactAt !== 48 || firstBlockedAt !== 58 || blockWaitMs <= 0 ||
      !satStatus.compactMode || satStatus.usedTpm !== 58_000 ||
      midRoll.usedTpm >= satStatus.usedTpm || midRoll.usedTpm !== 47_000 ||
      fullRoll.usedTpm !== 0 || fullRoll.throttled || fullRoll.compactMode || fullRoll.remainingTpm !== 65_000 || fullRoll.requestsLastMin !== 0 ||
      afterOv.usedTpm !== 900 || afterOv.requestsLastMin !== 2 || afterOv.totalTokensLifetime !== 900 ||
      afterNeg.usedTpm !== 400 ||
      deep.length !== 6 || authCd !== 0 ||
      availAt10s.join(",") !== "gemma-4-31b-it,gemma-4-26b-a4b-it" ||
      retryAt10s !== 20 ||
      at30sFlash31 !== null || at30sFlash35 === null ||
      at60sFlash35 !== null || at60sHyd !== null || at60sHelium === null || at15mHelium !== null ||
      boom.ok || boom.timedOut || !slow.timedOut ||
      timersAfter > timersBefore ||
      lc.hasReconnectTimer || lc.hasPendingTurnTimers || lc.connected || lc.connecting || lc.sessionEpoch !== 1
    ) {
      throw new Error(
        `TPM/cascade stress mismatch: ${JSON.stringify({
          admitted, firstCompactAt, firstBlockedAt, blockWaitMs,
          satUsed: satStatus.usedTpm, midUsed: midRoll.usedTpm, fullUsed: fullRoll.usedTpm,
          afterOv: afterOv.usedTpm, afterNeg: afterNeg.usedTpm,
          availAt10s, retryAt10s, authCd, timersBefore, timersAfter, lc,
        })}`,
      );
    }
    tpmCascadePassed = true;
    tpmCascadeDetail = `admit=58/62(compact@48,wait=${blockWaitMs}ms) roll=58K->47K->0 ovRec=900(neg=400) cascade=6->2(retry=${retryAt10s}s,30/60/15m=ok) timers=${timersBefore}->${timersAfter}(liveClean=ok).`;
  } catch (e) {
    resetGeminiModelCooldowns();
    tpmCascadeDetail = e instanceof Error ? e.message : String(e);
  }

  return [
    {
      id: "microstructure-weekend-replay",
      name: "Friday Microstructure, Slippage (<=50bp) & Cluster-Delta Replay Audit (TS == Kotlin)",
      passed: microReplayPassed,
      durationMs: 0,
      detail: microReplayDetail,
    },
    {
      id: "order-partial-fill-tif",
      name: "Partial-Fill & Limit/Stop Time-In-Force (GTC/IOC/FOK) Parity (TS == Kotlin)",
      passed: tifPassed,
      durationMs: 0,
      detail: tifDetail,
    },
    {
      id: "forced-deleverage-waterfall",
      name: "Margin-Maintenance Auto-Deleverage & Forced-Liquidation Waterfall Parity (TS == Kotlin)",
      passed: deleveragePassed,
      durationMs: 0,
      detail: deleverageDetail,
    },
    {
      id: "tpm-cascade-stress-timer-audit",
      name: "Gemini Live 65K TPM Sliding-Window, Reconcile, Model-Cascade & Timer-Leak Stress Audit",
      passed: tpmCascadePassed,
      durationMs: 0,
      detail: tpmCascadeDetail,
    },
  ];
}
