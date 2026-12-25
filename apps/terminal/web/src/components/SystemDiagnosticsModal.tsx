import { useEffect } from "react";
import { Activity, Cpu, Loader2, RefreshCw, ShieldCheck, Wrench, X } from "lucide-react";
import { formatUptime, summarizeEngineHealth, type EngineKey } from "../diagnostics";
import { useI18n, type TranslationKey } from "../i18n";
import type { SystemDiagnosticsView } from "../types";

interface SystemDiagnosticsModalProps {
  diagnostics: SystemDiagnosticsView | null;
  loading: boolean;
  error: string | null;
  wsConnected: boolean;
  onRefresh: () => void;
  onOpenBackup?: () => void;
  onClose: () => void;
}

const ENGINE_LABELS: Record<EngineKey, TranslationKey> = {
  velaMarket: "diag.eng.velaMarket",
  pineTs: "diag.eng.pineTs",
  edgeStats: "diag.eng.edgeStats",
  whaleOptions: "diag.eng.whaleOptions",
  marketTrackers: "diag.eng.marketTrackers",
  propRiskGate: "diag.eng.propRiskGate",
  executionRelay: "diag.eng.executionRelay",
  tradeJournal: "diag.eng.tradeJournal",
  geminiLive: "diag.eng.geminiLive",
};

export function SystemDiagnosticsModal({
  diagnostics,
  loading,
  error,
  wsConnected,
  onRefresh,
  onOpenBackup,
  onClose,
}: SystemDiagnosticsModalProps) {
  const { t } = useI18n();

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const summary = diagnostics ? summarizeEngineHealth(diagnostics) : null;
  const tpmBarColor =
    summary?.tpmLevel === "crit"
      ? "bg-rose-500"
      : summary?.tpmLevel === "warn"
        ? "bg-amber-400"
        : "bg-emerald-400";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose();
      }}
    >
      <div className="w-full max-w-3xl rounded-xl border border-slate-700/90 bg-[#0b1019] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <div
              className={`flex h-8 w-8 items-center justify-center rounded-lg border ${
                summary?.allHealthy && wsConnected
                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                  : "border-amber-500/40 bg-amber-500/15 text-amber-300"
              }`}
            >
              <Activity className="h-4 w-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-100">{t("diag.title")}</h3>
              <p className="text-[11px] text-slate-400">{t("diag.subtitle")}</p>
            </div>
          </div>
          <div className="flex items-center gap-1.5">
            <span
              className={`hidden rounded px-2 py-0.5 font-mono text-[10px] font-semibold sm:inline ${
                wsConnected
                  ? "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30"
                  : "bg-amber-500/15 text-amber-300 ring-1 ring-amber-500/30"
              }`}
            >
              {wsConnected ? t("diag.wsLive") : t("diag.wsDown")}
            </span>
            <button
              type="button"
              onClick={onRefresh}
              disabled={loading}
              className="inline-flex items-center gap-1 rounded-md border border-slate-700 bg-[#0e1420] px-2.5 py-1 font-mono text-[11px] text-slate-200 transition hover:border-cyan-500/60 hover:text-cyan-300 disabled:opacity-50"
            >
              {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              <span>{t("diag.refresh")}</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close diagnostics"
              className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="max-h-[70vh] space-y-4 overflow-y-auto p-5">
          {error && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-950/30 px-3 py-2 font-mono text-xs text-rose-300">
              {t("diag.error")}: {error}
            </div>
          )}

          {!diagnostics || !summary ? (
            <div className="flex items-center justify-center gap-2 rounded-lg border border-dashed border-slate-800 py-10 font-mono text-xs text-slate-400">
              <Loader2 className="h-4 w-4 animate-spin text-emerald-400" />
              <span>{t("diag.loading")}</span>
            </div>
          ) : (
            <>
              {/* Top KPI Summary Cards */}
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                {/* 9-Engine Health */}
                <div className="rounded-lg border border-slate-800 bg-[#0e1420] p-3">
                  <div className="flex items-center justify-between text-[10px] font-medium uppercase tracking-wide text-slate-400">
                    <span>{t("diag.enginesLabel")}</span>
                    <Cpu className="h-3.5 w-3.5 text-slate-500" />
                  </div>
                  <div className="mt-1.5 flex items-baseline justify-between font-mono tabular-nums">
                    <span
                      className={`text-lg font-bold ${
                        summary.allHealthy ? "text-emerald-300" : "text-amber-300"
                      }`}
                    >
                      {summary.healthyCount}/{summary.totalCount}
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                        summary.allHealthy
                          ? "bg-emerald-500/20 text-emerald-300"
                          : "bg-amber-500/20 text-amber-300"
                      }`}
                    >
                      {summary.allHealthy ? t("diag.allHealthy") : t("diag.degraded")}
                    </span>
                  </div>
                  <div className="mt-1 font-mono text-[10px] text-slate-500">
                    {t("diag.uptime")}: {formatUptime(diagnostics.uptimeSec)}
                  </div>
                </div>

                {/* Gemini Live 65K TPM Gauge */}
                <div className="rounded-lg border border-slate-800 bg-[#0e1420] p-3">
                  <div className="flex items-center justify-between text-[10px] font-medium uppercase tracking-wide text-slate-400">
                    <span>{t("diag.tpmLabel")}</span>
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[9px] font-bold ${
                        summary.geminiConnected
                          ? "bg-emerald-500/20 text-emerald-300"
                          : "bg-slate-800 text-slate-400"
                      }`}
                    >
                      {summary.geminiConnected ? t("diag.live") : t("diag.standby")}
                    </span>
                  </div>
                  <div className="mt-1.5 flex items-baseline justify-between font-mono text-xs tabular-nums">
                    <span className="font-bold text-slate-100">
                      {summary.tpmUsed.toLocaleString()} / {summary.tpmLimit.toLocaleString()}
                    </span>
                    <span className="text-[11px] font-semibold text-slate-300">{summary.tpmPct.toFixed(1)}%</span>
                  </div>
                  <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className={`h-full rounded-full transition-all ${tpmBarColor}`}
                      style={{ width: `${Math.max(summary.tpmPct > 0 ? 2 : 0, summary.tpmPct)}%` }}
                    />
                  </div>
                  <div className="mt-1 truncate font-mono text-[10px] text-slate-500">
                    {summary.geminiModel} · {summary.geminiTransport}
                  </div>
                </div>

                {/* MCP Tools Registry */}
                <div className="rounded-lg border border-slate-800 bg-[#0e1420] p-3">
                  <div className="flex items-center justify-between text-[10px] font-medium uppercase tracking-wide text-slate-400">
                    <span>{t("diag.mcpLabel")}</span>
                    <Wrench className="h-3.5 w-3.5 text-cyan-400" />
                  </div>
                  <div className="mt-1.5 flex items-baseline justify-between font-mono tabular-nums">
                    <span className="text-lg font-bold text-cyan-300">{summary.mcpToolsCount}</span>
                    <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-[9px] font-bold text-cyan-300">
                      {t("diag.ok")}
                    </span>
                  </div>
                  <div className="mt-1 font-mono text-[10px] text-slate-500">
                    /mcp · stdio + HTTP JSON-RPC
                  </div>
                </div>
              </div>

              {/* 9-Engine Grid */}
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {summary.engines.map((engine) => {
                  const ok = engine.status === "ok";
                  return (
                    <div
                      key={engine.key}
                      className={`rounded-lg border p-3 transition ${
                        ok
                          ? "border-slate-800/90 bg-[#0e1420]"
                          : "border-amber-500/40 bg-amber-950/20"
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex min-w-0 items-center gap-2">
                          <span
                            className={`h-2 w-2 shrink-0 rounded-full ${
                              ok ? "bg-emerald-400 shadow-sm shadow-emerald-400/50" : "bg-amber-400"
                            }`}
                          />
                          <span className="truncate text-xs font-semibold text-slate-100">
                            {t(ENGINE_LABELS[engine.key])}
                          </span>
                        </div>
                        <span
                          className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[9px] font-bold ${
                            ok
                              ? "bg-emerald-500/15 text-emerald-300"
                              : "bg-amber-500/20 text-amber-300"
                          }`}
                        >
                          {ok ? t("diag.ok") : t("diag.warn")}
                        </span>
                      </div>
                      <div className="mt-1.5 truncate font-mono text-[10.5px] text-slate-400" title={engine.detail}>
                        {engine.detail}
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800 px-5 py-2.5 font-mono text-[10px] text-slate-500">
          <span>
            {t("diag.updated")}: {diagnostics ? new Date(diagnostics.timestamp).toLocaleTimeString() : "—"}
          </span>
          <div className="flex items-center gap-3">
            {onOpenBackup && (
              <button
                type="button"
                onClick={onOpenBackup}
                className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-emerald-500/35 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-300 transition hover:bg-emerald-500/20"
              >
                <ShieldCheck className="h-3 w-3" />
                <span>{t("backup.openFromDiag")}</span>
              </button>
            )}
            <span>/api/system/diagnostics</span>
          </div>
        </div>
      </div>
    </div>
  );
}
