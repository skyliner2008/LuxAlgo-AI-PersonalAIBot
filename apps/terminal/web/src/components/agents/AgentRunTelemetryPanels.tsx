import { useI18n } from "../../i18n";
import { computeAgentProviderAudit, formatRunLatencyCompact } from "../../agentProviderAudit";
import { evaluateLatencyQuality } from "../../agentLatencyQuality";
import { computeAgentStageLatency } from "../../agentStageLatency";
import { computeAgentTokenEfficiency, formatTokensCompact } from "../../agentTokenEfficiency";

export interface AgentRunTelemetryPanelsProps {
  providerAudit: ReturnType<typeof computeAgentProviderAudit>;
  latencyQuality: ReturnType<typeof evaluateLatencyQuality>;
  stageLatency: ReturnType<typeof computeAgentStageLatency>;
  tokenEff: ReturnType<typeof computeAgentTokenEfficiency>;
}

export function AgentRunTelemetryPanels({
  providerAudit,
  latencyQuality,
  stageLatency,
  tokenEff,
}: AgentRunTelemetryPanelsProps) {
  const { t } = useI18n();
  return (
    <>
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
    </>
  );
}
