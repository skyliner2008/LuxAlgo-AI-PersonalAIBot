/**
 * Browser WebRTC ephemeral session token minting and Live Interactions create-payload builder.
 * Split from `live-bidi-protocol.ts` (Wave 146, Cycle 796) — strict acyclic DAG, zero circular imports.
 */
import { GoogleGenAI } from "@google/genai";
import { normalizeLiveThinkingLevel, sanitizeGeminiLiveModel } from "./live-lifecycle.js";
import type { GeminiLiveThinkingLevel, LlmSettings, ToolSpec } from "./types.js";

const WEBRTC_HIDDEN_CHARS_RE = /[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;

export function buildWebRtcVoiceSystemInstruction(systemInstruction: string, lang?: "en" | "th"): string {
  return [
    systemInstruction,
    lang === "th"
      ? "Live Voice Mode: พูดสรุปวิเคราะห์ให้จบครบทุกประเด็นอย่างชัดเจนและต่อเนื่อง (โครงสร้างตลาด SMC/OB/FVG, แนวรับ-แนวต้าน, แผนเข้าเทรด SL/TP) ไม่ตัดจบกลางประโยค และไม่ต้องอ่านสัญลักษณ์ Markdown"
      : "Live Voice Mode: Deliver a complete, clear, natural spoken analysis covering structure, key SMC zones, and trade plan without cutting off mid-sentence or reading markdown symbols aloud.",
  ].join("\n");
}

export function buildLiveInteractionsCreatePayload(params: {
  model: "gemini-live-1" | "gemini-4-live" | "gemini-live-duplex-1";
  systemInstruction: string;
  tools: ToolSpec[];
  thinkingLevel: GeminiLiveThinkingLevel;
  voice: string;
  language: string;
  withLowVad?: boolean;
}): Record<string, unknown> {
  const liveTools = (Array.isArray(params.tools) ? params.tools : []).map((t) => ({
    type: "function" as const,
    name: t.name,
    description: t.description,
    parameters: t.parameters,
  }));
  return {
    model: params.model,
    store: false, // Mandatory for all Live Interactions calls
    system_instruction: params.systemInstruction,
    tools: liveTools,
    generation_config: {
      thinking_level: params.thinkingLevel, // MUST be lowercase on Live Interactions
      speech_config: [{ voice: params.voice, language: params.language }], // MUST be an array
      ...(params.withLowVad && params.model === "gemini-live-1"
        ? { audio_config: { start_of_speech_sensitivity: "low" } }
        : {}),
    },
    api_version: "v1beta",
  };
}

export async function mintBrowserWebRtcSession(params: {
  settings: LlmSettings;
  systemInstruction: string;
  tools: ToolSpec[];
  lang?: "en" | "th";
  modelOverride?: string;
  onSessionTokenRecorded: () => void;
}): Promise<{
  interactionId: string;
  authToken: string;
  model: string;
  voice: string;
  language: string;
  thinkingLevel: GeminiLiveThinkingLevel;
  webrtcUrl: string;
  notice: string | null;
}> {
  const apiKey = (typeof params.settings.geminiApiKey === "string" ? params.settings.geminiApiKey : "")
    .replace(WEBRTC_HIDDEN_CHARS_RE, "")
    .trim();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is required to mint a Browser WebRTC Gemini Live session token.");
  }

  const { model: sanitized, notice } = sanitizeGeminiLiveModel(params.modelOverride || params.settings.liveModel);
  let activeWebrtcModel: "gemini-live-1" | "gemini-live-duplex-1" =
    sanitized === "gemini-live-duplex-1" ? "gemini-live-duplex-1" : "gemini-live-1";
  let thinkingLevel = normalizeLiveThinkingLevel(activeWebrtcModel, params.settings.liveThinkingLevel);
  const voice = (typeof params.settings.liveVoice === "string" ? params.settings.liveVoice : "")
    .replace(WEBRTC_HIDDEN_CHARS_RE, "")
    .trim() || "Fola";
  const language = params.lang === "th" ? "th-TH" : "en-US";

  const serverAi = new GoogleGenAI({
    apiKey,
    apiVersion: "v1beta",
    httpOptions: { apiVersion: "v1beta", timeout: 12_000, retryOptions: { attempts: 1 } },
  });
  const voiceSystemInstruction = buildWebRtcVoiceSystemInstruction(params.systemInstruction, params.lang);
  const buildPayload = (
    targetModel: "gemini-live-1" | "gemini-live-duplex-1",
    targetThinking: GeminiLiveThinkingLevel,
    withLowVad: boolean,
  ) =>
    buildLiveInteractionsCreatePayload({
      model: targetModel,
      systemInstruction: voiceSystemInstruction,
      tools: params.tools,
      thinkingLevel: targetThinking,
      voice,
      language,
      withLowVad,
    }) as Parameters<typeof serverAi.interactions.create>[0];

  let interaction: { id?: string } | undefined;
  let fallbackNotice: string | null = null;
  try {
    interaction = (await serverAi.interactions.create(buildPayload(activeWebrtcModel, thinkingLevel, true), { maxRetries: 0 })) as unknown as { id?: string };
  } catch (vadErr) {
    const errMsg = vadErr instanceof Error ? vadErr.message : String(vadErr);
    const isRateLimited = /(429|RESOURCE_EXHAUSTED|Rate limit|quota)/i.test(errMsg);
    const isAuthErr = /(401|403|UNAUTHENTICATED|PERMISSION_DENIED|API key)/i.test(errMsg);
    if (isRateLimited && activeWebrtcModel === "gemini-live-1") {
      console.warn(`[GeminiLive] gemini-live-1 rate-limited; falling back once to gemini-live-duplex-1`);
      activeWebrtcModel = "gemini-live-duplex-1";
      thinkingLevel = normalizeLiveThinkingLevel("gemini-live-duplex-1", params.settings.liveThinkingLevel);
      fallbackNotice = "gemini-live-1 reached its daily Free-Tier RPD cap — automatically switched WebRTC to gemini-live-duplex-1.";
      interaction = (await serverAi.interactions.create(buildPayload(activeWebrtcModel, thinkingLevel, false), { maxRetries: 0 })) as unknown as { id?: string };
    } else if (!isRateLimited && !isAuthErr && activeWebrtcModel === "gemini-live-1") {
      console.warn(`[GeminiLive] WebRTC create with audio_config.start_of_speech_sensitivity=low failed (${errMsg}), retrying with default audio_config`);
      interaction = (await serverAi.interactions.create(buildPayload(activeWebrtcModel, thinkingLevel, false), { maxRetries: 0 })) as unknown as { id?: string };
    } else {
      throw vadErr;
    }
  }

  const interactionId =
    typeof interaction?.id === "string"
      ? interaction.id.replace(WEBRTC_HIDDEN_CHARS_RE, "").trim()
      : "";
  if (!interactionId) {
    throw new Error("Failed to create Live Interaction for browser WebRTC.");
  }
  const tokenRes = (await serverAi.interactions.authTokens.create(
    interactionId,
    { api_version: "v1beta" },
    { maxRetries: 0 },
  )) as unknown as { auth_token?: string };
  const authToken =
    typeof tokenRes?.auth_token === "string"
      ? tokenRes.auth_token.replace(WEBRTC_HIDDEN_CHARS_RE, "").trim()
      : "";
  if (!authToken) {
    throw new Error("Failed to mint interaction-scoped auth_token.");
  }

  params.onSessionTokenRecorded();
  return {
    interactionId,
    authToken,
    model: activeWebrtcModel,
    voice,
    language,
    thinkingLevel,
    webrtcUrl: `https://generativelanguage.googleapis.com/v1beta/interactions/${encodeURIComponent(interactionId)}:webrtc`,
    notice:
      fallbackNotice ??
      (sanitized === "gemini-4-live"
        ? "Browser WebRTC uses gemini-live-1 (Live Interactions v1beta); server Bidi WS continues using gemini-4-live."
        : notice),
  };
}
