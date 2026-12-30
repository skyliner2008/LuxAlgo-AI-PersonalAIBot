import type { FormEvent } from "react";
import { TrendingDown, TrendingUp } from "lucide-react";
import type { PriceAlertCondition } from "@luxalgo-ai/shared";
import { formatAlertPrice } from "../alertsPanelHelper";
import { useI18n } from "../i18n";

const QUICK_OFFSETS = [-2, -0.5, 0.5, 2] as const;

export interface AlertsCreateFormProps {
  activeSymbol: string;
  livePrice: number;
  symbol: string;
  condition: PriceAlertCondition;
  targetPrice: string;
  note: string;
  submitting: boolean;
  onSymbolChange: (v: string) => void;
  onConditionChange: (c: PriceAlertCondition) => void;
  onTargetPriceChange: (v: string) => void;
  onNoteChange: (v: string) => void;
  onApplyQuickOffset: (pct: number) => void;
  onSubmit: (ev: FormEvent) => void;
}

/**
 * Create-alert form extracted from AlertsPanelModal.tsx (Wave 109, Cycle 611).
 */
export function AlertsCreateForm({
  activeSymbol,
  livePrice,
  symbol,
  condition,
  targetPrice,
  note,
  submitting,
  onSymbolChange,
  onConditionChange,
  onTargetPriceChange,
  onNoteChange,
  onApplyQuickOffset,
  onSubmit,
}: AlertsCreateFormProps) {
  const { t } = useI18n();

  return (
    <form onSubmit={onSubmit} className="space-y-3 border-b border-slate-800 bg-[#0d121d] px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <span className="font-semibold text-slate-300">{t("alert.createHeading")}</span>
        {livePrice > 0 && (
          <span className="font-mono text-slate-400">
            {activeSymbol.toUpperCase()} {t("alert.livePrice")}:{" "}
            <span className="text-emerald-300">{formatAlertPrice(livePrice)}</span>
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-12">
        <div className="sm:col-span-3">
          <label className="mb-1 block text-[10px] font-medium uppercase tracking-wide text-slate-400">
            {t("alert.symbolLabel")}
          </label>
          <input
            type="text"
            value={symbol}
            onChange={(e) => onSymbolChange(e.target.value.toUpperCase())}
            placeholder="BTCUSDT"
            maxLength={40}
            className="w-full rounded-md border border-slate-700 bg-[#080b12] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-amber-500/60 focus:outline-none"
          />
        </div>

        <div className="sm:col-span-4">
          <label className="mb-1 block text-[10px] font-medium uppercase tracking-wide text-slate-400">
            {t("alert.conditionLabel")}
          </label>
          <div className="grid grid-cols-2 gap-1 rounded-md border border-slate-700 bg-[#080b12] p-0.5">
            <button
              type="button"
              onClick={() => onConditionChange("above")}
              className={`flex items-center justify-center gap-1 rounded px-2 py-1 text-[11px] font-semibold transition ${
                condition === "above"
                  ? "bg-amber-500/20 text-amber-300 ring-1 ring-amber-500/40"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <TrendingUp className="h-3 w-3" />
              {t("alert.above")}
            </button>
            <button
              type="button"
              onClick={() => onConditionChange("below")}
              className={`flex items-center justify-center gap-1 rounded px-2 py-1 text-[11px] font-semibold transition ${
                condition === "below"
                  ? "bg-sky-500/20 text-sky-300 ring-1 ring-sky-500/40"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <TrendingDown className="h-3 w-3" />
              {t("alert.below")}
            </button>
          </div>
        </div>

        <div className="sm:col-span-5">
          <label className="mb-1 block text-[10px] font-medium uppercase tracking-wide text-slate-400">
            {t("alert.targetLabel")}
          </label>
          <input
            type="number"
            step="any"
            min="0"
            value={targetPrice}
            onChange={(e) => onTargetPriceChange(e.target.value)}
            placeholder="0.00"
            className="w-full rounded-md border border-slate-700 bg-[#080b12] px-2.5 py-1.5 font-mono text-xs text-slate-100 focus:border-amber-500/60 focus:outline-none"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center gap-1">
          {QUICK_OFFSETS.map((pct) => (
            <button
              key={pct}
              type="button"
              onClick={() => onApplyQuickOffset(pct)}
              className={`rounded border px-2 py-0.5 font-mono text-[10px] font-medium transition ${
                pct >= 0
                  ? "border-amber-500/30 bg-amber-500/10 text-amber-300 hover:bg-amber-500/20"
                  : "border-sky-500/30 bg-sky-500/10 text-sky-300 hover:bg-sky-500/20"
              }`}
            >
              {pct > 0 ? `+${pct}%` : `${pct}%`}
            </button>
          ))}
        </div>

        <input
          type="text"
          value={note}
          onChange={(e) => onNoteChange(e.target.value)}
          placeholder={t("alert.notePlaceholder")}
          maxLength={200}
          className="min-w-[160px] flex-1 rounded-md border border-slate-700 bg-[#080b12] px-2.5 py-1 text-xs text-slate-100 placeholder:text-slate-500 focus:border-amber-500/60 focus:outline-none"
        />

        <button
          type="submit"
          disabled={submitting}
          className="shrink-0 rounded-md bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-amber-400 disabled:opacity-50"
        >
          {submitting ? t("alert.saving") : t("alert.createBtn")}
        </button>
      </div>
    </form>
  );
}
