import {
  useCallback,
  useEffect,
  useMemo,
  useState,
} from "react";
import {
  Bot,
  Brain,
  Copy,
  Download,
  KeyRound,
  Play,
  Plus,
  Plug,
  Search,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import {
  buildMemoryExportFilename,
  countMemoryByCategory,
  filterAgentMemory,
  formatMemoryBriefMarkdown,
  type MemoryCategoryFilter,
} from "../agentMemoryFilter";
import { type AgentActionFilter } from "../agentTrace";
import { summarizeAgentMetrics } from "../agentMetrics";
import { aggregateToolCallAudit, filterToolAuditRows } from "../toolCallAudit";
import { evaluateToolReliability } from "../agentToolReliability";
import { buildAgentHealthMatrix } from "../agentHealthMatrix";
import { computeGuardrailTrend } from "../guardrailTrend";
import { computeAgentProviderAudit } from "../agentProviderAudit";
import { evaluateLatencyQuality } from "../agentLatencyQuality";
import { computeConversionFunnel } from "../agentConversionFunnel";
import { auditAgentConsensus } from "../agentConsensusAudit";
import { computeAgentTriggerYield } from "../agentTriggerYield";
import { computeAgentSymbolFocus } from "../agentSymbolFocus";
import { computeAgentOutcomeAudit } from "../agentOutcomeAudit";
import { computeAgentStageLatency } from "../agentStageLatency";
import { computeAgentTokenEfficiency } from "../agentTokenEfficiency";
import { computePulseCalibration } from "../agentPulseCalibration";
import { evaluatePulseCadence } from "../agentPulseCadence";
import { auditAgentMemory } from "../agentMemoryAudit";
import { api } from "../api";
import { useI18n } from "../i18n";
import { captureActiveVelaChartJpeg } from "../liveWebRtc";
import { type PulseStanceFilter } from "../livePulseExport";
import type { GlobalAppState } from "../types";
import { LivePulsePanel } from "./agents/LivePulsePanel";
import { AgentRunHistoryPanel } from "./agents/AgentRunHistoryPanel";
import type { AgentStudioData } from "./agents/agentTypes";

interface AgentsTabProps {
  state: GlobalAppState;
  onRefresh: () => Promise<void>;
  onToast: (kind: "ok" | "warn" | "err", msg: string) => void;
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

        <LivePulsePanel
          studio={studio}
          liveStatus={liveStatus}
          liveInsights={liveInsights}
          liveModel={liveModel}
          connectingLive={connectingLive}
          handleToggleLiveConnect={handleToggleLiveConnect}
          tpm={tpm}
          tpmPct={tpmPct}
          tpmBarColor={tpmBarColor}
          agentMetrics={agentMetrics}
          pulseIntervalSec={pulseIntervalSec}
          setPulseIntervalSec={setPulseIntervalSec}
          loadStudio={loadStudio}
          handleTogglePulse={handleTogglePulse}
          pulsingNow={pulsingNow}
          handlePulseNow={handlePulseNow}
          pulseStanceFilter={pulseStanceFilter}
          setPulseStanceFilter={setPulseStanceFilter}
          pulseSymbolFilter={pulseSymbolFilter}
          setPulseSymbolFilter={setPulseSymbolFilter}
          onToast={onToast}
        />
        <AgentRunHistoryPanel
          studio={studio}
          runActionFilter={runActionFilter}
          setRunActionFilter={setRunActionFilter}
          runSymbolFilter={runSymbolFilter}
          setRunSymbolFilter={setRunSymbolFilter}
          expandedRunIds={expandedRunIds}
          setExpandedRunIds={setExpandedRunIds}
          symbolHealth={symbolHealth}
          guardrailTrend={guardrailTrend}
          providerAudit={providerAudit}
          latencyQuality={latencyQuality}
          conversionFunnel={conversionFunnel}
          consensusAudit={consensusAudit}
          triggerYield={triggerYield}
          symbolFocus={symbolFocus}
          outcomeAudit={outcomeAudit}
          stageLatency={stageLatency}
          tokenEff={tokenEff}
          pulseCal={pulseCal}
          pulseCadence={pulseCadence}
          toolAudit={toolAudit}
          toolReliability={toolReliability}
          filteredToolRows={filteredToolRows}
          toolAuditQuery={toolAuditQuery}
          setToolAuditQuery={setToolAuditQuery}
          toolAuditErrorsOnly={toolAuditErrorsOnly}
          setToolAuditErrorsOnly={setToolAuditErrorsOnly}
          onToast={onToast}
        />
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
