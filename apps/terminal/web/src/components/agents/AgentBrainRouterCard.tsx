import { KeyRound } from "lucide-react";
import { useI18n } from "../../i18n";
import type { AgentStudioData } from "./agentTypes";

export type AgentProviderKind = "gemini-live" | "gemini" | "openai-compatible" | "local-quant";
export type AgentLiveTransport = "live-interactions" | "bidi-ws";
export type AgentThinkingLevel = "minimal" | "low" | "medium" | "high";
export type AgentOutputMode = "text+audio" | "text";

export interface AgentBrainRouterCardProps {
  studio: AgentStudioData;
  provider: AgentProviderKind;
  setProvider: (v: AgentProviderKind) => void;
  minConf: string;
  setMinConf: (v: string) => void;
  geminiApiKey: string;
  setGeminiApiKey: (v: string) => void;
  geminiModel: string;
  setGeminiModel: (v: string) => void;
  liveModel: string;
  setLiveModel: (v: string) => void;
  liveTransport: AgentLiveTransport;
  setLiveTransport: (v: AgentLiveTransport) => void;
  liveVoice: string;
  setLiveVoice: (v: string) => void;
  liveThinkingLevel: AgentThinkingLevel;
  setLiveThinkingLevel: (v: AgentThinkingLevel) => void;
  liveOutputMode: AgentOutputMode;
  setLiveOutputMode: (v: AgentOutputMode) => void;
  liveTpmLimit: string;
  setLiveTpmLimit: (v: string) => void;
  openaiBaseUrl: string;
  setOpenaiBaseUrl: (v: string) => void;
  openaiModel: string;
  setOpenaiModel: (v: string) => void;
  onSaveSettings: () => Promise<void>;
}

export function AgentBrainRouterCard({
  studio,
  provider,
  setProvider,
  minConf,
  setMinConf,
  geminiApiKey,
  setGeminiApiKey,
  geminiModel,
  setGeminiModel,
  liveModel,
  setLiveModel,
  liveTransport,
  setLiveTransport,
  liveVoice,
  setLiveVoice,
  liveThinkingLevel,
  setLiveThinkingLevel,
  liveOutputMode,
  setLiveOutputMode,
  liveTpmLimit,
  setLiveTpmLimit,
  openaiBaseUrl,
  setOpenaiBaseUrl,
  openaiModel,
  setOpenaiModel,
  onSaveSettings,
}: AgentBrainRouterCardProps) {
  const { t } = useI18n();
  return (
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
                  onChange={(e) => setProvider(e.target.value as AgentProviderKind)}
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
                      onChange={(e) => setLiveTransport(e.target.value as AgentLiveTransport)}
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
                      onChange={(e) => setLiveThinkingLevel(e.target.value as AgentThinkingLevel)}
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
                      onChange={(e) => setLiveOutputMode(e.target.value as AgentOutputMode)}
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
                onClick={() => void onSaveSettings()}
                className="rounded bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-emerald-400"
              >
                {t("ag.saveRouter")}
              </button>
            </div>
          </div>
  );
}
