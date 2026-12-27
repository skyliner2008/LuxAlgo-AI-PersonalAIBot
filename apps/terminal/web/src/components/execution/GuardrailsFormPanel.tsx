import { useI18n } from "../../i18n";
import {
  NOTIONAL_PRESETS,
  formatPresetLabel,
  parseGuardrailDraft,
} from "../../guardrailValidation";

export interface GuardrailsFormPanelProps {
  guardrailsDirty: boolean;
  guardrailValidation: ReturnType<typeof parseGuardrailDraft>;
  savingRails: boolean;
  maxOrdersPerDay: string;
  setMaxOrdersPerDay: (v: string) => void;
  maxDailyLoss: string;
  setMaxDailyLoss: (v: string) => void;
  maxPosNotional: string;
  setMaxPosNotional: (v: string) => void;
  dedupeWindowSec: string;
  setDedupeWindowSec: (v: string) => void;
  cooldownSec: string;
  setCooldownSec: (v: string) => void;
  handleResetGuardrails: () => void;
  handleSaveGuardrails: () => Promise<void>;
}

export function GuardrailsFormPanel({
  guardrailsDirty,
  guardrailValidation,
  savingRails,
  maxOrdersPerDay,
  setMaxOrdersPerDay,
  maxDailyLoss,
  setMaxDailyLoss,
  maxPosNotional,
  setMaxPosNotional,
  dedupeWindowSec,
  setDedupeWindowSec,
  cooldownSec,
  setCooldownSec,
  handleResetGuardrails,
  handleSaveGuardrails,
}: GuardrailsFormPanelProps) {
  const { t } = useI18n();
  // Guardrails Editor
  return (
          <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <h3 className="text-sm font-semibold text-slate-100">{t("exec.guardrailsTitle")}</h3>
                {guardrailsDirty && (
                  <span className="shrink-0 whitespace-nowrap rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-300 ring-1 ring-amber-500/40">
                    {t("exec.dirtyBadge")}
                  </span>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                {guardrailsDirty && (
                  <button
                    type="button"
                    onClick={handleResetGuardrails}
                    className="shrink-0 whitespace-nowrap rounded border border-slate-700 bg-slate-900 px-2 py-1 text-xs font-medium text-slate-300 hover:bg-slate-800"
                  >
                    {t("exec.resetRails")}
                  </button>
                )}
                <button
                  type="button"
                  disabled={!guardrailValidation.valid || !guardrailsDirty || savingRails}
                  onClick={() => void handleSaveGuardrails()}
                  className="shrink-0 whitespace-nowrap rounded bg-emerald-500/20 px-2.5 py-1 text-xs font-semibold text-emerald-300 ring-1 ring-emerald-500/40 hover:bg-emerald-500/30 disabled:cursor-not-allowed disabled:opacity-40"
                >
                  {savingRails ? t("exec.savingRails") : t("exec.saveRails")}
                </button>
              </div>
            </div>
            <div className="mt-2.5 grid grid-cols-2 gap-2 text-[11px]">
              <label className="text-slate-400">
                {t("exec.maxOrdersDay")}
                <input
                  type="number"
                  value={maxOrdersPerDay}
                  onChange={(e) => setMaxOrdersPerDay(e.target.value)}
                  className={`mt-0.5 w-full rounded border bg-[#090c13] px-2 py-1 font-mono text-slate-100 focus:outline-none ${
                    guardrailValidation.errors.maxOrdersPerDay
                      ? "border-rose-500/80 focus:border-rose-400"
                      : "border-slate-700 focus:border-emerald-500"
                  }`}
                />
                {guardrailValidation.errors.maxOrdersPerDay && (
                  <span className="mt-0.5 block text-[10px] text-rose-400">
                    {t(`exec.err.${guardrailValidation.errors.maxOrdersPerDay}`)}
                  </span>
                )}
              </label>
              <label className="text-slate-400">
                {t("exec.maxDailyLoss")}
                <input
                  type="number"
                  value={maxDailyLoss}
                  onChange={(e) => setMaxDailyLoss(e.target.value)}
                  className={`mt-0.5 w-full rounded border bg-[#090c13] px-2 py-1 font-mono text-slate-100 focus:outline-none ${
                    guardrailValidation.errors.maxDailyLoss
                      ? "border-rose-500/80 focus:border-rose-400"
                      : "border-slate-700 focus:border-emerald-500"
                  }`}
                />
                {guardrailValidation.errors.maxDailyLoss && (
                  <span className="mt-0.5 block text-[10px] text-rose-400">
                    {t(`exec.err.${guardrailValidation.errors.maxDailyLoss}`)}
                  </span>
                )}
              </label>
              <label className="text-slate-400">
                {t("exec.maxPosNotional")}
                <input
                  type="number"
                  value={maxPosNotional}
                  onChange={(e) => setMaxPosNotional(e.target.value)}
                  className={`mt-0.5 w-full rounded border bg-[#090c13] px-2 py-1 font-mono text-slate-100 focus:outline-none ${
                    guardrailValidation.errors.maxPosNotional
                      ? "border-rose-500/80 focus:border-rose-400"
                      : "border-slate-700 focus:border-emerald-500"
                  }`}
                />
                {guardrailValidation.errors.maxPosNotional && (
                  <span className="mt-0.5 block text-[10px] text-rose-400">
                    {t(`exec.err.${guardrailValidation.errors.maxPosNotional}`)}
                  </span>
                )}
                <div className="mt-1 flex flex-wrap items-center gap-1">
                  <span className="text-[10px] text-slate-500">{t("exec.presetsLabel")}</span>
                  {NOTIONAL_PRESETS.map((preset) => {
                    const active = Number(maxPosNotional.trim()) === preset;
                    return (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setMaxPosNotional(String(preset))}
                        className={`shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold transition ${
                          active
                            ? "bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-500/50"
                            : "bg-slate-800/80 text-slate-400 hover:bg-slate-700 hover:text-slate-200"
                        }`}
                      >
                        {formatPresetLabel(preset)}
                      </button>
                    );
                  })}
                </div>
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <label className="text-slate-400">
                  {t("exec.dedupe")}
                  <input
                    type="number"
                    value={dedupeWindowSec}
                    onChange={(e) => setDedupeWindowSec(e.target.value)}
                    className={`mt-0.5 w-full rounded border bg-[#090c13] px-1.5 py-1 font-mono text-slate-100 focus:outline-none ${
                      guardrailValidation.errors.dedupeWindowSec
                        ? "border-rose-500/80 focus:border-rose-400"
                        : "border-slate-700 focus:border-emerald-500"
                    }`}
                  />
                  {guardrailValidation.errors.dedupeWindowSec && (
                    <span className="mt-0.5 block text-[10px] text-rose-400">
                      {t(`exec.err.${guardrailValidation.errors.dedupeWindowSec}`)}
                    </span>
                  )}
                </label>
                <label className="text-slate-400">
                  {t("exec.cooldown")}
                  <input
                    type="number"
                    value={cooldownSec}
                    onChange={(e) => setCooldownSec(e.target.value)}
                    className={`mt-0.5 w-full rounded border bg-[#090c13] px-1.5 py-1 font-mono text-slate-100 focus:outline-none ${
                      guardrailValidation.errors.cooldownSec
                        ? "border-rose-500/80 focus:border-rose-400"
                        : "border-slate-700 focus:border-emerald-500"
                    }`}
                  />
                  {guardrailValidation.errors.cooldownSec && (
                    <span className="mt-0.5 block text-[10px] text-rose-400">
                      {t(`exec.err.${guardrailValidation.errors.cooldownSec}`)}
                    </span>
                  )}
                </label>
              </div>
            </div>
            {guardrailValidation.warnings.includes("highDailyLoss") && (
              <div className="mt-2 rounded border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-[10.5px] text-amber-200">
                {t("exec.warn.highDailyLoss")}
              </div>
            )}
          </div>
  );
}
