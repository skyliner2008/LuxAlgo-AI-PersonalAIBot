import { AlertTriangle, Sliders } from "lucide-react";
import { useI18n } from "../../i18n";
import {
  PROP_SCENARIO_PRESETS,
  type computeDrawdownStress,
  type PropScenarioPreset,
} from "../../riskScenarios";
import type { GlobalAppState } from "../../types";

type MaxLossMode = GlobalAppState["risk"]["config"]["maxLossMode"];

interface RiskConfigPanelProps {
  dailyLossPct: string;
  setDailyLossPct: (value: string) => void;
  maxLossPct: string;
  setMaxLossPct: (value: string) => void;
  maxRiskPerTradePct: string;
  setMaxRiskPerTradePct: (value: string) => void;
  maxLossMode: MaxLossMode;
  setMaxLossMode: (mode: MaxLossMode) => void;
  selectedPresetId: string | null;
  rulesValid: boolean;
  onApplyPreset: (preset: PropScenarioPreset) => void;
  onSaveRules: () => Promise<void>;
}

export function RiskConfigPanel({
  dailyLossPct,
  setDailyLossPct,
  maxLossPct,
  setMaxLossPct,
  maxRiskPerTradePct,
  setMaxRiskPerTradePct,
  maxLossMode,
  setMaxLossMode,
  selectedPresetId,
  rulesValid,
  onApplyPreset,
  onSaveRules,
}: RiskConfigPanelProps) {
  const { t } = useI18n();
  return (
    <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sliders className="h-4 w-4 shrink-0 text-amber-400" />
          <h3 className="text-sm font-semibold text-slate-100">{t("risk.paramsTitle")}</h3>
        </div>
        <button
          type="button"
          disabled={!rulesValid}
          onClick={() => void onSaveRules()}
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
              onClick={() => onApplyPreset(preset)}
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
            onChange={(e) => setMaxLossMode(e.target.value as MaxLossMode)}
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
  );
}

interface DrawdownStressCardProps {
  stressAccount: string;
  setStressAccount: (value: string) => void;
  payoutBufferUsd: string;
  setPayoutBufferUsd: (value: string) => void;
  stressResult: ReturnType<typeof computeDrawdownStress>;
}

export function DrawdownStressCard({
  stressAccount,
  setStressAccount,
  payoutBufferUsd,
  setPayoutBufferUsd,
  stressResult,
}: DrawdownStressCardProps) {
  const { t } = useI18n();
  return (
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
  );
}
