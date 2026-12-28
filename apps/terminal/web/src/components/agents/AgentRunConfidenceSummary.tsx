import { useI18n } from "../../i18n";
import type { summarizeAgentConfidence } from "../../agentConfidence";
import type { computeConversionFunnel } from "../../agentConversionFunnel";
import type { auditAgentConsensus } from "../../agentConsensusAudit";
import type { computeAgentTriggerYield } from "../../agentTriggerYield";
import type { computeAgentSymbolFocus } from "../../agentSymbolFocus";
import type { computeAgentOutcomeAudit } from "../../agentOutcomeAudit";
import { CollapsibleAuditSection } from "../CollapsibleAuditSection";

export interface AgentRunConfidenceSummaryProps {
  confSummary: ReturnType<typeof summarizeAgentConfidence>;
  conversionFunnel: ReturnType<typeof computeConversionFunnel>;
  consensusAudit: ReturnType<typeof auditAgentConsensus>;
  triggerYield: ReturnType<typeof computeAgentTriggerYield>;
  symbolFocus: ReturnType<typeof computeAgentSymbolFocus>;
  outcomeAudit: ReturnType<typeof computeAgentOutcomeAudit>;
}

export function AgentRunConfidenceSummary({
  confSummary,
  conversionFunnel,
  consensusAudit,
  triggerYield,
  symbolFocus,
  outcomeAudit,
}: AgentRunConfidenceSummaryProps) {
  const { t } = useI18n();

  if (confSummary.totalRuns <= 0) return null;

  return (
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
  );
}
