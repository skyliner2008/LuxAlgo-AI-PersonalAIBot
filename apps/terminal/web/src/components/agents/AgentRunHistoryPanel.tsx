import type { Dispatch, SetStateAction } from "react";
import { useI18n } from "../../i18n";
import {
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Download,
  Filter,
  Search,
  Wrench,
  X,
  XCircle,
} from "lucide-react";
import {
  countAgentRunsByAction,
  extractStageTelemetry,
  filterAgentRuns,
  listDistinctRunSymbols,
  summarizeRunDurationMs,
  type AgentActionFilter,
} from "../../agentTrace";
import { summarizeAgentConfidence } from "../../agentConfidence";
import { formatLatencyCompact } from "../../agentMetrics";
import { aggregateToolCallAudit, filterToolAuditRows } from "../../toolCallAudit";
import { evaluateToolReliability } from "../../agentToolReliability";
import { buildAgentHealthMatrix } from "../../agentHealthMatrix";
import { computeGuardrailTrend } from "../../guardrailTrend";
import { computeAgentProviderAudit, formatRunLatencyCompact } from "../../agentProviderAudit";
import { evaluateLatencyQuality } from "../../agentLatencyQuality";
import { computeConversionFunnel } from "../../agentConversionFunnel";
import { auditAgentConsensus } from "../../agentConsensusAudit";
import { computeAgentTriggerYield } from "../../agentTriggerYield";
import { computeAgentSymbolFocus } from "../../agentSymbolFocus";
import { computeAgentOutcomeAudit } from "../../agentOutcomeAudit";
import { CollapsibleAuditSection } from "../CollapsibleAuditSection";
import { computeAgentStageLatency } from "../../agentStageLatency";
import { computeAgentTokenEfficiency, formatTokensCompact } from "../../agentTokenEfficiency";
import { computePulseCalibration } from "../../agentPulseCalibration";
import { evaluatePulseCadence, formatSecondsCompact } from "../../agentPulseCadence";
import { buildAgentRunsExportFilename, formatAgentRunsCsv } from "../../agentRunsExport";
import type { AgentStudioData } from "./agentTypes";

export interface AgentRunHistoryPanelProps {
  studio: AgentStudioData;
  runActionFilter: AgentActionFilter;
  setRunActionFilter: (v: AgentActionFilter) => void;
  runSymbolFilter: string;
  setRunSymbolFilter: (v: string) => void;
  expandedRunIds: Record<string, boolean>;
  setExpandedRunIds: Dispatch<SetStateAction<Record<string, boolean>>>;
  symbolHealth: ReturnType<typeof buildAgentHealthMatrix>;
  guardrailTrend: ReturnType<typeof computeGuardrailTrend>;
  providerAudit: ReturnType<typeof computeAgentProviderAudit>;
  latencyQuality: ReturnType<typeof evaluateLatencyQuality>;
  conversionFunnel: ReturnType<typeof computeConversionFunnel>;
  consensusAudit: ReturnType<typeof auditAgentConsensus>;
  triggerYield: ReturnType<typeof computeAgentTriggerYield>;
  symbolFocus: ReturnType<typeof computeAgentSymbolFocus>;
  outcomeAudit: ReturnType<typeof computeAgentOutcomeAudit>;
  stageLatency: ReturnType<typeof computeAgentStageLatency>;
  tokenEff: ReturnType<typeof computeAgentTokenEfficiency>;
  pulseCal: ReturnType<typeof computePulseCalibration>;
  pulseCadence: ReturnType<typeof evaluatePulseCadence>;
  toolAudit: ReturnType<typeof aggregateToolCallAudit>;
  toolReliability: ReturnType<typeof evaluateToolReliability>;
  filteredToolRows: ReturnType<typeof filterToolAuditRows>;
  toolAuditQuery: string;
  setToolAuditQuery: (v: string) => void;
  toolAuditErrorsOnly: boolean;
  setToolAuditErrorsOnly: Dispatch<SetStateAction<boolean>>;
  onToast: (kind: "ok" | "warn" | "err", msg: string) => void;
}

export function AgentRunHistoryPanel({
  studio,
  runActionFilter,
  setRunActionFilter,
  runSymbolFilter,
  setRunSymbolFilter,
  expandedRunIds,
  setExpandedRunIds,
  symbolHealth,
  guardrailTrend,
  providerAudit,
  latencyQuality,
  conversionFunnel,
  consensusAudit,
  triggerYield,
  symbolFocus,
  outcomeAudit,
  stageLatency,
  tokenEff,
  pulseCal,
  pulseCadence,
  toolAudit,
  toolReliability,
  filteredToolRows,
  toolAuditQuery,
  setToolAuditQuery,
  toolAuditErrorsOnly,
  setToolAuditErrorsOnly,
  onToast,
}: AgentRunHistoryPanelProps) {
  const { t } = useI18n();

          const actionCounts = countAgentRunsByAction(studio.runs);
          const confSummary = summarizeAgentConfidence(studio.runs);
          const runSymbols = listDistinctRunSymbols(studio.runs);
          const filteredRuns = filterAgentRuns(studio.runs, {
            action: runActionFilter,
            symbol: runSymbolFilter,
          });
          const filterOptions: Array<{ key: AgentActionFilter; label: string; count: number }> = [
            { key: "all", label: t("ag.filter.all"), count: actionCounts.all },
            { key: "executed", label: t("ag.filter.executed"), count: actionCounts.executed },
            { key: "blocked", label: t("ag.filter.blocked"), count: actionCounts.blocked },
            { key: "hold", label: t("ag.filter.hold"), count: actionCounts.hold },
            ...(actionCounts.proposed > 0 ? [{ key: "proposed" as const, label: t("ag.filter.proposed"), count: actionCounts.proposed }] : []),
            ...(actionCounts.reflected > 0 ? [{ key: "reflected" as const, label: t("ag.filter.reflected"), count: actionCounts.reflected }] : []),
          ];
          const metricToneClass = (tone: "ok" | "warn" | "err" | "cyan" | "neutral") =>
            tone === "ok"
              ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-300"
              : tone === "err"
                ? "border-rose-500/35 bg-rose-500/10 text-rose-300"
                : tone === "warn"
                  ? "border-amber-500/35 bg-amber-500/10 text-amber-300"
                  : tone === "cyan"
                    ? "border-cyan-500/35 bg-cyan-500/10 text-cyan-300"
                    : "border-slate-700/80 bg-slate-800/70 text-slate-300";

          return (
            <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
              <div className="mb-3 flex flex-col gap-2.5 xl:flex-row xl:items-center xl:justify-between">
                <h3 className="shrink-0 text-sm font-semibold text-slate-100">
                  {t("ag.tracesTitle")} ({filteredRuns.length}/{studio.runs.length})
                </h3>
                {studio.runs.length > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5">
                    <Filter className="mr-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
                    {filterOptions.map((opt) => {
                      const active = runActionFilter === opt.key;
                      return (
                        <button
                          key={opt.key}
                          type="button"
                          onClick={() => setRunActionFilter(opt.key)}
                          className={`shrink-0 whitespace-nowrap rounded-md border px-2 py-0.5 font-mono text-[10.5px] transition ${
                            active
                              ? "border-cyan-500/60 bg-cyan-500/15 font-bold text-cyan-200"
                              : "border-slate-800 bg-[#090c13] text-slate-400 hover:border-slate-700 hover:text-slate-200"
                          }`}
                        >
                          {opt.label} ({opt.count})
                        </button>
                      );
                    })}
                    <select
                      value={runSymbolFilter}
                      aria-label={t("ag.filter.symbol")}
                      onChange={(e) => setRunSymbolFilter(e.target.value)}
                      className="rounded-md border border-slate-700 bg-[#090c13] px-2 py-0.5 font-mono text-[10.5px] text-slate-200 focus:border-cyan-500 focus:outline-none"
                    >
                      <option value="ALL">{t("ag.filter.allSymbols")}</option>
                      {runSymbols.map((sym) => (
                        <option key={sym} value={sym}>
                          {sym}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      disabled={filteredRuns.length === 0}
                      onClick={() => {
                        const csv = formatAgentRunsCsv(filteredRuns);
                        const file = buildAgentRunsExportFilename();
                        const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
                        const url = URL.createObjectURL(blob);
                        const a = document.createElement("a");
                        a.href = url;
                        a.download = file;
                        a.click();
                        URL.revokeObjectURL(url);
                        onToast("ok", `${t("ag.export.ok")}: ${file}`);
                      }}
                      className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-slate-700 bg-[#090c13] px-2 py-0.5 font-mono text-[10.5px] text-cyan-300 transition hover:border-cyan-500/50 hover:text-cyan-200 disabled:opacity-40"
                    >
                      <Download className="h-3 w-3 shrink-0" /> {t("ag.export.csv")}
                    </button>
                  </div>
                )}
              </div>

              {confSummary.totalRuns > 0 && (
                <div className="mb-3 rounded-lg border border-slate-800/80 bg-[#090c13] p-2.5 font-mono text-[10.5px] tabular-nums">
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                    <span className="font-sans text-[10.5px] font-semibold text-slate-300">
                      {t("ag.conf.title")}
                    </span>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10px] text-slate-400">
                      <span>
                        {t("ag.conf.avg")}:{" "}
                        <strong className="text-cyan-300">
                          {confSummary.avgConfidencePct !== null ? `${confSummary.avgConfidencePct.toFixed(0)}%` : "—"}
                        </strong>
                      </span>
                      <span>
                        {t("ag.conf.high")}:{" "}
                        <strong className="text-emerald-300">{confSummary.highConvictionCount}</strong>
                      </span>
                      <span>
                        {t("ag.conf.bias")}:{" "}
                        <strong className="text-slate-200">
                          <span className="text-emerald-400">{confSummary.biasCounts.long}</span>/
                          <span className="text-rose-400">{confSummary.biasCounts.short}</span>/
                          <span className="text-slate-400">{confSummary.biasCounts.neutral}</span>
                        </strong>
                      </span>
                      <span>
                        {t("ag.conf.approval")}:{" "}
                        <strong className="text-amber-300">
                          {confSummary.approvalRatePct !== null ? `${confSummary.approvalRatePct.toFixed(0)}%` : "—"}
                        </strong>
                      </span>
                    </div>
                  </div>
                  <div className="flex h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                    {confSummary.executedCount > 0 && (
                      <div className="h-full bg-emerald-400" style={{ width: `${(confSummary.executedCount / confSummary.totalRuns) * 100}%` }} />
                    )}
                    {confSummary.proposedCount > 0 && (
                      <div className="h-full bg-cyan-400" style={{ width: `${(confSummary.proposedCount / confSummary.totalRuns) * 100}%` }} />
                    )}
                    {confSummary.blockedCount > 0 && (
                      <div className="h-full bg-rose-400" style={{ width: `${(confSummary.blockedCount / confSummary.totalRuns) * 100}%` }} />
                    )}
                    {confSummary.holdCount > 0 && (
                      <div className="h-full bg-amber-400/80" style={{ width: `${(confSummary.holdCount / confSummary.totalRuns) * 100}%` }} />
                    )}
                  </div>
                  {confSummary.topBlockReasons.length > 0 && (
                    <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[9.5px]">
                      <span className="text-slate-500">{t("ag.conf.topBlocks")}:</span>
                      {confSummary.topBlockReasons.map((b) => (
                        <span
                          key={b.reason}
                          className="rounded border border-rose-500/30 bg-rose-950/30 px-1.5 py-0.5 text-rose-200"
                        >
                          {b.reason} <strong className="text-rose-300">×{b.count}</strong>
                        </span>
                      ))}
                    </div>
                  )}
                  {conversionFunnel.totalRuns > 0 && (
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/70 pt-2 text-[10px]">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-slate-400">
                        <span className="font-sans text-[10px] font-medium text-slate-300">
                          {t("ag.fun.title")}:
                        </span>
                        <span>
                          {t("ag.fun.runs")} <strong className="text-slate-100">{conversionFunnel.totalRuns}</strong>
                        </span>
                        <span className="text-slate-600">→</span>
                        <span>
                          {t("ag.fun.signal")}{" "}
                          <strong className="text-cyan-300">{conversionFunnel.actionableCount}</strong>{" "}
                          <span className="text-slate-500">({conversionFunnel.signalRatePct.toFixed(0)}%)</span>
                        </span>
                        <span className="text-slate-600">→</span>
                        <span>
                          {t("ag.fun.passed")}{" "}
                          <strong className="text-amber-300">{conversionFunnel.guardrailPassedCount}</strong>{" "}
                          <span className="text-slate-500">({conversionFunnel.passRatePct.toFixed(0)}%)</span>
                        </span>
                        <span className="text-slate-600">→</span>
                        <span>
                          {t("ag.fun.exec")}{" "}
                          <strong className="text-emerald-300">{conversionFunnel.executedCount}</strong>{" "}
                          <span className="text-slate-500">({conversionFunnel.overallExecPct.toFixed(0)}%)</span>
                        </span>
                      </div>
                      {conversionFunnel.primaryDropStage !== "none" && (
                        <span
                          className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                            conversionFunnel.primaryDropStage === "guardrail"
                              ? "bg-rose-500/20 text-rose-300"
                              : conversionFunnel.primaryDropStage === "signal_filter"
                                ? "bg-amber-500/20 text-amber-200"
                                : "bg-cyan-500/15 text-cyan-300"
                          }`}
                        >
                          {t("ag.fun.dropLabel")}:{" "}
                          {conversionFunnel.primaryDropStage === "guardrail"
                            ? t("ag.fun.dropGuard")
                            : conversionFunnel.primaryDropStage === "signal_filter"
                              ? t("ag.fun.dropSignal")
                              : t("ag.fun.dropExec")}
                        </span>
                      )}
                    </div>
                  )}
                  <CollapsibleAuditSection
                    storageKey="luxalgo.ag.deepFunnel"
                    title={t("ag.deepFunnel.title")}
                    count={4}
                    compact
                  >
                  {consensusAudit.tier !== "empty" && (
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2 font-mono text-[10px] tabular-nums">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-400">
                        <span className="font-sans font-semibold text-slate-300">
                          {t("ag.cons.title")}
                        </span>
                        <span>
                          {t("ag.cons.sync")}{" "}
                          <strong className={consensusAudit.tier === "high_sync" ? "text-emerald-300" : consensusAudit.tier === "high_dissent" ? "text-rose-300" : "text-amber-300"}>
                            {consensusAudit.syncRatePct.toFixed(0)}%
                          </strong>
                          <span className="ml-1 text-slate-500">
                            ({consensusAudit.agreedRuns}/{consensusAudit.totalRuns})
                          </span>
                        </span>
                        <span>
                          {t("ag.cons.dissent")}{" "}
                          <strong className="text-slate-200">{consensusAudit.dissentRatePct.toFixed(0)}%</strong>
                        </span>
                        {(consensusAudit.pairConflictCount > 0 || consensusAudit.riskOverrideCount > 0 || consensusAudit.execOverrideCount > 0) && (
                          <span className="text-[9.5px] text-slate-500">
                            {t("ag.cons.pair")} {consensusAudit.pairConflictCount} · {t("ag.cons.risk")} {consensusAudit.riskOverrideCount} · {t("ag.cons.exec")} {consensusAudit.execOverrideCount}
                          </span>
                        )}
                      </div>
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                          consensusAudit.tier === "high_sync"
                            ? "bg-emerald-500/15 text-emerald-300"
                            : consensusAudit.tier === "high_dissent"
                              ? "bg-rose-500/20 text-rose-300"
                              : "bg-amber-500/20 text-amber-200"
                        }`}
                      >
                        {consensusAudit.tier === "high_sync"
                          ? t("ag.cons.highSync")
                          : consensusAudit.tier === "high_dissent"
                            ? t("ag.cons.highDissent")
                            : t("ag.cons.mixed")}
                      </span>
                    </div>
                  )}
                  {triggerYield.tier !== "empty" && (
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2 font-mono text-[10px] tabular-nums">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-slate-400">
                        <span className="font-sans font-semibold text-slate-300">
                          {t("ag.trig.title")}
                        </span>
                        {triggerYield.buckets.map((b) => (
                          <span key={b.id}>
                            {b.id === "manual"
                              ? t("ag.trig.manual")
                              : b.id === "schedule"
                                ? t("ag.trig.schedule")
                                : b.id === "pulse"
                                  ? t("ag.trig.pulse")
                                  : b.id === "webhook"
                                    ? t("ag.trig.webhook")
                                    : t("ag.trig.other")}{" "}
                            <strong
                              className={
                                triggerYield.bestYieldBucketId === b.id
                                  ? "text-emerald-300"
                                  : "text-slate-200"
                              }
                            >
                              {b.runs}r · {b.actionableYieldPct.toFixed(0)}%
                            </strong>
                            {b.executed > 0 && (
                              <span className="ml-0.5 text-cyan-300">({b.executed}x)</span>
                            )}
                          </span>
                        ))}
                      </div>
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                          triggerYield.tier === "auto_led"
                            ? "bg-cyan-500/15 text-cyan-300"
                            : triggerYield.tier === "manual_led"
                              ? "bg-amber-500/20 text-amber-200"
                              : "bg-emerald-500/15 text-emerald-300"
                        }`}
                      >
                        {triggerYield.tier === "auto_led"
                          ? `${t("ag.trig.autoLed")} ${triggerYield.autoSharePct.toFixed(0)}%`
                          : triggerYield.tier === "manual_led"
                            ? t("ag.trig.manualLed")
                            : t("ag.trig.balanced")}
                      </span>
                    </div>
                  )}
                  {symbolFocus.tier !== "empty" && (
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/70 pt-1.5 font-mono text-[10px] tabular-nums">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-slate-400">
                        <span className="font-sans font-semibold text-slate-300">
                          {t("ag.sym.title")}
                        </span>
                        {symbolFocus.rows.map((r) => (
                          <span key={r.symbol}>
                            <strong
                              className={
                                symbolFocus.bestYieldSymbol === r.symbol
                                  ? "text-emerald-300"
                                  : symbolFocus.topSymbol === r.symbol &&
                                      symbolFocus.tier === "concentrated"
                                    ? "text-amber-200"
                                    : "text-slate-200"
                              }
                            >
                              {r.symbol}
                            </strong>{" "}
                            {r.runs}r ({r.sharePct.toFixed(0)}% · {r.actionableYieldPct.toFixed(0)}%)
                          </span>
                        ))}
                        {symbolFocus.unmappedRuns > 0 && (
                          <span className="text-slate-500">
                            {t("ag.sym.unmapped")} {symbolFocus.unmappedRuns}r
                          </span>
                        )}
                      </div>
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                          symbolFocus.tier === "concentrated"
                            ? "bg-amber-500/20 text-amber-200"
                            : symbolFocus.tier === "unmapped"
                              ? "bg-slate-700/50 text-slate-300"
                              : "bg-emerald-500/15 text-emerald-300"
                        }`}
                      >
                        {symbolFocus.tier === "concentrated"
                          ? `${t("ag.sym.conc")} ${symbolFocus.topSharePct.toFixed(0)}%`
                          : symbolFocus.tier === "unmapped"
                            ? t("ag.sym.global")
                            : `${t("ag.sym.broad")} ${symbolFocus.distinctSymbols}`}
                      </span>
                    </div>
                  )}
                  {outcomeAudit.tier !== "empty" && (
                    <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/70 pt-1.5 font-mono text-[10px] tabular-nums">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-slate-400">
                        <span className="font-sans font-semibold text-slate-300">
                          {t("ag.out.title")}
                        </span>
                        {outcomeAudit.buckets
                          .filter((b) => b.count > 0)
                          .map((b) => (
                            <span key={b.id}>
                              {b.id === "executed"
                                ? t("ag.out.exec")
                                : b.id === "proposed"
                                  ? t("ag.out.prop")
                                  : b.id === "blocked"
                                    ? t("ag.out.block")
                                    : b.id === "error"
                                      ? t("ag.out.err")
                                      : t("ag.out.hold")}{" "}
                              <strong
                                className={
                                  b.id === "error"
                                    ? "text-rose-300"
                                    : b.id === "executed"
                                      ? "text-emerald-300"
                                      : b.id === "proposed"
                                        ? "text-cyan-300"
                                        : b.id === "blocked"
                                          ? "text-amber-200"
                                          : "text-slate-200"
                                }
                              >
                                {b.count} ({b.sharePct.toFixed(0)}%)
                              </strong>
                            </span>
                          ))}
                      </div>
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                          outcomeAudit.tier === "error_spike"
                            ? "bg-rose-500/20 text-rose-300"
                            : outcomeAudit.tier === "dead_loop" ||
                                outcomeAudit.tier === "blocked_heavy"
                              ? "bg-amber-500/20 text-amber-200"
                              : "bg-emerald-500/15 text-emerald-300"
                        }`}
                      >
                        {outcomeAudit.tier === "error_spike"
                          ? t("ag.out.errSpike")
                          : outcomeAudit.tier === "dead_loop"
                            ? t("ag.out.deadLoop")
                            : outcomeAudit.tier === "blocked_heavy"
                              ? t("ag.out.blockedHeavy")
                              : t("ag.out.active")}
                      </span>
                    </div>
                  )}
                  </CollapsibleAuditSection>
                </div>
              )}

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
              {providerAudit.totalRuns > 0 && (
                <div className="mb-3 rounded-lg border border-slate-800/80 bg-[#090c13] p-2.5 font-mono text-[10.5px] tabular-nums">
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                    <span className="font-sans text-[10.5px] font-semibold text-slate-300">
                      {t("ag.prov.title")} ({providerAudit.rows.length})
                    </span>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[9.5px] font-bold ${
                        providerAudit.hasHighFallback
                          ? "bg-amber-500/20 text-amber-200"
                          : "bg-slate-800 text-slate-300"
                      }`}
                    >
                      {t("ag.prov.fallbackRate")}: {providerAudit.fallbackRatePct.toFixed(0)}% ({providerAudit.fallbackRuns}/{providerAudit.totalRuns})
                    </span>
                  </div>
                  {latencyQuality.tier !== "empty" && (
                    <div className="mb-2 flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800/70 bg-[#0d121c] px-2 py-1 text-[10px]">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-slate-400">
                        <span className="font-sans text-[10px] font-medium text-slate-300">
                          {t("ag.lqual.title")}
                        </span>
                        <span>
                          {t("ag.lqual.avgDur")}{" "}
                          <strong className="text-slate-100">
                            {formatRunLatencyCompact(latencyQuality.avgDurationMs)}
                          </strong>
                        </span>
                        {latencyQuality.avgConfidencePct !== null && (
                          <span>
                            {t("ag.lqual.conf")}{" "}
                            <strong className="text-cyan-300">
                              {latencyQuality.avgConfidencePct.toFixed(0)}%
                            </strong>
                          </span>
                        )}
                        {latencyQuality.actionableRatePct !== null && (
                          <span>
                            {t("ag.lqual.actRate")}{" "}
                            <strong className="text-slate-200">
                              {latencyQuality.actionableRatePct.toFixed(0)}%
                            </strong>
                          </span>
                        )}
                      </div>
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                          latencyQuality.tier === "fast_decisive"
                            ? "bg-emerald-500/15 text-emerald-300"
                            : latencyQuality.tier === "slow_hesitant"
                              ? "bg-rose-500/20 text-rose-300"
                              : latencyQuality.tier === "thorough"
                                ? "bg-cyan-500/15 text-cyan-300"
                                : "bg-slate-800 text-slate-300"
                        }`}
                      >
                        {latencyQuality.tier === "fast_decisive"
                          ? t("ag.lqual.fastDecisive")
                          : latencyQuality.tier === "slow_hesitant"
                            ? t("ag.lqual.slowHesitant")
                            : latencyQuality.tier === "thorough"
                              ? t("ag.lqual.thorough")
                              : t("ag.lqual.balanced")}
                      </span>
                    </div>
                  )}
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[360px] text-left text-[10px]">
                      <thead className="border-b border-slate-800 text-[9px] text-slate-500">
                        <tr>
                          <th className="py-1 pr-2 font-medium">{t("ag.prov.colProvider")}</th>
                          <th className="px-1.5 py-1 text-right font-medium">{t("ag.prov.colShare")}</th>
                          <th className="px-1.5 py-1 text-right font-medium">{t("ag.prov.colAvgMs")}</th>
                          <th className="py-1 pl-1.5 text-right font-medium">{t("ag.prov.colBlock")}</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-800/50">
                        {providerAudit.rows.map((row) => (
                          <tr key={row.key}>
                            <td className="py-1 pr-2">
                              <div className="flex items-center gap-1.5">
                                <span className="text-slate-200">{row.provider}</span>
                                <span className="text-[9px] text-slate-500">{row.model}</span>
                                {row.fallback && (
                                  <span className="rounded bg-amber-500/15 px-1 py-0.5 text-[8px] font-bold text-amber-300">
                                    {t("ag.prov.localTag")}
                                  </span>
                                )}
                              </div>
                            </td>
                            <td className="px-1.5 py-1 text-right text-slate-300">
                              {row.sharePct.toFixed(0)}% ({row.runs})
                            </td>
                            <td className="px-1.5 py-1 text-right text-cyan-300">
                              {formatRunLatencyCompact(row.avgRunMs)}
                            </td>
                            <td className={`py-1 pl-1.5 text-right ${row.blockRatePct >= 50 ? "text-rose-300" : "text-slate-400"}`}>
                              {row.blockRatePct.toFixed(0)}%
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {stageLatency.totalStageInstances > 0 && (
                <div className="mb-3 rounded-lg border border-slate-800/80 bg-[#090c13] p-2.5 font-mono text-[10px] tabular-nums">
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                    <span className="font-sans text-[10.5px] font-semibold text-slate-300">
                      {t("ag.slat.title")}
                    </span>
                    {stageLatency.bottleneckRole && (
                      <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase text-amber-200">
                        {t("ag.slat.slowest")}: {stageLatency.bottleneckRole} ({stageLatency.bottleneckSharePct.toFixed(0)}%)
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                    {stageLatency.stages.map((st) => {
                      const label =
                        st.role === "analyst"
                          ? t("ag.slat.analyst")
                          : st.role === "risk-officer"
                            ? t("ag.slat.risk")
                            : st.role === "execution"
                              ? t("ag.slat.exec")
                              : t("ag.slat.mem");
                      return (
                        <div
                          key={st.role}
                          className={`rounded border px-2 py-1.5 ${
                            st.isBottleneck
                              ? "border-amber-500/40 bg-amber-500/5"
                              : "border-slate-800/80 bg-slate-950/60"
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1 text-[9px] text-slate-400">
                            <span className="truncate font-semibold">{label}</span>
                            {st.isBottleneck && (
                              <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-400" />
                            )}
                          </div>
                          <div className={`mt-0.5 text-[11px] font-bold ${st.isBottleneck ? "text-amber-200" : "text-cyan-300"}`}>
                            {formatRunLatencyCompact(st.avgStageMs)}
                          </div>
                          <div className="mt-1 h-1 w-full overflow-hidden rounded-full bg-slate-800">
                            <div
                              className={`h-full rounded-full ${st.isBottleneck ? "bg-amber-400" : "bg-cyan-500/70"}`}
                              style={{ width: `${Math.min(100, st.sharePct).toFixed(0)}%` }}
                            />
                          </div>
                          <div className="mt-0.5 text-[8.5px] text-slate-500">
                            p95 {formatRunLatencyCompact(st.p95StageMs)} · {st.toolCalls}t
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="mb-3 rounded-lg border border-slate-800/80 bg-[#090c13] p-2.5 font-mono text-[10px] tabular-nums">
                <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-sans text-[10.5px] font-semibold text-slate-300">
                      {t("ag.teff.title")}
                    </span>
                    {tokenEff.tokenSource !== "none" && (
                      <span className="rounded border border-slate-700/80 bg-slate-900 px-1.5 py-0.5 text-[8.5px] text-slate-400">
                        {tokenEff.tokenSource === "runs"
                          ? t("ag.teff.srcRuns")
                          : tokenEff.tokenSource === "pulse"
                            ? t("ag.teff.srcPulse")
                            : t("ag.teff.srcLife")}
                      </span>
                    )}
                    {tokenEff.localZeroTokenRuns > 0 && (
                      <span className="rounded bg-cyan-500/10 px-1.5 py-0.5 text-[8.5px] text-cyan-300">
                        {t("ag.teff.zeroTok")}: {tokenEff.localZeroTokenPct.toFixed(0)}% ({tokenEff.localZeroTokenRuns})
                      </span>
                    )}
                  </div>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                      tokenEff.tier === "throttled"
                        ? "bg-rose-500/20 text-rose-300"
                        : tokenEff.tier === "compact"
                          ? "bg-amber-500/20 text-amber-200"
                          : tokenEff.tier === "watch"
                            ? "bg-cyan-500/15 text-cyan-200"
                            : "bg-emerald-500/15 text-emerald-300"
                    }`}
                  >
                    {tokenEff.tier === "throttled"
                      ? t("ag.teff.tierThrottled")
                      : tokenEff.tier === "compact"
                        ? t("ag.teff.tierCompact")
                        : tokenEff.tier === "watch"
                          ? t("ag.teff.tierWatch")
                          : t("ag.teff.tierHealthy")}
                  </span>
                </div>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
                  <div className="rounded border border-slate-800/80 bg-slate-950/60 px-2 py-1.5">
                    <div className="text-[9px] text-slate-400">{t("ag.teff.avgTurn")}</div>
                    <div className="mt-0.5 text-[11px] font-bold text-slate-100">
                      {formatTokensCompact(tokenEff.avgTokensPerRun)}
                    </div>
                    <div className="mt-0.5 text-[8.5px] text-slate-500">
                      Σ {formatTokensCompact(tokenEff.totalTrackedTokens)}
                    </div>
                  </div>
                  <div className="rounded border border-slate-800/80 bg-slate-950/60 px-2 py-1.5">
                    <div className="text-[9px] text-slate-400">{t("ag.teff.perExec")}</div>
                    <div className="mt-0.5 text-[11px] font-bold text-cyan-300">
                      {formatTokensCompact(tokenEff.tokensPerExecutedSignal)}
                    </div>
                    <div className="mt-0.5 text-[8.5px] text-slate-500">
                      exec: {tokenEff.tokenSource === "pulse" ? tokenEff.pulseExecutedCount : tokenEff.executedCount}
                      {tokenEff.tokensPerActionableDecision !== null && (
                        <>
                          {" · "}
                          {t("ag.teff.perAct")}: {formatTokensCompact(tokenEff.tokensPerActionableDecision)}
                        </>
                      )}
                    </div>
                  </div>
                  <div className="rounded border border-slate-800/80 bg-slate-950/60 px-2 py-1.5">
                    <div className="text-[9px] text-slate-400">{t("ag.teff.headroom")}</div>
                    <div
                      className={`mt-0.5 text-[11px] font-bold ${
                        tokenEff.tier === "throttled"
                          ? "text-rose-300"
                          : tokenEff.tier === "compact"
                            ? "text-amber-300"
                            : "text-emerald-300"
                      }`}
                    >
                      {formatTokensCompact(tokenEff.remainingTpm)} ({tokenEff.headroomPct.toFixed(0)}%)
                    </div>
                    <div className="mt-0.5 text-[8.5px] text-slate-500">
                      / {formatTokensCompact(tokenEff.limitTpm)}
                    </div>
                  </div>
                  <div className="rounded border border-slate-800/80 bg-slate-950/60 px-2 py-1.5">
                    <div className="text-[9px] text-slate-400">{t("ag.teff.capMin")}</div>
                    <div className="mt-0.5 text-[11px] font-bold text-slate-100">
                      {tokenEff.estCapacityPerMin !== null
                        ? `${tokenEff.estCapacityPerMin} ${t("ag.teff.turns")}`
                        : "—"}
                    </div>
                    <div className="mt-0.5 text-[8.5px] text-slate-500">
                      {tokenEff.estTurnsBeforeCompact !== null
                        ? `${tokenEff.estTurnsBeforeCompact} ${t("ag.teff.beforeCompact")}`
                        : `soft ${formatTokensCompact(tokenEff.softHeadroomTokens)}`}
                    </div>
                  </div>
                </div>
              </div>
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

              {studio.runs.length === 0 ? (
                <div className="rounded border border-dashed border-slate-800 py-8 text-center text-xs text-slate-500">
                  {t("ag.noRuns")}
                </div>
              ) : filteredRuns.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 rounded border border-dashed border-slate-800 py-6 text-xs text-slate-400">
                  <span>{t("ag.filter.empty")}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setRunActionFilter("all");
                      setRunSymbolFilter("ALL");
                    }}
                    className="rounded border border-slate-700 bg-slate-800 px-2.5 py-1 font-mono text-[10.5px] text-slate-200 hover:bg-slate-700"
                  >
                    {t("ag.filter.reset")}
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {filteredRuns.slice(0, 20).map((run) => {
                    const expanded = Boolean(expandedRunIds[run.id]);
                    const durationMs = summarizeRunDurationMs(run);
                    const totalTools = run.stages.reduce((acc, st) => acc + st.toolCalls.length, 0);
                    return (
                      <div key={run.id} className="rounded-lg border border-slate-800/90 bg-[#090c13] p-3.5 text-xs">
                        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 font-mono">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                                run.finalAction === "executed"
                                  ? "bg-emerald-500/20 text-emerald-300"
                                  : run.finalAction === "proposed"
                                    ? "bg-cyan-500/20 text-cyan-300"
                                    : run.finalAction === "blocked"
                                      ? "bg-rose-500/20 text-rose-300"
                                      : "bg-slate-700 text-slate-300"
                              }`}
                            >
                              {run.finalAction}
                            </span>
                            <span className="font-bold text-slate-100">{run.symbol}</span>
                            <span className="text-slate-400">
                              {run.providerUsed} / {run.modelUsed}
                            </span>
                            <span className="text-slate-500">{run.trigger}</span>
                            {durationMs !== null && (
                              <span className="rounded bg-slate-800/80 px-1.5 py-0.5 text-[9.5px] text-slate-300">
                                {durationMs}ms
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <span className="text-slate-500">{new Date(run.startedAt).toLocaleTimeString()}</span>
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedRunIds((prev) => ({ ...prev, [run.id]: !prev[run.id] }))
                              }
                              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-slate-700/80 bg-[#0d121c] px-2 py-0.5 text-[10px] text-cyan-300 transition hover:border-cyan-500/60"
                            >
                              {expanded ? (
                                <ChevronDown className="h-3 w-3" />
                              ) : (
                                <ChevronRight className="h-3 w-3" />
                              )}
                              <span>
                                {expanded ? t("ag.inspect.hide") : t("ag.inspect.show")} ({totalTools})
                              </span>
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-1 gap-2 md:grid-cols-2 lg:grid-cols-4">
                          {run.stages.map((st, idx) => {
                            const tele = extractStageTelemetry(st);
                            return (
                              <div key={idx} className="rounded border border-slate-800/80 bg-[#0d121c] p-2.5">
                                <div className="flex items-center justify-between text-[11px] font-semibold">
                                  <span className="text-slate-200">{st.title}</span>
                                  {st.status === "ok" ? (
                                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                                  ) : st.status === "blocked" ? (
                                    <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
                                  ) : (
                                    <span className="shrink-0 font-mono text-[9px] uppercase text-slate-400">
                                      {st.status}
                                    </span>
                                  )}
                                </div>
                                <p className="mt-1.5 text-[11px] leading-relaxed text-slate-300">{st.summary}</p>
                                {tele.metrics.length > 0 && (
                                  <div className="mt-2 flex flex-wrap gap-1">
                                    {tele.metrics.map((m, mi) => (
                                      <span
                                        key={`${m.label}-${mi}`}
                                        className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[9.5px] ${metricToneClass(m.tone)}`}
                                      >
                                        <span className="opacity-70">{m.label}:</span>
                                        <span className="font-semibold">{m.value}</span>
                                      </span>
                                    ))}
                                  </div>
                                )}
                                {st.toolCalls.length > 0 && (
                                  <div className="mt-2 flex flex-wrap gap-1">
                                    {st.toolCalls.map((tc) => (
                                      <span
                                        key={tc.id}
                                        className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[9px] ${
                                          tc.ok
                                            ? "bg-slate-800/90 text-cyan-300"
                                            : "bg-rose-950/60 text-rose-300"
                                        }`}
                                      >
                                        <Wrench className="h-2.5 w-2.5" />
                                        {tc.name} ({tc.durationMs}ms)
                                      </span>
                                    ))}
                                  </div>
                                )}

                                {expanded && (
                                  <div className="mt-2.5 space-y-2 border-t border-slate-800/90 pt-2">
                                    {tele.reasons.length > 0 && (
                                      <div className="rounded border border-rose-500/30 bg-rose-950/20 px-2 py-1 text-[10px] text-rose-200">
                                        <div className="font-mono text-[9px] font-bold uppercase text-rose-300">
                                          {t("ag.inspect.reasons")}
                                        </div>
                                        {tele.reasons.map((r, ri) => (
                                          <div key={ri}>• {r}</div>
                                        ))}
                                      </div>
                                    )}
                                    {st.thoughts.length > 0 && (
                                      <div className="space-y-0.5 text-[10px] text-slate-400">
                                        <div className="font-mono text-[9px] font-bold uppercase text-slate-500">
                                          {t("ag.inspect.thoughts")}
                                        </div>
                                        {st.thoughts.map((th, ti) => (
                                          <div key={ti} className="leading-snug">
                                            — {th}
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                    {tele.toolCount > 0 && (
                                      <div className="space-y-1">
                                        <div className="font-mono text-[9px] font-bold uppercase text-slate-500">
                                          {t("ag.inspect.tools")} ({tele.toolOkCount}/{tele.toolCount} · {tele.totalToolMs}ms)
                                        </div>
                                        {st.toolCalls.map((tc) => (
                                          <div
                                            key={`det-${tc.id}`}
                                            className="rounded border border-slate-800 bg-[#070a10] p-1.5 font-mono text-[9.5px]"
                                          >
                                            <div className="flex items-center justify-between gap-1 text-cyan-300">
                                              <span className="truncate font-semibold">{tc.name}</span>
                                              <span className={tc.ok ? "text-emerald-400" : "text-rose-400"}>
                                                {tc.ok ? "OK" : "ERR"} · {tc.durationMs}ms
                                              </span>
                                            </div>
                                            {tc.resultPreview && (
                                              <div className="mt-0.5 line-clamp-3 break-all text-[9px] text-slate-400">
                                                {tc.resultPreview}
                                              </div>
                                            )}
                                          </div>
                                        ))}
                                      </div>
                                    )}
                                    {tele.rawDataPreview && (
                                      <div>
                                        <div className="mb-0.5 font-mono text-[9px] font-bold uppercase text-slate-500">
                                          {t("ag.inspect.payload")}
                                        </div>
                                        <pre className="max-h-36 overflow-auto rounded border border-slate-800 bg-[#06090f] p-1.5 font-mono text-[9px] text-slate-300">
                                          {tele.rawDataPreview}
                                        </pre>
                                      </div>
                                    )}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        
}
