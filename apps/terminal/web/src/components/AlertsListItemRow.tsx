import { Check, Pause, Pencil, Play, RotateCcw, Trash2, X } from "lucide-react";
import type { PriceAlert, PriceAlertCondition } from "@luxalgo-ai/shared";
import { formatAlertPrice } from "../alertsPanelHelper";
import { useI18n } from "../i18n";

export interface AlertsListItemRowProps {
  alert: PriceAlert;
  isEditing: boolean;
  editCondition: PriceAlertCondition;
  editTarget: string;
  editNote: string;
  busyId: string | null;
  onToggleEditCondition: () => void;
  onEditTargetChange: (val: string) => void;
  onEditNoteChange: (val: string) => void;
  onSaveEdit: (alert: PriceAlert) => void;
  onCancelEdit: () => void;
  onBeginEdit: (alert: PriceAlert) => void;
  onToggleOrRearm: (alert: PriceAlert) => void;
  onDelete: (id: string) => void;
}

export function AlertsListItemRow({
  alert: a,
  isEditing,
  editCondition,
  editTarget,
  editNote,
  busyId,
  onToggleEditCondition,
  onEditTargetChange,
  onEditNoteChange,
  onSaveEdit,
  onCancelEdit,
  onBeginEdit,
  onToggleOrRearm,
  onDelete,
}: AlertsListItemRowProps) {
  const { t } = useI18n();
  const isAbove = a.condition === "above";
  const statusBadge = a.triggered
    ? { cls: "border-amber-500/35 bg-amber-500/15 text-amber-300", label: t("alert.statusTriggered") }
    : a.active
      ? { cls: "border-emerald-500/35 bg-emerald-500/15 text-emerald-300", label: t("alert.statusActive") }
      : { cls: "border-slate-700 bg-slate-800/70 text-slate-400", label: t("alert.statusPaused") };

  return (
    <div
      className={`flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5 transition ${
        a.active && !a.triggered
          ? isAbove
            ? "border-amber-500/25 bg-[#111722]"
            : "border-sky-500/25 bg-[#111722]"
          : "border-slate-800 bg-[#0d121a]/70 opacity-85"
      }`}
    >
      {isEditing ? (
        <div className="flex flex-1 flex-wrap items-center gap-1.5">
          <span className="font-mono text-xs font-bold text-slate-100">{a.symbol}</span>
          <button
            type="button"
            onClick={onToggleEditCondition}
            className={`rounded border px-2 py-1 font-mono text-[10.5px] font-bold ${
              editCondition === "above"
                ? "border-amber-500/45 bg-amber-500/15 text-amber-300"
                : "border-sky-500/45 bg-sky-500/15 text-sky-300"
            }`}
          >
            {editCondition === "above" ? ">=" : "<="}
          </button>
          <input
            type="number"
            step="any"
            min="0"
            value={editTarget}
            onChange={(e) => onEditTargetChange(e.target.value)}
            className="w-28 rounded border border-slate-700 bg-[#080b12] px-2 py-1 font-mono text-xs text-slate-100 focus:border-amber-500/60 focus:outline-none"
          />
          <input
            type="text"
            value={editNote}
            onChange={(e) => onEditNoteChange(e.target.value)}
            placeholder={t("alert.notePlaceholder")}
            maxLength={200}
            className="min-w-[120px] flex-1 rounded border border-slate-700 bg-[#080b12] px-2 py-1 text-xs text-slate-100 focus:border-amber-500/60 focus:outline-none"
          />
          <button
            type="button"
            disabled={busyId === a.id}
            onClick={() => onSaveEdit(a)}
            title={t("alert.saveEdit")}
            className="rounded border border-emerald-500/50 bg-emerald-500/20 p-1.5 text-emerald-300 hover:bg-emerald-500/30 disabled:opacity-40"
          >
            <Check className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onCancelEdit}
            title={t("alert.cancelEdit")}
            className="rounded border border-slate-700 bg-slate-800 p-1.5 text-slate-300 hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      ) : (
        <>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-xs font-bold text-slate-100">{a.symbol}</span>
              <span
                className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] font-semibold ${
                  isAbove
                    ? "bg-amber-500/15 text-amber-300"
                    : "bg-sky-500/15 text-sky-300"
                }`}
              >
                {isAbove ? ">=" : "<="} {formatAlertPrice(a.targetPrice)}
              </span>
              <span className={`rounded border px-1.5 py-0.5 font-mono text-[9px] font-semibold ${statusBadge.cls}`}>
                {statusBadge.label}
              </span>
            </div>
            {(a.note || a.triggered) && (
              <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                {a.note && <span className="truncate">{a.note}</span>}
                {a.triggered && a.triggeredPrice !== null && (
                  <span className="font-mono text-[10px] text-amber-300/90">
                    @ {formatAlertPrice(a.triggeredPrice)}
                    {a.triggeredAt
                      ? ` · ${new Date(a.triggeredAt).toLocaleTimeString([], { hour12: false })}`
                      : ""}
                  </span>
                )}
              </div>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              disabled={busyId === a.id}
              onClick={() => onBeginEdit(a)}
              title={t("alert.edit")}
              className="rounded-md border border-slate-700 bg-slate-800/80 p-1.5 text-slate-300 transition hover:border-cyan-500/50 hover:text-cyan-200 disabled:opacity-40"
            >
              <Pencil className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              disabled={busyId === a.id}
              onClick={() => onToggleOrRearm(a)}
              title={
                a.triggered
                  ? t("alert.rearm")
                  : a.active
                    ? t("alert.pause")
                    : t("alert.resume")
              }
              className="rounded-md border border-slate-700 bg-slate-800/80 p-1.5 text-slate-300 transition hover:border-slate-500 hover:text-white disabled:opacity-40"
            >
              {a.triggered ? (
                <RotateCcw className="h-3.5 w-3.5 text-amber-300" />
              ) : a.active ? (
                <Pause className="h-3.5 w-3.5" />
              ) : (
                <Play className="h-3.5 w-3.5 text-emerald-300" />
              )}
            </button>
            <button
              type="button"
              disabled={busyId === a.id}
              onClick={() => onDelete(a.id)}
              title={t("alert.delete")}
              className="rounded-md border border-slate-700 bg-slate-800/80 p-1.5 text-slate-400 transition hover:border-rose-500/50 hover:bg-rose-500/15 hover:text-rose-300 disabled:opacity-40"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          </div>
        </>
      )}
    </div>
  );
}
