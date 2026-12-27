import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  Bot,
  Brain,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  Filter,
  Gauge,
  KeyRound,
  Play,
  Plus,
  Plug,
  Radio,
  Search,
  Sparkles,
  Trash2,
  Volume2,
  Wrench,
  X,
  XCircle,
  Zap,
} from "lucide-react";
import {
  buildMemoryExportFilename,
  countMemoryByCategory,
  filterAgentMemory,
  formatMemoryBriefMarkdown,
  type MemoryCategoryFilter,
} from "../agentMemoryFilter";
import {
  countAgentRunsByAction,
  extractStageTelemetry,
  filterAgentRuns,
  listDistinctRunSymbols,
  summarizeRunDurationMs,
  type AgentActionFilter,
} from "../agentTrace";
import { summarizeAgentConfidence } from "../agentConfidence";
import { formatLatencyCompact, summarizeAgentMetrics } from "../agentMetrics";
import { aggregateToolCallAudit, filterToolAuditRows } from "../toolCallAudit";
import { evaluateToolReliability } from "../agentToolReliability";
import { buildAgentHealthMatrix } from "../agentHealthMatrix";
import { computeGuardrailTrend } from "../guardrailTrend";
import { computeAgentProviderAudit, formatRunLatencyCompact } from "../agentProviderAudit";
import { evaluateLatencyQuality } from "../agentLatencyQuality";
import { computeConversionFunnel } from "../agentConversionFunnel";
import { auditAgentConsensus } from "../agentConsensusAudit";
import { computeAgentTriggerYield } from "../agentTriggerYield";
import { computeAgentSymbolFocus } from "../agentSymbolFocus";
import { computeAgentOutcomeAudit } from "../agentOutcomeAudit";
import { CollapsibleAuditSection } from "./CollapsibleAuditSection";
import { computeAgentStageLatency } from "../agentStageLatency";
import {
  computeAgentTokenEfficiency,
  formatTokensCompact,
} from "../agentTokenEfficiency";
import { computePulseCalibration } from "../agentPulseCalibration";
import { evaluatePulseCadence, formatSecondsCompact } from "../agentPulseCadence";
import { auditAgentMemory } from "../agentMemoryAudit";
import { buildAgentRunsExportFilename, formatAgentRunsCsv } from "../agentRunsExport";
import { api } from "../api";
import { useI18n } from "../i18n";
import { captureActiveVelaChartJpeg } from "../liveWebRtc";
import {
  buildPulseExportFilename,
  countInsightsByStance,
  filterLiveInsights,
  formatInsightPrice,
  formatLivePulseMarkdown,
  formatSingleInsightMarkdown,
  listDistinctInsightSymbols,
  type PulseStanceFilter,
} from "../livePulseExport";
import type { GlobalAppState, LiveInsightView, LiveSessionStatusView } from "../types";

interface AgentsTabProps {
  state: GlobalAppState;
  onRefresh: () => Promise<void>;
  onToast: (kind: "ok" | "warn" | "err", msg: string) => void;
}

interface AgentStudioData {
  settings: {
    provider: "gemini-live" | "gemini" | "openai-compatible" | "local-quant";
    geminiApiKey: string;
    geminiModel: string;
    liveModel: string;
    liveTransport: "live-interactions" | "bidi-ws";
    liveVoice: string;
    liveThinkingLevel: "minimal" | "low" | "medium" | "high";
    liveOutputMode: "text+audio" | "text";
    liveTpmLimit: number;
    realtimePulseEnabled: boolean;
    realtimePulseIntervalSec: number;
    openaiBaseUrl: string;
    openaiApiKey: string;
    openaiModel: string;
    minConfidenceToTrade: number;
    autoReflectOnClose: boolean;
    hasGeminiKey: boolean;
    hasOpenAiKey: boolean;
  };
  geminiModels: Array<{ id: string; label: string }>;
  geminiLiveModels: Array<{ id: string; label: string; surface: string; tierNote: string }>;
  geminiLiveVoices: Array<{ id: string; label: string }>;
  liveStatus: LiveSessionStatusView;
  liveInsights: LiveInsightView[];
  runs: Array<{
    id: string;
    startedAt: string;
    finishedAt?: string;
    symbol: string;
    trigger: string;
    providerUsed: string;
    modelUsed: string;
    finalAction: string;
    orderSummary?: string;
    tokensUsed?: number;
    stages: Array<{
      role: string;
      title: string;
      status: string;
      summary: string;
      thoughts: string[];
      toolCalls: Array<{ id: string; name: string; durationMs: number; ok: boolean; resultPreview: string }>;
      data?: unknown;
    }>;
  }>;
  memory: Array<{ id: string; createdAt: string; category: string; symbol?: string; content: string; source: string }>;
  tools: Array<{ name: string; category: string; readOnly: boolean; description: string }>;
}

export function AgentsTab({ state, onRefresh, onToast }: AgentsTabProps) {
  const { lang, t } = useI18n();
  const [studio, setStudio] = useState<AgentStudioData | null>(null);
  const [runActionFilter, setRunActionFilter] = useState<AgentActionFilter>("all");
  const [runSymbolFilter, setRunSymbolFilter] = useState("ALL");
  const [expandedRunIds, setExpandedRunIds] = useState<Record<string, boolean>>({});
  const [provider, setProvider] = useState<"gemini-live" | "gemini" | "openai-compatible" | "local-quant">("gemini-live");
  const [geminiApiKey, setGeminiApiKey] = useState("");
  const [geminiModel, setGeminiModel] = useState("gemini-helium");
  const [liveModel, setLiveModel] = useState("gemini-live-1");
  const [liveTransport, setLiveTransport] = useState<"live-interactions" | "bidi-ws">("live-interactions");
  const [liveVoice, setLiveVoice] = useState("Fola");
  const [liveThinkingLevel, setLiveThinkingLevel] = useState<"minimal" | "low" | "medium" | "high">("minimal");
  const [liveOutputMode, setLiveOutputMode] = useState<"text+audio" | "text">("text+audio");
  const [liveTpmLimit, setLiveTpmLimit] = useState("65000");
  const [pulseIntervalSec, setPulseIntervalSec] = useState("15");
  const [openaiBaseUrl, setOpenaiBaseUrl] = useState("http://localhost:11434/v1");
  const [openaiModel, setOpenaiModel] = useState("llama3.2");
  const [minConf, setMinConf] = useState("60");
  const [runningCycle, setRunningCycle] = useState(false);
  const [pulsingNow, setPulsingNow] = useState(false);
  const [connectingLive, setConnectingLive] = useState(false);
  const [newMemory, setNewMemory] = useState("");
  const [memCategory, setMemCategory] = useState<"playbook" | "mistake" | "regime">("playbook");
  const [memFilterCat, setMemFilterCat] = useState<MemoryCategoryFilter>("all");
  const [memSearch, setMemSearch] = useState("");
  const [pulseStanceFilter, setPulseStanceFilter] = useState<PulseStanceFilter>("all");
  const [pulseSymbolFilter, setPulseSymbolFilter] = useState<string>("");
  const [toolAuditQuery, setToolAuditQuery] = useState("");
  const [toolAuditErrorsOnly, setToolAuditErrorsOnly] = useState(false);

  const loadStudio = useCallback(async () => {
    try {
      const res = (await api.getAgentsState()) as unknown as AgentStudioData & { ok: boolean };
      setStudio(res);
      setProvider(res.settings.provider);
      setGeminiModel(res.settings.geminiModel);
      setLiveModel(res.settings.liveModel || "gemini-live-1");
      setLiveTransport(res.settings.liveTransport || "live-interactions");
      setLiveVoice(res.settings.liveVoice || "Fola");
      setLiveThinkingLevel(res.settings.liveThinkingLevel || "minimal");
      setLiveOutputMode(res.settings.liveOutputMode || "text+audio");
      setLiveTpmLimit(String(res.settings.liveTpmLimit || 65000));
      setPulseIntervalSec(String(res.settings.realtimePulseIntervalSec || 15));
      setOpenaiBaseUrl(res.settings.openaiBaseUrl);
      setOpenaiModel(res.settings.openaiModel);
      setMinConf(String(res.settings.minConfidenceToTrade));
    } catch (e) {
      onToast("err", e instanceof Error ? e.message : String(e));
    }
  }, [onToast]);

  useEffect(() => {
    void loadStudio();
  }, [loadStudio]);

  // Keep liveStatus & liveInsights reactive from WebSocket updates in GlobalAppState
  const liveStatus = state.agents?.liveStatus ?? studio?.liveStatus ?? null;
  const liveInsights =
    (state.agents?.liveInsights && state.agents.liveInsights.length > 0
      ? state.agents.liveInsights
      : studio?.liveInsights) ?? [];

  const handleSaveSettings = async () => {
    try {
      await api.updateAgentSettings({
        provider,
        ...(geminiApiKey.trim() ? { geminiApiKey: geminiApiKey.trim() } : {}),
        geminiModel,
        liveModel,
        liveTransport,
        liveVoice,
        liveThinkingLevel,
        liveOutputMode,
        liveTpmLimit: Number(liveTpmLimit) || 65000,
        realtimePulseIntervalSec: Number(pulseIntervalSec) || 15,
        openaiBaseUrl,
        openaiModel,
        minConfidenceToTrade: Number(minConf) || 60,
      });
      setGeminiApiKey("");
      const activeId =
        provider === "gemini-live" ? liveModel : provider === "gemini" ? geminiModel : provider === "openai-compatible" ? openaiModel : "local-quant";
      onToast("ok", `Saved AI Brain config (${provider} / ${activeId})`);
      await loadStudio();
      await onRefresh();
    } catch (e) {
      onToast("err", e instanceof Error ? e.message : String(e));
    }
  };

  const handleToggleLiveConnect = async () => {
    if (!liveStatus) return;
    setConnectingLive(true);
    try {
      if (liveStatus.connected) {
        await api.disconnectLive();
        onToast("warn", "Disconnected persistent Gemini Live session");
      } else {
        const res = await api.connectLive(lang);
        if (!res.ok) throw new Error(res.error || "Failed to connect");
        onToast("ok", `Connected Gemini Live (${res.liveStatus?.model} · ${res.liveStatus?.transport})`);
      }
      await loadStudio();
      await onRefresh();
    } catch (e) {
      onToast("err", e instanceof Error ? e.message : String(e));
    } finally {
      setConnectingLive(false);
    }
  };

  const handleTogglePulse = async () => {
    if (!liveStatus) return;
    try {
      const next = !liveStatus.realtimePulse.enabled;
      await api.updateLivePulse({
        enabled: next,
        intervalSec: Number(pulseIntervalSec) || 15,
      });
      onToast("ok", next ? `Real-Time High-Frequency Pulse ON (${pulseIntervalSec}s)` : "Real-Time Pulse PAUSED");
      await loadStudio();
      await onRefresh();
    } catch (e) {
      onToast("err", e instanceof Error ? e.message : String(e));
    }
  };

  const handlePulseNow = async () => {
    setPulsingNow(true);
    try {
      const snap = captureActiveVelaChartJpeg();
      const res = await api.updateLivePulse({
        triggerNow: true,
        symbol: state.market.activeSymbol,
        lang,
        ...(snap ? { chartImageBase64: snap.dataB64 } : {}),
        includeAudioOutput: liveOutputMode === "text+audio",
      });
      if (res.insight) {
        onToast("ok", `Live Pulse (${res.insight.symbol}): ${res.insight.bias.toUpperCase()} (${res.insight.confidence}%)`);
      }
      await loadStudio();
      await onRefresh();
    } catch (e) {
      onToast("err", e instanceof Error ? e.message : String(e));
    } finally {
      setPulsingNow(false);
    }
  };

  const handleRunCycle = async (forceExecute = false) => {
    setRunningCycle(true);
    try {
      const snap = captureActiveVelaChartJpeg();
      const res = await api.runAgentCycle({
        symbol: state.market.activeSymbol,
        trigger: forceExecute ? "studio-manual-execute" : "studio-manual-cycle",
        forceExecuteInCoPilot: forceExecute,
        ...(snap ? { chartImageBase64: snap.dataB64 } : {}),
      });
      const run = res.run as { finalAction?: string; orderSummary?: string };
      onToast(
        run.finalAction === "executed" ? "ok" : "warn",
        `4-Agent Cycle -> ${run.finalAction?.toUpperCase()}: ${run.orderSummary ?? "see trace below"}`,
      );
      await loadStudio();
      await onRefresh();
    } catch (e) {
      onToast("err", e instanceof Error ? e.message : String(e));
    } finally {
      setRunningCycle(false);
    }
  };

  const handleReflect = async () => {
    try {
      await api.runAgentReflect(state.market.activeSymbol);
      onToast("ok", "Reflection Coach added a new lesson to Agent Playbook Memory");
      await loadStudio();
    } catch (e) {
      onToast("err", e instanceof Error ? e.message : String(e));
    }
  };

  const mcpSnippet = JSON.stringify(
    {
      mcpServers: {
        "luxalgo-ai": {
          url: `${window.location.origin}/mcp`,
        },
      },
    },
    null,
    2,
  );

  const tpm = liveStatus?.tpm;
  const tpmPct = tpm?.utilizationPct ?? 0;
  const agentMetrics = useMemo(
    () => summarizeAgentMetrics(studio?.runs ?? [], liveInsights, tpmPct, 12),
    [studio?.runs, liveInsights, tpmPct],
  );
  const symbolHealth = useMemo(
    () => buildAgentHealthMatrix(studio?.runs ?? [], 8),
    [studio?.runs],
  );
  const guardrailTrend = useMemo(
    () => computeGuardrailTrend(studio?.runs ?? [], 4),
    [studio?.runs],
  );
  const providerAudit = useMemo(
    () => computeAgentProviderAudit(studio?.runs ?? [], 5),
    [studio?.runs],
  );
  const latencyQuality = useMemo(
    () => evaluateLatencyQuality(studio?.runs ?? []),
    [studio?.runs],
  );
  const conversionFunnel = useMemo(
    () => computeConversionFunnel(studio?.runs ?? []),
    [studio?.runs],
  );
  const consensusAudit = useMemo(
    () => auditAgentConsensus(studio?.runs ?? []),
    [studio?.runs],
  );
  const triggerYield = useMemo(
    () => computeAgentTriggerYield(studio?.runs ?? []),
    [studio?.runs],
  );
  const symbolFocus = useMemo(
    () => computeAgentSymbolFocus(studio?.runs ?? []),
    [studio?.runs],
  );
  const outcomeAudit = useMemo(
    () => computeAgentOutcomeAudit(studio?.runs ?? []),
    [studio?.runs],
  );
  const stageLatency = useMemo(
    () => computeAgentStageLatency(studio?.runs ?? []),
    [studio?.runs],
  );
  const tokenEff = useMemo(
    () => computeAgentTokenEfficiency(studio?.runs ?? [], liveInsights, tpm),
    [studio?.runs, liveInsights, tpm],
  );
  const pulseCal = useMemo(
    () => computePulseCalibration(liveInsights, studio?.runs ?? []),
    [liveInsights, studio?.runs],
  );
  const pulseCadence = useMemo(
    () =>
      evaluatePulseCadence(
        liveInsights,
        liveStatus?.realtimePulse.intervalSec ?? (Number(pulseIntervalSec) || 15),
        liveStatus?.realtimePulse.enabled ?? false,
      ),
    [liveInsights, liveStatus?.realtimePulse.intervalSec, liveStatus?.realtimePulse.enabled, pulseIntervalSec],
  );
  const memoryAudit = useMemo(
    () => auditAgentMemory(studio?.memory ?? []),
    [studio?.memory],
  );
  const toolAudit = useMemo(
    () => aggregateToolCallAudit(studio?.runs ?? [], liveInsights),
    [studio?.runs, liveInsights],
  );
  const toolReliability = useMemo(
    () => evaluateToolReliability(toolAudit, studio?.runs ?? []),
    [toolAudit, studio?.runs],
  );
  const filteredToolRows = useMemo(
    () => filterToolAuditRows(toolAudit.rows, toolAuditQuery, toolAuditErrorsOnly),
    [toolAudit.rows, toolAuditQuery, toolAuditErrorsOnly],
  );

  if (!studio) {
    return (
      <div className="flex h-full items-center justify-center font-mono text-xs text-slate-400">
        {t("ag.loading")}
      </div>
    );
  }

  const tpmBarColor = tpm?.throttled
    ? "bg-rose-500"
    : tpm?.compactMode
      ? "bg-amber-400"
      : "bg-emerald-400";

  return (
    <div className="h-full overflow-y-auto p-5">
      <div className="mx-auto max-w-7xl space-y-5">
        {/* Top Row: Central AI Brain Router (Gemini Live / Interactions) + 4-Agent Pipeline */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Central AI Brain Settings */}
          <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <KeyRound className="h-4 w-4 shrink-0 text-emerald-400" />
                <h3 className="text-sm font-semibold text-slate-100">{t("ag.routerTitle")}</h3>
              </div>
              <span
                className={`shrink-0 whitespace-nowrap rounded px-2 py-0.5 font-mono text-[10px] ${
                  studio.settings.hasGeminiKey
                    ? "bg-emerald-500/15 text-emerald-300"
                    : "bg-amber-500/15 text-amber-300"
                }`}
              >
                {studio.settings.hasGeminiKey ? t("ag.geminiConfigured") : t("ag.localFallback")}
              </span>
            </div>

            <div className="mt-3 grid grid-cols-2 gap-2.5 text-xs">
              <label className="text-slate-400">
                {t("ag.activeProvider")}
                <select
                  value={provider}
                  onChange={(e) => setProvider(e.target.value as typeof provider)}
                  className="mt-1 w-full rounded border border-slate-700 bg-[#090c13] px-2 py-1.5 font-mono text-slate-100"
                >
                  <option value="gemini-live">Gemini Live API (Real-Time Multimodal · 65K TPM)</option>
                  <option value="gemini">Gemini Interactions API (Unary Fast)</option>
                  <option value="openai-compatible">Ollama / OpenAI-Compatible</option>
                  <option value="local-quant">Local Quant Mode (Zero Key)</option>
                </select>
              </label>

              <label className="text-slate-400">
                {t("ag.minConf")}
                <input
                  type="number"
                  value={minConf}
                  onChange={(e) => setMinConf(e.target.value)}
                  className="mt-1 w-full rounded border border-slate-700 bg-[#090c13] px-2 py-1.5 font-mono text-slate-100"
                />
              </label>

              {provider === "gemini-live" && (
                <>
                  <label className="col-span-2 text-slate-400">
                    {t("ag.liveModel")}
                    <select
                      value={liveModel}
                      onChange={(e) => {
                        const next = e.target.value;
                        setLiveModel(next);
                        if (next === "gemini-4-live") setLiveTransport("bidi-ws");
                        else if (next === "gemini-live-duplex-1") {
                          setLiveTransport("live-interactions");
                          if (liveThinkingLevel === "minimal") setLiveThinkingLevel("low");
                        }
                      }}
                      className="mt-1 w-full rounded border border-slate-700 bg-[#090c13] px-2 py-1.5 font-mono text-slate-100"
                    >
                      {(studio.geminiLiveModels ?? []).map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="text-slate-400">
                    {t("ag.liveTransport")}
                    <select
                      value={liveTransport}
                      disabled={liveModel === "gemini-4-live" || liveModel === "gemini-live-duplex-1"}
                      onChange={(e) => setLiveTransport(e.target.value as typeof liveTransport)}
                      className="mt-1 w-full rounded border border-slate-700 bg-[#090c13] px-2 py-1.5 font-mono text-slate-100 disabled:opacity-60"
                    >
                      <option value="live-interactions">Live Interactions v1beta (WS + WebRTC)</option>
                      <option value="bidi-ws">BidiGenerateContent WS (v1beta)</option>
                    </select>
                  </label>

                  <label className="text-slate-400">
                    {t("ag.liveVoice")}
                    <select
                      value={liveVoice}
                      onChange={(e) => setLiveVoice(e.target.value)}
                      className="mt-1 w-full rounded border border-slate-700 bg-[#090c13] px-2 py-1.5 font-mono text-slate-100"
                    >
                      {(studio.geminiLiveVoices ?? []).map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.label}
                        </option>
                      ))}
                    </select>
                  </label>

                  <label className="text-slate-400">
                    {t("ag.liveThinking")}
                    <select
                      value={liveThinkingLevel}
                      onChange={(e) => setLiveThinkingLevel(e.target.value as typeof liveThinkingLevel)}
                      className="mt-1 w-full rounded border border-slate-700 bg-[#090c13] px-2 py-1.5 font-mono text-slate-100"
                    >
                      {liveModel !== "gemini-live-duplex-1" && (
                        <option value="minimal">minimal (Lowest Latency / Lowest TPM)</option>
                      )}
                      <option value="low">low (Fast Reasoning)</option>
                      <option value="medium">medium (Balanced)</option>
                      <option value="high">high (Deep Quant Reasoning)</option>
                    </select>
                  </label>

                  <label className="text-slate-400">
                    {t("ag.liveOutput")}
                    <select
                      value={liveOutputMode}
                      onChange={(e) => setLiveOutputMode(e.target.value as typeof liveOutputMode)}
                      className="mt-1 w-full rounded border border-slate-700 bg-[#090c13] px-2 py-1.5 font-mono text-slate-100"
                    >
                      <option value="text+audio">Text + Audio (24 kHz Voice)</option>
                      <option value="text">Text Only (Lowest TPM)</option>
                    </select>
                  </label>

                  <label className="text-slate-400">
                    {t("ag.liveTpmCap")}
                    <input
                      type="number"
                      min={5000}
                      step={5000}
                      value={liveTpmLimit}
                      onChange={(e) => setLiveTpmLimit(e.target.value)}
                      className="mt-1 w-full rounded border border-slate-700 bg-[#090c13] px-2 py-1.5 font-mono text-slate-100"
                    />
                  </label>

                  <label className="text-slate-400">
                    GEMINI_API_KEY {studio.settings.hasGeminiKey ? `(${studio.settings.geminiApiKey})` : ""}
                    <input
                      type="password"
                      placeholder={t("ag.pasteKey")}
                      value={geminiApiKey}
                      onChange={(e) => setGeminiApiKey(e.target.value)}
                      className="mt-1 w-full rounded border border-slate-700 bg-[#090c13] px-2 py-1.5 font-mono text-slate-100"
                    />
                  </label>
                </>
              )}

              {provider === "gemini" && (
                <>
                  <label className="text-slate-400">
                    {t("ag.geminiModel")}
                    <select
                      value={geminiModel}
                      onChange={(e) => setGeminiModel(e.target.value)}
                      className="mt-1 w-full rounded border border-slate-700 bg-[#090c13] px-2 py-1.5 font-mono text-slate-100"
                    >
                      {studio.geminiModels.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="text-slate-400">
                    GEMINI_API_KEY {studio.settings.hasGeminiKey ? `(${studio.settings.geminiApiKey})` : ""}
                    <input
                      type="password"
                      placeholder={t("ag.pasteKey")}
                      value={geminiApiKey}
                      onChange={(e) => setGeminiApiKey(e.target.value)}
                      className="mt-1 w-full rounded border border-slate-700 bg-[#090c13] px-2 py-1.5 font-mono text-slate-100"
                    />
                  </label>
                </>
              )}

              {provider === "openai-compatible" && (
                <>
                  <label className="text-slate-400">
                    {t("ag.baseUrl")}
                    <input
                      value={openaiBaseUrl}
                      onChange={(e) => setOpenaiBaseUrl(e.target.value)}
                      className="mt-1 w-full rounded border border-slate-700 bg-[#090c13] px-2 py-1.5 font-mono text-slate-100"
                    />
                  </label>
                  <label className="text-slate-400">
                    {t("ag.modelId")}
                    <input
                      value={openaiModel}
                      onChange={(e) => setOpenaiModel(e.target.value)}
                      className="mt-1 w-full rounded border border-slate-700 bg-[#090c13] px-2 py-1.5 font-mono text-slate-100"
                    />
                  </label>
                </>
              )}
            </div>

            {provider === "gemini-live" && (
              <div className="mt-2.5 rounded border border-cyan-500/20 bg-cyan-950/20 px-2.5 py-2 text-[11px] leading-relaxed text-cyan-200/90">
                {t("ag.liveNote")}
              </div>
            )}

            <div className="mt-3 flex justify-end">
              <button
                onClick={() => void handleSaveSettings()}
                className="rounded bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
              >
                {t("ag.saveRouter")}
              </button>
            </div>
          </div>

          {/* 4-Agent Orchestrator Control */}
          <div className="flex flex-col justify-between rounded-lg border border-slate-800 bg-[#0d121c] p-4">
            <div>
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Bot className="h-4 w-4 text-cyan-400" />
                  <h3 className="text-sm font-semibold text-slate-100">
                    {t("ag.pipelineTitle")} ({state.market.activeSymbol})
                  </h3>
                </div>
                <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] uppercase text-cyan-300">
                  {t("ag.mode")} {t(`autonomy.${state.app.autonomyMode}`)}
                </span>
              </div>
              <p className="mt-1.5 text-xs leading-relaxed text-slate-400">
                1. <strong>Analyst</strong> (Gemini Live + PineTS + TradingView TA + edge-stats + whale-options + trackers + Memory) → 2.{" "}
                <strong>Risk Officer</strong> (prop-firm-sim RuleState Gate) → 3. <strong>Execution</strong>{" "}
                (trade-relay 9 Guardrails) → 4. <strong>Reflection Coach</strong> (Journal Edge Score v2).
              </p>

              {/* Supported Multimodal I/O Pill Matrix */}
              <div className="mt-3 grid grid-cols-2 gap-2 font-mono text-[10px]">
                <div className="rounded border border-slate-800 bg-[#090c13] p-2">
                  <div className="text-slate-500">SUPPORTED INPUTS</div>
                  <div className="mt-1 text-emerald-300">Text · Images/Chart · Audio (16kHz) · Video (1 FPS)</div>
                </div>
                <div className="rounded border border-slate-800 bg-[#090c13] p-2">
                  <div className="text-slate-500">SUPPORTED OUTPUTS & TOOLS</div>
                  <div className="mt-1 text-cyan-300">Text + Audio (24kHz) · {studio.tools.length} Function Tools</div>
                </div>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              <button
                disabled={runningCycle}
                onClick={() => void handleRunCycle(false)}
                className="flex items-center gap-1.5 rounded bg-cyan-500 px-3.5 py-2 text-xs font-semibold text-slate-950 hover:bg-cyan-400 disabled:opacity-50"
              >
                <Play className="h-3.5 w-3.5" />
                {runningCycle ? t("ag.runningAgents") : `${t("ag.runCycle")} (${state.market.activeSymbol})`}
              </button>
              <button
                disabled={runningCycle || state.execution.status.killSwitch.on}
                onClick={() => void handleRunCycle(true)}
                className="flex items-center gap-1.5 rounded bg-emerald-500/20 px-3 py-2 text-xs font-semibold text-emerald-300 ring-1 ring-emerald-500/40 hover:bg-emerald-500/30 disabled:opacity-40"
              >
                <Sparkles className="h-3.5 w-3.5" /> {t("ag.runExecute")}
              </button>
              <button
                onClick={() => void handleReflect()}
                className="flex items-center gap-1.5 rounded bg-slate-800 px-3 py-2 text-xs text-slate-200 hover:bg-slate-700"
              >
                <Brain className="h-3.5 w-3.5 text-amber-400" /> {t("ag.runReflect")}
              </button>
            </div>
          </div>
        </div>

        {/* Real-Time High-Frequency Gemini Live Analyzer & 65,000 TPM Governor */}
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

        {/* Multi-Agent Execution Trace with Filters & Stage Telemetry Inspector */}
        {(() => {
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
        })()}

        {/* Bottom Row: Playbook Memory + Unified MCP Gateway */}
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Playbook Memory */}
          {(() => {
            const memCounts = countMemoryByCategory(studio.memory);
            const filteredMemory = filterAgentMemory(studio.memory, memFilterCat, memSearch);
            const handleCopyMem = async () => {
              const md = formatMemoryBriefMarkdown(filteredMemory);
              try {
                await navigator.clipboard.writeText(md);
                onToast("ok", t("ag.mem.copiedOk"));
              } catch {
                onToast("err", t("ag.pulse.copyErr"));
              }
            };
            const handleExportMem = () => {
              const md = formatMemoryBriefMarkdown(filteredMemory);
              const file = buildMemoryExportFilename();
              const blob = new Blob([md], { type: "text/markdown;charset=utf-8" });
              const url = URL.createObjectURL(blob);
              const a = document.createElement("a");
              a.href = url;
              a.download = file;
              document.body.appendChild(a);
              a.click();
              a.remove();
              URL.revokeObjectURL(url);
              onToast("ok", `${t("ag.mem.exportedOk")}: ${file}`);
            };
            return (
              <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Brain className="h-4 w-4 text-amber-400" />
                    <h3 className="text-sm font-semibold text-slate-100">
                      {t("ag.memoryTitle")} ({filteredMemory.length}/{studio.memory.length})
                    </h3>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={filteredMemory.length === 0}
                      onClick={() => void handleCopyMem()}
                      className="flex items-center gap-1 rounded border border-slate-700 bg-[#090c13] px-2 py-0.5 text-[10px] text-slate-300 hover:border-cyan-500/50 hover:text-cyan-200 disabled:opacity-40"
                    >
                      <Copy className="h-3 w-3" /> {t("ag.mem.copyBrief")}
                    </button>
                    <button
                      type="button"
                      disabled={filteredMemory.length === 0}
                      onClick={handleExportMem}
                      className="flex items-center gap-1 rounded border border-slate-700 bg-[#090c13] px-2 py-0.5 text-[10px] text-slate-300 hover:border-amber-500/50 hover:text-amber-200 disabled:opacity-40"
                    >
                      <Download className="h-3 w-3" /> {t("ag.mem.exportMd")}
                    </button>
                  </div>
                </div>
                {memoryAudit.total > 0 && (
                  <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-1.5 font-mono text-[10px] tabular-nums">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-slate-400">
                      <span>
                        {t("ag.maud.fresh")} <strong className="text-emerald-300">{memoryAudit.freshCount}</strong>
                      </span>
                      <span>
                        {t("ag.maud.aging")} <strong className="text-amber-200">{memoryAudit.agingCount}</strong>
                      </span>
                      <span>
                        {t("ag.maud.stale")}{" "}
                        <strong className={memoryAudit.staleCount > 0 ? "text-rose-300" : "text-slate-300"}>
                          {memoryAudit.staleCount}
                        </strong>
                      </span>
                      {memoryAudit.duplicatePairs > 0 && (
                        <span>
                          {t("ag.maud.dups")} <strong className="text-rose-300">{memoryAudit.duplicatePairs}</strong>
                        </span>
                      )}
                      {memoryAudit.skewedCategory && (
                        <span>
                          {t("ag.maud.skew")} <strong className="text-amber-200 uppercase">{memoryAudit.skewedCategory}</strong>
                        </span>
                      )}
                      {memoryAudit.topSource && (
                        <span className="text-slate-500">
                          {memoryAudit.topSource} ({memoryAudit.uniqueSources}src)
                        </span>
                      )}
                    </div>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold ${
                        memoryAudit.tier === "needs_prune"
                          ? "bg-rose-500/20 text-rose-300"
                          : memoryAudit.tier === "skewed"
                            ? "bg-amber-500/20 text-amber-200"
                            : "bg-emerald-500/15 text-emerald-300"
                      }`}
                    >
                      {memoryAudit.tier === "needs_prune"
                        ? t("ag.maud.needsPrune")
                        : memoryAudit.tier === "skewed"
                          ? t("ag.maud.skewed")
                          : t("ag.maud.healthy")}
                    </span>
                  </div>
                )}
                <div className="mb-2.5 flex gap-1.5 text-xs">
                  <select
                    value={memCategory}
                    onChange={(e) => setMemCategory(e.target.value as typeof memCategory)}
                    className="rounded border border-slate-700 bg-[#090c13] px-2 py-1.5 font-mono text-[11px] text-slate-200"
                  >
                    <option value="playbook">playbook</option>
                    <option value="mistake">mistake</option>
                    <option value="regime">regime</option>
                  </select>
                  <input
                    value={newMemory}
                    onChange={(e) => setNewMemory(e.target.value)}
                    placeholder={t("ag.memPlaceholder")}
                    className="min-w-0 flex-1 rounded border border-slate-700 bg-[#090c13] px-2.5 py-1.5 text-xs text-slate-100"
                  />
                  <button
                    onClick={async () => {
                      if (!newMemory.trim()) return;
                      try {
                        await api.addAgentMemory({ category: memCategory, content: newMemory.trim() });
                        setNewMemory("");
                        onToast("ok", t("ag.mem.addedToast"));
                        await loadStudio();
                      } catch (e) {
                        onToast("err", e instanceof Error ? e.message : String(e));
                      }
                    }}
                    className="flex items-center gap-1 rounded bg-amber-500 px-2.5 py-1.5 font-semibold text-slate-950 hover:bg-amber-400"
                  >
                    <Plus className="h-3.5 w-3.5" /> {t("ag.add")}
                  </button>
                </div>
                <div className="mb-2.5 flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      ["all", t("ag.mem.filterAll")],
                      ["playbook", t("ag.mem.playbook")],
                      ["mistake", t("ag.mem.mistake")],
                      ["regime", t("ag.mem.regime")],
                    ] as const
                  ).map(([key, label]) => {
                    const active = memFilterCat === key;
                    return (
                      <button
                        key={key}
                        type="button"
                        onClick={() => setMemFilterCat(key)}
                        className={`rounded-full border px-2 py-0.5 text-[10px] font-medium transition ${
                          active
                            ? "border-amber-500/60 bg-amber-500/20 text-amber-200"
                            : "border-slate-800 bg-[#090c13] text-slate-400 hover:text-slate-200"
                        }`}
                      >
                        {label} <span className="font-mono text-[9.5px] opacity-80">{memCounts[key]}</span>
                      </button>
                    );
                  })}
                  <div className="relative min-w-[140px] flex-1">
                    <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-500" />
                    <input
                      value={memSearch}
                      onChange={(e) => setMemSearch(e.target.value)}
                      placeholder={t("ag.mem.searchPlaceholder")}
                      className="w-full rounded border border-slate-800 bg-[#090c13] py-1 pl-6 pr-6 text-[11px] text-slate-100 placeholder:text-slate-500 focus:border-amber-500/50 focus:outline-none"
                    />
                    {memSearch && (
                      <button
                        type="button"
                        onClick={() => setMemSearch("")}
                        className="absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-200"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </div>
                <div className="max-h-60 space-y-1.5 overflow-y-auto text-xs">
                  {filteredMemory.length === 0 ? (
                    <div className="rounded border border-dashed border-slate-800 py-5 text-center text-[11px] text-slate-500">
                      <div>{t("ag.mem.emptyFiltered")}</div>
                      {(memFilterCat !== "all" || memSearch.trim()) && (
                        <button
                          type="button"
                          onClick={() => {
                            setMemFilterCat("all");
                            setMemSearch("");
                          }}
                          className="mt-2 rounded border border-slate-700 px-2.5 py-0.5 text-[10px] text-slate-300 hover:text-white"
                        >
                          {t("ag.mem.clearFilter")}
                        </button>
                      )}
                    </div>
                  ) : (
                    filteredMemory.map((m) => (
                      <div key={m.id} className="flex items-start justify-between gap-2 rounded border border-slate-800/80 bg-[#090c13] p-2.5">
                        <div>
                          <div className="flex items-center gap-1.5 font-mono text-[10px]">
                            <span className="rounded bg-amber-500/20 px-1.5 py-0.5 uppercase text-amber-300">{m.category}</span>
                            <span className="text-slate-500">{m.source}</span>
                            {m.symbol && <span className="text-cyan-300">{m.symbol}</span>}
                          </div>
                          <p className="mt-1 text-slate-300">{m.content}</p>
                        </div>
                        <button
                          onClick={async () => {
                            try {
                              await api.deleteAgentMemory(m.id);
                              await loadStudio();
                            } catch (e) {
                              onToast("err", e instanceof Error ? e.message : String(e));
                            }
                          }}
                          className="text-slate-500 hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>
              </div>
            );
          })()}

          {/* Unified MCP Gateway */}
          <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Plug className="h-4 w-4 text-emerald-400" />
                <h3 className="text-sm font-semibold text-slate-100">
                  {t("ag.mcpTitle")} ({studio.tools.length} Tools — All 9 Repos)
                </h3>
              </div>
              <button
                onClick={() => {
                  void navigator.clipboard.writeText(mcpSnippet);
                  onToast("ok", "Copied MCP Streamable HTTP config snippet");
                }}
                className="flex items-center gap-1 rounded bg-slate-800 px-2 py-1 font-mono text-[10px] text-slate-200 hover:bg-slate-700"
              >
                <Copy className="h-3 w-3" /> {t("ag.copyConfig")}
              </button>
            </div>
            <pre className="rounded border border-slate-800 bg-[#080a10] p-2.5 font-mono text-[11px] text-emerald-300">
              {mcpSnippet}
            </pre>
            <div className="mt-3 max-h-44 space-y-1 overflow-y-auto">
              {studio.tools.map((tool) => (
                <div key={tool.name} className="flex items-center justify-between rounded bg-[#090c13] px-2.5 py-1 font-mono text-[11px]">
                  <span className="text-cyan-300">{tool.name}</span>
                  <div className="flex items-center gap-1.5">
                    <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[9px] text-slate-300">{tool.category}</span>
                    <span className={`text-[9px] ${tool.readOnly ? "text-slate-500" : "text-amber-400"}`}>
                      {tool.readOnly ? "READ" : "WRITE"}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
