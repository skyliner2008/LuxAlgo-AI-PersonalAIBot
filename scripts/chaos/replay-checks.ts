/**
 * Pure deterministic cross-platform parity & replay checks (Checks 40-47)
 * extracted from `scripts/run-chaos-tests.ts` (Cycle 385; Checks 48-52 split Cycle 418).
 */
import { DAILY_RPD_COOLDOWN_MS, GeminiLiveSessionManager, TpmBudgetGovernor, classifyWebTaskCascade, computeHalfKellyRiskCap, earliestGeminiRetrySec, evaluateClusterNetDeltaGuard, evaluateForcedDeleverageWaterfall, evaluatePostLossRecoveryGuard, evaluatePreTradeAdmission, evaluateSessionBlackoutGuard, evaluateVolatilityLiquidityGuard, executeToolWithTimeout, isGeminiModelOnCooldown, isInFridayPreCloseWindow, noteGeminiModelCooldown, resetGeminiModelCooldowns } from "../../packages/llm-router/src/index.js";
import { MAX_SCALED_SLIPPAGE_BPS, computeScaledSlippage, evaluateOrderFillAndTif } from "../../packages/engines/execution/src/persistent-simulator.js";
import { runReplayPart2ParityChecks } from "./replay-part2-checks.js";

export interface ChaosCheckEntry {
  id: string;
  name: string;
  passed: boolean;
  durationMs: number;
  detail: string;
}

export async function runReplayAndGuardParityChecks(): Promise<ChaosCheckEntry[]> {
    // Check 40: End-to-End 2-Day UTC Decision-Pipeline Replay Audit (TS == Kotlin <= 1e-6)
    let pipelineReplayPassed = false;
    let pipelineReplayDetail = "";
    try {
      const day0 = 20_000 * 86_400_000;
      const tOpen = day0 + 10 * 3_600_000;
      const expNetRr = 3.86 / 1.14;
      const kelly = computeHalfKellyRiskCap({ winRate: 0.45, avgWinR: 2.0, avgLossR: 1.0, sampleSize: 30 });
      const baseIn = {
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
        baseRiskPerTradePct: kelly.effectiveRiskPct,
        sessionStartMs: day0,
        nowMs: tOpen,
        quoteTimestampMs: tOpen - 5_000,
        spreadBps: 4.0,
      };
      const cleanAdm = evaluatePreTradeAdmission(baseIn);
      const losses = [
        { closedAtMs: tOpen, netPnlUsd: -100 },
        { closedAtMs: tOpen + 600_000, netPnlUsd: -100 },
        { closedAtMs: tOpen + 1_200_000, netPnlUsd: -100 },
      ];
      const cd = evaluatePostLossRecoveryGuard({ trades: losses, nowMs: tOpen + 1_800_000 });
      const cdExit = evaluatePostLossRecoveryGuard({ trades: losses, nowMs: tOpen + 1_800_000, isReduceOnly: true });
      const ramp = evaluatePostLossRecoveryGuard({ trades: losses, nowMs: tOpen + 3_000_000 });
      const compAdm = evaluatePreTradeAdmission({
        ...baseIn,
        equity: 97_400,
        baseRiskPerTradePct: kelly.effectiveRiskPct * ramp.riskMultiplier,
        nowMs: tOpen + 3_000_000,
        quoteTimestampMs: tOpen + 2_995_000,
      });
      const volOk = evaluateVolatilityLiquidityGuard({ symbol: "BTCUSDT", proposedNotionalUsd: 10_000, atrPct: 4.5, rollingBarNotionalUsd: 200_000 });
      const volBlock = evaluateVolatilityLiquidityGuard({ symbol: "BTCUSDT", proposedNotionalUsd: 20_000, atrPct: 4.5, rollingBarNotionalUsd: 200_000 });
      const volClamp = evaluateVolatilityLiquidityGuard({ symbol: "BTCUSDT", proposedNotionalUsd: 20_000, atrPct: 4.5, rollingBarNotionalUsd: 200_000, autoClampNotional: true });
      const tAft = day0 + 15 * 3_600_000;
      const twelveToday = Array.from({ length: 12 }, (_, i) => day0 + 3_600_000 + i * 60_000);
      const capBlock = evaluatePreTradeAdmission({ ...baseIn, nowMs: tAft, quoteTimestampMs: tAft - 5_000, dailyTradeTimestampsMs: twelveToday });
      const profBlock = evaluatePreTradeAdmission({ ...baseIn, equity: 103_000, intradayHighWaterMark: 103_000, nowMs: tAft, quoteTimestampMs: tAft - 5_000, dailyTradeTimestampsMs: [tOpen] });
      const profExit = evaluatePreTradeAdmission({ ...baseIn, equity: 103_000, intradayHighWaterMark: 103_000, nowMs: tAft, quoteTimestampMs: tAft - 5_000, dailyTradeTimestampsMs: [tOpen], isReduceOnly: true });
      const day1 = day0 + 86_400_000 + 1_000;
      const recReset = evaluatePostLossRecoveryGuard({ trades: losses, nowMs: day1 });
      const nextAdm = evaluatePreTradeAdmission({ ...baseIn, equity: 103_000, dailyStartEquity: 103_000, intradayHighWaterMark: 103_000, sessionStartMs: day0, nowMs: day1, quoteTimestampMs: day1 - 2_000, dailyTradeTimestampsMs: twelveToday });

      if (
        !kelly.clampedToCeiling || Math.abs(kelly.effectiveRiskPct - 2.0) > 1e-6 ||
        !cleanAdm.allowed || cleanAdm.evaluatedStages.length !== 9 || Math.abs(cleanAdm.effectiveRiskPerTradePct - 2.0) > 1e-6 || Math.abs(cleanAdm.netRr - expNetRr) > 1e-6 ||
        cd.allowed || cd.reason !== "POST_LOSS_STREAK_COOLDOWN" || cd.cooldownRemainingMs !== 1_200_000 ||
        !cdExit.allowed || !cdExit.exemptedReduceOnly ||
        !ramp.allowed || ramp.mode !== "RECOVERY_RAMP" || Math.abs(ramp.riskMultiplier - 0.5) > 1e-6 ||
        !compAdm.allowed || Math.abs(compAdm.effectiveRiskMultiplier - 0.5) > 1e-6 || Math.abs(compAdm.effectiveRiskPerTradePct - 0.5) > 1e-6 ||
        !volOk.allowed || Math.abs(volOk.finalNotionalUsd - 7_000) > 1e-6 || Math.abs((volOk.barParticipationPct ?? -1) - 3.5) > 1e-6 ||
        volBlock.allowed || volBlock.reason !== "BAR_PARTICIPATION_CAP_EXCEEDED" ||
        !volClamp.allowed || Math.abs(volClamp.finalNotionalUsd - 10_000) > 1e-6 ||
        capBlock.allowed || capBlock.rejectedStage !== "DAILY_ACTIVITY_LOCK" || capBlock.reason !== "DAILY_MAX_TRADES_REACHED" || capBlock.evaluatedStages.length !== 2 ||
        profBlock.allowed || profBlock.rejectedStage !== "DAILY_ACTIVITY_LOCK" || profBlock.reason !== "DAILY_PROFIT_TARGET_LOCKED" ||
        !profExit.allowed || !profExit.exemptedReduceOnly ||
        !recReset.allowed || recReset.mode !== "NORMAL" || recReset.consecutiveLosses !== 0 || Math.abs(recReset.riskMultiplier - 1.0) > 1e-6 ||
        !nextAdm.allowed || nextAdm.evaluatedStages.length !== 9 || Math.abs(nextAdm.effectiveRiskPerTradePct - 2.0) > 1e-6 || Math.abs(nextAdm.netRr - expNetRr) > 1e-6
      ) {
        throw new Error(`2-day replay mismatch: ${JSON.stringify({ kelly, cleanAdm, cd, ramp, compAdm, volOk, volBlock, volClamp, capBlock, profBlock, recReset, nextAdm })}`);
      }
      pipelineReplayPassed = true;
      pipelineReplayDetail = `2d-UTC kelly=2.0%->9/9(rr=${cleanAdm.netRr.toFixed(4)}) 3L+HWM=0.5% vol=0.7x/clamp=$10K cap=12/prof=+3% rollover=NORMAL/9/9.`;
    } catch (e) {
      pipelineReplayDetail = e instanceof Error ? e.message : String(e);
    }

    // Check 41: Cross-Platform Friday Pre-Close Weekend-Gap Guard (20:45-22:00 UTC) Parity (TS == Kotlin)
    let fridayGapPassed = false;
    let fridayGapDetail = "";
    try {
      const thuNightMs = 1_797_541_200_000;      // 2026-12-17T21:00:00Z (Thu)
      const friBeforeMs = 1_797_626_699_999;     // 2026-12-18T20:44:59.999Z (Fri)
      const friStartMs = 1_797_626_700_000;      // 2026-12-18T20:45:00.000Z (Fri)
      const friMidMs = 1_797_627_600_000;        // 2026-12-18T21:00:00.000Z (Fri)
      const friOverlapMs = 1_797_631_080_000;    // 2026-12-18T21:58:00.000Z (Fri)
      const friEndMs = 1_797_631_200_000;        // 2026-12-18T22:00:00.000Z (Fri)
      const friAfterMs = 1_797_631_200_001;      // 2026-12-18T22:00:00.001Z (Fri)
      const thuFx = evaluateSessionBlackoutGuard({ symbol: "EURUSD", nowMs: thuNightMs });
      const beforeFx = evaluateSessionBlackoutGuard({ symbol: "EURUSD", nowMs: friBeforeMs });
      const fxStart = evaluateSessionBlackoutGuard({ symbol: "EURUSD", nowMs: friStartMs });
      const goldStart = evaluateSessionBlackoutGuard({ symbol: "XAUUSD", nowMs: friStartMs });
      const eqStart = evaluateSessionBlackoutGuard({ symbol: "AAPL", nowMs: friStartMs });
      const btcFri = evaluateSessionBlackoutGuard({ symbol: "BTCUSDT", nowMs: friMidMs });
      const goldReduce = evaluateSessionBlackoutGuard({ symbol: "XAUUSD", nowMs: friMidMs, isReduceOnly: true });
      const fxOverlap = evaluateSessionBlackoutGuard({ symbol: "EURUSD", nowMs: friOverlapMs });
      const goldOverlap = evaluateSessionBlackoutGuard({ symbol: "XAUUSD", nowMs: friOverlapMs });
      const goldEnd = evaluateSessionBlackoutGuard({ symbol: "XAUUSD", nowMs: friEndMs });
      const goldAfter = evaluateSessionBlackoutGuard({ symbol: "XAUUSD", nowMs: friAfterMs });
      const fxAfter = evaluateSessionBlackoutGuard({ symbol: "EURUSD", nowMs: friAfterMs });
      const admGold = evaluatePreTradeAdmission({
        symbol: "XAUUSD",
        side: "long",
        timeframe: "15m",
        entryPrice: 2_600,
        stopLossPrice: 2_580,
        takeProfitPrice: 2_660,
        proposedNotionalUsd: 10_000,
        equity: 100_000,
        dailyStartEquity: 100_000,
        intradayHighWaterMark: 100_000,
        baseRiskPerTradePct: 1.0,
        sessionStartMs: friMidMs - 3_600_000,
        nowMs: friMidMs,
        quoteTimestampMs: friMidMs - 1_000,
      });
      if (
        isInFridayPreCloseWindow(thuNightMs) || isInFridayPreCloseWindow(friBeforeMs) ||
        !isInFridayPreCloseWindow(friStartMs) || !isInFridayPreCloseWindow(friEndMs) || isInFridayPreCloseWindow(friAfterMs) ||
        !thuFx.allowed || thuFx.inFridayPreClose ||
        !beforeFx.allowed || beforeFx.inFridayPreClose ||
        fxStart.allowed || fxStart.reason !== "FRIDAY_WEEKEND_GAP_GUARD" || !fxStart.inFridayPreClose || fxStart.remainingBlackoutMs !== 4_500_000 ||
        goldStart.allowed || goldStart.reason !== "FRIDAY_WEEKEND_GAP_GUARD" || goldStart.assetClass !== "metals" || goldStart.remainingBlackoutMs !== 4_500_000 ||
        eqStart.allowed || eqStart.reason !== "FRIDAY_WEEKEND_GAP_GUARD" || eqStart.assetClass !== "equity" || eqStart.remainingBlackoutMs !== 4_500_000 ||
        !btcFri.allowed || btcFri.inFridayPreClose ||
        !goldReduce.allowed || !goldReduce.exemptedReduceOnly || !goldReduce.inFridayPreClose ||
        fxOverlap.allowed || fxOverlap.reason !== "FX_ROLLOVER_BLACKOUT" || !fxOverlap.inFxRollover || !fxOverlap.inFridayPreClose || fxOverlap.remainingBlackoutMs !== 420_000 ||
        goldOverlap.allowed || goldOverlap.reason !== "FRIDAY_WEEKEND_GAP_GUARD" || goldOverlap.remainingBlackoutMs !== 120_000 ||
        goldEnd.allowed || goldEnd.reason !== "FRIDAY_WEEKEND_GAP_GUARD" || goldEnd.remainingBlackoutMs !== 0 ||
        !goldAfter.allowed || goldAfter.inFridayPreClose ||
        fxAfter.allowed || fxAfter.reason !== "FX_ROLLOVER_BLACKOUT" ||
        admGold.allowed || admGold.rejectedStage !== "SESSION_BLACKOUT" || admGold.reason !== "FRIDAY_WEEKEND_GAP_GUARD"
      ) {
        throw new Error(`Friday gap guard mismatch: ${JSON.stringify({ fxStart, goldStart, eqStart, btcFri, goldReduce, fxOverlap, goldOverlap, goldEnd, fxAfter, admGold })}`);
      }
      fridayGapPassed = true;
      fridayGapDetail = `fri=20:45-22:00Z(fx/metals/eq rem=4500s) fxOverlap21:58=ROLLOVER(420s) btc247=ok reduceOnly=exempt adm=SESSION_BLACKOUT.`;
    } catch (e) {
      fridayGapDetail = e instanceof Error ? e.message : String(e);
    }

    // Check 42: Cross-Platform Spread & Liquidity-Scaled Slippage Escalation (<=50bp cap) Parity (TS == Kotlin)
    let scaledSlipPassed = false;
    let scaledSlipDetail = "";
    try {
      const baseBtc = computeScaledSlippage({ symbol: "BINANCE:BTCUSDT" });
      const tightBtc = computeScaledSlippage({ symbol: "BTCUSDT", spreadBps: 1.5 });
      const wideBtc = computeScaledSlippage({ symbol: "BTCUSDT", price: 50_000, side: "buy", spreadBps: 9.0 });
      const goldLiq = computeScaledSlippage({
        symbol: "OANDA:XAUUSD",
        price: 2_000,
        side: "sell",
        spreadBps: 5.0,
        orderNotionalUsd: 10_000,
        rollingBarNotionalUsd: 200_000,
      });
      const eurCapped = computeScaledSlippage({
        symbol: "EUR/USD",
        price: 1.1,
        side: "buy",
        spreadBps: 80.0,
        orderNotionalUsd: 40_000,
        rollingBarNotionalUsd: 100_000,
      });
      const badEq = computeScaledSlippage({ symbol: "AAPL", spreadBps: Number.NaN, orderNotionalUsd: -500 });
      if (
        Math.abs(baseBtc.effectiveSlippageBps - 3.0) > 1e-6 || baseBtc.capped ||
        Math.abs(tightBtc.spreadMultiple - 0.5) > 1e-6 || Math.abs(tightBtc.effectiveSlippageBps - 3.0) > 1e-6 ||
        Math.abs(wideBtc.spreadMultiple - 3.0) > 1e-6 || Math.abs(wideBtc.effectiveSlippageBps - 6.0) > 1e-6 ||
        Math.abs((wideBtc.adjustedFillPrice ?? 0) - 50_030.0) > 1e-6 ||
        Math.abs(goldLiq.spreadMultiple - 2.0) > 1e-6 || Math.abs(goldLiq.spreadEscalationBps - 1.25) > 1e-6 ||
        Math.abs(goldLiq.participationRatio - 0.05) > 1e-6 || Math.abs(goldLiq.liquidityImpactBps - 5.0) > 1e-6 ||
        Math.abs(goldLiq.effectiveSlippageBps - 8.75) > 1e-6 || Math.abs((goldLiq.adjustedFillPrice ?? 0) - 1_998.25) > 1e-6 ||
        !eurCapped.capped || Math.abs(eurCapped.rawTotalSlippageBps - 80.5) > 1e-6 ||
        Math.abs(eurCapped.effectiveSlippageBps - MAX_SCALED_SLIPPAGE_BPS) > 1e-6 ||
        Math.abs((eurCapped.adjustedFillPrice ?? 0) - 1.1055) > 1e-6 ||
        Math.abs(badEq.effectiveSlippageBps - 2.0) > 1e-6 || badEq.capped
      ) {
        throw new Error(`Scaled slippage mismatch: ${JSON.stringify({ baseBtc, tightBtc, wideBtc, goldLiq, eurCapped, badEq })}`);
      }
      scaledSlipPassed = true;
      scaledSlipDetail = `btc(3x)=6.0bp($50030) xau(2x+5%)=8.75bp($1998.25) eur(80.5->cap=50bp,$1.1055) tight=floor(3bp).`;
    } catch (e) {
      scaledSlipDetail = e instanceof Error ? e.message : String(e);
    }

    // Check 43: Cross-Platform Directional Net-Delta & Correlated-Cluster Exposure Cap Parity (TS == Kotlin)
    let clusterDeltaPassed = false;
    let clusterDeltaDetail = "";
    try {
      const cryptoPositions = [
        { symbol: "BTCUSDT", side: "long" as const, notionalUsd: 20_000 },
        { symbol: "ETHUSDT", side: "long" as const, notionalUsd: 10_000 },
      ];
      const cryptoBlock = evaluateClusterNetDeltaGuard({ equity: 100_000, symbol: "SOLUSDT", side: "long", proposedNotionalUsd: 10_000, positions: cryptoPositions });
      const cryptoHedge = evaluateClusterNetDeltaGuard({ equity: 100_000, symbol: "SOLUSDT", side: "short", proposedNotionalUsd: 10_000, positions: cryptoPositions });
      const cryptoReduce = evaluateClusterNetDeltaGuard({ equity: 100_000, symbol: "SOLUSDT", side: "long", proposedNotionalUsd: 10_000, positions: cryptoPositions, isReduceOnly: true });

      const fxPositions = [{ symbol: "EURUSD", side: "long" as const, notionalUsd: 20_000 }];
      const fxBlock = evaluateClusterNetDeltaGuard({ equity: 100_000, symbol: "USDJPY", side: "short", proposedNotionalUsd: 15_000, positions: fxPositions });
      const fxOffset = evaluateClusterNetDeltaGuard({ equity: 100_000, symbol: "USDJPY", side: "long", proposedNotionalUsd: 15_000, positions: fxPositions });

      const overCapDerisk = evaluateClusterNetDeltaGuard({
        equity: 100_000,
        symbol: "ETHUSDT",
        side: "short",
        proposedNotionalUsd: 5_000,
        positions: [{ symbol: "BTCUSDT", side: "long", notionalUsd: 45_000 }],
      });
      if (
        cryptoBlock.allowed || cryptoBlock.reason !== "CLUSTER_NET_DELTA_CAP_EXCEEDED" ||
        cryptoBlock.deltaCluster !== "CRYPTO_BETA" || Math.abs(cryptoBlock.projectedNetDeltaUsd - 40_000) > 1e-6 ||
        Math.abs(cryptoBlock.headroomUsd - 5_000) > 1e-6 ||
        !cryptoHedge.allowed || !cryptoHedge.isRiskReducing || Math.abs(cryptoHedge.projectedNetDeltaUsd - 20_000) > 1e-6 ||
        !cryptoReduce.allowed || !cryptoReduce.exemptedReduceOnly ||
        fxBlock.allowed || fxBlock.deltaCluster !== "FX_USD" || Math.abs(fxBlock.projectedNetDeltaUsd + 35_000) > 1e-6 ||
        !fxOffset.allowed || !fxOffset.isRiskReducing || Math.abs(fxOffset.projectedNetDeltaUsd + 5_000) > 1e-6 ||
        !overCapDerisk.allowed || !overCapDerisk.isRiskReducing || Math.abs(overCapDerisk.projectedNetDeltaUsd - 40_000) > 1e-6
      ) {
        throw new Error(`Cluster net-delta mismatch: ${JSON.stringify({ cryptoBlock, cryptoHedge, fxBlock, fxOffset, overCapDerisk })}`);
      }
      clusterDeltaPassed = true;
      clusterDeltaDetail = `crypto=+$40K>35%(block,hr=$5K,hedge=+$20K) fxUsd=-$35K>30%(EUR+USDJPY,off=-$5K) derisk=ok reduceOnly=exempt.`;
    } catch (e) {
      clusterDeltaDetail = e instanceof Error ? e.message : String(e);
    }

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
      // 1. Fri 20:45Z: Gold entry blocked at Stage 1; EURUSD reduceOnly exit exempted
      const goldFriBlock = evaluatePreTradeAdmission(baseGold);
      const eurFriExit = evaluatePreTradeAdmission({ ...baseGold, symbol: "EURUSD", entryPrice: 1.1, stopLossPrice: 1.09, takeProfitPrice: 1.13, isReduceOnly: true });
      // 2. Fri 21:58Z overlap: FX reports longer rollover window (22:05Z); BTC 24/7 hits CRYPTO_BETA cap -> resizes to $5K -> scaled slippage
      const fxOverlapAdm = evaluatePreTradeAdmission({ ...baseGold, symbol: "EURUSD", entryPrice: 1.1, stopLossPrice: 1.09, takeProfitPrice: 1.13, nowMs: friOverlap, quoteTimestampMs: friOverlap - 1_000 });
      const cryptoPositions = [
        { symbol: "BTCUSDT", side: "long" as const, notionalUsd: 20_000 },
        { symbol: "ETHUSDT", side: "long" as const, notionalUsd: 10_000 },
      ];
      const btcDeltaBlock = evaluateClusterNetDeltaGuard({ equity: 100_000, symbol: "SOLUSDT", side: "long", proposedNotionalUsd: 10_000, positions: cryptoPositions });
      const btcDeltaFit = evaluateClusterNetDeltaGuard({ equity: 100_000, symbol: "SOLUSDT", side: "long", proposedNotionalUsd: btcDeltaBlock.headroomUsd, positions: cryptoPositions });
      const btcSlip = computeScaledSlippage({ symbol: "BTCUSDT", price: 50_000, side: "buy", spreadBps: 12.0, orderNotionalUsd: btcDeltaBlock.headroomUsd, rollingBarNotionalUsd: 100_000 });
      const btcStressCap = computeScaledSlippage({ symbol: "BTCUSDT", price: 50_000, side: "buy", spreadBps: 90.0, orderNotionalUsd: 40_000, rollingBarNotionalUsd: 100_000 });
      // 3. Post-close FX-USD unified net-delta check + Gold 9/9 admission reopen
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
      const midRoll = gov.getStatus(15, t0 + 62_000); // first 11 requests (at t0..t0+2000) expired
      const fullRoll = gov.getStatus(15, t0 + 75_000);

      // Overlapping turn reconcile: Turn A reserves 2000, Turn B reserves 500, Turn A settles at 400
      const ovGov = new TpmBudgetGovernor(65_000);
      ovGov.record(2_000, "request", t0);
      ovGov.record(500, "request", t0 + 100);
      const afterOv = ovGov.reconcile(2_000, 400, t0 + 200);
      const afterNeg = ovGov.reconcile(500, -500, t0 + 300);

      // Model-cascade cooldown skipping & auto-recovery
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

      // Zero orphaned timers across tool timeouts & GeminiLiveSessionManager disconnect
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
        id: "decision-pipeline-2day-replay",
        name: "End-to-End 2-Day UTC 9-Stage Admission, Half-Kelly & Recovery Replay Audit (TS == Kotlin)",
        passed: pipelineReplayPassed,
        durationMs: 0,
        detail: pipelineReplayDetail,
      },
      {
        id: "friday-weekend-gap-guard",
        name: "Friday Pre-Close Weekend-Gap Guard (20:45-22:00 UTC) Parity (TS == Kotlin)",
        passed: fridayGapPassed,
        durationMs: 0,
        detail: fridayGapDetail,
      },
      {
        id: "spread-liquidity-scaled-slippage",
        name: "Spread & Liquidity-Scaled Slippage Escalation (<=50bp Cap) Parity (TS == Kotlin)",
        passed: scaledSlipPassed,
        durationMs: 0,
        detail: scaledSlipDetail,
      },
      {
        id: "cluster-net-delta-cap",
        name: "Directional Net-Delta & Correlated-Cluster Exposure Cap Parity (TS == Kotlin)",
        passed: clusterDeltaPassed,
        durationMs: 0,
        detail: clusterDeltaDetail,
      },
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
      ...(await runReplayPart2ParityChecks()),
  ];
}
