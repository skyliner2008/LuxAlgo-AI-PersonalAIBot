import type { Dispatch, SetStateAction } from "react";
import { Search, Wrench, X } from "lucide-react";
import { useI18n } from "../../i18n";
import { formatLatencyCompact } from "../../agentMetrics";
import { aggregateToolCallAudit, filterToolAuditRows } from "../../toolCallAudit";
import { evaluateToolReliability } from "../../agentToolReliability";

export interface AgentRunToolAuditPanelProps {
  toolAudit: ReturnType<typeof aggregateToolCallAudit>;
  toolReliability: ReturnType<typeof evaluateToolReliability>;
  filteredToolRows: ReturnType<typeof filterToolAuditRows>;
  toolAuditQuery: string;
  setToolAuditQuery: (v: string) => void;
  toolAuditErrorsOnly: boolean;
  setToolAuditErrorsOnly: Dispatch<SetStateAction<boolean>>;
}

export function AgentRunToolAuditPanel({
  toolAudit,
  toolReliability,
  filteredToolRows,
  toolAuditQuery,
  setToolAuditQuery,
  toolAuditErrorsOnly,
  setToolAuditErrorsOnly,
}: AgentRunToolAuditPanelProps) {
  const { t } = useI18n();
  if (toolAudit.totalCalls <= 0) return null;

  return (
    <div className="mb-3 rounded-lg border border-slate-800/80 bg-[#090c13] p-2.5 font-mono text-[10.5px] tabular-nums">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <Wrench className="h-3.5 w-3.5 shrink-0 text-cyan-400" />
          <span className="font-sans text-[10.5px] font-semibold text-slate-300">
            {t("ag.tools.title")} ({filteredToolRows.length}/{toolAudit.uniqueTools})
          </span>
          {toolAudit.slowestTool && (
            <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[9.5px] text-amber-300">
              {t("ag.tools.slowest")}: {toolAudit.slowestTool.name} {formatLatencyCompact(toolAudit.slowestTool.p95Ms ?? toolAudit.slowestTool.maxMs)}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="relative">
            <Search className="pointer-events-none absolute left-1.5 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-500" />
            <input
              value={toolAuditQuery}
              onChange={(e) => setToolAuditQuery(e.target.value)}
              placeholder={t("ag.tools.searchPlaceholder")}
              className="w-36 rounded border border-slate-700/80 bg-[#0d121c] py-0.5 pl-6 pr-5 text-[10px] text-slate-200 placeholder:text-slate-500 focus:border-cyan-500/60 focus:outline-none"
            />
            {toolAuditQuery && (
              <button
                type="button"
                onClick={() => setToolAuditQuery("")}
                className="absolute right-1 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-200"
              >
                <X className="h-2.5 w-2.5" />
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={() => setToolAuditErrorsOnly((v) => !v)}
            className={`shrink-0 whitespace-nowrap rounded border px-2 py-0.5 text-[10px] transition ${
              toolAuditErrorsOnly
                ? "border-rose-500/60 bg-rose-500/20 font-bold text-rose-200"
                : "border-slate-700/80 bg-[#0d121c] text-slate-400 hover:text-slate-200"
            }`}
          >
            {t("ag.tools.errorsOnly")} ({toolAudit.totalFailures})
          </button>
        </div>
      </div>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800/70 bg-[#0d121c] px-2 py-1 text-[10px]">
        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-slate-400">
          <span>
            {t("ag.trel.okRate")}{" "}
            <strong
              className={
                toolReliability.tier === "critical"
                  ? "text-rose-300"
                  : toolReliability.tier === "degraded"
                    ? "text-amber-300"
                    : "text-emerald-300"
              }
            >
              {toolReliability.successRatePct.toFixed(1)}%
            </strong>{" "}
            <span className="text-slate-500">
              ({toolReliability.successCalls}/{toolReliability.totalCalls})
            </span>
          </span>
          {toolReliability.worstTool ? (
            <button
              type="button"
              onClick={() => {
                setToolAuditQuery(toolReliability.worstTool!.name);
                setToolAuditErrorsOnly(true);
              }}
              className="rounded border border-rose-500/35 bg-rose-500/10 px-1.5 py-0.5 text-[9.5px] text-rose-200 hover:bg-rose-500/20"
            >
              {t("ag.trel.worst")}: {toolReliability.worstTool.name} (
              {toolReliability.worstTool.failures}/{toolReliability.worstTool.calls})
            </button>
          ) : (
            <span className="text-emerald-300/80">{t("ag.trel.clean")}</span>
          )}
          {toolReliability.retryCount > 0 && (
            <span>
              {t("ag.trel.retries")}{" "}
              <strong className="text-cyan-300">{toolReliability.retryCount}</strong>{" "}
              <span className="text-slate-500">
                ({toolReliability.recoveredRetries} {t("ag.trel.recovered")})
              </span>
            </span>
          )}
        </div>
        <span
          className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
            toolReliability.tier === "critical"
              ? "bg-rose-500/20 text-rose-300"
              : toolReliability.tier === "degraded"
                ? "bg-amber-500/20 text-amber-200"
                : "bg-emerald-500/15 text-emerald-300"
          }`}
        >
          {toolReliability.tier === "critical"
            ? t("ag.trel.critical")
            : toolReliability.tier === "degraded"
              ? t("ag.trel.degraded")
              : t("ag.trel.reliable")}
        </span>
      </div>
      {filteredToolRows.length === 0 ? (
        <div className="flex items-center justify-center gap-2 rounded border border-dashed border-slate-800 py-3 text-[10px] text-slate-500">
          <span>{t("ag.tools.empty")}</span>
          <button
            type="button"
            onClick={() => {
              setToolAuditQuery("");
              setToolAuditErrorsOnly(false);
            }}
            className="rounded border border-slate-700 px-1.5 py-0.5 text-slate-300 hover:text-white"
          >
            {t("ag.tools.reset")}
          </button>
        </div>
      ) : (
        <div className="max-h-48 overflow-auto">
          <table className="w-full text-left text-[10px]">
            <thead className="border-b border-slate-800 text-[9.5px] uppercase text-slate-500">
              <tr>
                <th className="py-1 pr-2">{t("ag.tools.colTool")}</th>
                <th className="py-1 pr-2 text-right">{t("ag.tools.colCalls")}</th>
                <th className="py-1 pr-2 text-right">{t("ag.tools.colFail")}</th>
                <th className="py-1 pr-2 text-right">{t("ag.tools.colAvg")}</th>
                <th className="py-1 pr-2 text-right">{t("ag.tools.colP95")}</th>
                <th className="py-1 text-right">{t("ag.tools.colMax")}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/50">
              {filteredToolRows.slice(0, 30).map((row) => (
                <tr key={row.name} className="hover:bg-slate-800/30">
                  <td className="py-1 pr-2 text-slate-200">{row.name}</td>
                  <td className="py-1 pr-2 text-right text-slate-300">{row.calls}</td>
                  <td
                    className={`py-1 pr-2 text-right font-semibold ${
                      row.failures > 0 ? "text-rose-400" : "text-emerald-400"
                    }`}
                  >
                    {row.failureRatePct.toFixed(0)}%
                  </td>
                  <td className="py-1 pr-2 text-right text-slate-300">{formatLatencyCompact(row.avgMs)}</td>
                  <td className="py-1 pr-2 text-right text-cyan-300">{formatLatencyCompact(row.p95Ms)}</td>
                  <td className="py-1 text-right text-slate-400">{formatLatencyCompact(row.maxMs)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
