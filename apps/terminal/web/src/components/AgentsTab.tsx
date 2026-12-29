import {
  useCallback,
  useEffect,
  useState,
} from "react";
import {
  type MemoryCategoryFilter,
} from "../agentMemoryFilter";
import { type AgentActionFilter } from "../agentTrace";
import { api } from "../api";
import { useI18n } from "../i18n";
import { captureActiveVelaChartJpeg } from "../liveWebRtc";
import { type PulseStanceFilter } from "../livePulseExport";
import type { GlobalAppState } from "../types";
import { LivePulsePanel } from "./agents/LivePulsePanel";
import { AgentRunHistoryPanel } from "./agents/AgentRunHistoryPanel";
import { MemoryAndMcpPanels } from "./agents/MemoryAndMcpPanels";
import { AgentBrainRouterCard } from "./agents/AgentBrainRouterCard";
import { AgentPipelineControlCard } from "./agents/AgentPipelineControlCard";
import { useAgentStudioMetrics } from "./agents/useAgentStudioMetrics";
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

  const {
    tpm,
    tpmPct,
    agentMetrics,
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
    memoryAudit,
    toolAudit,
    toolReliability,
    filteredToolRows,
  } = useAgentStudioMetrics({
    studio,
    liveInsights,
    liveStatus,
    pulseIntervalSec,
    toolAuditQuery,
    toolAuditErrorsOnly,
  });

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
          <AgentBrainRouterCard
            studio={studio}
            provider={provider}
            setProvider={setProvider}
            minConf={minConf}
            setMinConf={setMinConf}
            geminiApiKey={geminiApiKey}
            setGeminiApiKey={setGeminiApiKey}
            geminiModel={geminiModel}
            setGeminiModel={setGeminiModel}
            liveModel={liveModel}
            setLiveModel={setLiveModel}
            liveTransport={liveTransport}
            setLiveTransport={setLiveTransport}
            liveVoice={liveVoice}
            setLiveVoice={setLiveVoice}
            liveThinkingLevel={liveThinkingLevel}
            setLiveThinkingLevel={setLiveThinkingLevel}
            liveOutputMode={liveOutputMode}
            setLiveOutputMode={setLiveOutputMode}
            liveTpmLimit={liveTpmLimit}
            setLiveTpmLimit={setLiveTpmLimit}
            openaiBaseUrl={openaiBaseUrl}
            setOpenaiBaseUrl={setOpenaiBaseUrl}
            openaiModel={openaiModel}
            setOpenaiModel={setOpenaiModel}
            onSaveSettings={handleSaveSettings}
          />

          {/* 4-Agent Orchestrator Control */}
          <AgentPipelineControlCard
            activeSymbol={state.market.activeSymbol}
            autonomyMode={state.app.autonomyMode}
            killSwitchOn={state.execution.status.killSwitch.on}
            toolsCount={studio.tools.length}
            runningCycle={runningCycle}
            onRunCycle={(forceExecute) => void handleRunCycle(forceExecute)}
            onReflect={() => void handleReflect()}
          />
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
        <MemoryAndMcpPanels
          studio={studio}
          memoryAudit={memoryAudit}
          newMemory={newMemory}
          setNewMemory={setNewMemory}
          memCategory={memCategory}
          setMemCategory={setMemCategory}
          memFilterCat={memFilterCat}
          setMemFilterCat={setMemFilterCat}
          memSearch={memSearch}
          setMemSearch={setMemSearch}
          mcpSnippet={mcpSnippet}
          loadStudio={loadStudio}
          onToast={onToast}
        />
      </div>
    </div>
  );
}
