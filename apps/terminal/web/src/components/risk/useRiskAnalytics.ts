import { useMemo } from "react";
import { computePayoutTracker } from "../../payoutTracker";
import { computeDailyResetBudget } from "../../riskResetTimer";
import { evaluateRiskConsistencyGate } from "../../riskConsistencyGate";
import { evaluateChallengeTradingDays } from "../../riskChallengeTimer";
import { buildRiskPayoutChecklist } from "../../riskPayoutChecklist";
import { evaluateRiskBreachGauge } from "../../riskBreachGauge";
import { computeRiskBurnRate } from "../../riskBurnRate";
import { computeRiskAsymmetryRatio } from "../../riskAsymmetryRatio";
import { computeRiskFloorCushion } from "../../riskFloorCushion";
import { computeRiskKellySizing } from "../../riskKellySizing";
import { buildRuinTailMatrix } from "../../riskRuinTailMatrix";
import { computeRiskSensitivitySlope } from "../../riskSensitivitySlope";
import { computeRiskOptimalFrontier } from "../../riskOptimalFrontier";
import { computeRiskPfFloor } from "../../riskProfitFactorFloor";
import { computeRiskTargetEta } from "../../riskTargetEta";
import { computeRiskOfRuin, evaluateDrawdownAlerts } from "../../riskOfRuin";
import { computeDrawdownStress, validateRiskConfigDraft } from "../../riskScenarios";
import type { GlobalAppState } from "../../types";

interface UseRiskAnalyticsParams {
  state: GlobalAppState;
  dailyLossPct: string;
  maxLossPct: string;
  maxRiskPerTradePct: string;
  stressAccount: string;
  payoutBufferUsd: string;
  winRate: string;
  avgWinR: string;
  riskPct: string;
  minTradingDays: 4 | 5;
  nowMs: number;
}

export function useRiskAnalytics({
  state,
  dailyLossPct,
  maxLossPct,
  maxRiskPerTradePct,
  stressAccount,
  payoutBufferUsd,
  winRate,
  avgWinR,
  riskPct,
  minTradingDays,
  nowMs,
}: UseRiskAnalyticsParams) {
  const hud = state.risk.hud;
  const cfg = state.risk.config;

  const rulesValid = useMemo(
    () =>
      validateRiskConfigDraft({
        dailyLossPct: Number(dailyLossPct),
        maxLossPct: Number(maxLossPct),
        maxRiskPerTradePct: Number(maxRiskPerTradePct),
      }),
    [dailyLossPct, maxLossPct, maxRiskPerTradePct],
  );

  const stressResult = useMemo(
    () =>
      computeDrawdownStress({
        accountSize: Number(stressAccount),
        dailyLossPct: Number(dailyLossPct),
        maxLossPct: Number(maxLossPct),
        riskPerTradePct: Number(riskPct),
        payoutBufferUsd: Number(payoutBufferUsd),
      }),
    [stressAccount, dailyLossPct, maxLossPct, riskPct, payoutBufferUsd],
  );
  const ddAlert = useMemo(
    () => evaluateDrawdownAlerts(hud.dailyLossPctUsed, hud.maxLossPctUsed),
    [hud.dailyLossPctUsed, hud.maxLossPctUsed],
  );
  const breachGauge = useMemo(() => evaluateRiskBreachGauge(hud), [hud]);
  const burnRate = useMemo(
    () =>
      computeRiskBurnRate({
        trades: state.journal.trades,
        dailyHeadroomUsd: hud.dailyHeadroom,
        breached: hud.breached,
      }),
    [state.journal.trades, hud.dailyHeadroom, hud.breached],
  );
  const payoutTrack = useMemo(
    () =>
      computePayoutTracker({
        startingEquity: state.execution.startingEquity,
        currentEquity: state.execution.equity.equity,
        profitTargetPct: cfg.profitTargetPct,
        maxHeadroomUsd: hud.maxHeadroom,
      }),
    [state.execution.startingEquity, state.execution.equity.equity, cfg.profitTargetPct, hud.maxHeadroom],
  );
  const asymmetryRatio = useMemo(
    () =>
      computeRiskAsymmetryRatio({
        remainingTargetUsd: payoutTrack.remainingToTargetUsd,
        dailyHeadroomUsd: hud.dailyHeadroom,
        maxHeadroomUsd: hud.maxHeadroom,
        breached: hud.breached,
      }),
    [payoutTrack.remainingToTargetUsd, hud.dailyHeadroom, hud.maxHeadroom, hud.breached],
  );
  const floorCushion = useMemo(
    () =>
      computeRiskFloorCushion({
        equityUsd: state.execution.equity.equity,
        floorUsd: hud.maxFloor,
        startingEquityUsd: state.execution.startingEquity,
        riskPerTradePct: cfg.maxRiskPerTradePct,
        breached: hud.breached,
      }),
    [state.execution.equity.equity, hud.maxFloor, state.execution.startingEquity, cfg.maxRiskPerTradePct, hud.breached],
  );
  const kellyMeta = useMemo(() => {
    const jWr = state.journal.metrics.winRate;
    const jPayoff = state.journal.metrics.avgWinLossRatio;
    const hasJournal =
      typeof jWr === "number" &&
      Number.isFinite(jWr) &&
      jWr > 0 &&
      typeof jPayoff === "number" &&
      Number.isFinite(jPayoff) &&
      jPayoff > 0;
    const result = computeRiskKellySizing({
      winRate: hasJournal ? jWr : Number(winRate),
      avgWinLossRatio: hasJournal ? jPayoff : Number(avgWinR),
      currentRiskPct: cfg.maxRiskPerTradePct,
      closedTrades: hasJournal ? state.journal.metrics.closedTrades : null,
    });
    return { result, source: hasJournal ? ("journal" as const) : ("sim" as const) };
  }, [
    state.journal.metrics.winRate,
    state.journal.metrics.avgWinLossRatio,
    state.journal.metrics.closedTrades,
    winRate,
    avgWinR,
    cfg.maxRiskPerTradePct,
  ]);
  const kellySizing = kellyMeta.result;
  const resetBudget = useMemo(
    () =>
      computeDailyResetBudget({
        nowMs,
        dailyHeadroomUsd: hud.dailyHeadroom,
        equity: state.execution.equity.equity,
        maxRiskPerTradePct: cfg.maxRiskPerTradePct,
        plannedTradesRemaining: 3,
      }),
    [nowMs, hud.dailyHeadroom, state.execution.equity.equity, cfg.maxRiskPerTradePct],
  );
  const consistencyGate = useMemo(
    () => evaluateRiskConsistencyGate(state.journal.trades),
    [state.journal.trades],
  );
  const targetEta = useMemo(
    () =>
      computeRiskTargetEta({
        remainingTargetUsd: payoutTrack.remainingToTargetUsd,
        extraConsistencyProfitUsd: consistencyGate.extraProfitNeededUsd,
        targetProfitUsd: payoutTrack.targetUsd,
        consistencySharePct: consistencyGate.targetSharePct,
        dailyStats: state.journal.dailyStats,
      }),
    [
      payoutTrack.remainingToTargetUsd,
      payoutTrack.targetUsd,
      consistencyGate.extraProfitNeededUsd,
      consistencyGate.targetSharePct,
      state.journal.dailyStats,
    ],
  );
  const challengeDays = useMemo(
    () =>
      evaluateChallengeTradingDays({
        trades: state.journal.trades,
        minTradingDays,
        nowMs,
        profitTargetMet: payoutTrack.passed,
        consistencyPassed: consistencyGate.payoutEligible,
      }),
    [state.journal.trades, minTradingDays, nowMs, payoutTrack.passed, consistencyGate.payoutEligible],
  );
  const payoutChecklist = useMemo(
    () =>
      buildRiskPayoutChecklist({
        payout: payoutTrack,
        consistency: consistencyGate,
        tradingDays: challengeDays,
        breached: hud.breached,
        killSwitchArmed: state.execution.status.killSwitch.on,
      }),
    [payoutTrack, consistencyGate, challengeDays, hud.breached, state.execution.status.killSwitch.on],
  );
  const rorResult = useMemo(
    () =>
      computeRiskOfRuin({
        winRate: Number(winRate),
        avgWinR: Number(avgWinR),
        avgLossR: 1,
        riskPerTradePct: Number(riskPct),
        maxDrawdownPct: Number(maxLossPct),
      }),
    [winRate, avgWinR, riskPct, maxLossPct],
  );
  const ruinTailMatrix = useMemo(
    () =>
      buildRuinTailMatrix({
        winRate: Number(winRate),
        avgWinR: Number(avgWinR),
        avgLossR: 1,
      }),
    [winRate, avgWinR],
  );
  const riskSlope = useMemo(
    () =>
      computeRiskSensitivitySlope({
        winRate: Number(winRate),
        avgWinR: Number(avgWinR),
        avgLossR: 1,
        riskPerTradePct: Number(riskPct),
        maxDrawdownPct: Number(maxLossPct),
      }),
    [winRate, avgWinR, riskPct, maxLossPct],
  );
  const riskFrontier = useMemo(
    () =>
      computeRiskOptimalFrontier({
        winRate: Number(winRate),
        avgWinR: Number(avgWinR),
        avgLossR: 1,
        riskPerTradePct: Number(riskPct),
        maxDrawdownPct: Number(maxLossPct),
      }),
    [winRate, avgWinR, riskPct, maxLossPct],
  );
  const riskPfFloor = useMemo(
    () =>
      computeRiskPfFloor({
        winRate: Number(winRate),
        avgWinR: Number(avgWinR),
        avgLossR: 1,
      }),
    [winRate, avgWinR],
  );

  return {
    rulesValid,
    stressResult,
    ddAlert,
    breachGauge,
    burnRate,
    payoutTrack,
    asymmetryRatio,
    floorCushion,
    kellyMeta,
    kellySizing,
    resetBudget,
    consistencyGate,
    targetEta,
    challengeDays,
    payoutChecklist,
    rorResult,
    ruinTailMatrix,
    riskSlope,
    riskFrontier,
    riskPfFloor,
  };
}
