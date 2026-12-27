import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, CheckCircle2, Clock, History, Play, ShieldCheck, Sliders, X, XCircle } from "lucide-react";
import { api } from "../api";
import { useI18n } from "../i18n";
import {
  computeRiskDelta,
  loadRiskHistory,
  removeRiskHistory,
  saveRiskHistory,
  upsertRiskHistory,
  type RiskHistoryEntry,
} from "../riskHistory";
import { computePayoutTracker } from "../payoutTracker";
import { computeDailyResetBudget } from "../riskResetTimer";
import { evaluateRiskConsistencyGate } from "../riskConsistencyGate";
import { evaluateChallengeTradingDays } from "../riskChallengeTimer";
import { buildRiskPayoutChecklist } from "../riskPayoutChecklist";
import { evaluateRiskBreachGauge } from "../riskBreachGauge";
import { computeRiskBurnRate } from "../riskBurnRate";
import { computeRiskAsymmetryRatio, formatAsymmetryRatio } from "../riskAsymmetryRatio";
import { computeRiskFloorCushion } from "../riskFloorCushion";
import { computeRiskKellySizing } from "../riskKellySizing";
import { buildRuinTailMatrix } from "../riskRuinTailMatrix";
import { computeRiskSensitivitySlope } from "../riskSensitivitySlope";
import { computeRiskOptimalFrontier } from "../riskOptimalFrontier";
import { computeRiskPfFloor } from "../riskProfitFactorFloor";
import { RiskDiagnosticsSection } from "./risk/RiskDiagnosticsSection";
import { MonteCarloSimulatorPanel } from "./risk/MonteCarloSimulatorPanel";
import { computeRiskTargetEta } from "../riskTargetEta";
import {
  computeRiskOfRuin,
  evaluateDrawdownAlerts,
} from "../riskOfRuin";
import {
  PROP_SCENARIO_PRESETS,
  computeDrawdownStress,
  validateRiskConfigDraft,
  type PropScenarioPreset,
} from "../riskScenarios";
import type { GlobalAppState } from "../types";

interface RiskTabProps {
  state: GlobalAppState;
  onRefresh: () => Promise<void>;
  onToast: (kind: "ok" | "warn" | "err", msg: string) => void;
}

export function RiskTab({ state, onRefresh, onToast }: RiskTabProps) {
  const { t } = useI18n();
  const hud = state.risk.hud;
  const cfg = state.risk.config;

  const [dailyLossPct, setDailyLossPct] = useState(String(cfg.dailyLossPct));
  const [maxLossPct, setMaxLossPct] = useState(String(cfg.maxLossPct));
  const [maxRiskPerTradePct, setMaxRiskPerTradePct] = useState(String(cfg.maxRiskPerTradePct));
  const [maxLossMode, setMaxLossMode] = useState(cfg.maxLossMode);
  const [selectedPresetId, setSelectedPresetId] = useState<string | null>(null);
  const [stressAccount, setStressAccount] = useState(String(Math.max(10_000, Math.round(state.execution.startingEquity))));
  const [payoutBufferUsd, setPayoutBufferUsd] = useState("2500");

  // Monte Carlo inputs
  const [winRate, setWinRate] = useState("0.54");
  const [avgWinR, setAvgWinR] = useState("1.8");
  const [tradesPerDay, setTradesPerDay] = useState("3");
  const [riskPct, setRiskPct] = useState(String(cfg.maxRiskPerTradePct));
  const [simRunning, setSimRunning] = useState(false);
  const [simResult, setSimResult] = useState<Record<string, unknown> | null>(null);
  const [mcHistory, setMcHistory] = useState<RiskHistoryEntry[]>(() => loadRiskHistory());
  const [minTradingDays, setMinTradingDays] = useState<4 | 5>(4);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const id = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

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

  const handleApplyPreset = (preset: PropScenarioPreset) => {
    setSelectedPresetId(preset.id);
    setDailyLossPct(String(preset.dailyLossPct));
    setMaxLossPct(String(preset.maxLossPct));
    setMaxRiskPerTradePct(String(preset.maxRiskPerTradePct));
    setMaxLossMode(preset.maxLossMode);
    setRiskPct(String(preset.maxRiskPerTradePct));
    setStressAccount(String(preset.accountSize));
    setPayoutBufferUsd(String(preset.payoutBufferUsd));
    onToast("ok", `${t("risk.presetApplied")} ${preset.label}`);
  };

  const handleSaveRules = async () => {
    if (!rulesValid) {
      onToast("warn", t("risk.rulesInvalid"));
      return;
    }
    try {
      await api.updateRiskConfig({
        dailyLossPct: Number(dailyLossPct),
        maxLossPct: Number(maxLossPct),
        maxRiskPerTradePct: Number(maxRiskPerTradePct),
        maxLossMode,
      });
      onToast("ok", t("risk.rulesUpdated"));
      await onRefresh();
    } catch (e) {
      onToast("err", e instanceof Error ? e.message : String(e));
    }
  };

  const handleRunSim = async () => {
    setSimRunning(true);
    try {
      const res = await api.runMonteCarlo({
        winRate: Number(winRate),
        avgWinR: Number(avgWinR),
        avgLossR: 1,
        tradesPerDay: Number(tradesPerDay),
        riskPct: Number(riskPct),
        paths: 3000,
      });
      setSimResult(res.result);
      const pa = res.result.perAttempt as { passProbability?: number } | undefined;
      const fd = res.result.funded as { blownProbability?: number; payoutProbability?: number } | undefined;
      const evObj = res.result.ev as { evTotal?: number } | undefined;
      const entry: RiskHistoryEntry = {
        id: `mc-${Date.now()}`,
        at: new Date().toISOString(),
        mode: maxLossMode,
        winRate: Number(winRate),
        avgWinR: Number(avgWinR),
        tradesPerDay: Number(tradesPerDay),
        riskPct: Number(riskPct),
        passProb: Number(pa?.passProbability ?? 0),
        blownProb: Number(fd?.blownProbability ?? 0),
        payoutProb: Number(fd?.payoutProbability ?? 0),
        evTotal: Number(evObj?.evTotal ?? 0),
      };
      setMcHistory((prev) => {
        const next = upsertRiskHistory(prev, entry);
        saveRiskHistory(next);
        return next;
      });
      onToast("ok", t("risk.mcCompleted"));
    } catch (e) {
      onToast("err", e instanceof Error ? e.message : String(e));
    } finally {
      setSimRunning(false);
    }
  };

  const perAttempt = simResult?.perAttempt as
    | { passProbability?: number; failureBreakdown?: Record<string, number>; avgDaysWhenPassed?: number }
    | undefined;
  const ev = simResult?.ev as { evTotal?: number; pPositive?: number } | undefined;
  const funded = simResult?.funded as
    | {
        blownProbability?: number;
        payoutProbability?: number;
        horizonTradingDays?: number;
        avgPayoutEvents?: number;
        payoutTotal?: { mean?: number };
      }
    | undefined;
  const isTrailingMode = maxLossMode !== "static-initial";
  const showTrailingCompressionNote = isTrailingMode && (funded?.blownProbability ?? 0) >= 0.9;

  return (
    <div className="h-full overflow-y-auto p-5">
      <div className="mx-auto max-w-7xl space-y-5">
        {/* Live RuleState Gauges */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" />
                <h3 className="text-sm font-semibold text-slate-100">{t("risk.liveGateTitle")}</h3>
                <span
                  className={`shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 font-mono text-[9.5px] font-bold ring-1 ${
                    ddAlert.level === "critical"
                      ? "bg-rose-500/20 text-rose-300 ring-rose-500/40"
                      : ddAlert.level === "warning"
                        ? "bg-amber-500/20 text-amber-300 ring-amber-500/40"
                        : "bg-emerald-500/15 text-emerald-300 ring-emerald-500/35"
                  }`}
                >
                  {ddAlert.level === "critical"
                    ? t("risk.alert.crit")
                    : ddAlert.level === "warning"
                      ? t("risk.alert.warn")
                      : t("risk.alert.ok")}
                </span>
              </div>
              <span className="shrink-0 whitespace-nowrap font-mono text-[9.5px] text-cyan-300">@luxalgo/prop-firm-sim-core</span>
            </div>
            <p className="mt-1 text-xs text-slate-400">{hud.ruleName}</p>

            <div className="mt-4 space-y-3 font-mono text-xs tabular-nums">
              <div>
                <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                  <span className="whitespace-nowrap text-slate-400">{t("risk.dailyFloor")} ${hud.dailyFloor.toLocaleString()}</span>
                  <span className="whitespace-nowrap text-emerald-400">
                    {t("risk.headroom")} ${hud.dailyHeadroom.toLocaleString()} ({hud.dailyLossPctUsed}% {t("risk.used")})
                  </span>
                </div>
                <div className="relative h-2 overflow-hidden rounded-full bg-slate-800">
                  <div
                    className={`h-full transition-all ${
                      breachGauge.dailyTier === "breached" || breachGauge.dailyTier === "critical"
                        ? "bg-rose-500"
                        : breachGauge.dailyTier === "caution"
                          ? "bg-amber-400"
                          : "bg-emerald-500"
                    }`}
                    style={{ width: `${breachGauge.dailyPctUsed}%` }}
                  />
                  <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-slate-600/70" />
                  <div className="pointer-events-none absolute inset-y-0 left-[80%] w-px bg-rose-400/50" />
                </div>
              </div>

              <div>
                <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                  <span className="whitespace-nowrap text-slate-400">{t("risk.maxFloor")} ${hud.maxFloor.toLocaleString()}</span>
                  <span className="whitespace-nowrap text-cyan-400">
                    {t("risk.headroom")} ${hud.maxHeadroom.toLocaleString()} ({hud.maxLossPctUsed}% {t("risk.used")})
                  </span>
                </div>
                <div className="relative h-2 overflow-hidden rounded-full bg-slate-800">
                  <div
                    className={`h-full transition-all ${
                      breachGauge.maxTier === "breached" || breachGauge.maxTier === "critical"
                        ? "bg-rose-500"
                        : breachGauge.maxTier === "caution"
                          ? "bg-amber-400"
                          : "bg-cyan-500"
                    }`}
                    style={{ width: `${breachGauge.maxPctUsed}%` }}
                  />
                  <div className="pointer-events-none absolute inset-y-0 left-1/2 w-px bg-slate-600/70" />
                  <div className="pointer-events-none absolute inset-y-0 left-[80%] w-px bg-rose-400/50" />
                </div>
              </div>

              {/* Dual Daily / Max-DD Breach-Proximity Summary */}
              <div
                className={`flex flex-wrap items-center justify-between gap-2 rounded border px-2.5 py-1.5 text-[10.5px] ${
                  breachGauge.tier === "breached" || breachGauge.tier === "critical"
                    ? "border-rose-500/40 bg-rose-950/30 text-rose-200"
                    : breachGauge.tier === "caution"
                      ? "border-amber-500/35 bg-amber-950/20 text-amber-200"
                      : "border-emerald-500/25 bg-[#090c13] text-slate-300"
                }`}
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                      breachGauge.tier === "breached" || breachGauge.tier === "critical"
                        ? "bg-rose-500/20 text-rose-300"
                        : breachGauge.tier === "caution"
                          ? "bg-amber-500/20 text-amber-300"
                          : "bg-emerald-500/20 text-emerald-300"
                    }`}
                  >
                    {breachGauge.tier === "breached"
                      ? t("risk.gauge.breached")
                      : breachGauge.tier === "critical"
                        ? t("risk.gauge.critical")
                        : breachGauge.tier === "caution"
                          ? t("risk.gauge.caution")
                          : t("risk.gauge.safe")}
                  </span>
                  <span className="text-slate-400">
                    {t("risk.gauge.tightest")}:{" "}
                    <strong className="text-slate-100">
                      {breachGauge.bindingConstraint === "daily"
                        ? t("risk.gauge.daily")
                        : breachGauge.bindingConstraint === "max"
                          ? t("risk.gauge.max")
                          : t("risk.gauge.tie")}
                    </strong>
                  </span>
                </div>
                <span className="whitespace-nowrap font-semibold">
                  {t("risk.gauge.drop")}{" "}
                  {breachGauge.tightestDropPct !== null ? `-${breachGauge.tightestDropPct.toFixed(2)}%` : "—"} (
                  ${Math.round(breachGauge.tightestBufferUsd).toLocaleString()})
                </span>
              </div>

              <RiskDiagnosticsSection
                burnRate={burnRate}
                asymmetryRatio={asymmetryRatio}
                floorCushion={floorCushion}
                kellyMeta={kellyMeta}
              />

              <div className="border-t border-slate-800/80 pt-3">
                <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-slate-300">
                    <span>{t("risk.payout.title")}</span>
                    <span
                      className={`shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                        payoutTrack.tier === "passed"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : payoutTrack.tier === "close"
                            ? "bg-cyan-500/20 text-cyan-300"
                            : payoutTrack.tier === "underwater"
                              ? "bg-rose-500/20 text-rose-300"
                              : "bg-slate-800 text-slate-300"
                      }`}
                    >
                      {t(`risk.payout.tier.${payoutTrack.tier}`)}
                    </span>
                  </span>
                  <span className={payoutTrack.netProfitUsd >= 0 ? "text-emerald-300" : "text-rose-300"}>
                    {payoutTrack.progressPct.toFixed(1)}% (${Math.round(payoutTrack.netProfitUsd).toLocaleString()} / ${Math.round(payoutTrack.targetUsd).toLocaleString()})
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                  <div
                    className={`h-full transition-all ${
                      payoutTrack.passed
                        ? "bg-emerald-400"
                        : payoutTrack.tier === "close"
                          ? "bg-cyan-400"
                          : "bg-amber-400"
                    }`}
                    style={{ width: `${payoutTrack.barPct}%` }}
                  />
                </div>
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[10px] text-slate-400">
                  <span>{t("risk.payout.remaining")}: ${Math.round(payoutTrack.remainingToTargetUsd).toLocaleString()}</span>
                  <span>{t("risk.payout.est")}: <strong className="text-emerald-300">${Math.round(payoutTrack.estimatedPayoutUsd).toLocaleString()}</strong></span>
                  <span>{t("risk.payout.bufRatio")}: <strong className="text-cyan-300">{payoutTrack.bufferToTargetRatio.toFixed(2)}x</strong></span>
                </div>
              </div>

              <div className="border-t border-slate-800/80 pt-3">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-slate-300">
                    <Clock className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
                    <span>{t("risk.reset.title")}</span>
                    <span
                      className={`shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                        resetBudget.tier === "locked"
                          ? "bg-rose-500/20 text-rose-300"
                          : resetBudget.tier === "caution"
                            ? "bg-amber-500/20 text-amber-300"
                            : "bg-emerald-500/15 text-emerald-300"
                      }`}
                    >
                      {t(`risk.reset.tier.${resetBudget.tier}`)}
                    </span>
                  </span>
                  <span className="text-cyan-300">
                    {t("risk.reset.nextReset")} <strong>{resetBudget.formattedCountdown}</strong>
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[10px] text-slate-400">
                  <span>{t("risk.reset.perTrade")}: <strong className="text-slate-200">${Math.round(resetBudget.oneRBudgetUsd).toLocaleString()}</strong></span>
                  <span>{t("risk.reset.tradesLeft")}: <strong className={resetBudget.tier === "locked" ? "text-rose-400" : resetBudget.tier === "caution" ? "text-amber-300" : "text-emerald-300"}>{resetBudget.remainingTradesAt1R}</strong></span>
                  <span>{t("risk.reset.avgBudget")}: <strong className="text-cyan-300">${Math.round(resetBudget.perTradeCapUsd).toLocaleString()}</strong></span>
                </div>
              </div>

              <div className="border-t border-slate-800/80 pt-3">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-slate-300">
                    <span>{t("risk.consist.title")}</span>
                    <span
                      className={`shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                        consistencyGate.status === "pass"
                          ? "bg-emerald-500/15 text-emerald-300"
                          : consistencyGate.status === "warn"
                            ? "bg-amber-500/20 text-amber-300"
                            : consistencyGate.status === "breach"
                              ? "bg-rose-500/20 text-rose-300"
                              : "bg-slate-800 text-slate-400"
                      }`}
                    >
                      {consistencyGate.status === "pass"
                        ? t("risk.consist.pass")
                        : consistencyGate.status === "warn"
                          ? t("risk.consist.warn")
                          : consistencyGate.status === "breach"
                            ? t("risk.consist.breach")
                            : t("risk.consist.noProfit")}
                    </span>
                  </span>
                  <span className="text-slate-300">
                    {t("risk.consist.share")}:{" "}
                    <strong
                      className={
                        consistencyGate.status === "pass"
                          ? "text-emerald-300"
                          : consistencyGate.status === "warn"
                            ? "text-amber-300"
                            : consistencyGate.status === "breach"
                              ? "text-rose-300"
                              : "text-slate-400"
                      }
                    >
                      {consistencyGate.bestDaySharePct !== null
                        ? `${consistencyGate.bestDaySharePct.toFixed(1)}%`
                        : "—"}
                    </strong>
                    <span className="text-slate-500"> / {consistencyGate.targetSharePct}%</span>
                  </span>
                </div>
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[10px] text-slate-400">
                  <span>
                    {t("risk.consist.bestDay")}:{" "}
                    <strong className="text-slate-200">
                      {consistencyGate.bestDayKey
                        ? `${consistencyGate.bestDayKey.slice(5)} (${consistencyGate.bestDayPnl >= 0 ? "+" : "-"}$${Math.round(Math.abs(consistencyGate.bestDayPnl)).toLocaleString()})`
                        : "—"}
                    </strong>
                  </span>
                  <span>
                    {consistencyGate.payoutEligible ? (
                      <strong className="text-emerald-300">{t("risk.consist.eligible")}</strong>
                    ) : consistencyGate.extraProfitNeededUsd > 0 ? (
                      <>
                        {t("risk.consist.needMore")}:{" "}
                        <strong className="text-amber-300">
                          +${Math.ceil(consistencyGate.extraProfitNeededUsd).toLocaleString()}
                        </strong>
                      </>
                    ) : (
                      <span>{t("risk.consist.empty")}</span>
                    )}
                  </span>
                </div>
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-1.5 font-mono text-[10px] tabular-nums">
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-slate-400">
                    <span className="font-sans text-[10px] font-semibold text-slate-300">
                      {t("risk.eta.title")}:
                    </span>
                    <strong className="text-slate-100">
                      {targetEta.estimatedDays !== null ? `${targetEta.estimatedDays}d` : "—"}
                    </strong>
                    {targetEta.effectiveDailyPaceUsd !== null && (
                      <span>
                        +${Math.round(targetEta.effectiveDailyPaceUsd).toLocaleString()}/d
                        {targetEta.isCappedByConsistency ? ` (${t("risk.eta.capped")})` : ""}
                      </span>
                    )}
                  </div>
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold ${
                      targetEta.tier === "ready" || targetEta.tier === "fast"
                        ? "bg-emerald-500/15 text-emerald-300"
                        : targetEta.tier === "steady"
                          ? "bg-cyan-500/15 text-cyan-300"
                          : targetEta.tier === "long"
                            ? "bg-amber-500/20 text-amber-200"
                            : "bg-slate-800 text-slate-400"
                    }`}
                  >
                    {targetEta.tier === "ready"
                      ? t("risk.eta.ready")
                      : targetEta.tier === "fast"
                        ? t("risk.eta.fast")
                        : targetEta.tier === "steady"
                          ? t("risk.eta.steady")
                          : targetEta.tier === "long"
                            ? t("risk.eta.long")
                            : t("risk.eta.noEdge")}
                  </span>
                </div>
              </div>

              <div className="mt-2.5 rounded border border-slate-800/80 bg-slate-950/60 p-2 text-[11px]">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-slate-300">
                    <span>{t("risk.days.title")}</span>
                    <span
                      className={`shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                        challengeDays.challengeReady
                          ? "bg-emerald-500/20 text-emerald-300"
                          : challengeDays.daysMet
                            ? "bg-sky-500/15 text-sky-300"
                            : challengeDays.status === "in_progress"
                              ? "bg-amber-500/15 text-amber-300"
                              : "bg-slate-800 text-slate-400"
                      }`}
                    >
                      {challengeDays.challengeReady
                        ? t("risk.days.challengeReady")
                        : challengeDays.daysMet
                          ? t("risk.days.ready")
                          : challengeDays.status === "in_progress"
                            ? t("risk.days.inProgress")
                            : t("risk.days.notStarted")}
                    </span>
                  </span>
                  <div className="flex items-center gap-1">
                    {([4, 5] as const).map((days) => (
                      <button
                        key={days}
                        type="button"
                        onClick={() => setMinTradingDays(days)}
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-semibold transition ${
                          minTradingDays === days
                            ? "bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40"
                            : "bg-slate-900 text-slate-400 hover:text-slate-200"
                        }`}
                      >
                        {days}d
                      </button>
                    ))}
                  </div>
                </div>
                <div className="mb-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800/80">
                  <div
                    className={`h-full rounded-full transition-all ${
                      challengeDays.challengeReady
                        ? "bg-emerald-400"
                        : challengeDays.daysMet
                          ? "bg-sky-400"
                          : "bg-amber-400"
                    }`}
                    style={{ width: `${challengeDays.progressPct.toFixed(1)}%` }}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[10px] text-slate-400">
                  <span>
                    {t("risk.days.completed")}:{" "}
                    <strong className="text-slate-200">
                      {challengeDays.completedDays}/{challengeDays.minTradingDays}
                    </strong>
                    {challengeDays.todayActive && (
                      <span className="ml-1.5 text-emerald-300">· {t("risk.days.todayDone")}</span>
                    )}
                  </span>
                  <span>
                    {challengeDays.challengeReady ? (
                      <strong className="text-emerald-300">{t("risk.days.challengeReady")}</strong>
                    ) : challengeDays.daysMet ? (
                      <span className="text-sky-300">{t("risk.days.pendingGates")}</span>
                    ) : (
                      <>
                        {t("risk.days.remaining")}:{" "}
                        <strong className="text-amber-300">{challengeDays.remainingDays}d</strong>
                      </>
                    )}
                  </span>
                </div>
              </div>

              <div className="mt-2.5 rounded border border-slate-800/80 bg-slate-950/60 p-2 text-[10.5px]">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <span className="flex items-center gap-1.5 text-slate-300">
                    <span>
                      {t("risk.ready.title")} ({payoutChecklist.passedCount}/{payoutChecklist.totalGates})
                    </span>
                    <span
                      className={`shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                        payoutChecklist.overallStatus === "ready"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : payoutChecklist.overallStatus === "blocked"
                            ? "bg-rose-500/20 text-rose-300"
                            : "bg-amber-500/15 text-amber-300"
                      }`}
                    >
                      {payoutChecklist.overallStatus === "ready"
                        ? t("risk.ready.ready")
                        : payoutChecklist.overallStatus === "blocked"
                          ? t("risk.ready.blocked")
                          : t("risk.ready.inProgress")}
                    </span>
                  </span>
                  {payoutChecklist.payoutReady && payoutChecklist.estimatedPayoutUsd > 0 ? (
                    <span className="text-[10px] text-emerald-300">
                      {t("risk.ready.estPayout")}:{" "}
                      <strong>${Math.round(payoutChecklist.estimatedPayoutUsd).toLocaleString()}</strong>
                    </span>
                  ) : payoutChecklist.blockerReason ? (
                    <span className="text-[9.5px] font-semibold text-rose-300">
                      {payoutChecklist.blockerReason}
                    </span>
                  ) : null}
                </div>
                <div className="space-y-1 text-[10px]">
                  {payoutChecklist.gates.map((gate) => (
                    <div key={gate.id} className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1.5 text-slate-300">
                        {gate.status === "pass" ? (
                          <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-400" />
                        ) : gate.status === "blocked" ? (
                          <XCircle className="h-3 w-3 shrink-0 text-rose-400" />
                        ) : (
                          <Clock className="h-3 w-3 shrink-0 text-amber-400" />
                        )}
                        <span>
                          {gate.id === "target"
                            ? t("risk.ready.gateTarget")
                            : gate.id === "consistency"
                              ? t("risk.ready.gateConsistency")
                              : t("risk.ready.gateDays")}
                        </span>
                      </span>
                      <span
                        className={
                          gate.status === "pass"
                            ? "font-semibold text-emerald-300"
                            : gate.status === "blocked"
                              ? "font-semibold text-rose-300"
                              : "text-slate-400"
                        }
                      >
                        {gate.detail}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>

          {/* Configure Hard Gate Rules */}
          <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Sliders className="h-4 w-4 shrink-0 text-amber-400" />
                <h3 className="text-sm font-semibold text-slate-100">{t("risk.paramsTitle")}</h3>
              </div>
              <button
                type="button"
                disabled={!rulesValid}
                onClick={() => void handleSaveRules()}
                className="shrink-0 whitespace-nowrap rounded bg-emerald-500/20 px-2.5 py-1 text-xs font-semibold text-emerald-300 ring-1 ring-emerald-500/40 hover:bg-emerald-500/30 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {t("risk.applyLiveGate")}
              </button>
            </div>
            {/* Prop-Firm Challenge Scenario Presets */}
            <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
              <span className="text-[10.5px] font-medium text-slate-500">{t("risk.presetsTitle")}</span>
              {PROP_SCENARIO_PRESETS.map((preset) => {
                const active = selectedPresetId === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => handleApplyPreset(preset)}
                    className={`shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 font-mono text-[10px] font-semibold transition ${
                      active
                        ? "bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-500/50"
                        : "bg-slate-800/80 text-slate-300 hover:bg-slate-700 hover:text-white"
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
            {!rulesValid && (
              <div className="mt-2 flex items-center gap-1.5 rounded border border-rose-500/40 bg-rose-950/30 px-2.5 py-1 text-[10.5px] text-rose-300">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span>{t("risk.rulesInvalid")}</span>
              </div>
            )}
            <div className="mt-3 grid grid-cols-2 gap-2.5 text-xs">
              <label className="text-slate-400">
                {t("risk.dailyLossPct")}
                <input
                  type="number"
                  step="0.5"
                  value={dailyLossPct}
                  onChange={(e) => setDailyLossPct(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-700 bg-[#090c13] px-2 py-1 font-mono text-slate-100"
                />
              </label>
              <label className="text-slate-400">
                {t("risk.maxDdPct")}
                <input
                  type="number"
                  step="0.5"
                  value={maxLossPct}
                  onChange={(e) => setMaxLossPct(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-700 bg-[#090c13] px-2 py-1 font-mono text-slate-100"
                />
              </label>
              <label className="text-slate-400">
                {t("risk.maxRiskTrade")}
                <input
                  type="number"
                  step="0.25"
                  value={maxRiskPerTradePct}
                  onChange={(e) => setMaxRiskPerTradePct(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-700 bg-[#090c13] px-2 py-1 font-mono text-slate-100"
                />
              </label>
              <label className="text-slate-400">
                {t("risk.ddMode")}
                <select
                  value={maxLossMode}
                  onChange={(e) => setMaxLossMode(e.target.value as typeof maxLossMode)}
                  className="mt-1 w-full rounded border border-slate-700 bg-[#090c13] px-2 py-1 font-mono text-slate-100"
                >
                  <option value="trailing-realized-eod">Trailing EOD</option>
                  <option value="trailing-intraday-unrealized">Trailing Intraday</option>
                  <option value="trailing-locks-at-initial">Trailing Locks at Initial</option>
                  <option value="static-initial">Static Initial</option>
                </select>
              </label>
            </div>
          </div>
        </div>

        {/* Interactive Drawdown Stress & Payout Buffer Calculator */}
        <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-100">{t("risk.stressTitle")}</h3>
            <span
              className={`shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 font-mono text-[10px] font-bold uppercase ring-1 ${
                stressResult.survivalTier === "safe"
                  ? "bg-emerald-500/15 text-emerald-300 ring-emerald-500/40"
                  : stressResult.survivalTier === "moderate"
                    ? "bg-amber-500/15 text-amber-300 ring-amber-500/40"
                    : "bg-rose-500/15 text-rose-300 ring-rose-500/40"
              }`}
            >
              {stressResult.survivalTier === "safe"
                ? t("risk.tierSafe")
                : stressResult.survivalTier === "moderate"
                  ? t("risk.tierModerate")
                  : t("risk.tierFragile")}
            </span>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-3 text-xs sm:grid-cols-6">
            <label className="text-slate-400">
              {t("risk.stressAccount")}
              <input
                type="number"
                step="5000"
                value={stressAccount}
                onChange={(e) => setStressAccount(e.target.value)}
                className="mt-1 w-full rounded border border-slate-700 bg-[#090c13] px-2 py-1 font-mono text-slate-100"
              />
            </label>
            <label className="text-slate-400">
              {t("risk.stressBuffer")}
              <input
                type="number"
                step="500"
                value={payoutBufferUsd}
                onChange={(e) => setPayoutBufferUsd(e.target.value)}
                className="mt-1 w-full rounded border border-slate-700 bg-[#090c13] px-2 py-1 font-mono text-slate-100"
              />
            </label>
            <div className="rounded border border-slate-800 bg-[#090c13] p-2 font-mono tabular-nums">
              <div className="text-[10px] text-slate-500">{t("risk.stressRisk1R")}</div>
              <div className="mt-0.5 text-sm font-bold text-slate-100">
                ${Math.round(stressResult.riskPerTradeUsd).toLocaleString()}
              </div>
            </div>
            <div className="rounded border border-slate-800 bg-[#090c13] p-2 font-mono tabular-nums">
              <div className="text-[10px] text-slate-500">{t("risk.stressDailyLosses")}</div>
              <div className="mt-0.5 text-sm font-bold text-amber-300">
                {stressResult.consecutiveLossesToDaily}x
              </div>
            </div>
            <div className="rounded border border-slate-800 bg-[#090c13] p-2 font-mono tabular-nums">
              <div className="text-[10px] text-slate-500">{t("risk.stressMaxLosses")}</div>
              <div
                className={`mt-0.5 text-sm font-bold ${
                  stressResult.survivalTier === "safe"
                    ? "text-emerald-400"
                    : stressResult.survivalTier === "moderate"
                      ? "text-amber-300"
                      : "text-rose-400"
                }`}
              >
                {stressResult.consecutiveLossesToMax}x
              </div>
            </div>
            <div className="rounded border border-slate-800 bg-[#090c13] p-2 font-mono tabular-nums">
              <div className="text-[10px] text-slate-500">{t("risk.stressBufferCov")}</div>
              <div className="mt-0.5 text-sm font-bold text-cyan-300">
                {stressResult.bufferRatioPct.toFixed(0)}%
              </div>
            </div>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2 font-mono text-[11px] tabular-nums sm:grid-cols-4">
            {stressResult.steps.map((step) => (
              <div
                key={step.losses}
                className={`rounded border px-2.5 py-1.5 ${
                  step.breached
                    ? "border-rose-500/40 bg-rose-950/25 text-rose-300"
                    : "border-slate-800 bg-[#090c13] text-slate-200"
                }`}
              >
                <div className="text-[10px] text-slate-400">
                  {t("risk.stressAfterN").replace("{n}", String(step.losses))}
                </div>
                <div className="font-bold">
                  ${Math.round(step.equity).toLocaleString()}
                </div>
              </div>
            ))}
          </div>
        </div>

        <MonteCarloSimulatorPanel
          state={state}
          onToast={onToast}
          winRate={winRate}
          setWinRate={setWinRate}
          avgWinR={avgWinR}
          setAvgWinR={setAvgWinR}
          tradesPerDay={tradesPerDay}
          setTradesPerDay={setTradesPerDay}
          riskPct={riskPct}
          setRiskPct={setRiskPct}
          simRunning={simRunning}
          simResult={simResult}
          handleRunSim={handleRunSim}
          mcHistory={mcHistory}
          setMcHistory={setMcHistory}
          rorResult={rorResult}
          ruinTailMatrix={ruinTailMatrix}
          riskSlope={riskSlope}
          riskFrontier={riskFrontier}
          riskPfFloor={riskPfFloor}
          perAttempt={perAttempt}
          ev={ev}
          funded={funded}
          isTrailingMode={isTrailingMode}
          showTrailingCompressionNote={showTrailingCompressionNote}
        />
      </div>
    </div>
  );
}
