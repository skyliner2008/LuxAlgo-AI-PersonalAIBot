import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Upload,
  X,
} from "lucide-react";
import { api } from "../api";
import { useI18n } from "../i18n";
import {
  buildBackupFilename,
  parseAndInspectBackup,
  type BackupInspectionSummary,
} from "../workspaceBackup";

interface WorkspaceBackupModalProps {
  onRefresh: () => Promise<void>;
  onToast: (kind: "ok" | "warn" | "err", msg: string) => void;
  onClose: () => void;
}

export function WorkspaceBackupModal({
  onRefresh,
  onToast,
  onClose,
}: WorkspaceBackupModalProps) {
  const { t } = useI18n();
  const [snapshot, setSnapshot] = useState<BackupInspectionSummary | null>(null);
  const [loadingSnapshot, setLoadingSnapshot] = useState(true);
  const [snapshotError, setSnapshotError] = useState<string | null>(null);

  const [restorePreview, setRestorePreview] = useState<BackupInspectionSummary | null>(null);
  const [restoreFileName, setRestoreFileName] = useState<string | null>(null);
  const [replaceJournal, setReplaceJournal] = useState(false);
  const [restoring, setRestoring] = useState(false);
  const [restoreResult, setRestoreResult] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const loadSnapshot = useCallback(async () => {
    setLoadingSnapshot(true);
    setSnapshotError(null);
    try {
      const res = await api.exportWorkspaceBackup();
      const inspected = parseAndInspectBackup(res.backup);
      setSnapshot(inspected);
      if (!inspected.ok) {
        setSnapshotError(inspected.error ?? t("backup.exportError"));
      }
    } catch (err) {
      setSnapshotError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoadingSnapshot(false);
    }
  }, [t]);

  useEffect(() => {
    void loadSnapshot();
  }, [loadSnapshot]);

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const handleDownload = () => {
    if (!snapshot?.ok || !snapshot.bundle) return;
    const json = JSON.stringify(snapshot.bundle, null, 2);
    const blob = new Blob([json], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = buildBackupFilename(snapshot.exportedAt);
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    onToast("ok", t("backup.exportDone"));
  };

  const handleFileChange = async (file: File) => {
    setRestoreResult(null);
    setRestoreFileName(file.name);
    try {
      const text = await file.text();
      const inspected = parseAndInspectBackup(text);
      setRestorePreview(inspected);
    } catch (err) {
      setRestorePreview({
        ...parseAndInspectBackup(null),
        error: err instanceof Error ? err.message : String(err),
      });
    } finally {
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const handleConfirmRestore = async () => {
    if (!restorePreview?.ok || !restorePreview.bundle) return;
    setRestoring(true);
    setRestoreResult(null);
    try {
      const res = await api.restoreWorkspaceBackup(restorePreview.bundle, replaceJournal);
      if (!res.ok) {
        onToast("err", res.error ?? t("backup.invalidFile"));
        return;
      }
      const s = res.summary;
      const summaryText = `${t("backup.restoreDone")}: ${s?.restoredStrategies ?? 0} ${t("backup.statStrategies")} · ${s?.restoredExecutions ?? 0} ${t("backup.statExecutions")} · ${s?.restoredMemory ?? 0} ${t("backup.statMemory")} · ${s?.restoredAlerts ?? 0} ${t("backup.statAlerts")}`;
      setRestoreResult(summaryText);
      setRestorePreview(null);
      setRestoreFileName(null);
      setReplaceJournal(false);
      onToast("ok", summaryText);
      await onRefresh();
      await loadSnapshot();
    } catch (err) {
      onToast("err", err instanceof Error ? err.message : String(err));
    } finally {
      setRestoring(false);
    }
  };

  const renderCountsGrid = (info: BackupInspectionSummary) => (
    <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      <div className="rounded-lg border border-slate-800 bg-[#080c14] px-3 py-2">
        <div className="text-[10px] text-slate-400">{t("backup.statStrategies")}</div>
        <div className="font-mono text-sm font-bold tabular-nums text-slate-100">{info.strategiesCount}</div>
      </div>
      <div className="rounded-lg border border-slate-800 bg-[#080c14] px-3 py-2">
        <div className="text-[10px] text-slate-400">{t("backup.statExecutions")}</div>
        <div className="font-mono text-sm font-bold tabular-nums text-slate-100">{info.executionsCount}</div>
      </div>
      <div className="rounded-lg border border-slate-800 bg-[#080c14] px-3 py-2">
        <div className="text-[10px] text-slate-400">{t("backup.statAnnotations")}</div>
        <div className="font-mono text-sm font-bold tabular-nums text-slate-100">{info.annotationsCount}</div>
      </div>
      <div className="rounded-lg border border-slate-800 bg-[#080c14] px-3 py-2">
        <div className="text-[10px] text-slate-400">{t("backup.statMemory")}</div>
        <div className="font-mono text-sm font-bold tabular-nums text-slate-100">{info.memoryCount}</div>
      </div>
      <div className="rounded-lg border border-slate-800 bg-[#080c14] px-3 py-2">
        <div className="text-[10px] text-slate-400">{t("backup.statAlerts")}</div>
        <div className="font-mono text-sm font-bold tabular-nums text-cyan-300">{info.alertsCount}</div>
      </div>
      <div className="rounded-lg border border-slate-800 bg-[#080c14] px-3 py-2">
        <div className="text-[10px] text-slate-400">{t("backup.statGuardrails")}</div>
        <div className="font-mono text-xs font-semibold text-emerald-300">
          {info.hasGuardrails ? t("backup.yes") : t("backup.no")} / {info.hasRiskConfig ? t("backup.yes") : t("backup.no")}
        </div>
      </div>
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-2xl rounded-xl border border-slate-700/90 bg-[#0b1019] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-emerald-500/40 bg-emerald-500/15 text-emerald-300">
              <ShieldCheck className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-100">{t("backup.title")}</h3>
              <p className="text-[11px] text-slate-400">{t("backup.subtitle")}</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => void loadSnapshot()}
              disabled={loadingSnapshot}
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-slate-700 bg-[#0e1420] px-2.5 py-1 font-mono text-[11px] text-slate-200 transition hover:border-cyan-500/60 hover:text-cyan-300 disabled:opacity-50"
            >
              {loadingSnapshot ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              <span>{t("backup.refresh")}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={t("backup.close")}
              className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="max-h-[72vh] space-y-4 overflow-y-auto p-5">
          {/* Export Section */}
          <div className="space-y-3 rounded-lg border border-slate-800 bg-[#0e1420] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wide text-slate-200">{t("backup.exportSection")}</h4>
                <p className="text-[11px] text-slate-400">{t("backup.exportDesc")}</p>
              </div>
              {snapshot && (
                <span
                  className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono text-[10px] font-bold ${
                    snapshot.ok
                      ? "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30"
                      : "bg-rose-500/20 text-rose-300 ring-1 ring-rose-500/40"
                  }`}
                >
                  {snapshot.ok ? <ShieldCheck className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
                  {snapshot.ok ? t("backup.secretsClean") : t("backup.secretsBlocked")}
                </span>
              )}
            </div>

            {snapshotError && (
              <div className="rounded border border-rose-500/40 bg-rose-950/30 px-3 py-2 font-mono text-[11px] text-rose-300">
                {snapshotError}
              </div>
            )}

            {loadingSnapshot && !snapshot ? (
              <div className="flex items-center justify-center gap-2 py-6 font-mono text-xs text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
                <span>{t("backup.loading")}</span>
              </div>
            ) : snapshot ? (
              <>
                {renderCountsGrid(snapshot)}
                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="font-mono text-[10px] text-slate-500">
                    {t("backup.exportedAt")}: {snapshot.exportedAt ? new Date(snapshot.exportedAt).toLocaleString() : "—"}
                    {snapshot.schema ? ` · ${snapshot.schema}` : ""}
                  </span>
                  <button
                    type="button"
                    disabled={!snapshot.ok}
                    onClick={handleDownload}
                    className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-emerald-400 disabled:opacity-40"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>{t("backup.downloadBtn")}</span>
                  </button>
                </div>
              </>
            ) : null}
          </div>

          {/* Safe Restore Section */}
          <div className="space-y-3 rounded-lg border border-slate-800 bg-[#0e1420] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h4 className="text-xs font-bold uppercase tracking-wide text-slate-200">{t("backup.restoreSection")}</h4>
                <p className="text-[11px] text-slate-400">{t("backup.restoreDesc")}</p>
              </div>
              <button
                type="button"
                disabled={restoring}
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md border border-slate-700 bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-100 transition hover:border-cyan-500/50 hover:bg-slate-700 disabled:opacity-50"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>{t("backup.selectFile")}</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) void handleFileChange(file);
                }}
              />
            </div>

            {restoreResult && (
              <div className="flex items-start gap-2 rounded border border-emerald-500/40 bg-emerald-950/30 px-3 py-2 font-mono text-[11px] text-emerald-200">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400" />
                <span>{restoreResult}</span>
              </div>
            )}

            {restorePreview && (
              <div className="space-y-3 rounded-lg border border-slate-700 bg-[#0b1019] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate font-mono text-[11px] font-semibold text-slate-200">
                      {restoreFileName ?? "backup.json"}
                    </div>
                    <div className="text-[10px] text-slate-400">
                      {restorePreview.ok ? t("backup.previewReady") : t("backup.invalidFile")}
                    </div>
                  </div>
                  <span
                    className={`inline-flex items-center gap-1 rounded px-2 py-0.5 font-mono text-[10px] font-bold ${
                      restorePreview.ok
                        ? "bg-emerald-500/15 text-emerald-300"
                        : "bg-rose-500/20 text-rose-300"
                    }`}
                  >
                    {restorePreview.ok ? <ShieldCheck className="h-3 w-3" /> : <AlertTriangle className="h-3 w-3" />}
                    {restorePreview.ok ? t("backup.secretsClean") : t("backup.secretsBlocked")}
                  </span>
                </div>

                {!restorePreview.ok && restorePreview.error && (
                  <div className="rounded border border-rose-500/40 bg-rose-950/30 px-3 py-2 font-mono text-[11px] text-rose-300">
                    {restorePreview.error}
                  </div>
                )}

                {restorePreview.bundle && renderCountsGrid(restorePreview)}

                {restorePreview.ok && (
                  <label className="flex cursor-pointer items-start gap-2 rounded border border-amber-500/25 bg-amber-950/15 px-3 py-2 text-[11px] text-amber-200">
                    <input
                      type="checkbox"
                      checked={replaceJournal}
                      onChange={(e) => setReplaceJournal(e.target.checked)}
                      className="mt-0.5 accent-amber-400"
                    />
                    <span>
                      <span className="font-semibold">{t("backup.replaceJournal")}</span>
                      <span className="block text-[10px] text-amber-200/80">{t("backup.replaceJournalWarn")}</span>
                    </span>
                  </label>
                )}

                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    disabled={restoring}
                    onClick={() => {
                      setRestorePreview(null);
                      setRestoreFileName(null);
                      setReplaceJournal(false);
                    }}
                    className="rounded-md border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs text-slate-300 hover:bg-slate-800 disabled:opacity-50"
                  >
                    {t("backup.cancelPreview")}
                  </button>
                  <button
                    type="button"
                    disabled={!restorePreview.ok || restoring}
                    onClick={() => void handleConfirmRestore()}
                    className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-md bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition hover:bg-cyan-400 disabled:opacity-40"
                  >
                    {restoring ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="h-3.5 w-3.5" />}
                    <span>{restoring ? t("backup.restoring") : t("backup.confirmRestoreBtn")}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-slate-800 px-5 py-2.5 font-mono text-[10px] text-slate-500">
          <span>{t("backup.secretsClean")}</span>
          <span>{t("backup.footerEndpoint")}</span>
        </div>
      </div>
    </div>
  );
}
