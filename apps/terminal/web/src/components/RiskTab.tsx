import { useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { api } from "../api";
import { useI18n } from "../i18n";
import {
  loadRiskHistory,
  saveRiskHistory,
  upsertRiskHistory,
  type RiskHistoryEntry,
} from "../riskHistory";
import { RiskDiagnosticsSection } from "./risk/RiskDiagnosticsSection";
import { RiskPayoutReadinessSection } from "./risk/RiskPayoutReadinessSection";
import { MonteCarloSimulatorPanel } from "./risk/MonteCarloSimulatorPanel";
import { DrawdownStressCard, RiskConfigPanel } from "./risk/RiskConfigPanel";
import { useRiskAnalytics } from "./risk/useRiskAnalytics";
import { type PropScenarioPreset } from "../riskScenarios";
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

  const {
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
  } = useRiskAnalytics({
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
  });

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

              <RiskPayoutReadinessSection
                payoutTrack={payoutTrack}
                resetBudget={resetBudget}
                consistencyGate={consistencyGate}
                targetEta={targetEta}
                challengeDays={challengeDays}
                payoutChecklist={payoutChecklist}
                minTradingDays={minTradingDays}
                setMinTradingDays={setMinTradingDays}
              />
            </div>
          </div>

          {/* Configure Hard Gate Rules */}
          <RiskConfigPanel
            dailyLossPct={dailyLossPct}
            setDailyLossPct={setDailyLossPct}
            maxLossPct={maxLossPct}
            setMaxLossPct={setMaxLossPct}
            maxRiskPerTradePct={maxRiskPerTradePct}
            setMaxRiskPerTradePct={setMaxRiskPerTradePct}
            maxLossMode={maxLossMode}
            setMaxLossMode={setMaxLossMode}
            selectedPresetId={selectedPresetId}
            rulesValid={rulesValid}
            onApplyPreset={handleApplyPreset}
            onSaveRules={handleSaveRules}
          />
        </div>

        {/* Interactive Drawdown Stress & Payout Buffer Calculator */}
        <DrawdownStressCard
          stressAccount={stressAccount}
          setStressAccount={setStressAccount}
          payoutBufferUsd={payoutBufferUsd}
          setPayoutBufferUsd={setPayoutBufferUsd}
          stressResult={stressResult}
        />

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
