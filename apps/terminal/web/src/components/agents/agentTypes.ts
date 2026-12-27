import type { LiveInsightView, LiveSessionStatusView } from "../../types";

export interface AgentStudioData {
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
