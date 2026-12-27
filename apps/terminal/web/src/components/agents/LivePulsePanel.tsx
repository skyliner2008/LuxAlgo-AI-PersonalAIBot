import { useI18n } from "../../i18n";
import type { LiveInsightView, LiveSessionStatusView } from "../../types";
import {
  Activity,
  Copy,
  Download,
  Gauge,
  Radio,
  Volume2,
  Zap,
} from "lucide-react";
import { formatLatencyCompact } from "../../agentMetrics";
import { api } from "../../api";
import {
  buildPulseExportFilename,
  countInsightsByStance,
  filterLiveInsights,
  formatInsightPrice,
  formatLivePulseMarkdown,
  formatSingleInsightMarkdown,
  listDistinctInsightSymbols,
  type PulseStanceFilter,
} from "../../livePulseExport";
import type { summarizeAgentMetrics } from "../../agentMetrics";
import type { AgentStudioData } from "./agentTypes";

export interface LivePulsePanelProps {
  studio: AgentStudioData;
  liveStatus: LiveSessionStatusView | null;
  liveInsights: LiveInsightView[];
  liveModel: string;
  connectingLive: boolean;
  handleToggleLiveConnect: () => Promise<void>;
  tpm: LiveSessionStatusView["tpm"] | undefined;
  tpmPct: number;
  tpmBarColor: string;
  agentMetrics: ReturnType<typeof summarizeAgentMetrics>;
  pulseIntervalSec: string;
  setPulseIntervalSec: (v: string) => void;
  loadStudio: () => Promise<void>;
  handleTogglePulse: () => Promise<void>;
  pulsingNow: boolean;
  handlePulseNow: () => Promise<void>;
  pulseStanceFilter: PulseStanceFilter;
  setPulseStanceFilter: (v: PulseStanceFilter) => void;
  pulseSymbolFilter: string;
  setPulseSymbolFilter: (v: string) => void;
  onToast: (kind: "ok" | "warn" | "err", msg: string) => void;
}

export function LivePulsePanel({
  studio,
  liveStatus,
  liveInsights,
  liveModel,
  connectingLive,
  handleToggleLiveConnect,
  tpm,
  tpmPct,
  tpmBarColor,
  agentMetrics,
  pulseIntervalSec,
  setPulseIntervalSec,
  loadStudio,
  handleTogglePulse,
  pulsingNow,
  handlePulseNow,
  pulseStanceFilter,
  setPulseStanceFilter,
  pulseSymbolFilter,
  setPulseSymbolFilter,
  onToast,
}: LivePulsePanelProps) {
  const { t } = useI18n();
  // Real-Time High-Frequency Gemini Live Analyzer & 65,000 TPM Governor
  return (
        <div className="rounded-lg border border-emerald-500/30 bg-[#0d121c] p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Radio className={`h-4 w-4 ${liveStatus?.realtimePulse.enabled ? "animate-pulse text-emerald-400" : "text-cyan-400"}`} />
              <h3 className="text-sm font-semibold text-slate-100">{t("ag.liveHubTitle")}</h3>
            </div>
            <div className="flex flex-wrap items-center gap-2 font-mono text-[10px]">
              <span
                className={`rounded px-2 py-0.5 ${
                  liveStatus?.connected ? "bg-emerald-500/20 text-emerald-300" : "bg-slate-800 text-slate-300"
                }`}
              >
                {liveStatus?.connected ? t("ag.liveConnected") : t("ag.liveStandby")} ({liveStatus?.model ?? liveModel})
              </span>
              {studio.settings.hasGeminiKey && (
                <button
                  disabled={connectingLive}
                  onClick={() => void handleToggleLiveConnect()}
                  className="rounded border border-slate-700 bg-[#090c13] px-2 py-1 text-slate-200 hover:border-cyan-500/60 hover:text-cyan-300 disabled:opacity-50"
                >
                  {liveStatus?.connected ? t("ag.liveDisconnectBtn") : t("ag.liveConnectBtn")}
                </button>
              )}
            </div>
          </div>

          {/* 65,000 TPM Sliding-Window Meter + Pulse Controls */}
          <div className="mt-3 grid grid-cols-1 gap-3 lg:grid-cols-3">
            {/* TPM Gauge */}
            <div className="rounded-md border border-slate-800 bg-[#090c13] p-3 lg:col-span-2">
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px]">
                <span className="flex items-center gap-1.5 text-slate-300">
                  <Gauge className="h-3.5 w-3.5 text-cyan-400" />
                  {t("ag.tpmBudget")}
                </span>
                <div className="flex items-center gap-2">
                  <span className="font-bold text-slate-100">
                    {(tpm?.usedTpm ?? 0).toLocaleString()} / {(tpm?.limitTpm ?? 65000).toLocaleString()} TPM ({tpmPct}%)
                  </span>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${
                      tpm?.throttled
                        ? "bg-rose-500/20 text-rose-300"
                        : tpm?.compactMode
                          ? "bg-amber-500/20 text-amber-300"
                          : "bg-emerald-500/20 text-emerald-300"
                    }`}
                  >
                    {tpm?.throttled ? t("ag.tpmThrottled") : tpm?.compactMode ? t("ag.tpmCompact") : t("ag.tpmHealthy")}
                  </span>
                </div>
              </div>
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-800">
                <div className={`h-full transition-all duration-300 ${tpmBarColor}`} style={{ width: `${Math.min(100, Math.max(2, tpmPct))}%` }} />
              </div>
              <div className="mt-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[10px] text-slate-400">
                <span>
                  RPM: <strong className="text-slate-200">{tpm?.requestsLastMin ?? 0}</strong> · Lifetime Tokens:{" "}
                  <strong className="text-slate-200">{(tpm?.totalTokensLifetime ?? 0).toLocaleString()}</strong>
                </span>
                <span>
                  Adaptive Cadence:{" "}
                  <strong className="text-cyan-300">{liveStatus?.realtimePulse.effectiveIntervalSec ?? 15}s</strong> · Pulses:{" "}
                  <strong className="text-emerald-300">{liveStatus?.realtimePulse.pulseCount ?? 0}</strong>
                </span>
              </div>
              <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2">
                <div className="flex flex-wrap items-center gap-3 font-mono text-[10px] tabular-nums">
                  <span className="text-slate-400">
                    {t("ag.metrics.avgRun")}: <strong className="text-slate-100">{formatLatencyCompact(agentMetrics.avgRunMs)}</strong>
                  </span>
                  <span className="text-slate-400">
                    {t("ag.metrics.p95Run")}: <strong className="text-cyan-300">{formatLatencyCompact(agentMetrics.p95RunMs)}</strong>
                  </span>
                  <span className="text-slate-400">
                    {t("ag.metrics.toolOk")}:{" "}
                    <strong className={agentMetrics.toolSuccessRatePct === null ? "text-slate-400" : agentMetrics.toolSuccessRatePct >= 90 ? "text-emerald-400" : "text-amber-300"}>
                      {agentMetrics.toolSuccessRatePct !== null ? `${agentMetrics.toolSuccessRatePct.toFixed(0)}%` : "—"}
                    </strong>
                    {agentMetrics.totalToolCalls > 0 ? ` (${agentMetrics.totalToolCalls})` : ""}
                  </span>
                  <span className="text-slate-400">
                    {t("ag.metrics.tokPulse")}:{" "}
                    <strong className="text-slate-100">
                      {agentMetrics.avgTokensPerPulse !== null ? Math.round(agentMetrics.avgTokensPerPulse).toLocaleString() : "—"}
                    </strong>
                  </span>
                </div>
                {agentMetrics.recentTpmSeries.length > 0 && (
                  <div className="flex items-center gap-1.5 font-mono text-[9.5px] text-slate-400">
                    <span>{t("ag.metrics.sparkTitle")}</span>
                    <div className="flex h-4 items-end gap-[2px]" title={`${t("ag.metrics.peak")}: ${agentMetrics.peakTpmPct.toFixed(0)}%`}>
                      {agentMetrics.recentTpmSeries.map((pct, i) => (
                        <div
                          key={i}
                          className={`w-1.5 rounded-t-[1px] ${
                            pct >= 90 ? "bg-rose-400" : pct >= 75 ? "bg-amber-400" : "bg-emerald-400"
                          }`}
                          style={{ height: `${Math.max(18, Math.min(100, pct))}%` }}
                        />
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Real-Time Pulse Controls */}
            <div className="flex flex-col justify-between gap-2 rounded-md border border-slate-800 bg-[#090c13] p-3">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-semibold text-slate-200">{t("ag.pulseTitle")}</span>
                <select
                  value={pulseIntervalSec}
                  onChange={async (e) => {
                    const sec = Number(e.target.value) || 15;
                    setPulseIntervalSec(String(sec));
                    await api.updateLivePulse({ intervalSec: sec });
                    await loadStudio();
                  }}
                  className="rounded border border-slate-700 bg-[#0d121c] px-1.5 py-0.5 font-mono text-[11px] text-slate-100"
                >
                  <option value="10">10s</option>
                  <option value="15">15s (Free 65K Optimal)</option>
                  <option value="30">30s</option>
                  <option value="60">60s</option>
                </select>
              </div>
              <div className="flex flex-col gap-1.5 xl:flex-row">
                <button
                  onClick={() => void handleTogglePulse()}
                  className={`flex-1 whitespace-nowrap rounded px-2.5 py-1.5 text-xs font-semibold transition ${
                    liveStatus?.realtimePulse.enabled
                      ? "bg-emerald-500 text-slate-950 hover:bg-emerald-400"
                      : "bg-slate-800 text-slate-200 hover:bg-slate-700"
                  }`}
                >
                  <span className="inline-flex items-center justify-center gap-1 whitespace-nowrap">
                    <Activity className="h-3.5 w-3.5 shrink-0" />
                    {liveStatus?.realtimePulse.enabled ? t("ag.pulseOn") : t("ag.pulseOff")}
                  </span>
                </button>
                <button
                  disabled={pulsingNow}
                  onClick={() => void handlePulseNow()}
                  className="shrink-0 whitespace-nowrap rounded bg-cyan-500/20 px-2.5 py-1.5 text-xs font-semibold text-cyan-300 ring-1 ring-cyan-500/40 hover:bg-cyan-500/30 disabled:opacity-50"
                >
                  <span className="inline-flex items-center justify-center gap-1 whitespace-nowrap">
                    <Zap className="h-3.5 w-3.5 shrink-0" />
                    {pulsingNow ? "..." : t("ag.pulseNow")}
                  </span>
                </button>
              </div>
            </div>
          </div>

          {/* Live Insights Stream */}
          {(() => {
            const stanceCounts = countInsightsByStance(liveInsights);
            const insightSymbols = listDistinctInsightSymbols(liveInsights);
            const filteredInsights = filterLiveInsights(liveInsights, {
              stance: pulseStanceFilter,
              symbol: pulseSymbolFilter,
            });
            const stancePills: Array<{ key: PulseStanceFilter; label: string; count: number }> = [
              { key: "all", label: t("ag.pulse.filterAll"), count: stanceCounts.all },
              { key: "long", label: t("ag.pulse.filterBull"), count: stanceCounts.long },
              { key: "short", label: t("ag.pulse.filterBear"), count: stanceCounts.short },
              { key: "neutral", label: t("ag.pulse.filterNeutral"), count: stanceCounts.neutral },
            ];
            const copyPulseText = async (text: string) => {
              try {
                await navigator.clipboard.writeText(text);
                onToast("ok", t("ag.pulse.copiedOk"));
              } catch {
                onToast("err", t("ag.pulse.copyErr"));
              }
            };
            const downloadPulseMd = () => {
              const md = formatLivePulseMarkdown(filteredInsights);
              const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
              const url = URL.createObjectURL(blob);
              const a = document.createElement("a");
              a.href = url;
              a.download = buildPulseExportFilename();
              document.body.appendChild(a);
              a.click();
              document.body.removeChild(a);
              URL.revokeObjectURL(url);
              onToast("ok", t("ag.pulse.downloadedOk"));
            };
            return (
              <div className="mt-3">
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] text-slate-400">
                  <span>{t("ag.liveStreamTitle")} ({filteredInsights.length}/{liveInsights.length})</span>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {liveInsights.length > 0 && (
                      <>
                        <button
                          type="button"
                          onClick={() => void copyPulseText(formatLivePulseMarkdown(filteredInsights))}
                          className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-slate-700 bg-[#0d121c] px-2 py-0.5 text-[10px] font-medium text-slate-200 transition hover:bg-slate-800"
                        >
                          <Copy className="h-3 w-3" /> {t("ag.pulse.copyMd")}
                        </button>
                        <button
                          type="button"
                          onClick={downloadPulseMd}
                          className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-cyan-500/40 bg-cyan-500/15 px-2 py-0.5 text-[10px] font-medium text-cyan-200 transition hover:bg-cyan-500/25"
                        >
                          <Download className="h-3 w-3" /> {t("ag.pulse.downloadMd")}
                        </button>
                      </>
                    )}
                    {liveStatus?.lastError && <span className="text-rose-400">Last error: {liveStatus.lastError}</span>}
                  </div>
                </div>
                {liveInsights.length > 0 && (
                  <div className="mb-2 flex flex-wrap items-center gap-1.5">
                    {stancePills.map((pill) => {
                      const active = pulseStanceFilter === pill.key;
                      return (
                        <button
                          key={pill.key}
                          type="button"
                          onClick={() => setPulseStanceFilter(pill.key)}
                          className={`shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 font-mono text-[10px] transition ${
                            active
                              ? "bg-cyan-500/20 font-semibold text-cyan-200 ring-1 ring-cyan-500/50"
                              : "bg-slate-900 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
                          }`}
                        >
                          {pill.label} ({pill.count})
                        </button>
                      );
                    })}
                    {insightSymbols.length >= 2 && (
                      <select
                        value={pulseSymbolFilter}
                        onChange={(e) => setPulseSymbolFilter(e.target.value)}
                        aria-label={t("ag.pulse.allSymbols")}
                        className="rounded border border-slate-700 bg-[#090c13] px-1.5 py-0.5 font-mono text-[10px] text-slate-200 focus:border-cyan-500 focus:outline-none"
                      >
                        <option value="">{t("ag.pulse.allSymbols")}</option>
                        {insightSymbols.map((sym) => (
                          <option key={sym} value={sym}>
                            {sym}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>
                )}
                {liveInsights.length === 0 ? (
                  <div className="rounded border border-dashed border-slate-800 py-5 text-center text-xs text-slate-500">
                    {t("ag.liveStreamEmpty")}
                  </div>
                ) : filteredInsights.length === 0 ? (
                  <div className="flex flex-col items-center gap-2 rounded border border-dashed border-slate-800 py-4 text-center text-xs text-slate-500">
                    <span>{t("ag.pulse.filterEmpty")}</span>
                    <button
                      type="button"
                      onClick={() => {
                        setPulseStanceFilter("all");
                        setPulseSymbolFilter("");
                      }}
                      className="rounded bg-slate-800 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
                    >
                      {t("ag.pulse.resetFilter")}
                    </button>
                  </div>
                ) : (
                  <div className="max-h-56 space-y-2 overflow-y-auto">
                    {filteredInsights.slice(0, 15).map((ins) => (
                      <div key={ins.id} className="rounded border border-slate-800/90 bg-[#090c13] p-2.5 text-xs">
                        <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10px]">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`rounded px-1.5 py-0.5 font-bold uppercase ${
                                ins.bias === "long"
                                  ? "bg-emerald-500/20 text-emerald-300"
                                  : ins.bias === "short"
                                    ? "bg-rose-500/20 text-rose-300"
                                    : "bg-slate-700 text-slate-300"
                              }`}
                            >
                              {ins.bias} {ins.confidence}%
                            </span>
                            <span className="font-bold text-slate-100">
                              {ins.symbol} @ ${formatInsightPrice(ins.price)}
                            </span>
                            <span className="text-cyan-400">
                              {ins.providerUsed} / {ins.modelUsed}
                            </span>
                            {ins.tokensUsed > 0 && <span className="text-slate-500">{ins.tokensUsed} tok</span>}
                          </div>
                          <div className="flex items-center gap-1.5">
                            <span className="text-slate-500">{new Date(ins.at).toLocaleTimeString()}</span>
                            <button
                              type="button"
                              title={t("ag.pulse.copyMd")}
                              aria-label={t("ag.pulse.copyMd")}
                              onClick={() => void copyPulseText(formatSingleInsightMarkdown(ins))}
                              className="rounded p-0.5 text-slate-500 transition hover:bg-slate-800 hover:text-slate-200"
                            >
                              <Copy className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                        <p className="mt-1 text-slate-300">{ins.summary}</p>
                        {ins.audioWavBase64 && (
                          <div className="mt-1.5 flex items-center gap-2">
                            <Volume2 className="h-3.5 w-3.5 text-emerald-400" />
                            <audio
                              controls
                              className="h-7 max-w-xs"
                              src={`data:audio/wav;base64,${ins.audioWavBase64}`}
                            />
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            );
          })()}
        </div>
  );
}
