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
import { CollapsibleAuditSection } from "./CollapsibleAuditSection";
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

              <CollapsibleAuditSection
                storageKey="luxalgo.risk.deepDiagnostics"
                title={t("risk.deepDiag.title")}
                count={4}
              >
              {/* Intraday Loss Burn-Rate & Trades-Left Estimate */}
              <div
                className={`flex flex-wrap items-center justify-between gap-2 rounded border px-2.5 py-1.5 text-[10.5px] ${
                  burnRate.tier === "breached" || burnRate.tier === "critical"
                    ? "border-rose-500/40 bg-rose-950/25 text-rose-200"
                    : burnRate.tier === "caution"
                      ? "border-amber-500/35 bg-amber-950/20 text-amber-200"
                      : "border-slate-800/80 bg-[#090c13] text-slate-300"
                }`}
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                      burnRate.tier === "breached" || burnRate.tier === "critical"
                        ? "bg-rose-500/20 text-rose-300"
                        : burnRate.tier === "caution"
                          ? "bg-amber-500/20 text-amber-300"
                          : burnRate.tier === "safe"
                            ? "bg-emerald-500/15 text-emerald-300"
                            : "bg-slate-800 text-slate-400"
                    }`}
                  >
                    {burnRate.tier === "breached"
                      ? t("risk.burn.breached")
                      : burnRate.tier === "critical"
                        ? t("risk.burn.critical")
                        : burnRate.tier === "caution"
                          ? t("risk.burn.caution")
                          : burnRate.tier === "safe"
                            ? t("risk.burn.safe")
                            : t("risk.burn.noLosses")}
                  </span>
                  <span className="text-slate-400">
                    {t("risk.burn.title")}:{" "}
                    <strong className="text-slate-100">
                      {burnRate.avgLossUsd !== null
                        ? `-$${Math.round(burnRate.avgLossUsd).toLocaleString()}`
                        : "—"}
                    </strong>
                    {burnRate.sampleCount > 0 ? ` (${burnRate.sampleCount})` : ""}
                  </span>
                </div>
                <span className="whitespace-nowrap font-semibold">
                  {burnRate.lossesLeftAvg !== null
                    ? `${burnRate.lossesLeftAvg} ${t("risk.burn.left")}`
                    : "—"}
                  {burnRate.lossesLeftWorst !== null && burnRate.lossesLeftWorst !== burnRate.lossesLeftAvg
                    ? ` · ${t("risk.burn.worst")} ${burnRate.lossesLeftWorst}`
                    : ""}
                </span>
              </div>

              {/* Target-vs-Headroom Asymmetry Ratio Pill */}
              <div
                className={`flex flex-wrap items-center justify-between gap-2 rounded border px-2.5 py-1.5 text-[10.5px] ${
                  asymmetryRatio.tier === "breached" || asymmetryRatio.tier === "tight"
                    ? "border-rose-500/40 bg-rose-950/25 text-rose-200"
                    : asymmetryRatio.tier === "balanced"
                      ? "border-amber-500/35 bg-amber-950/20 text-amber-200"
                      : "border-emerald-500/25 bg-[#090c13] text-slate-300"
                }`}
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                      asymmetryRatio.tier === "breached" || asymmetryRatio.tier === "tight"
                        ? "bg-rose-500/20 text-rose-300"
                        : asymmetryRatio.tier === "balanced"
                          ? "bg-amber-500/20 text-amber-300"
                          : "bg-emerald-500/20 text-emerald-300"
                    }`}
                  >
                    {asymmetryRatio.tier === "passed"
                      ? t("risk.asym.passed")
                      : asymmetryRatio.tier === "breached"
                        ? t("risk.asym.breached")
                        : asymmetryRatio.tier === "tight"
                          ? t("risk.asym.tight")
                          : asymmetryRatio.tier === "balanced"
                            ? t("risk.asym.balanced")
                            : t("risk.asym.favorable")}
                  </span>
                  <span className="text-slate-400">
                    {t("risk.asym.title")}:{" "}
                    <strong className="text-slate-100">{formatAsymmetryRatio(asymmetryRatio.requiredRR)}</strong>
                    {" · "}
                    {asymmetryRatio.bindingBasis === "daily"
                      ? t("risk.asym.daily")
                      : asymmetryRatio.bindingBasis === "max"
                        ? t("risk.asym.max")
                        : t("risk.asym.tie")}
                  </span>
                </div>
                <span className="whitespace-nowrap font-semibold">
                  {t("risk.asym.daily")} {formatAsymmetryRatio(asymmetryRatio.dailyRequiredRR)} · {t("risk.asym.max")}{" "}
                  {formatAsymmetryRatio(asymmetryRatio.maxRequiredRR)}
                </span>
              </div>

              {/* Profit-Buffer vs Trailing Floor Cushion Strip */}
              <div
                className={`flex flex-wrap items-center justify-between gap-2 rounded border px-2.5 py-1.5 text-[10.5px] tabular-nums ${
                  floorCushion.tier === "breached" || floorCushion.tier === "danger"
                    ? "border-rose-500/40 bg-rose-950/25 text-rose-200"
                    : floorCushion.tier === "watch"
                      ? "border-amber-500/35 bg-amber-950/20 text-amber-200"
                      : "border-cyan-500/25 bg-[#090c13] text-slate-300"
                }`}
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                      floorCushion.tier === "breached" || floorCushion.tier === "danger"
                        ? "bg-rose-500/20 text-rose-300"
                        : floorCushion.tier === "watch"
                          ? "bg-amber-500/20 text-amber-300"
                          : "bg-emerald-500/20 text-emerald-300"
                    }`}
                  >
                    {floorCushion.tier === "breached"
                      ? t("risk.fcush.breached")
                      : floorCushion.tier === "danger"
                        ? t("risk.fcush.danger")
                        : floorCushion.tier === "watch"
                          ? t("risk.fcush.watch")
                          : t("risk.fcush.safe")}
                  </span>
                  <span className="text-slate-400">
                    {t("risk.fcush.title")}:{" "}
                    <strong className="text-slate-100">
                      ${Math.round(floorCushion.cushionUsd).toLocaleString()}
                    </strong>
                    {floorCushion.cushionR !== null && (
                      <strong className="ml-1 text-cyan-300">
                        ({floorCushion.cushionR.toFixed(1)}R)
                      </strong>
                    )}
                  </span>
                </div>
                <span className="whitespace-nowrap text-[10px] text-slate-400">
                  {t("risk.fcush.buf")}{" "}
                  <strong className={floorCushion.profitBufferUsd > 0 ? "text-emerald-300" : "text-slate-300"}>
                    ${Math.round(floorCushion.profitBufferUsd).toLocaleString()}
                  </strong>
                  {" · "}
                  {t("risk.fcush.unitR")} ${Math.round(floorCushion.oneRiskUsd).toLocaleString()}
                </span>
              </div>

              {/* Kelly-Fraction & Optimal Position-Risk Pill */}
              <div
                className={`flex flex-wrap items-center justify-between gap-2 rounded border px-2.5 py-1.5 text-[10.5px] tabular-nums ${
                  kellySizing.tier === "aggressive" || kellySizing.tier === "negative_edge"
                    ? "border-rose-500/40 bg-rose-950/20 text-rose-200"
                    : kellySizing.tier === "optimal"
                      ? "border-emerald-500/35 bg-emerald-950/15 text-emerald-200"
                      : kellySizing.tier === "conservative"
                        ? "border-cyan-500/25 bg-[#090c13] text-slate-300"
                        : "border-slate-700/70 bg-[#090c13] text-slate-400"
                }`}
              >
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                      kellySizing.tier === "aggressive" || kellySizing.tier === "negative_edge"
                        ? "bg-rose-500/20 text-rose-300"
                        : kellySizing.tier === "optimal"
                          ? "bg-emerald-500/20 text-emerald-300"
                          : kellySizing.tier === "conservative"
                            ? "bg-cyan-500/20 text-cyan-300"
                            : "bg-slate-800 text-slate-400"
                    }`}
                  >
                    {kellySizing.tier === "aggressive"
                      ? t("risk.kelly.aggressive")
                      : kellySizing.tier === "negative_edge"
                        ? t("risk.kelly.negativeEdge")
                        : kellySizing.tier === "optimal"
                          ? t("risk.kelly.optimal")
                          : kellySizing.tier === "conservative"
                            ? t("risk.kelly.conservative")
                            : t("risk.kelly.insufficient")}
                  </span>
                  <span className="text-slate-400">
                    {t("risk.kelly.title")}
                    <span className="ml-1 text-[9px] text-slate-500">
                      ({kellyMeta.source === "journal" ? t("risk.kelly.srcJournal") : t("risk.kelly.srcSim")})
                    </span>
                  </span>
                </div>
                <span className="whitespace-nowrap text-[10px] text-slate-400">
                  {kellySizing.quarterKellyPct !== null && kellySizing.halfKellyPct !== null ? (
                    <>
                      {t("risk.kelly.quarter")}{" "}
                      <strong className="text-cyan-300">{kellySizing.quarterKellyPct.toFixed(1)}%</strong>
                      {" · "}
                      {t("risk.kelly.half")}{" "}
                      <strong className="text-slate-100">{kellySizing.halfKellyPct.toFixed(1)}%</strong>
                      {" · "}
                      {t("risk.kelly.current")}{" "}
                      <strong
                        className={
                          kellySizing.tier === "aggressive" || kellySizing.tier === "negative_edge"
                            ? "text-rose-300"
                            : kellySizing.tier === "optimal"
                              ? "text-emerald-300"
                              : "text-cyan-300"
                        }
                      >
                        {kellySizing.currentRiskPct.toFixed(2)}%
                      </strong>
                    </>
                  ) : (
                    "—"
                  )}
                </span>
              </div>
              </CollapsibleAuditSection>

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

        {/* Monte Carlo Lab */}
        <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-100">{t("risk.mcTitle")}</h3>
              <p className="text-xs text-slate-400">{t("risk.mcDesc")}</p>
            </div>
            <div className="flex items-center gap-2">
              {state.journal.metrics.winRate !== null && (
                <button
                  onClick={() => {
                    if (state.journal.metrics.winRate !== null) {
                      setWinRate(state.journal.metrics.winRate.toFixed(2));
                    }
                    if (state.journal.metrics.avgWinLossRatio !== null) {
                      setAvgWinR(state.journal.metrics.avgWinLossRatio.toFixed(2));
                    }
                    onToast("ok", t("risk.journalSynced"));
                  }}
                  className="rounded bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
                >
                  {t("risk.loadJournal")}
                </button>
              )}
              <button
                disabled={simRunning}
                onClick={() => void handleRunSim()}
                className="flex items-center gap-1.5 rounded bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" /> {simRunning ? t("risk.simulating") : t("risk.runPaths")}
              </button>
            </div>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4 text-xs">
            <label className="text-slate-400">
              {t("risk.winRateInput")}
              <input
                type="number"
                step="0.02"
                value={winRate}
                onChange={(e) => setWinRate(e.target.value)}
                className="mt-1 w-full rounded border border-slate-700 bg-[#090c13] px-2 py-1 font-mono text-slate-100"
              />
            </label>
            <label className="text-slate-400">
              {t("risk.avgWinR")}
              <input
                type="number"
                step="0.1"
                value={avgWinR}
                onChange={(e) => setAvgWinR(e.target.value)}
                className="mt-1 w-full rounded border border-slate-700 bg-[#090c13] px-2 py-1 font-mono text-slate-100"
              />
            </label>
            <label className="text-slate-400">
              {t("risk.tradesPerDay")}
              <input
                type="number"
                step="1"
                value={tradesPerDay}
                onChange={(e) => setTradesPerDay(e.target.value)}
                className="mt-1 w-full rounded border border-slate-700 bg-[#090c13] px-2 py-1 font-mono text-slate-100"
              />
            </label>
            <label className="text-slate-400">
              {t("risk.riskPerTrade")}
              <input
                type="number"
                step="0.25"
                value={riskPct}
                onChange={(e) => setRiskPct(e.target.value)}
                className="mt-1 w-full rounded border border-slate-700 bg-[#090c13] px-2 py-1 font-mono text-slate-100"
              />
            </label>
          </div>

          {/* Live Kelly Criterion & Risk-of-Ruin Telemetry Strip */}
          {rorResult.valid && (
            <div className="mt-3 rounded-lg border border-slate-800 bg-[#090c13] p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] font-semibold text-slate-200">{t("risk.ror.title")}</span>
                <div className="flex flex-wrap items-center gap-1.5">
                  {rorResult.overKelly && (
                    <span className="shrink-0 whitespace-nowrap rounded bg-amber-500/20 px-1.5 py-0.5 font-mono text-[9.5px] font-bold text-amber-300">
                      {t("risk.ror.overKelly")}
                    </span>
                  )}
                  <span
                    className={`shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 font-mono text-[9.5px] font-bold ring-1 ${
                      rorResult.tier === "optimal"
                        ? "bg-emerald-500/15 text-emerald-300 ring-emerald-500/40"
                        : rorResult.tier === "caution"
                          ? "bg-amber-500/15 text-amber-300 ring-amber-500/40"
                          : "bg-rose-500/15 text-rose-300 ring-rose-500/40"
                    }`}
                  >
                    {rorResult.tier === "optimal"
                      ? t("risk.ror.tierOptimal")
                      : rorResult.tier === "caution"
                        ? t("risk.ror.tierCaution")
                        : rorResult.tier === "high"
                          ? t("risk.ror.tierHigh")
                          : t("risk.ror.tierNeg")}
                  </span>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2.5 font-mono text-xs tabular-nums sm:grid-cols-5">
                <div className="rounded border border-slate-800/80 bg-[#0d121c] px-2.5 py-1.5">
                  <div className="text-[9.5px] text-slate-500">{t("risk.ror.expR")}</div>
                  <div className={`mt-0.5 font-bold ${rorResult.expectancyR > 0 ? "text-emerald-400" : "text-rose-400"}`}>
                    {rorResult.expectancyR >= 0 ? "+" : ""}{rorResult.expectancyR.toFixed(2)}R
                  </div>
                </div>
                <div className="rounded border border-slate-800/80 bg-[#0d121c] px-2.5 py-1.5">
                  <div className="text-[9.5px] text-slate-500">{t("risk.ror.fullKelly")}</div>
                  <div className="mt-0.5 font-bold text-slate-200">{rorResult.fullKellyPct.toFixed(1)}%</div>
                </div>
                <div className="rounded border border-slate-800/80 bg-[#0d121c] px-2.5 py-1.5">
                  <div className="text-[9.5px] text-slate-500">{t("risk.ror.halfKelly")}</div>
                  <div className="mt-0.5 font-bold text-cyan-300">{rorResult.halfKellyPct.toFixed(1)}%</div>
                </div>
                <div className="rounded border border-slate-800/80 bg-[#0d121c] px-2.5 py-1.5">
                  <div className="text-[9.5px] text-slate-500">{t("risk.ror.estimate")}</div>
                  <div
                    className={`mt-0.5 font-bold ${
                      rorResult.riskOfRuinPct < 5
                        ? "text-emerald-400"
                        : rorResult.riskOfRuinPct < 20
                          ? "text-amber-300"
                          : "text-rose-400"
                    }`}
                  >
                    {rorResult.riskOfRuinPct < 0.01 ? "<0.01%" : `${rorResult.riskOfRuinPct.toFixed(2)}%`}
                  </div>
                </div>
                <div className="rounded border border-slate-800/80 bg-[#0d121c] px-2.5 py-1.5">
                  <div className="text-[9.5px] text-slate-500">{t("risk.ror.units")}</div>
                  <div className="mt-0.5 font-bold text-slate-200">{rorResult.unitsToRuin.toFixed(1)}R</div>
                </div>
              </div>
            </div>
          )}

          {ruinTailMatrix.valid && (
            <div className="mt-2.5 rounded border border-slate-800/80 bg-[#090c13] p-2.5 font-mono text-[10px] tabular-nums">
              <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                <span className="font-sans text-[10.5px] font-semibold text-slate-300">
                  {t("risk.rtail.title")}
                </span>
                <span className="flex flex-wrap items-center gap-2 text-[9.5px] text-slate-400">
                  <span>
                    {t("risk.rtail.safe")} {ruinTailMatrix.safeCellCount}/{ruinTailMatrix.totalCells}
                  </span>
                  {ruinTailMatrix.bestSafeCell ? (
                    <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-bold text-emerald-300">
                      {t("risk.rtail.best")} {ruinTailMatrix.bestSafeCell.ddPct}%×{ruinTailMatrix.bestSafeCell.riskPct}%
                    </span>
                  ) : (
                    <span className="rounded bg-rose-500/20 px-1.5 py-0.5 font-bold text-rose-300">
                      {t("risk.rtail.noSafe")}
                    </span>
                  )}
                </span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full border-collapse text-center">
                  <thead>
                    <tr className="text-[9px] text-slate-500">
                      <th className="pb-1 text-left font-medium">{t("risk.rtail.dd")}</th>
                      {ruinTailMatrix.riskBands.map((band) => (
                        <th key={band} className="pb-1 font-medium">
                          {band.toFixed(1)}%
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {ruinTailMatrix.rows.map((row) => (
                      <tr key={row.ddPct} className="border-t border-slate-800/70">
                        <td className="py-1 text-left font-semibold text-slate-300">
                          {row.ddPct}%
                        </td>
                        {row.cells.map((cell) => (
                          <td
                            key={`${cell.ddPct}-${cell.riskPct}`}
                            className={`py-1 font-semibold ${
                              cell.tier === "safe"
                                ? "text-emerald-300"
                                : cell.tier === "caution"
                                  ? "text-amber-300"
                                  : "text-rose-300"
                            }`}
                          >
                            {cell.riskOfRuinPct < 0.01 ? "<0.01%" : `${cell.riskOfRuinPct.toFixed(1)}%`}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <CollapsibleAuditSection
                storageKey="luxalgo.risk.deepMc"
                title={t("risk.deepMc.title")}
                count={3}
                compact
              >
              {riskSlope.valid && (
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/70 pt-1.5 font-mono text-[10px] tabular-nums">
                  <span className="font-sans text-[10px] font-semibold text-slate-300">
                    {t("risk.slope.title")}
                  </span>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-slate-400">
                    <span>
                      {t("risk.slope.up")}{" "}
                      <strong
                        className={
                          riskSlope.upDeltaRuinPp >= 5
                            ? "text-rose-300"
                            : riskSlope.upDeltaRuinPp >= 1.5
                              ? "text-amber-300"
                              : "text-emerald-300"
                        }
                      >
                        {riskSlope.upDeltaRuinPp >= 0 ? "+" : ""}
                        {riskSlope.upDeltaRuinPp.toFixed(1)}pp
                      </strong>
                    </span>
                    <span>
                      {t("risk.slope.down")}{" "}
                      <strong className="text-emerald-300">
                        -{Math.max(0, riskSlope.downSaveRuinPp).toFixed(1)}pp
                      </strong>
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[8.5px] font-bold uppercase ${
                        riskSlope.tier === "steep" || riskSlope.tier === "negative_ev"
                          ? "bg-rose-500/20 text-rose-300"
                          : riskSlope.tier === "moderate"
                            ? "bg-amber-500/20 text-amber-200"
                            : "bg-emerald-500/15 text-emerald-300"
                      }`}
                    >
                      {riskSlope.tier === "steep"
                        ? t("risk.slope.steep")
                        : riskSlope.tier === "moderate"
                          ? t("risk.slope.moderate")
                          : riskSlope.tier === "negative_ev"
                            ? t("risk.slope.negEv")
                            : t("risk.slope.flat")}
                    </span>
                  </div>
                </div>
              )}
              {riskFrontier.valid && (
                <div className="mt-1.5 space-y-1 border-t border-slate-800/60 pt-1.5 font-mono text-[10px] tabular-nums">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-sans text-[10px] font-semibold text-slate-300">
                      {t("risk.front.title")}
                    </span>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-slate-400">
                      <span>
                        {t("risk.front.maxSafe")}{" "}
                        <strong
                          className={
                            riskFrontier.maxSafeRiskPct !== null
                              ? "text-emerald-300"
                              : "text-rose-300"
                          }
                        >
                          {riskFrontier.maxSafeRiskPct !== null
                            ? `${riskFrontier.maxSafeRiskPct.toFixed(2)}%`
                            : t("risk.front.none")}
                        </strong>
                      </span>
                      {riskFrontier.bestRatioRiskPct !== null && (
                        <span>
                          {t("risk.front.bestRatio")}{" "}
                          <strong className="text-cyan-300">
                            {riskFrontier.bestRatioRiskPct.toFixed(2)}% (
                            {riskFrontier.bestRatioValue.toFixed(2)}x)
                          </strong>
                        </span>
                      )}
                      <span
                        className={`rounded px-1.5 py-0.5 text-[8.5px] font-bold uppercase ${
                          riskFrontier.status === "within_cap"
                            ? "bg-emerald-500/15 text-emerald-300"
                            : riskFrontier.status === "over_cap"
                              ? "bg-amber-500/20 text-amber-200"
                              : "bg-rose-500/20 text-rose-300"
                        }`}
                      >
                        {riskFrontier.status === "within_cap"
                          ? t("risk.front.withinCap")
                          : riskFrontier.status === "over_cap"
                            ? t("risk.front.overCap")
                            : riskFrontier.status === "negative_ev"
                              ? t("risk.front.negEv")
                              : t("risk.front.noSafe")}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1">
                    {riskFrontier.points.map((pt) => (
                      <span
                        key={pt.riskPct}
                        className={`rounded border px-1.5 py-0.5 text-[9px] ${
                          pt.isMaxSafe
                            ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-200"
                            : pt.isBestRatio
                              ? "border-cyan-500/50 bg-cyan-500/10 text-cyan-200"
                              : pt.safeUnderCap
                                ? "border-slate-700/80 bg-slate-900/60 text-slate-300"
                                : "border-rose-500/35 bg-rose-950/30 text-rose-300"
                        }`}
                      >
                        {pt.riskPct.toFixed(2)}%: {pt.ruinPct.toFixed(1)}%
                      </span>
                    ))}
                  </div>
                </div>
              )}
              {riskPfFloor.valid && (
                <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/60 pt-1.5 font-mono text-[10px] tabular-nums">
                  <span className="font-sans text-[10px] font-semibold text-slate-300">
                    {t("risk.pff.title")}
                  </span>
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-slate-400">
                    <span>
                      {t("risk.pff.beWr")}{" "}
                      <strong className="text-slate-200">
                        {riskPfFloor.breakEvenWrPct.toFixed(1)}%
                      </strong>
                    </span>
                    <span>
                      {t("risk.pff.margin")}{" "}
                      <strong
                        className={
                          riskPfFloor.wrMarginPp <= 0
                            ? "text-rose-300"
                            : riskPfFloor.wrMarginPp < 5
                              ? "text-amber-300"
                              : "text-emerald-300"
                        }
                      >
                        {riskPfFloor.wrMarginPp >= 0 ? "+" : ""}
                        {riskPfFloor.wrMarginPp.toFixed(1)}pp
                      </strong>
                    </span>
                    <span>
                      {t("risk.pff.impliedPf")}{" "}
                      <strong className="text-cyan-300">
                        {riskPfFloor.pfInfinite
                          ? "∞"
                          : riskPfFloor.impliedPf !== null
                            ? riskPfFloor.impliedPf.toFixed(2)
                            : "—"}
                      </strong>
                    </span>
                    {riskPfFloor.minAvgWinRAtCurrentWr !== null && (
                      <span>
                        {t("risk.pff.minR")}{" "}
                        <strong className="text-slate-200">
                          {riskPfFloor.minAvgWinRAtCurrentWr.toFixed(2)}R
                        </strong>
                      </span>
                    )}
                    <span
                      className={`rounded px-1.5 py-0.5 text-[8.5px] font-bold uppercase ${
                        riskPfFloor.tier === "below_be"
                          ? "bg-rose-500/20 text-rose-300"
                          : riskPfFloor.tier === "thin"
                            ? "bg-amber-500/20 text-amber-200"
                            : "bg-emerald-500/15 text-emerald-300"
                      }`}
                    >
                      {riskPfFloor.tier === "robust"
                        ? t("risk.pff.robust")
                        : riskPfFloor.tier === "solid"
                          ? t("risk.pff.solid")
                          : riskPfFloor.tier === "thin"
                            ? t("risk.pff.thin")
                            : t("risk.pff.belowBe")}
                    </span>
                  </div>
                </div>
              )}
              </CollapsibleAuditSection>
            </div>
          )}

          {perAttempt && (
            <div className="mt-4 space-y-2.5 rounded border border-cyan-500/30 bg-cyan-950/20 p-3 font-mono text-xs tabular-nums">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div>
                  <div className="text-[10px] text-slate-400">{t("risk.passProb")}</div>
                  <div className="mt-1 text-xl font-bold text-emerald-400">
                    {((perAttempt.passProbability ?? 0) * 100).toFixed(1)}%
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400">{t("risk.expectedValue")}</div>
                  <div className={`mt-1 text-xl font-bold ${(ev?.evTotal ?? 0) >= 0 ? "text-cyan-300" : "text-rose-400"}`}>
                    ${Math.round(ev?.evTotal ?? 0).toLocaleString()}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400">{t("risk.blownProb")}</div>
                  <div className="mt-1 text-xl font-bold text-amber-300">
                    {((funded?.blownProbability ?? 0) * 100).toFixed(1)}%
                  </div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-400">{t("risk.avgDaysPass")}</div>
                  <div className="mt-1 text-xl font-bold text-slate-100">
                    {(perAttempt.avgDaysWhenPassed ?? 0).toFixed(1)}d
                  </div>
                </div>
              </div>

              {funded && (
                <div className="flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-cyan-500/20 pt-2 text-[10.5px] text-slate-300">
                  <span>
                    {t("risk.fundedHorizon")}:{" "}
                    <strong className="text-slate-100">{funded.horizonTradingDays ?? 90}d</strong>
                  </span>
                  <span>
                    {t("risk.payoutProb")}:{" "}
                    <strong className="text-emerald-300">
                      {((funded.payoutProbability ?? 0) * 100).toFixed(1)}%
                    </strong>
                  </span>
                  <span>
                    {t("risk.avgPayouts")}:{" "}
                    <strong className="text-cyan-300">{(funded.avgPayoutEvents ?? 0).toFixed(1)}x</strong>
                  </span>
                  <span>
                    {t("risk.meanPayout")}:{" "}
                    <strong className="text-slate-100">
                      ${Math.round(funded.payoutTotal?.mean ?? 0).toLocaleString()}
                    </strong>
                  </span>
                  <span className="text-slate-400">{t("risk.withdrawalModelNote")}</span>
                </div>
              )}

              {showTrailingCompressionNote && (
                <div className="rounded border border-amber-500/35 bg-amber-950/25 px-2.5 py-2 font-sans text-[11px] leading-snug text-amber-200/95">
                  {t("risk.trailingBufferWarn")}
                </div>
              )}
            </div>
          )}

          {mcHistory.length > 0 && (
            <div className="mt-4 rounded-lg border border-slate-800 bg-[#090c13] p-3">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
                  <History className="h-3.5 w-3.5 text-cyan-400" />
                  <span>{t("risk.hist.title")}</span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setMcHistory([]);
                    saveRiskHistory([]);
                  }}
                  className="rounded border border-slate-700 px-2 py-0.5 text-[10px] text-slate-400 hover:border-rose-500/50 hover:text-rose-300"
                >
                  {t("risk.hist.clear")}
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full font-mono text-[11px] tabular-nums">
                  <thead>
                    <tr className="border-b border-slate-800 text-left text-[10px] text-slate-500">
                      <th className="py-1 pr-2 font-medium">{t("risk.hist.colScenario")}</th>
                      <th className="px-2 py-1 text-right font-medium">{t("risk.hist.colPass")}</th>
                      <th className="px-2 py-1 text-right font-medium">{t("risk.hist.colBlown")}</th>
                      <th className="px-2 py-1 text-right font-medium">{t("risk.hist.colPayout")}</th>
                      <th className="px-2 py-1 text-right font-medium">{t("risk.hist.colEv")}</th>
                      <th className="px-2 py-1 text-right font-medium">{t("risk.hist.colDelta")}</th>
                      <th className="w-6 py-1" />
                    </tr>
                  </thead>
                  <tbody>
                    {mcHistory.map((row, idx) => {
                      const latest = mcHistory[0];
                      const delta = latest && idx > 0 ? computeRiskDelta(latest, row) : null;
                      return (
                        <tr key={row.id} className="border-b border-slate-800/60 last:border-b-0">
                          <td className="py-1.5 pr-2 text-slate-200">
                            <span className="font-semibold">{(row.winRate * 100).toFixed(0)}%</span> · {row.avgWinR.toFixed(1)}R · {row.riskPct}%
                            <span className="ml-1.5 text-[9.5px] text-slate-500">{row.mode === "static-initial" ? "STATIC" : "TRAIL"}</span>
                            {idx === 0 && (
                              <span className="ml-1.5 rounded bg-cyan-500/20 px-1 py-0.5 text-[9px] font-bold text-cyan-300">
                                {t("risk.hist.latest")}
                              </span>
                            )}
                          </td>
                          <td className="px-2 py-1.5 text-right text-emerald-300">{(row.passProb * 100).toFixed(1)}%</td>
                          <td className="px-2 py-1.5 text-right text-rose-300">{(row.blownProb * 100).toFixed(1)}%</td>
                          <td className="px-2 py-1.5 text-right text-cyan-300">{(row.payoutProb * 100).toFixed(1)}%</td>
                          <td className="px-2 py-1.5 text-right text-slate-100">${Math.round(row.evTotal).toLocaleString()}</td>
                          <td className="px-2 py-1.5 text-right">
                            {delta ? (
                              <span className={delta.evTotalUsd >= 0 ? "text-emerald-400" : "text-rose-400"}>
                                {delta.evTotalUsd >= 0 ? "+" : ""}${Math.round(delta.evTotalUsd).toLocaleString()}
                              </span>
                            ) : (
                              <span className="text-slate-600">—</span>
                            )}
                          </td>
                          <td className="py-1.5 text-right">
                            <button
                              type="button"
                              aria-label={t("risk.hist.removeCd")}
                              onClick={() => {
                                setMcHistory((prev) => {
                                  const next = removeRiskHistory(prev, row.id);
                                  saveRiskHistory(next);
                                  return next;
                                });
                              }}
                              className="rounded p-0.5 text-slate-500 hover:bg-slate-800 hover:text-rose-300"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
