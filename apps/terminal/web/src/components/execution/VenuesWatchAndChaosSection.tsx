import {
  BookOpen,
  CheckCircle2,
  Eye,
  FlaskConical,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  XCircle,
} from "lucide-react";
import { api } from "../../api";
import { useI18n } from "../../i18n";
import type { ChaosSuiteReportView, GlobalAppState } from "../../types";

export interface VenuesWatchAndChaosSectionProps {
  state: GlobalAppState;
  watchAccounts: NonNullable<GlobalAppState["execution"]["watchAccounts"]>;
  chaosRunning: boolean;
  chaosReport: ChaosSuiteReportView | null;
  handleRunChaos: () => Promise<void>;
  setWatchModalOpen: (v: boolean) => void;
  setWatchPreselect: (v: string | null) => void;
  watchSyncing: boolean;
  setWatchSyncing: (v: boolean) => void;
  onOpenBackup: () => void;
  onRefresh: () => Promise<void>;
  onToast: (kind: "ok" | "warn" | "err", msg: string) => void;
}

export function VenuesWatchAndChaosSection({
  state,
  watchAccounts,
  chaosRunning,
  chaosReport,
  handleRunChaos,
  setWatchModalOpen,
  setWatchPreselect,
  watchSyncing,
  setWatchSyncing,
  onOpenBackup,
  onRefresh,
  onToast,
}: VenuesWatchAndChaosSectionProps) {
  const { t } = useI18n();
  return (
    <>
      {/* Milestone 4: System Hardening, Workspace Backup/Restore & Chaos Suite */}
      <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <ShieldCheck className="h-4 w-4 text-cyan-400" />
              {t("exec.hardeningTitle")}
            </h3>
            <p className="text-xs text-slate-400">{t("exec.hardeningDesc")}</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              disabled={chaosRunning}
              onClick={() => void handleRunChaos()}
              className="inline-flex items-center gap-1.5 rounded bg-cyan-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
            >
              <FlaskConical className="h-3.5 w-3.5" />
              {chaosRunning ? t("exec.runningChaos") : t("exec.runChaos")}
            </button>
            <button
              type="button"
              onClick={onOpenBackup}
              className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded border border-emerald-500/35 bg-emerald-500/10 px-3 py-1.5 text-xs font-medium text-emerald-200 transition hover:bg-emerald-500/20"
            >
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
              <span>{t("backup.openFromDiag")}</span>
            </button>
          </div>
        </div>

        {chaosReport && (
          <div className="mt-4 space-y-2 rounded-lg border border-slate-800 bg-[#080c14] p-3">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-xs">
              <span className={chaosReport.ok ? "font-bold text-emerald-400" : "font-bold text-rose-400"}>
                {chaosReport.ok ? t("exec.allVerified") : t("exec.regression")} —{" "}
                {chaosReport.passedCount}/{chaosReport.totalCount} PASS
              </span>
              <span className="text-[11px] text-slate-400">
                Isolated SQLite Sandbox • {chaosReport.totalDurationMs}ms
              </span>
            </div>
            <div className="grid grid-cols-1 gap-2 md:grid-cols-2">
              {chaosReport.checks.map((c) => (
                <div
                  key={c.id}
                  className={`rounded border px-3 py-2 text-xs ${
                    c.passed
                      ? "border-emerald-500/25 bg-emerald-950/15"
                      : "border-rose-500/40 bg-rose-950/25"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 font-mono text-[11px]">
                    <span className="inline-flex items-center gap-1.5 font-semibold text-slate-100">
                      {c.passed ? (
                        <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                      ) : (
                        <XCircle className="h-3.5 w-3.5 text-rose-400" />
                      )}
                      {c.name}
                    </span>
                    <span className="text-[10px] text-slate-400">{c.durationMs}ms</span>
                  </div>
                  <div className="mt-1 text-[11px] text-slate-400">{c.detail}</div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Milestone 4: 22-Broker Watch-Only Portfolio Hub (@luxalgo/broker-sdk) */}
      <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
              <Eye className="h-4 w-4 text-cyan-400" />
              {t("exec.watchTitle")} — {state.execution.brokers.length})
            </h3>
            <p className="text-xs text-slate-400">{t("exec.watchDesc")}</p>
          </div>
          <div className="flex items-center gap-2">
            {watchAccounts.length > 0 && (
              <button
                disabled={watchSyncing}
                onClick={async () => {
                  setWatchSyncing(true);
                  try {
                    const r = await api.syncAllWatchAccounts();
                    onToast("ok", `Synced ${r.synced} watch account(s) (${r.failures.length} failure(s))`);
                    await onRefresh();
                  } finally {
                    setWatchSyncing(false);
                  }
                }}
                className="inline-flex items-center gap-1 rounded bg-slate-800 px-2.5 py-1.5 text-xs text-slate-200 hover:bg-slate-700 disabled:opacity-50"
              >
                <RefreshCw className={`h-3 w-3 ${watchSyncing ? "animate-spin" : ""}`} /> {t("exec.syncAll")}
              </button>
            )}
            <button
              onClick={() => {
                setWatchPreselect(null);
                setWatchModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 rounded bg-cyan-500/20 px-3 py-1.5 text-xs font-semibold text-cyan-300 ring-1 ring-cyan-500/40 hover:bg-cyan-500/30"
            >
              <Plus className="h-3.5 w-3.5" /> {t("exec.connectWatch")}
            </button>
          </div>
        </div>

        {watchAccounts.length > 0 && (
          <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-2">
            {watchAccounts.map((wa) => (
              <div key={wa.id} className="rounded-lg border border-cyan-500/30 bg-[#090c13] p-3 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="font-bold text-slate-100">{wa.label}</span>
                    <span className="ml-2 rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[10px] text-cyan-300">
                      {wa.displayName} • READ-ONLY
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    <button
                      onClick={async () => {
                        const r = await api.syncWatchAccount(wa.id);
                        onToast(r.ok ? "ok" : "err", r.ok ? `Synced ${wa.label}` : (r.error ?? "Sync failed"));
                        await onRefresh();
                      }}
                      className="rounded bg-slate-800 px-2 py-1 text-[10px] text-slate-200 hover:bg-slate-700"
                    >
                      Sync
                    </button>
                    {wa.tradesCount > 0 && (
                      <button
                        onClick={async () => {
                          const r = await api.importWatchFillsToJournal(wa.id);
                          onToast("ok", `Imported ${r.inserted}/${r.totalFills} watch fills into Journal`);
                          await onRefresh();
                        }}
                        className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-2 py-1 text-[10px] text-emerald-300 hover:bg-emerald-500/30"
                      >
                        <BookOpen className="h-3 w-3" /> To Journal
                      </button>
                    )}
                    <button
                      onClick={async () => {
                        await api.removeWatchAccount(wa.id);
                        onToast("warn", `Removed watch account ${wa.label}`);
                        await onRefresh();
                      }}
                      className="rounded bg-slate-800 p-1 text-rose-400 hover:bg-rose-950/60"
                      title="Remove"
                    >
                      <Trash2 className="h-3 w-3" />
                    </button>
                  </div>
                </div>
                <div className="mt-2 flex flex-wrap items-center gap-4 font-mono text-[11px] tabular-nums text-slate-300">
                  <span>
                    Equity:{" "}
                    <strong className="text-slate-100">
                      {wa.totalEquity !== null ? `$${wa.totalEquity.toLocaleString()} ${wa.currency ?? ""}` : "Not synced"}
                    </strong>
                  </span>
                  <span>Positions: {wa.positionsCount}</span>
                  <span>Fills: {wa.tradesCount}</span>
                </div>
                {wa.lastError && <div className="mt-1 text-[10px] text-amber-400">{wa.lastError}</div>}
              </div>
            ))}
          </div>
        )}

        {/* Clickable 22-Broker Catalog */}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6">
          {state.execution.brokers.map((b) => (
            <button
              key={b.id}
              type="button"
              onClick={() => {
                setWatchPreselect(b.id);
                setWatchModalOpen(true);
              }}
              className="rounded border border-slate-800/90 bg-[#0a0e16] p-2.5 text-left transition hover:border-cyan-500/50 hover:bg-cyan-950/15"
            >
              <div className="truncate text-xs font-medium text-slate-200">{b.displayName || b.id}</div>
              <div
                className={`mt-1 font-mono text-[10px] ${
                  b.executionSupported ? "text-cyan-400" : "text-slate-500"
                }`}
              >
                {b.executionSupported ? "EXEC + WATCH" : "WATCH-ONLY"}
              </div>
            </button>
          ))}
        </div>
      </div>
    </>
  );
}
