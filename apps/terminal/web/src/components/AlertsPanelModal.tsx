import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Bell, Check, Download, Pause, Pencil, Play, RotateCcw, Trash2, TrendingDown, TrendingUp, X } from "lucide-react";
import type { PriceAlert, PriceAlertCondition } from "@luxalgo-ai/shared";
import {
  countAlertsByStatus,
  filterAndSortAlerts,
  formatAlertInputPrice,
  formatAlertPrice,
  formatAlertsCsv,
  validateAlertTarget,
  type AlertStatusFilter,
} from "../alertsPanelHelper";
import { api } from "../api";
import { useI18n } from "../i18n";

interface AlertsPanelModalProps {
  alerts: PriceAlert[];
  activeSymbol: string;
  livePrice: number;
  onRefresh: () => Promise<void>;
  onToast: (kind: "ok" | "warn" | "err", msg: string) => void;
  onClose: () => void;
}

const QUICK_OFFSETS = [-2, -0.5, 0.5, 2] as const;

export function AlertsPanelModal({
  alerts,
  activeSymbol,
  livePrice,
  onRefresh,
  onToast,
  onClose,
}: AlertsPanelModalProps) {
  const { t } = useI18n();
  const [symbol, setSymbol] = useState(activeSymbol.toUpperCase());
  const [condition, setCondition] = useState<PriceAlertCondition>("above");
  const [targetPrice, setTargetPrice] = useState<string>(() =>
    livePrice > 0 ? formatAlertInputPrice(livePrice * 1.01) : "",
  );
  const [note, setNote] = useState("");
  const [filterScope, setFilterScope] = useState<"symbol" | "all">("symbol");
  const [statusFilter, setStatusFilter] = useState<AlertStatusFilter>("all");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editCondition, setEditCondition] = useState<PriceAlertCondition>("above");
  const [editTarget, setEditTarget] = useState("");
  const [editNote, setEditNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [clearingTriggered, setClearingTriggered] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const activeTotal = useMemo(
    () => alerts.filter((a) => a.active && !a.triggered).length,
    [alerts],
  );
  const triggeredTotal = useMemo(
    () => alerts.filter((a) => a.triggered).length,
    [alerts],
  );

  const scopedAlerts = useMemo(() => {
    const upper = activeSymbol.toUpperCase();
    return filterScope === "symbol"
      ? alerts.filter((a) => a.symbol.toUpperCase() === upper)
      : alerts;
  }, [alerts, activeSymbol, filterScope]);
  const statusCounts = useMemo(() => countAlertsByStatus(scopedAlerts), [scopedAlerts]);
  const visibleAlerts = useMemo(
    () => filterAndSortAlerts(alerts, filterScope, activeSymbol, statusFilter),
    [alerts, filterScope, activeSymbol, statusFilter],
  );

  const applyQuickOffset = (pct: number) => {
    if (!Number.isFinite(livePrice) || livePrice <= 0) return;
    setSymbol(activeSymbol.toUpperCase());
    setCondition(pct >= 0 ? "above" : "below");
    setTargetPrice(formatAlertInputPrice(livePrice * (1 + pct / 100)));
  };

  const handleExportCsv = () => {
    if (alerts.length === 0) return;
    const csv = formatAlertsCsv(visibleAlerts.length > 0 ? visibleAlerts : alerts);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `luxalgo-alerts-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    onToast("ok", `${t("alert.exportDone")} (${(visibleAlerts.length > 0 ? visibleAlerts : alerts).length})`);
  };

  const handleClearTriggered = async () => {
    const targets = alerts.filter((a) => a.triggered);
    if (targets.length === 0) return;
    setClearingTriggered(true);
    try {
      await Promise.all(targets.map((a) => api.deleteAlert(a.id)));
      onToast("ok", `${t("alert.clearedToast")} (${targets.length})`);
      if (statusFilter === "triggered") setStatusFilter("all");
      await onRefresh();
    } catch (e) {
      onToast("err", e instanceof Error ? e.message : t("alert.saveErr"));
    } finally {
      setClearingTriggered(false);
    }
  };

  const beginEdit = (a: PriceAlert) => {
    setEditingId(a.id);
    setEditCondition(a.condition);
    setEditTarget(formatAlertInputPrice(a.targetPrice));
    setEditNote(a.note ?? "");
  };

  const handleSaveEdit = async (a: PriceAlert) => {
    const parsed = validateAlertTarget(editTarget);
    if (!parsed.ok) {
      onToast("warn", t("alert.invalidInput"));
      return;
    }
    setBusyId(a.id);
    try {
      const res = await api.updateAlert(a.id, {
        condition: editCondition,
        targetPrice: parsed.targetPrice,
        note: editNote.trim(),
        ...(a.triggered ? { active: true, reset: true } : {}),
      });
      if (!res.ok) {
        onToast("err", res.error ?? t("alert.saveErr"));
        return;
      }
      setEditingId(null);
      await onRefresh();
    } catch (e) {
      onToast("err", e instanceof Error ? e.message : t("alert.saveErr"));
    } finally {
      setBusyId(null);
    }
  };

  const handleCreate = async (ev: FormEvent) => {
    ev.preventDefault();
    const sym = symbol.trim().toUpperCase();
    const numPrice = Number(targetPrice);
    if (!sym || !Number.isFinite(numPrice) || numPrice <= 0) {
      onToast("warn", t("alert.invalidInput"));
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.createAlert({
        symbol: sym,
        targetPrice: numPrice,
        condition,
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      if (!res.ok) {
        onToast("err", res.error ?? t("alert.saveErr"));
        return;
      }
      setNote("");
      onToast("ok", `${t("alert.createdToast")}: ${sym} ${condition === "above" ? ">=" : "<="} ${formatAlertPrice(numPrice)}`);
      await onRefresh();
    } catch (e) {
      onToast("err", e instanceof Error ? e.message : t("alert.saveErr"));
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleOrRearm = async (alert: PriceAlert) => {
    setBusyId(alert.id);
    try {
      const patch = alert.triggered
        ? { active: true, reset: true }
        : { active: !alert.active };
      const res = await api.updateAlert(alert.id, patch);
      if (!res.ok) {
        onToast("err", res.error ?? t("alert.saveErr"));
        return;
      }
      await onRefresh();
    } catch (e) {
      onToast("err", e instanceof Error ? e.message : t("alert.saveErr"));
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = async (id: string) => {
    setBusyId(id);
    try {
      const res = await api.deleteAlert(id);
      if (!res.ok) {
        onToast("err", res.error ?? t("alert.saveErr"));
        return;
      }
      await onRefresh();
    } catch (e) {
      onToast("err", e instanceof Error ? e.message : t("alert.saveErr"));
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose();
      }}
    >
      <div className="flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border border-slate-700/90 bg-[#0b1019] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-amber-500/40 bg-amber-500/15 text-amber-300">
              <Bell className="h-4 w-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="text-sm font-bold text-slate-100">{t("alert.title")}</h3>
                <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-amber-300 ring-1 ring-amber-500/30">
                  {activeTotal} {t("alert.activeBadge")}
                </span>
                {triggeredTotal > 0 && (
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                    {triggeredTotal} {t("alert.triggeredBadge")}
                  </span>
                )}
              </div>
              <p className="text-[11px] text-slate-400">{t("alert.subtitle")}</p>
            </div>
          </div>
          <button
            onClick={onClose}
            aria-label={t("alert.close")}
            className="rounded-md p-1.5 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Create Alert Form */}
        <form onSubmit={(e) => void handleCreate(e)} className="space-y-3 border-b border-slate-800 bg-[#0d121d] px-5 py-4">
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
                onChange={(e) => setSymbol(e.target.value.toUpperCase())}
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
                  onClick={() => setCondition("above")}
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
                  onClick={() => setCondition("below")}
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
                onChange={(e) => setTargetPrice(e.target.value)}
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
                  onClick={() => applyQuickOffset(pct)}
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
              onChange={(e) => setNote(e.target.value)}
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

        {/* Filter Bar */}
        <div className="space-y-2 border-b border-slate-800/80 px-5 py-2 text-[11px]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setFilterScope("symbol")}
                className={`rounded px-2.5 py-1 font-medium transition ${
                  filterScope === "symbol"
                    ? "bg-slate-800 text-slate-100 ring-1 ring-slate-600"
                    : "text-slate-400 hover:bg-slate-800/50 hover:text-slate-200"
                }`}
              >
                {activeSymbol.toUpperCase()}
              </button>
              <button
                type="button"
                onClick={() => setFilterScope("all")}
                className={`rounded px-2.5 py-1 font-medium transition ${
                  filterScope === "all"
                    ? "bg-slate-800 text-slate-100 ring-1 ring-slate-600"
                    : "text-slate-400 hover:bg-slate-800/50 hover:text-slate-200"
                }`}
              >
                {t("alert.allSymbols")} ({alerts.length})
              </button>
            </div>
            <div className="flex items-center gap-1.5">
              {triggeredTotal > 0 && (
                <button
                  type="button"
                  disabled={clearingTriggered}
                  onClick={() => void handleClearTriggered()}
                  className="rounded border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-semibold text-amber-300 hover:bg-amber-500/20 disabled:opacity-40"
                >
                  {t("alert.clearTriggered")} ({triggeredTotal})
                </button>
              )}
              <button
                type="button"
                disabled={alerts.length === 0}
                onClick={handleExportCsv}
                className="flex items-center gap-1 rounded border border-slate-700 bg-[#090c13] px-2 py-0.5 text-[10px] font-medium text-slate-300 hover:border-cyan-500/50 hover:text-cyan-200 disabled:opacity-40"
              >
                <Download className="h-3 w-3" /> {t("alert.exportCsv")}
              </button>
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1">
              {(
                [
                  ["all", t("alert.filterAll")],
                  ["active", t("alert.filterActive")],
                  ["triggered", t("alert.filterTriggered")],
                  ["paused", t("alert.filterPaused")],
                ] as const
              ).map(([key, label]) => {
                const active = statusFilter === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setStatusFilter(key)}
                    className={`rounded-full border px-2 py-0.5 text-[10px] font-medium transition ${
                      active
                        ? "border-amber-500/60 bg-amber-500/20 text-amber-200"
                        : "border-slate-800 bg-[#090c13] text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {label} <span className="font-mono text-[9.5px] opacity-80">{statusCounts[key]}</span>
                  </button>
                );
              })}
            </div>
            <span className="font-mono text-[9.5px] text-slate-500">{t("alert.storageNote")}</span>
          </div>
        </div>

        {/* Alert List */}
        <div className="flex-1 overflow-y-auto px-5 py-3">
          {visibleAlerts.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-800 py-10 text-center text-xs text-slate-500">
              {scopedAlerts.length > 0 ? t("alert.emptyFiltered") : t("alert.empty")}
            </div>
          ) : (
            <div className="space-y-2">
              {visibleAlerts.map((a) => {
                const isAbove = a.condition === "above";
                const isEditing = editingId === a.id;
                const statusBadge = a.triggered
                  ? { cls: "border-amber-500/35 bg-amber-500/15 text-amber-300", label: t("alert.statusTriggered") }
                  : a.active
                    ? { cls: "border-emerald-500/35 bg-emerald-500/15 text-emerald-300", label: t("alert.statusActive") }
                    : { cls: "border-slate-700 bg-slate-800/70 text-slate-400", label: t("alert.statusPaused") };
                return (
                  <div
                    key={a.id}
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
                          onClick={() => setEditCondition((c) => (c === "above" ? "below" : "above"))}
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
                          onChange={(e) => setEditTarget(e.target.value)}
                          className="w-28 rounded border border-slate-700 bg-[#080b12] px-2 py-1 font-mono text-xs text-slate-100 focus:border-amber-500/60 focus:outline-none"
                        />
                        <input
                          type="text"
                          value={editNote}
                          onChange={(e) => setEditNote(e.target.value)}
                          placeholder={t("alert.notePlaceholder")}
                          maxLength={200}
                          className="min-w-[120px] flex-1 rounded border border-slate-700 bg-[#080b12] px-2 py-1 text-xs text-slate-100 focus:border-amber-500/60 focus:outline-none"
                        />
                        <button
                          type="button"
                          disabled={busyId === a.id}
                          onClick={() => void handleSaveEdit(a)}
                          title={t("alert.saveEdit")}
                          className="rounded border border-emerald-500/50 bg-emerald-500/20 p-1.5 text-emerald-300 hover:bg-emerald-500/30 disabled:opacity-40"
                        >
                          <Check className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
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
                            onClick={() => beginEdit(a)}
                            title={t("alert.edit")}
                            className="rounded-md border border-slate-700 bg-slate-800/80 p-1.5 text-slate-300 transition hover:border-cyan-500/50 hover:text-cyan-200 disabled:opacity-40"
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={busyId === a.id}
                            onClick={() => void handleToggleOrRearm(a)}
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
                            onClick={() => void handleDelete(a.id)}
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
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
