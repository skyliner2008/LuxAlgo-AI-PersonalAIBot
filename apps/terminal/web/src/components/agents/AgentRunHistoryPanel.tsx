import type { Dispatch, SetStateAction } from "react";
import { useI18n } from "../../i18n";
import { AgentRunDeepAuditSection } from "./AgentRunDetailDrawer";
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
import { computeAgentProviderAudit } from "../../agentProviderAudit";
import { evaluateLatencyQuality } from "../../agentLatencyQuality";
import { computeConversionFunnel } from "../../agentConversionFunnel";
import { auditAgentConsensus } from "../../agentConsensusAudit";
import { computeAgentTriggerYield } from "../../agentTriggerYield";
import { computeAgentSymbolFocus } from "../../agentSymbolFocus";
import { computeAgentOutcomeAudit } from "../../agentOutcomeAudit";
import { CollapsibleAuditSection } from "../CollapsibleAuditSection";
import { computeAgentStageLatency } from "../../agentStageLatency";
import { computeAgentTokenEfficiency } from "../../agentTokenEfficiency";
import { computePulseCalibration } from "../../agentPulseCalibration";
import { evaluatePulseCadence } from "../../agentPulseCadence";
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

              <AgentRunDeepAuditSection
                toolAudit={toolAudit}
                toolReliability={toolReliability}
                filteredToolRows={filteredToolRows}
                toolAuditQuery={toolAuditQuery}
                setToolAuditQuery={setToolAuditQuery}
                toolAuditErrorsOnly={toolAuditErrorsOnly}
                setToolAuditErrorsOnly={setToolAuditErrorsOnly}
                providerAudit={providerAudit}
                latencyQuality={latencyQuality}
                stageLatency={stageLatency}
                tokenEff={tokenEff}
                pulseCal={pulseCal}
                pulseCadence={pulseCadence}
                guardrailTrend={guardrailTrend}
                symbolHealth={symbolHealth}
                runSymbolFilter={runSymbolFilter}
                setRunSymbolFilter={setRunSymbolFilter}
              />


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
