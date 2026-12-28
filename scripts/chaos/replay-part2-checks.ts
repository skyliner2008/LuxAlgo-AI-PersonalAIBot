/**
 * Pure deterministic cross-platform parity & replay checks (Checks 48-52)
 * extracted from `scripts/chaos/replay-checks.ts` (Wave 71, Cycle 418).
 */
import { MS_PER_UTC_DAY, computeMultiCurrencyPipSizing, evaluateClusterNetDeltaGuard, evaluateForcedDeleverageWaterfall, evaluatePyramidingScaleInGuard, evaluateTrailingDrawdownFloor } from "../../packages/llm-router/src/index.js";
import { evaluateOrderFillAndTif } from "../../packages/engines/execution/src/persistent-simulator.js";
import type { ChaosCheckEntry } from "./replay-checks.js";

export async function runReplayPart2ParityChecks(): Promise<ChaosCheckEntry[]> {
    // Check 48: Cross-Platform Trailing-Equity HWM Floor (trailing-locks-at-initial / static-initial) Parity (TS == Kotlin)
    let trailingDdPassed = false;
    let trailingDdDetail = "";
    try {
      const day0 = 20_000 * MS_PER_UTC_DAY;
      const day1 = day0 + MS_PER_UTC_DAY + 60_000;
      const staticRes = evaluateTrailingDrawdownFloor({
        mode: "static-initial",
        initialBalance: 100_000,
        maxLossAmount: 10_000,
        dailyLossLimitUsd: 5_000,
        equity: 115_000,
        dailyStartEquity: 100_000,
        sessionStartMs: day0,
        nowMs: day0 + 3_600_000,
      });
      const lockStep = evaluateTrailingDrawdownFloor({
        mode: "trailing-locks-at-initial",
        initialBalance: 100_000,
        maxLossAmount: 10_000,
        dailyLossLimitUsd: 5_000,
        equity: 112_000,
        dailyStartEquity: 100_000,
        sessionStartMs: day0,
        nowMs: day0 + 3_600_000,
        lockOffsetAmount: 100,
      });
      const lockPullback = evaluateTrailingDrawdownFloor({
        mode: "trailing-locks-at-initial",
        initialBalance: 100_000,
        maxLossAmount: 10_000,
        dailyLossLimitUsd: 5_000,
        equity: 100_100,
        priorPeakEquity: lockStep.peakEquity,
        priorMaxFloor: lockStep.maxFloor,
        dailyStartEquity: 105_100,
        sessionStartMs: day0,
        nowMs: day0 + 7_200_000,
        lockOffsetAmount: 100,
      });
      const maxHigher = evaluateTrailingDrawdownFloor({
        mode: "trailing-intraday-unrealized",
        initialBalance: 100_000,
        maxLossAmount: 10_000,
        dailyLossLimitUsd: 5_000,
        equity: 101_000,
        priorPeakEquity: 114_000,
        priorMaxFloor: 104_000,
        dailyStartEquity: 108_000,
        sessionStartMs: day0,
        nowMs: day0 + 7_200_000,
      });
      const eodHold = evaluateTrailingDrawdownFloor({
        mode: "trailing-realized-eod",
        initialBalance: 100_000,
        maxLossAmount: 10_000,
        dailyLossLimitUsd: 5_000,
        equity: 111_000,
        priorPeakEquity: 100_000,
        dailyStartEquity: 100_000,
        sessionStartMs: day0,
        nowMs: day0 + 3_600_000,
        eodLocksAtInitial: true,
      });
      const eodRoll = evaluateTrailingDrawdownFloor({
        mode: "trailing-realized-eod",
        initialBalance: 100_000,
        maxLossAmount: 10_000,
        dailyLossLimitUsd: 5_000,
        equity: 109_000,
        priorPeakEquity: eodHold.peakEquity,
        priorMaxFloor: eodHold.maxFloor,
        dailyStartEquity: 100_000,
        priorDayCloseEquity: 111_000,
        sessionStartMs: day0,
        nowMs: day1,
        eodLocksAtInitial: true,
      });
      if (
        Math.abs(staticRes.maxFloor - 90_000) > 1e-6 || Math.abs(staticRes.peakEquity - 100_000) > 1e-6 || staticRes.lockCap !== null || staticRes.floorLocked || Math.abs(staticRes.headroomUsd - 20_000) > 1e-6 ||
        Math.abs(lockStep.peakEquity - 112_000) > 1e-6 || Math.abs(lockStep.maxFloor - 100_100) > 1e-6 || !lockStep.floorLocked || Math.abs(lockStep.headroomUsd - 11_900) > 1e-6 ||
        !lockPullback.breached || !lockPullback.dailyBreached || !lockPullback.maxBreached || lockPullback.breachReason !== "daily-loss" || lockPullback.allowNewEntries || !lockPullback.allowReduceOnly ||
        !maxHigher.breached || maxHigher.breachReason !== "max-loss" || maxHigher.lockCap !== null || maxHigher.floorLocked ||
        Math.abs(eodHold.maxFloor - 90_000) > 1e-6 || eodHold.dayResetOccurred || eodHold.floorLocked ||
        !eodRoll.dayResetOccurred || Math.abs(eodRoll.peakEquity - 111_000) > 1e-6 || Math.abs(eodRoll.maxFloor - 100_000) > 1e-6 || !eodRoll.floorLocked || Math.abs((eodRoll.dailyFloor ?? 0) - 106_000) > 1e-6 || Math.abs(eodRoll.headroomUsd - 3_000) > 1e-6 || eodRoll.nextSessionStartMs !== day0 + MS_PER_UTC_DAY
      ) {
        throw new Error(`Trailing-DD mismatch: ${JSON.stringify({ staticRes, lockStep, lockPullback, maxHigher, eodHold, eodRoll })}`);
      }
      trailingDdPassed = true;
      trailingDdDetail = `static=$90K lock=$100.1K(locked) tieDaily=daily-loss tieMax=max-loss eodHold=$90K->roll=$100K(hr=$3K).`;
    } catch (e) {
      trailingDdDetail = e instanceof Error ? e.message : String(e);
    }

    // Check 49: Cross-Platform TIF Partial-Fill, Forced-Deleverage & Post-Deleverage Cluster-Delta Replay Audit (TS == Kotlin)
    let tifDelevReplayPassed = false;
    let tifDelevReplayDetail = "";
    try {
      // Stage A: TIF routing (FOK reject, IOC partial cancel, GTC partial rest)
      const fokRej = evaluateOrderFillAndTif({
        side: "buy", orderType: "limit", timeInForce: "FOK", requestedQty: 0.6, limitPrice: 50_000,
        barOpen: 50_500, barHigh: 50_800, barLow: 49_800, availableLiquidityQty: 0.4,
      });
      const iocPart = evaluateOrderFillAndTif({
        side: "buy", orderType: "limit", timeInForce: "IOC", requestedQty: 0.6, limitPrice: 50_000,
        barOpen: 50_500, barHigh: 50_800, barLow: 49_800, availableLiquidityQty: 0.4,
      });
      const gtcPart = evaluateOrderFillAndTif({
        side: "buy", orderType: "limit", timeInForce: "GTC", requestedQty: 10, limitPrice: 3_000,
        barOpen: 3_050, barHigh: 3_100, barLow: 2_990, availableLiquidityQty: 6,
      });
      const preFillNotionalBtc = iocPart.filledQty * (iocPart.fillPrice ?? 0);
      const preFillNotionalEth = gtcPart.filledQty * (gtcPart.fillPrice ?? 0);
      const fillClusterBlock = evaluateClusterNetDeltaGuard({
        equity: 100_000, symbol: "SOLUSDT", side: "long", proposedNotionalUsd: 5_000,
        positions: [
          { symbol: "BTCUSDT", side: "long", notionalUsd: preFillNotionalBtc },
          { symbol: "ETHUSDT", side: "long", notionalUsd: preFillNotionalEth },
        ],
      });

      // Stage B: Severe drawdown triggers forced-deleverage waterfall (closes p1 BTCUSDT largest loss first)
      const book = [
        { id: "p1", symbol: "BTCUSDT", side: "long" as const, notionalUsd: 24_000, unrealizedPnlUsd: -1_800 },
        { id: "p2", symbol: "ETHUSDT", side: "long" as const, notionalUsd: 18_000, unrealizedPnlUsd: -600 },
        { id: "p3", symbol: "EURUSD", side: "short" as const, notionalUsd: 20_000, unrealizedPnlUsd: 150 },
      ];
      const delev = evaluateForcedDeleverageWaterfall({ equity: 7_000, positions: book });
      const ddOpen = evaluateTrailingDrawdownFloor({
        mode: "trailing-locks-at-initial", initialBalance: 20_000, maxLossAmount: 14_000, dailyLossLimitUsd: 14_000,
        equity: 7_000, dailyStartEquity: 20_000,
      });
      const ddBreach = evaluateTrailingDrawdownFloor({
        mode: "trailing-locks-at-initial", initialBalance: 20_000, maxLossAmount: 14_000, dailyLossLimitUsd: 14_000,
        equity: 5_900, dailyStartEquity: 20_000,
      });

      // Stage C: Post-deleverage cluster-delta rebalancing (p1 removed -> p2 ETH $18K + p3 EURUSD short $20K survive)
      const surviving = [
        { symbol: "ETHUSDT", side: "long" as const, notionalUsd: 18_000 },
        { symbol: "EURUSD", side: "short" as const, notionalUsd: 20_000 },
      ];
      const preDelevSolBlock = evaluateClusterNetDeltaGuard({
        equity: 60_000, symbol: "SOLUSDT", side: "long", proposedNotionalUsd: 3_000,
        positions: book.map((p) => ({ symbol: p.symbol, side: p.side, notionalUsd: p.notionalUsd })),
      });
      const postDelevSolFit = evaluateClusterNetDeltaGuard({
        equity: 60_000, symbol: "SOLUSDT", side: "long", proposedNotionalUsd: 3_000, positions: surviving,
      });
      const postDelevSolOver = evaluateClusterNetDeltaGuard({
        equity: 60_000, symbol: "SOLUSDT", side: "long", proposedNotionalUsd: 4_000, positions: surviving,
      });
      const postDelevEthHedge = evaluateClusterNetDeltaGuard({
        equity: 60_000, symbol: "ETHUSDT", side: "short", proposedNotionalUsd: 5_000, positions: surviving,
      });
      const fxDeRisk = evaluateClusterNetDeltaGuard({
        equity: 60_000, symbol: "USDJPY", side: "short", proposedNotionalUsd: 5_000, positions: surviving,
      });

      if (
        fokRej.status !== "REJECTED_FOK" || fokRej.filledQty !== 0 || Math.abs(fokRej.canceledQty - 0.6) > 1e-6 || fokRej.fillPrice !== null ||
        iocPart.status !== "PARTIAL_CANCELED" || Math.abs(iocPart.filledQty - 0.4) > 1e-6 || Math.abs(iocPart.canceledQty - 0.2) > 1e-6 || Math.abs(preFillNotionalBtc - 20_000) > 1e-6 ||
        gtcPart.status !== "PARTIAL_RESTING" || Math.abs(gtcPart.filledQty - 6) > 1e-6 || Math.abs(gtcPart.restingQty - 4) > 1e-6 || Math.abs(preFillNotionalEth - 18_000) > 1e-6 ||
        fillClusterBlock.allowed || Math.abs(fillClusterBlock.projectedNetDeltaUsd - 43_000) > 1e-6 ||
        delev.status !== "DELEVERAGE_REQUIRED" || delev.actions.map((a) => a.positionId).join(",") !== "p1" ||
        delev.remainingPositionsCount !== 2 || Math.abs((delev.postDeleverageMarginRatioPct ?? 0) - 87.5) > 1e-6 ||
        ddOpen.breached || !ddOpen.allowNewEntries || Math.abs(ddOpen.headroomUsd - 1_000) > 1e-6 ||
        !ddBreach.breached || ddBreach.allowNewEntries || !ddBreach.allowReduceOnly ||
        preDelevSolBlock.allowed || Math.abs(preDelevSolBlock.headroomUsd) > 1e-6 ||
        !postDelevSolFit.allowed || Math.abs(postDelevSolFit.projectedNetDeltaUsd - 21_000) > 1e-6 ||
        postDelevSolOver.allowed || Math.abs(postDelevSolOver.headroomUsd - 3_000) > 1e-6 ||
        !postDelevEthHedge.allowed || !postDelevEthHedge.isRiskReducing || Math.abs(postDelevEthHedge.projectedNetDeltaUsd - 13_000) > 1e-6 ||
        !fxDeRisk.allowed || !fxDeRisk.isRiskReducing || fxDeRisk.deltaCluster !== "FX_USD" || Math.abs(fxDeRisk.projectedNetDeltaUsd - 15_000) > 1e-6
      ) {
        throw new Error(`TIF/deleverage replay mismatch: ${JSON.stringify({ fokRej, iocPart, gtcPart, delev, ddOpen, ddBreach, preDelevSolBlock, postDelevSolFit, postDelevSolOver, postDelevEthHedge, fxDeRisk })}`);
      }
      tifDelevReplayPassed = true;
      tifDelevReplayDetail = `TIF=FOK(rej)/IOC(0.4=$20K)/GTC(6/4rest=$18K) delev=[p1]->87.5% dd=$1K->breach rebal=SOL$3K(ok)/$4K(blk) fxUsd=+$20K->+$15K.`;
    } catch (e) {
      tifDelevReplayDetail = e instanceof Error ? e.message : String(e);
    }

    // Check 50 (MILESTONE 50/50!): Cross-Platform Anti-Martingale Pyramiding & Winner-Scale-In Guard Parity (TS == Kotlin)
    let pyramidPassed = false;
    let pyramidDetail = "";
    try {
      const fresh = evaluatePyramidingScaleInGuard({
        orderSide: "buy", positionSide: null, entryPrice: 0, currentPrice: 0, initialStopPrice: 0, currentStopPrice: 0,
        baseNotionalUsd: 0, proposedAddNotionalUsd: 10_000,
      });
      const hedge = evaluatePyramidingScaleInGuard({
        orderSide: "sell", positionSide: "long", entryPrice: 100, currentPrice: 95, initialStopPrice: 95, currentStopPrice: 95,
        baseNotionalUsd: 10_000, proposedAddNotionalUsd: 5_000,
      });
      const loser = evaluatePyramidingScaleInGuard({
        orderSide: "long", positionSide: "long", entryPrice: 100, currentPrice: 98, initialStopPrice: 95, currentStopPrice: 95,
        baseNotionalUsd: 10_000, proposedAddNotionalUsd: 2_000,
      });
      const premature = evaluatePyramidingScaleInGuard({
        orderSide: "long", positionSide: "long", entryPrice: 100, currentPrice: 103, initialStopPrice: 95, currentStopPrice: 100,
        baseNotionalUsd: 10_000, proposedAddNotionalUsd: 2_000,
      });
      const unprot = evaluatePyramidingScaleInGuard({
        orderSide: "long", positionSide: "long", entryPrice: 100, currentPrice: 106, initialStopPrice: 95, currentStopPrice: 99,
        baseNotionalUsd: 10_000, proposedAddNotionalUsd: 5_000,
      });
      const oversized = evaluatePyramidingScaleInGuard({
        orderSide: "long", positionSide: "long", entryPrice: 100, currentPrice: 106, initialStopPrice: 95, currentStopPrice: 100,
        baseNotionalUsd: 10_000, proposedAddNotionalUsd: 6_000,
      });
      const leg1 = evaluatePyramidingScaleInGuard({
        orderSide: "long", positionSide: "long", entryPrice: 100, currentPrice: 106, initialStopPrice: 95, currentStopPrice: 100,
        baseNotionalUsd: 10_000, proposedAddNotionalUsd: 5_000, existingScaleInLegs: 0,
      });
      const leg2Short = evaluatePyramidingScaleInGuard({
        orderSide: "short", positionSide: "short", entryPrice: 100, currentPrice: 90, initialStopPrice: 105, currentStopPrice: 98,
        baseNotionalUsd: 10_000, proposedAddNotionalUsd: 2_500, existingScaleInLegs: 1,
      });
      const leg3Cap = evaluatePyramidingScaleInGuard({
        orderSide: "short", positionSide: "short", entryPrice: 100, currentPrice: 90, initialStopPrice: 105, currentStopPrice: 98,
        baseNotionalUsd: 10_000, proposedAddNotionalUsd: 1_000, existingScaleInLegs: 2,
      });
      if (
        !fresh.allowed || fresh.isScaleIn ||
        !hedge.allowed || hedge.isScaleIn ||
        loser.allowed || loser.reason !== "ANTI_MARTINGALE_LOSING_POSITION" ||
        premature.allowed || premature.reason !== "MIN_PYRAMID_GAIN_R_NOT_MET" || Math.abs(premature.unrealizedR - 0.6) > 1e-6 ||
        unprot.allowed || unprot.reason !== "BREAKEVEN_STOP_REQUIRED" ||
        oversized.allowed || oversized.reason !== "PYRAMID_SIZE_CAP_EXCEEDED" || Math.abs(oversized.maxAddNotionalUsd - 5_000) > 1e-6 || Math.abs(oversized.recommendedAddNotionalUsd - 5_000) > 1e-6 ||
        !leg1.allowed || !leg1.isScaleIn || leg1.nextScaleInLeg !== 1 || Math.abs(leg1.unrealizedR - 1.2) > 1e-6 || Math.abs(leg1.maxAddNotionalUsd - 5_000) > 1e-6 ||
        !leg2Short.allowed || leg2Short.nextScaleInLeg !== 2 || !leg2Short.stopProtectedAtBreakeven || Math.abs(leg2Short.maxAddNotionalUsd - 2_500) > 1e-6 ||
        leg3Cap.allowed || leg3Cap.reason !== "MAX_PYRAMID_LEGS_REACHED"
      ) {
        throw new Error(`Pyramiding guard mismatch: ${JSON.stringify({ fresh, hedge, loser, premature, unprot, oversized, leg1, leg2Short, leg3Cap })}`);
      }
      pyramidPassed = true;
      pyramidDetail = `fresh/hedge=ok loser=blk +0.6R=blk noBE=blk cap=$6K->$5K leg1=1.2R($5K) leg2S=$2.5K leg3=MAX.`;
    } catch (e) {
      pyramidDetail = e instanceof Error ? e.message : String(e);
    }

    // Check 51: Cross-Platform Multi-Currency Pip-Value & Risk-Sizing Normalization Parity (TS == Kotlin)
    let pipSizingPassed = false;
    let pipSizingDetail = "";
    try {
      const eur = computeMultiCurrencyPipSizing({ symbol: "FX:EURUSD", equityUsd: 100_000, riskPct: 1.0, entryPrice: 1.1, stopLossPrice: 1.095 });
      const jpy = computeMultiCurrencyPipSizing({ symbol: "USDJPY", equityUsd: 100_000, riskPct: 1.0, entryPrice: 150.0, stopLossPrice: 149.25 });
      const xau = computeMultiCurrencyPipSizing({ symbol: "OANDA:XAUUSD", equityUsd: 100_000, riskPct: 1.0, entryPrice: 2_600, stopLossPrice: 2_580 });
      const btc = computeMultiCurrencyPipSizing({ symbol: "BINANCE:BTCUSDT", equityUsd: 100_000, riskPct: 1.0, entryPrice: 50_000, stopLossPrice: 49_000 });
      const ptt = computeMultiCurrencyPipSizing({ symbol: "SET:PTT", equityUsd: 100_000, riskPct: 1.0, entryPrice: 35.0, stopLossPrice: 33.25 });
      const miss = computeMultiCurrencyPipSizing({ symbol: "EURGBP", equityUsd: 100_000, riskPct: 1.0, entryPrice: 0.85, stopLossPrice: 0.84 });
      if (
        !eur.valid || Math.abs(eur.pipValuePerLotUsd - 10) > 1e-6 || Math.abs(eur.recommendedLots - 2) > 1e-6 || Math.abs(eur.verifiedRiskUsd - 1_000) > 1e-6 ||
        !jpy.valid || Math.abs(jpy.pipValuePerLotUsd - 1_000 / 150) > 1e-6 || Math.abs(jpy.recommendedLots - 2) > 1e-6 || Math.abs(jpy.verifiedRiskUsd - 1_000) > 1e-6 ||
        !xau.valid || Math.abs(xau.pipValuePerLotUsd - 10) > 1e-6 || Math.abs(xau.recommendedLots - 0.5) > 1e-6 || Math.abs(xau.verifiedRiskUsd - 1_000) > 1e-6 ||
        !btc.valid || Math.abs(btc.recommendedUnits - 1) > 1e-6 || Math.abs(btc.positionNotionalUsd - 50_000) > 1e-6 ||
        !ptt.valid || ptt.quoteCurrency !== "THB" || Math.abs(ptt.pipValuePerLotUsd - 25 / 35) > 1e-6 || Math.abs(ptt.recommendedLots - 200) > 1e-6 || Math.abs(ptt.verifiedRiskUsd - 1_000) > 1e-6 ||
        miss.valid || miss.reason !== "MISSING_QUOTE_TO_USD_RATE"
      ) {
        throw new Error(`Pip sizing mismatch: ${JSON.stringify({ eur, jpy, xau, btc, ptt, miss })}`);
      }
      pipSizingPassed = true;
      pipSizingDetail = `EUR=2lot($10/p) JPY=2lot($6.67/p) XAU=0.5lot BTC=1u PTT=200lot(THB) missFX=MISSING_RATE.`;
    } catch (e) {
      pipSizingDetail = e instanceof Error ? e.message : String(e);
    }

    // Check 52: Cross-Platform Trailing-DD, Pyramiding & Multi-Currency Replay Audit (TS == Kotlin <= 1e-6)
    let wave65ReplayPassed = false;
    let wave65ReplayDetail = "";
    try {
      const btcBase = computeMultiCurrencyPipSizing({ symbol: "BINANCE:BTCUSDT", equityUsd: 100_000, riskPct: 0.5, entryPrice: 50_000, stopLossPrice: 49_000 });
      const jpyBase = computeMultiCurrencyPipSizing({ symbol: "USDJPY", equityUsd: 100_000, riskPct: 0.5, entryPrice: 150, stopLossPrice: 149.25 });
      const xauBase = computeMultiCurrencyPipSizing({ symbol: "OANDA:XAUUSD", equityUsd: 100_000, riskPct: 0.5, entryPrice: 2_600, stopLossPrice: 2_580 });
      const ddLock = evaluateTrailingDrawdownFloor({ mode: "trailing-locks-at-initial", initialBalance: 100_000, maxLossAmount: 10_000, dailyLossLimitUsd: 5_000, equity: 112_000, dailyStartEquity: 100_000 });
      const pyrLose = evaluatePyramidingScaleInGuard({ orderSide: "long", positionSide: "long", entryPrice: 50_000, currentPrice: 49_600, initialStopPrice: 49_000, currentStopPrice: 49_000, baseNotionalUsd: btcBase.positionNotionalUsd, proposedAddNotionalUsd: 5_000 });
      const pyrOk = evaluatePyramidingScaleInGuard({ orderSide: "long", positionSide: "long", entryPrice: 50_000, currentPrice: 51_500, initialStopPrice: 49_000, currentStopPrice: 50_000, baseNotionalUsd: btcBase.positionNotionalUsd, proposedAddNotionalUsd: 12_500, existingScaleInLegs: 0 });
      const pyrCap = evaluatePyramidingScaleInGuard({ orderSide: "long", positionSide: "long", entryPrice: 50_000, currentPrice: 51_500, initialStopPrice: 49_000, currentStopPrice: 50_000, baseNotionalUsd: btcBase.positionNotionalUsd, proposedAddNotionalUsd: 15_000, existingScaleInLegs: 0 });
      const ddHit = evaluateTrailingDrawdownFloor({ mode: "trailing-locks-at-initial", initialBalance: 100_000, maxLossAmount: 10_000, dailyLossLimitUsd: 5_000, equity: 100_000, priorPeakEquity: ddLock.peakEquity, priorMaxFloor: ddLock.maxFloor, dailyStartEquity: 104_000 });
      if (
        !btcBase.valid || Math.abs(btcBase.positionNotionalUsd - 25_000) > 1e-6 || !jpyBase.valid || Math.abs(jpyBase.recommendedLots - 1) > 1e-6 ||
        !xauBase.valid || Math.abs(xauBase.recommendedLots - 0.25) > 1e-6 || Math.abs(xauBase.verifiedRiskUsd - 500) > 1e-6 ||
        !ddLock.floorLocked || Math.abs(ddLock.maxFloor - 100_000) > 1e-6 || Math.abs(ddLock.headroomUsd - 12_000) > 1e-6 ||
        pyrLose.allowed || pyrLose.reason !== "ANTI_MARTINGALE_LOSING_POSITION" ||
        !pyrOk.allowed || pyrOk.nextScaleInLeg !== 1 || Math.abs(pyrOk.unrealizedR - 1.5) > 1e-6 ||
        pyrCap.allowed || pyrCap.reason !== "PYRAMID_SIZE_CAP_EXCEEDED" || Math.abs(pyrCap.recommendedAddNotionalUsd - 12_500) > 1e-6 ||
        !ddHit.breached || !ddHit.maxBreached || ddHit.breachReason !== "max-loss" || ddHit.allowNewEntries || !ddHit.allowReduceOnly
      ) throw new Error(`Wave 65 replay mismatch: ${JSON.stringify({ btcBase, jpyBase, xauBase, ddLock, pyrLose, pyrOk, pyrCap, ddHit })}`);
      wave65ReplayPassed = true;
      wave65ReplayDetail = `BTC=$25K JPY=1lot XAU=0.25lot ddLock=$100K pyr=-0.4R(blk)/+1.5R($12.5K ok,$15K->cap) ddHit=max-loss.`;
    } catch (e) { wave65ReplayDetail = e instanceof Error ? e.message : String(e); }

  return [
      {
        id: "trailing-dd-hwm-floor-parity",
        name: "Trailing-Equity HWM Floor (trailing-locks-at-initial / static-initial) Parity (TS == Kotlin)",
        passed: trailingDdPassed,
        durationMs: 0,
        detail: trailingDdDetail,
      },
      {
        id: "tif-deleverage-rebalance-replay",
        name: "TIF Partial-Fill, Forced-Deleverage & Post-Deleverage Cluster-Delta Replay Audit (TS == Kotlin)",
        passed: tifDelevReplayPassed,
        durationMs: 0,
        detail: tifDelevReplayDetail,
      },
      {
        id: "anti-martingale-pyramiding-guard",
        name: "Anti-Martingale Pyramiding & Winner-Scale-In Guard Parity (TS == Kotlin)",
        passed: pyramidPassed,
        durationMs: 0,
        detail: pyramidDetail,
      },
      { id: "multi-currency-pip-sizing", name: "Multi-Currency Pip-Value & FX/Metal Risk-Sizing Normalization Parity (TS == Kotlin)", passed: pipSizingPassed, durationMs: 0, detail: pipSizingDetail },
      { id: "trailing-pyramid-pip-replay", name: "Trailing-DD, Pyramiding & Multi-Currency Replay Audit (TS == Kotlin)", passed: wave65ReplayPassed, durationMs: 0, detail: wave65ReplayDetail },
  ];
}
