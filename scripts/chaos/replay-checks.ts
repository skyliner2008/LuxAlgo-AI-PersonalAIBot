/**
 * Pure deterministic cross-platform parity & replay checks (Checks 40-43)
 * extracted from `scripts/run-chaos-tests.ts` (Cycle 385; Checks 48-52 split Cycle 418;
 * Checks 44-47 split Cycle 544 into `replay-micro-checks.ts`).
 */
import { computeHalfKellyRiskCap, evaluateClusterNetDeltaGuard, evaluatePostLossRecoveryGuard, evaluatePreTradeAdmission, evaluateSessionBlackoutGuard, evaluateVolatilityLiquidityGuard, isInFridayPreCloseWindow } from "../../packages/llm-router/src/index.js";
import { MAX_SCALED_SLIPPAGE_BPS, computeScaledSlippage } from "../../packages/engines/execution/src/persistent-simulator.js";
import { runReplayMicroAndTpmChecks } from "./replay-micro-checks.js";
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
      ...(await runReplayMicroAndTpmChecks()),
      ...(await runReplayPart2ParityChecks()),
  ];
}
