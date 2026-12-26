export type LlmProvider = "gemini-live" | "gemini" | "openai-compatible" | "local-quant";

export type GeminiLiveTransport = "live-interactions" | "bidi-ws";

export type GeminiLiveThinkingLevel = "minimal" | "low" | "medium" | "high";

export type GeminiLiveOutputMode = "text+audio" | "text";

export const GEMINI_LIVE_MODELS = [
  {
    id: "gemini-4-live",
    label: "Gemini 4 Live (Recommended Free Tier — Unlimited RPM/RPD · 65K TPM · Bidi WS · Text/Img/Audio/Video -> Text+Audio)",
    surface: "bidi-ws" as const,
    tierNote: "Free Tier: Unlimited RPM · 65,000 TPM · Unlimited RPD · 70+ langs (incl. Thai)",
    supportsTextBargeIn: false,
    supportsBidiWs: true,
    supportsLiveInteractions: false,
  },
  {
    id: "gemini-live-1",
    label: "Gemini Live 1 (Stable Live Interactions — Free 5 RPM · 65K TPM · 20 RPD · Text/Img/Audio/Video -> Text+Audio)",
    surface: "live-interactions" as const,
    tierNote: "Free Tier: 5 RPM · 65,000 TPM · 20 RPD · 70+ langs (incl. Thai)",
    supportsTextBargeIn: true,
    supportsBidiWs: true,
    supportsLiveInteractions: true,
  },
  {
    id: "gemini-live-duplex-1",
    label: "Gemini Live Duplex 1 (Preview v1beta — Full-Duplex AV · Free 5 RPM · 65K TPM · 5 RPD · English-optimized)",
    surface: "live-interactions" as const,
    tierNote: "Preview Free Tier: 1 concurrent session · 5 RPM · 65,000 TPM · 5 RPD (WebRTC recommended)",
    supportsTextBargeIn: false,
    supportsBidiWs: false,
    supportsLiveInteractions: true,
  },
] as const;

export const GEMINI_LIVE_VOICES = [
  { id: "Fola", label: "Fola (Official Default — Warm & Clear)" },
  { id: "Kore", label: "Kore (Crisp Analytical)" },
  { id: "Puck", label: "Puck (Upbeat Conversational)" },
  { id: "Charon", label: "Charon (Deep Calm Desk)" },
  { id: "Aoede", label: "Aoede (Smooth Neutral)" },
] as const;

export const GEMINI_MODELS = [
  { id: "gemini-3.5-flash-lite", label: "Gemini 3.5 Flash-Lite (Free Tier: 15 RPM · 250K TPM · 500 RPD)" },
  { id: "gemini-3.1-flash-lite", label: "Gemini 3.1 Flash-Lite (Free Tier: 15 RPM · 250K TPM · 500 RPD)" },
  { id: "gemini-helium", label: "Gemini Helium (Free Tier: 5 RPM · 250K TPM · 20 RPD)" },
  { id: "gemini-4-hydrogen", label: "Gemini 4 Hydrogen (Free Tier: 5 RPM · 250K TPM · 20 RPD)" },
  { id: "gemma-4-31b-it", label: "Gemma 4 31B (Free Tier: 30 RPM · 16K TPM · 14.4K RPD)" },
  { id: "gemma-4-26b-a4b-it", label: "Gemma 4 26B MoE (Free Tier: 30 RPM · 16K TPM · 14.4K RPD)" },
] as const;

export interface LlmSettings {
  provider: LlmProvider;
  geminiApiKey: string;
  geminiModel: string;
  /** Live API settings (Gemini Live 1 / Gemini 4 Live / Duplex 1) */
  liveModel: string;
  liveTransport: GeminiLiveTransport;
  liveVoice: string;
  liveThinkingLevel: GeminiLiveThinkingLevel;
  liveOutputMode: GeminiLiveOutputMode;
  /** Free-Tier token budget governor (default 65,000 TPM) */
  liveTpmLimit: number;
  /** High-frequency real-time market analysis pulse loop */
  realtimePulseEnabled: boolean;
  realtimePulseIntervalSec: number;
  openaiBaseUrl: string;
  openaiApiKey: string;
  openaiModel: string;
  temperature: number;
  maxToolRounds: number;
  minConfidenceToTrade: number;
  autoReflectOnClose: boolean;
}

export interface MultimodalImageInput {
  dataB64: string;
  mimeType: string;
  label?: string;
}

export interface MultimodalTurnInput {
  text?: string;
  images?: MultimodalImageInput[];
  /** Raw 16 kHz 16-bit LE mono PCM base64 or WAV base64 */
  audioBase64?: string;
  audioMimeType?: string;
  /** Single video/screen/chart JPEG frame base64 */
  videoFrameBase64?: string;
  /** "immediate" triggers Gemini Live 1 text barge-in; "queue" waits for active turn */
  mode?: "queue" | "immediate";
  lang?: "en" | "th";
  includeAudioOutput?: boolean;
}

export interface TpmGovernorStatus {
  limitTpm: number;
  usedTpm: number;
  remainingTpm: number;
  utilizationPct: number;
  softLimitTpm: number;
  hardLimitTpm: number;
  compactMode: boolean;
  throttled: boolean;
  nextAvailableMs: number;
  requestsLastMin: number;
  totalTokensLifetime: number;
  totalTurnsLifetime: number;
  recommendedPulseIntervalSec: number;
}

export interface LiveSessionStatus {
  connected: boolean;
  connecting: boolean;
  provider: LlmProvider;
  model: string;
  requestedModelNotice?: string | null;
  transport: GeminiLiveTransport;
  interactionId: string | null;
  voice: string;
  thinkingLevel: GeminiLiveThinkingLevel;
  outputMode: GeminiLiveOutputMode;
  lastActivityAt: string | null;
  lastError: string | null;
  reconnections: number;
  tpm: TpmGovernorStatus;
  realtimePulse: {
    enabled: boolean;
    intervalSec: number;
    effectiveIntervalSec: number;
    running: boolean;
    pulseCount: number;
    lastPulseAt: string | null;
    lastSymbol: string | null;
  };
}

export interface LiveInsightRecord {
  id: string;
  at: string;
  symbol: string;
  price: number;
  bias: "long" | "short" | "neutral";
  confidence: number;
  summary: string;
  providerUsed: string;
  modelUsed: string;
  toolCalls: ToolCallTrace[];
  tokensUsed: number;
  tpmUtilizationPct: number;
  audioWavBase64?: string;
  triggeredAgentAction?: string;
}

export interface ToolSpec {
  name: string;
  description: string;
  category: "market" | "pine" | "edge-stats" | "whale-options" | "market-trackers" | "risk" | "execution" | "journal" | "agent";
  readOnly: boolean;
  parameters: {
    type: "object";
    properties: Record<string, unknown>;
    required?: string[];
  };
  execute: (args: Record<string, unknown>) => Promise<unknown>;
}

export interface ToolCallTrace {
  id: string;
  name: string;
  args: Record<string, unknown>;
  resultPreview: string;
  durationMs: number;
  ok: boolean;
}

export interface LlmTurnResult {
  providerUsed: string;
  modelUsed: string;
  text: string;
  thoughts: string[];
  toolCalls: ToolCallTrace[];
  durationMs: number;
  fallbackReason?: string;
  /** Playable WAV base64 (24 kHz 16-bit mono PCM wrapped in RIFF WAV header) when Gemini Live emits audio */
  audioWavBase64?: string;
  tokensUsed?: number;
  tpmStatus?: TpmGovernorStatus;
}

export type AgentRole = "analyst" | "risk-officer" | "execution" | "reflection-coach" | "terminal-copilot";

export interface AgentStageTrace {
  role: AgentRole;
  title: string;
  status: "ok" | "blocked" | "skipped" | "error";
  summary: string;
  thoughts: string[];
  toolCalls: ToolCallTrace[];
  data?: unknown;
}

export interface AgentRunRecord {
  id: string;
  startedAt: string;
  finishedAt: string;
  trigger: string;
  symbol: string;
  providerUsed: string;
  modelUsed: string;
  stages: AgentStageTrace[];
  finalAction: "executed" | "proposed" | "blocked" | "hold" | "reflected";
  orderSummary?: string;
  tokensUsed?: number;
}

export interface AgentMemoryNote {
  id: string;
  createdAt: string;
  category: "playbook" | "mistake" | "regime" | "reflection";
  symbol?: string;
  content: string;
  source: "coach" | "user";
}

export interface ChatMessageRecord {
  id: string;
  role: "user" | "assistant";
  content: string;
  createdAt: string;
  providerUsed?: string;
  modelUsed?: string;
  thoughts?: string[];
  toolCalls?: ToolCallTrace[];
  /** Multimodal badges on user turn (e.g. ["image", "audio", "video"]) */
  attachments?: Array<"image" | "audio" | "video" | "chart">;
  /** Playable audio/wav base64 returned by Gemini Live */
  audioWavBase64?: string;
  tokensUsed?: number;
}
