import type { Dispatch, SetStateAction } from "react";
import { Search, Wrench, X } from "lucide-react";
import { useI18n } from "../../i18n";
import { CollapsibleAuditSection } from "../CollapsibleAuditSection";
import { formatLatencyCompact } from "../../agentMetrics";
import { aggregateToolCallAudit, filterToolAuditRows } from "../../toolCallAudit";
import { evaluateToolReliability } from "../../agentToolReliability";
import { buildAgentHealthMatrix } from "../../agentHealthMatrix";
import { computeGuardrailTrend } from "../../guardrailTrend";
import { computeAgentProviderAudit } from "../../agentProviderAudit";
import { evaluateLatencyQuality } from "../../agentLatencyQuality";
import { computeAgentStageLatency } from "../../agentStageLatency";
import { computeAgentTokenEfficiency } from "../../agentTokenEfficiency";
import { AgentRunTelemetryPanels } from "./AgentRunTelemetryPanels";
import { computePulseCalibration } from "../../agentPulseCalibration";
import { evaluatePulseCadence, formatSecondsCompact } from "../../agentPulseCadence";

export interface AgentRunDeepAuditProps {
  toolAudit: ReturnType<typeof aggregateToolCallAudit>;
  toolReliability: ReturnType<typeof evaluateToolReliability>;
  filteredToolRows: ReturnType<typeof filterToolAuditRows>;
  toolAuditQuery: string;
  setToolAuditQuery: (v: string) => void;
  toolAuditErrorsOnly: boolean;
  setToolAuditErrorsOnly: Dispatch<SetStateAction<boolean>>;
  providerAudit: ReturnType<typeof computeAgentProviderAudit>;
  latencyQuality: ReturnType<typeof evaluateLatencyQuality>;
  stageLatency: ReturnType<typeof computeAgentStageLatency>;
  tokenEff: ReturnType<typeof computeAgentTokenEfficiency>;
  pulseCal: ReturnType<typeof computePulseCalibration>;
  pulseCadence: ReturnType<typeof evaluatePulseCadence>;
  guardrailTrend: ReturnType<typeof computeGuardrailTrend>;
  symbolHealth: ReturnType<typeof buildAgentHealthMatrix>;
  runSymbolFilter: string;
  setRunSymbolFilter: (v: string) => void;
}

export function AgentRunDeepAuditSection({
  toolAudit,
  toolReliability,
  filteredToolRows,
  toolAuditQuery,
  setToolAuditQuery,
  toolAuditErrorsOnly,
  setToolAuditErrorsOnly,
  providerAudit,
  latencyQuality,
  stageLatency,
  tokenEff,
  pulseCal,
  pulseCadence,
  guardrailTrend,
  symbolHealth,
  runSymbolFilter,
  setRunSymbolFilter,
}: AgentRunDeepAuditProps) {
  const { t } = useI18n();
  return (
    <>
              {toolAudit.totalCalls > 0 && (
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
              )}

              <div className="mb-3">
                <CollapsibleAuditSection
                  storageKey="luxalgo.ag.deepTel"
                  title={t("ag.deepTel.title")}
                  count={3}
                >
                  <AgentRunTelemetryPanels
                    providerAudit={providerAudit}
                    latencyQuality={latencyQuality}
                    stageLatency={stageLatency}
                    tokenEff={tokenEff}
                  />
                </CollapsibleAuditSection>
              </div>

              {pulseCadence.sampleCount > 0 && (
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-[#090c13] px-2.5 py-2 font-mono text-[10px] tabular-nums">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-slate-400">
                    <span className="font-sans text-[10.5px] font-semibold text-slate-300">
                      {t("ag.pcad.title")} ({pulseCadence.sampleCount})
                    </span>
                    <span>
                      {t("ag.pcad.last")}:{" "}
                      <strong className={pulseCadence.tier === "stalled" ? "text-rose-300" : pulseCadence.tier === "slow" ? "text-amber-200" : "text-slate-100"}>
                        {formatSecondsCompact(pulseCadence.latestAgeSec)}
                      </strong>
                    </span>
                    <span>
                      {t("ag.pcad.avgGap")}:{" "}
                      <strong className="text-slate-200">{formatSecondsCompact(pulseCadence.avgGapSec)}</strong>
                    </span>
                    <span className="text-slate-500">
                      {t("ag.pcad.target")} {pulseCadence.targetIntervalSec}s
                    </span>
                  </div>
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold ${
                      pulseCadence.tier === "healthy"
                        ? "bg-emerald-500/15 text-emerald-300"
                        : pulseCadence.tier === "slow"
                          ? "bg-amber-500/20 text-amber-200"
                          : pulseCadence.tier === "stalled"
                            ? "bg-rose-500/20 text-rose-300"
                            : "bg-slate-800 text-slate-400"
                    }`}
                  >
                    {pulseCadence.tier === "healthy"
                      ? t("ag.pcad.healthy")
                      : pulseCadence.tier === "slow"
                        ? t("ag.pcad.slow")
                        : pulseCadence.tier === "stalled"
                          ? t("ag.pcad.stalled")
                          : t("ag.pcad.paused")}
                  </span>
                </div>
              )}

              {pulseCal.pairedCount > 0 && (
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800/80 bg-[#090c13] px-2.5 py-2 font-mono text-[10px] tabular-nums">
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                    <span className="font-sans text-[10.5px] font-semibold text-slate-300">
                      {t("ag.pcal.title")} ({pulseCal.pairedCount})
                    </span>
                    <span className="text-slate-400">
                      {t("ag.pcal.match")}:{" "}
                      <strong className={pulseCal.tier === "aligned" ? "text-emerald-300" : pulseCal.tier === "divergent" ? "text-rose-300" : "text-amber-200"}>
                        {pulseCal.alignmentPct?.toFixed(0) ?? 0}% ({pulseCal.alignedCount}/{pulseCal.pairedCount})
                      </strong>
                    </span>
                    {pulseCal.hardFlipCount > 0 && (
                      <span className="font-bold text-rose-300">
                        {t("ag.pcal.flips")}: {pulseCal.hardFlipCount}
                      </span>
                    )}
                    {pulseCal.highConvCount > 0 && (
                      <span className="text-slate-400">
                        {t("ag.pcal.hiConv")}:{" "}
                        <strong className="text-cyan-300">
                          {pulseCal.highConvAlignedPct?.toFixed(0) ?? 0}% ({pulseCal.highConvAlignedCount}/{pulseCal.highConvCount})
                        </strong>
                      </span>
                    )}
                  </div>
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold ${
                      pulseCal.tier === "aligned"
                        ? "bg-emerald-500/15 text-emerald-300"
                        : pulseCal.tier === "divergent"
                          ? "bg-rose-500/20 text-rose-300"
                          : "bg-amber-500/15 text-amber-200"
                    }`}
                  >
                    {pulseCal.tier === "aligned"
                      ? t("ag.pcal.aligned")
                      : pulseCal.tier === "divergent"
                        ? t("ag.pcal.divergent")
                        : t("ag.pcal.mixed")}
                  </span>
                </div>
              )}

              {guardrailTrend.totalRuns > 0 && (
                <div className="mb-3 rounded-lg border border-slate-800/80 bg-[#090c13] p-2.5 font-mono text-[10.5px] tabular-nums">
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-sans text-[10.5px] font-semibold text-slate-300">
                        {t("ag.gtrend.title")}
                      </span>
                      <span
                        className={`shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                          guardrailTrend.direction === "tightening"
                            ? "bg-rose-500/20 text-rose-300"
                            : guardrailTrend.direction === "easing"
                              ? "bg-emerald-500/15 text-emerald-300"
                              : guardrailTrend.direction === "steady"
                                ? "bg-cyan-500/15 text-cyan-300"
                                : "bg-slate-800 text-slate-400"
                        }`}
                      >
                        {guardrailTrend.direction === "tightening"
                          ? t("ag.gtrend.tightening")
                          : guardrailTrend.direction === "easing"
                            ? t("ag.gtrend.easing")
                            : guardrailTrend.direction === "steady"
                              ? t("ag.gtrend.steady")
                              : t("ag.gtrend.insufficient")}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[10px] text-slate-400">
                      <span>
                        {t("ag.gtrend.rate")}:{" "}
                        <strong className="text-slate-200">{guardrailTrend.overallBlockRatePct.toFixed(0)}%</strong>{" "}
                        ({guardrailTrend.blockedRuns}/{guardrailTrend.totalRuns})
                      </span>
                      {guardrailTrend.earlierBlockRatePct !== null &&
                        guardrailTrend.recentBlockRatePct !== null &&
                        guardrailTrend.deltaPts !== null && (
                          <span>
                            {t("ag.gtrend.halfCmp")}:{" "}
                            <strong className="text-slate-300">{guardrailTrend.earlierBlockRatePct.toFixed(0)}%</strong>
                            {" → "}
                            <strong
                              className={
                                guardrailTrend.direction === "tightening"
                                  ? "text-rose-300"
                                  : guardrailTrend.direction === "easing"
                                    ? "text-emerald-300"
                                    : "text-cyan-300"
                              }
                            >
                              {guardrailTrend.recentBlockRatePct.toFixed(0)}%
                            </strong>{" "}
                            <span className="text-slate-500">
                              ({guardrailTrend.deltaPts > 0 ? "+" : ""}
                              {guardrailTrend.deltaPts.toFixed(0)}pp)
                            </span>
                          </span>
                        )}
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 text-[9.5px]">
                    <span className="text-slate-500">{t("ag.gtrend.topRules")}:</span>
                    {guardrailTrend.topRules.length === 0 ? (
                      <span className="text-emerald-400/80">{t("ag.gtrend.none")}</span>
                    ) : (
                      guardrailTrend.topRules.map((item) => (
                        <span
                          key={item.rule}
                          className="rounded bg-rose-500/10 px-1.5 py-0.5 text-rose-300 ring-1 ring-rose-500/25"
                        >
                          {item.rule} <strong>{item.count}</strong> ({item.sharePct.toFixed(0)}%)
                        </span>
                      ))
                    )}
                  </div>
                </div>
              )}

              {symbolHealth.length > 0 && (
                <div className="mb-3 rounded-lg border border-slate-800/80 bg-[#090c13] p-2.5 font-mono text-[10.5px] tabular-nums">
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                    <span className="font-sans text-[10.5px] font-semibold text-slate-300">
                      {t("ag.matrix.title")} ({symbolHealth.length})
                    </span>
                    <div className="flex items-center gap-2 text-[9.5px] text-slate-500">
                      <span>{t("ag.matrix.filterHint")}</span>
                      {runSymbolFilter !== "ALL" && (
                        <button
                          type="button"
                          onClick={() => setRunSymbolFilter("ALL")}
                          className="rounded border border-cyan-500/40 bg-cyan-500/15 px-1.5 py-0.5 text-cyan-200 hover:bg-cyan-500/25"
                        >
                          {t("ag.matrix.clear")}
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-[10px]">
                      <thead className="border-b border-slate-800 text-[9.5px] uppercase text-slate-500">
                        <tr>
                          <th className="py-1 pr-2">{t("ag.matrix.colSym")}</th>
                          <th className="py-1 pr-2 text-right">{t("ag.matrix.colRuns")}</th>
                          <th className="py-1 pr-2 text-right">{t("ag.matrix.colMix")}</th>
                          <th className="py-1 pr-2 text-right">{t("ag.matrix.colConv")}</th>
                          <th className="py-1 text-right">{t("ag.matrix.colAct")}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/50">
                        {symbolHealth.map((row) => {
                          const active = runSymbolFilter === row.symbol;
                          return (
                            <tr
                              key={row.symbol}
                              onClick={() => setRunSymbolFilter(active ? "ALL" : row.symbol)}
                              className={`cursor-pointer transition ${
                                active ? "bg-cyan-950/35 text-cyan-200" : "hover:bg-slate-800/40"
                              }`}
                            >
                              <td className="py-1 pr-2 font-semibold text-slate-100">{row.symbol}</td>
                              <td className="py-1 pr-2 text-right text-slate-300">{row.total}</td>
                              <td className="py-1 pr-2 text-right">
                                <span className="text-emerald-400">{row.executed}</span>/
                                <span className="text-cyan-400">{row.proposed}</span>/
                                <span className="text-rose-400">{row.blocked}</span>/
                                <span className="text-amber-300">{row.hold}</span>
                              </td>
                              <td className="py-1 pr-2 text-right text-slate-300">
                                {row.avgConfidencePct !== null ? `${row.avgConfidencePct.toFixed(0)}%` : "—"}
                              </td>
                              <td
                                className={`py-1 text-right font-semibold ${
                                  row.actionablePct >= 50 ? "text-emerald-400" : "text-slate-400"
                                }`}
                              >
                                {row.actionablePct.toFixed(0)}%
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
    </>
  );
}
