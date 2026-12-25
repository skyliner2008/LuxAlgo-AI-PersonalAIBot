import { useState } from "react";
import { Play, ShieldCheck, Sliders } from "lucide-react";
import { api } from "../api";
import { useI18n } from "../i18n";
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

  // Monte Carlo inputs
  const [winRate, setWinRate] = useState("0.54");
  const [avgWinR, setAvgWinR] = useState("1.8");
  const [tradesPerDay, setTradesPerDay] = useState("3");
  const [riskPct, setRiskPct] = useState(String(cfg.maxRiskPerTradePct));
  const [simRunning, setSimRunning] = useState(false);
  const [simResult, setSimResult] = useState<Record<string, unknown> | null>(null);

  const handleSaveRules = async () => {
    await api.updateRiskConfig({
      dailyLossPct: Number(dailyLossPct),
      maxLossPct: Number(maxLossPct),
      maxRiskPerTradePct: Number(maxRiskPerTradePct),
      maxLossMode,
    });
    onToast("ok", "Updated live Prop Firm RuleState Hard Gate");
    await onRefresh();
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
      onToast("ok", "Completed 3,000-path Monte Carlo via @luxalgo/prop-firm-sim-core");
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
                <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                  <div
                    className={`h-full ${hud.dailyLossPctUsed > 70 ? "bg-rose-500" : "bg-emerald-500"}`}
                    style={{ width: `${Math.min(100, hud.dailyLossPctUsed)}%` }}
                  />
                </div>
              </div>

              <div>
                <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-2 gap-y-0.5">
                  <span className="whitespace-nowrap text-slate-400">{t("risk.maxFloor")} ${hud.maxFloor.toLocaleString()}</span>
                  <span className="whitespace-nowrap text-cyan-400">
                    {t("risk.headroom")} ${hud.maxHeadroom.toLocaleString()} ({hud.maxLossPctUsed}% {t("risk.used")})
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                  <div
                    className={`h-full ${hud.maxLossPctUsed > 70 ? "bg-rose-500" : "bg-cyan-500"}`}
                    style={{ width: `${Math.min(100, hud.maxLossPctUsed)}%` }}
                  />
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
                onClick={() => void handleSaveRules()}
                className="shrink-0 whitespace-nowrap rounded bg-emerald-500/20 px-2.5 py-1 text-xs font-semibold text-emerald-300 ring-1 ring-emerald-500/40 hover:bg-emerald-500/30"
              >
                {t("risk.applyLiveGate")}
              </button>
            </div>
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
        </div>
      </div>
    </div>
  );
}
