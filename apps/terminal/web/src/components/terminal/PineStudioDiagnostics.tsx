import type { Dispatch, SetStateAction } from "react";
import { AlertTriangle, CheckCircle2, X, XCircle } from "lucide-react";
import { useI18n } from "../../i18n";
import { PineLatencySparkline } from "./PineStudioSubViews";
import { evaluatePineSignalFreshness, formatSignalAge } from "../../pineSignalFreshness";
import { auditPineOpenTrades } from "../../pineOpenTradeAudit";
import { evaluatePineDiagHealth, PINE_DRAW_HEAVY_BUDGET } from "../../pineDiagHealth";
import { summarizePineLatency, type PineLatencySample } from "../../pineLatencyHistory";
import type { GlobalAppState } from "../../types";

export function PineStudioDiagnostics({
  state,
  activeSymbol,
  pineError,
  setPineError,
  jumpToPineLine,
  pineFreshness,
  pineOpenAudit,
  pineDiagHealth,
  pineLatencyHistory,
  setPineLatencyHistory,
  pineLatencySummary,
}: {
  state: GlobalAppState;
  activeSymbol: string;
  pineError: { message: string; line?: number; column?: number; at: string } | null;
  setPineError: (v: { message: string; line?: number; column?: number; at: string } | null) => void;
  jumpToPineLine: (line: number, column?: number) => void;
  pineFreshness: ReturnType<typeof evaluatePineSignalFreshness>;
  pineOpenAudit: ReturnType<typeof auditPineOpenTrades>;
  pineDiagHealth: ReturnType<typeof evaluatePineDiagHealth>;
  pineLatencyHistory: PineLatencySample[];
  setPineLatencyHistory: Dispatch<SetStateAction<PineLatencySample[]>>;
  pineLatencySummary: ReturnType<typeof summarizePineLatency>;
}) {
  const { t } = useI18n();
  return (
    <>
      {pineError && (
        <div className="mt-2 rounded border border-rose-500/50 bg-rose-950/35 px-2.5 py-2 font-mono text-[10.5px] text-rose-200">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 font-semibold text-rose-300">
              <XCircle className="h-3.5 w-3.5 shrink-0" />
              <span>
                {pineError.line !== undefined
                  ? `${t("term.pineDiagLine")} ${pineError.line}${pineError.column !== undefined ? `:${pineError.column}` : ""}`
                  : "Syntax / Runtime Error"}
              </span>
              <span className="text-[10px] font-normal text-rose-400/80">{pineError.at}</span>
            </div>
            <div className="flex items-center gap-1.5">
              {pineError.line !== undefined && (
                <button
                  onClick={() => jumpToPineLine(pineError.line!, pineError.column)}
                  className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-rose-200 ring-1 ring-rose-400/40 hover:bg-rose-500/35"
                >
                  {t("term.pineDiagJump")}
                </button>
              )}
              <button
                onClick={() => setPineError(null)}
                className="rounded p-0.5 text-rose-300 hover:bg-rose-500/20"
              >
                <X className="h-3 w-3" />
              </button>
            </div>
          </div>
          <div className="mt-1 break-words text-[10px] text-rose-200/90">{pineError.message}</div>
        </div>
      )}

      {state.pine.lastResult && (
        <div className="mt-2 rounded border border-slate-800 bg-[#0a0f18] px-2.5 py-1.5 font-mono text-[10px] tabular-nums">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              {(state.pine.lastResult.warnings?.length ?? 0) > 0 ? (
                <AlertTriangle className="h-3 w-3 shrink-0 text-amber-400" />
              ) : (
                <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-400" />
              )}
              <span className="font-semibold text-slate-200">{state.pine.lastResult.durationMs}ms</span>
              <span className="text-slate-600">·</span>
              <span className="text-slate-300">
                {state.pine.lastResult.barsEvaluated} {t("term.pineDiagBars")}
              </span>
              <span className="text-slate-600">·</span>
              <span className="text-slate-400">{state.pine.lastResult.timeframe}</span>
            </div>
            {(state.pine.lastResult.symbol.toUpperCase() !== activeSymbol.toUpperCase() ||
              state.pine.lastResult.timeframe !== state.market.activeTimeframe) && (
              <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[9.5px] font-semibold text-amber-300">
                {t("term.pineDiagStale")}
              </span>
            )}
            <span
              className={`rounded px-1.5 py-0.5 text-[9.5px] font-bold ${
                pineFreshness.tier === "fresh"
                  ? "bg-emerald-500/15 text-emerald-300"
                  : pineFreshness.tier === "aging"
                    ? "bg-amber-500/15 text-amber-200"
                    : pineFreshness.tier === "stale"
                      ? "bg-rose-500/15 text-rose-300"
                      : "bg-slate-800 text-slate-400"
              }`}
            >
              {pineFreshness.tier === "none"
                ? t("term.pineFresh.none")
                : `${t("term.pineFresh.label")} ${pineFreshness.action === "sell" ? "S" : "B"} · ${
                    pineFreshness.tier === "fresh"
                      ? t("term.pineFresh.fresh")
                      : pineFreshness.tier === "aging"
                        ? t("term.pineFresh.aging")
                        : t("term.pineFresh.stale")
                  } (${pineFreshness.barsAgo}${t("term.pineFresh.barsAgo")} · ${formatSignalAge(pineFreshness.elapsedMs)})`}
            </span>
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[9.5px] text-slate-400">
            <span>
              Plots <strong className="text-amber-300">{state.pine.lastResult.plots.length}</strong>
            </span>
            <span>
              Boxes <strong className="text-cyan-300">{state.pine.lastResult.boxes?.length ?? 0}</strong>
            </span>
            <span>
              Lines <strong className="text-cyan-300">{state.pine.lastResult.lines?.length ?? 0}</strong>
            </span>
            <span>
              Labels <strong className="text-cyan-300">{state.pine.lastResult.labels?.length ?? 0}</strong>
            </span>
            <span>
              {t("term.pineDiagTables")}{" "}
              <strong className="text-slate-200">{state.pine.lastResult.tables?.length ?? 0}</strong>
            </span>
            {(state.pine.lastResult.warnings?.length ?? 0) > 0 && (
              <span>
                {t("term.pineDiagWarnings")}{" "}
                <strong className="text-amber-300">{state.pine.lastResult.warnings.length}</strong>
              </span>
            )}
          </div>
          <div className="mt-1 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/70 pt-1 text-[9.5px] tabular-nums">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-slate-400">
              <span>
                {t("term.pineHealth.alerts")}{" "}
                <strong className={pineDiagHealth.isNoisyAlerts ? "text-amber-300" : "text-slate-200"}>
                  {pineDiagHealth.alertCount}
                </strong>
                {pineDiagHealth.barsEvaluated > 0 && (
                  <span className="text-slate-500">
                    {" "}
                    ({pineDiagHealth.alertsPer100Bars.toFixed(1)}
                    {t("term.pineHealth.per100")})
                  </span>
                )}
              </span>
              <span>
                {t("term.pineHealth.draws")}{" "}
                <strong
                  className={
                    pineDiagHealth.tier === "heavy"
                      ? "text-rose-300"
                      : pineDiagHealth.drawBudgetPct >= 40
                        ? "text-amber-300"
                        : "text-cyan-300"
                  }
                >
                  {pineDiagHealth.totalDrawObjects}
                </strong>
                <span className="text-slate-500">
                  /{PINE_DRAW_HEAVY_BUDGET} ({Math.round(pineDiagHealth.drawBudgetPct)}%)
                </span>
              </span>
              {pineDiagHealth.isNoisyAlerts && (
                <span className="rounded bg-amber-500/20 px-1 py-0.5 text-[8.5px] font-bold text-amber-200">
                  {t("term.pineHealth.noisy")}
                </span>
              )}
            </div>
            <span
              className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                pineDiagHealth.tier === "heavy"
                  ? "bg-rose-500/20 text-rose-300"
                  : pineDiagHealth.tier === "warn"
                    ? "bg-amber-500/20 text-amber-200"
                    : "bg-emerald-500/15 text-emerald-300"
              }`}
            >
              {pineDiagHealth.tier === "heavy"
                ? t("term.pineHealth.heavy")
                : pineDiagHealth.tier === "warn"
                  ? t("term.pineHealth.warn")
                  : t("term.pineHealth.clean")}
            </span>
          </div>
          {pineOpenAudit.totalTrades > 0 && (
            <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-1 text-[9.5px] tabular-nums">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-slate-400">
                <span>
                  {t("term.pineOpen.open")}{" "}
                  <strong className={pineOpenAudit.openCount > 0 ? "text-cyan-300" : "text-slate-300"}>
                    {pineOpenAudit.openCount}
                  </strong>{" "}
                  / {t("term.pineOpen.closed")}{" "}
                  <strong className="text-slate-200">{pineOpenAudit.closedCount}</strong>
                </span>
                {pineOpenAudit.avgOpenDriftPct !== null && (
                  <span>
                    {t("term.pineOpen.drift")}{" "}
                    <strong className={pineOpenAudit.avgOpenDriftPct >= 0 ? "text-emerald-300" : "text-rose-300"}>
                      {pineOpenAudit.avgOpenDriftPct >= 0 ? "+" : ""}
                      {pineOpenAudit.avgOpenDriftPct.toFixed(2)}%
                    </strong>
                  </span>
                )}
                {pineOpenAudit.oldestOpenAgeMs !== null && (
                  <span>
                    {t("term.pineOpen.age")}{" "}
                    <strong className="text-slate-200">{formatSignalAge(pineOpenAudit.oldestOpenAgeMs)}</strong>
                  </span>
                )}
              </div>
              <span
                className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                  pineOpenAudit.netOpenBias === "long"
                    ? "bg-emerald-500/15 text-emerald-300"
                    : pineOpenAudit.netOpenBias === "short"
                      ? "bg-rose-500/15 text-rose-300"
                      : pineOpenAudit.netOpenBias === "hedged"
                        ? "bg-amber-500/20 text-amber-200"
                        : "bg-slate-800 text-slate-400"
                }`}
              >
                {pineOpenAudit.netOpenBias === "flat"
                  ? t("term.pineOpen.flat")
                  : pineOpenAudit.netOpenBias === "hedged"
                    ? t("term.pineOpen.hedged")
                    : pineOpenAudit.netOpenBias.toUpperCase()}
              </span>
            </div>
          )}
          <PineLatencySparkline
            pineLatencyHistory={pineLatencyHistory}
            setPineLatencyHistory={setPineLatencyHistory}
            pineLatencySummary={pineLatencySummary}
          />
        </div>
      )}
    </>
  );
}
