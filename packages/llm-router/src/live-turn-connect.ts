/**
 * Stateless connection/session lifecycle helpers extracted from `live-turn-helpers.ts`
 * (Wave 145, Cycle 791) and re-exported there for backwards compatibility.
 */
import type { GoogleGenAI, Session } from "@google/genai";
import {
  normalizeLiveThinkingLevel,
  resolveEffectiveLiveTransport,
  sanitizeGeminiLiveModel,
} from "./live-lifecycle.js";
import {
  buildLiveInteractionsCreatePayload,
  type LiveInteractionsConn,
} from "./live-bidi-protocol.js";
import type {
  GeminiLiveThinkingLevel,
  GeminiLiveTransport,
  LlmSettings,
  ToolSpec,
} from "./types.js";

export const LIVE_TURN_HIDDEN_RE = /[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;

export function buildLiveSettingsHash(settings: LlmSettings, lang: "en" | "th"): string {
  const { model } = sanitizeGeminiLiveModel(settings.liveModel);
  const transport = resolveEffectiveLiveTransport(model, settings.liveTransport);
  const thinking = normalizeLiveThinkingLevel(model, settings.liveThinkingLevel);
  const safeKey = typeof settings.geminiApiKey === "string" ? settings.geminiApiKey : "";
  const safeVoice =
    (typeof settings.liveVoice === "string" ? settings.liveVoice : "")
      .replace(LIVE_TURN_HIDDEN_RE, "")
      .trim() || "Fola";
  return [
    safeKey.slice(-6),
    model,
    transport,
    safeVoice,
    thinking,
    settings.liveOutputMode || "text+audio",
    lang,
  ].join("|");
}

export function detachLiveConnSafely(conn: LiveInteractionsConn): void {
  try {
    conn.detach();
  } catch {
    // ignore detach race
  }
}

export function closeBidiSessionSafely(session: Session): void {
  try {
    session.close();
  } catch {
    // ignore close race
  }
}

export async function createAndConnectLiveInteractions(params: {
  ai: GoogleGenAI;
  model: "gemini-live-1" | "gemini-4-live";
  systemInstruction: string;
  tools: ToolSpec[];
  thinkingLevel: GeminiLiveThinkingLevel;
  voice: string;
  lang: "en" | "th";
  isCurrent: () => boolean;
  onInteractionId: (id: string) => void;
}): Promise<LiveInteractionsConn | null> {
  const createPayload = buildLiveInteractionsCreatePayload({
    model: params.model,
    systemInstruction: params.systemInstruction,
    tools: params.tools,
    thinkingLevel: params.thinkingLevel,
    voice: params.voice,
    language: params.lang === "th" ? "th-TH" : "en-US",
  });
  const created = (await params.ai.interactions.create(
    createPayload as Parameters<typeof params.ai.interactions.create>[0],
  )) as unknown as { id?: string };
  const interactionId =
    typeof created?.id === "string"
      ? created.id.replace(LIVE_TURN_HIDDEN_RE, "").trim()
      : "";
  if (!interactionId) {
    throw new Error("Live Interactions create() returned no interaction id.");
  }
  params.onInteractionId(interactionId);
  const conn = (await params.ai.interactions.connect(
    interactionId,
    { transport: "websocket", api_version: "v1beta" },
    { timeout_ms: 20_000 },
  )) as unknown as LiveInteractionsConn;
  if (!params.isCurrent()) {
    detachLiveConnSafely(conn);
    return null;
  }
  return conn;
}

export function resolveLiveConnectTargets(settings: LlmSettings, lang: "en" | "th"): {
  apiKey: string;
  serverModel: "gemini-live-1" | "gemini-4-live";
  transport: GeminiLiveTransport;
  thinking: GeminiLiveThinkingLevel;
  voice: string;
  outputMode: "text+audio" | "text";
  notice: string | null;
  nextHash: string;
} {
  const apiKey = (typeof settings.geminiApiKey === "string" ? settings.geminiApiKey : "")
    .replace(LIVE_TURN_HIDDEN_RE, "")
    .trim();
  if (!apiKey) throw new Error("GEMINI_API_KEY is not configured.");
  const { model, notice } = sanitizeGeminiLiveModel(settings.liveModel);
  const serverModel: "gemini-live-1" | "gemini-4-live" =
    model === "gemini-4-live" ? "gemini-4-live" : "gemini-live-1";
  const transport = resolveEffectiveLiveTransport(serverModel, settings.liveTransport);
  const thinking = normalizeLiveThinkingLevel(serverModel, settings.liveThinkingLevel);
  const voice = (typeof settings.liveVoice === "string" ? settings.liveVoice : "")
    .replace(LIVE_TURN_HIDDEN_RE, "")
    .trim() || "Fola";
  const outputMode = settings.liveOutputMode || "text+audio";
  const nextHash = buildLiveSettingsHash(
    { ...settings, liveModel: serverModel, liveTransport: transport, liveThinkingLevel: thinking },
    lang,
  );
  return {
    apiKey,
    serverModel,
    transport,
    thinking,
    voice,
    outputMode,
    notice:
      model === "gemini-live-duplex-1"
        ? "Server discrete turns routed via gemini-live-1; Browser WebRTC Voice/Video uses gemini-live-duplex-1 directly."
        : notice,
    nextHash,
  };
}

export async function reconnectLiveInteractions(params: {
  ai: GoogleGenAI;
  interactionId: string;
  isCurrent: () => boolean;
}): Promise<LiveInteractionsConn | null> {
  const interactionId =
    typeof params.interactionId === "string"
      ? params.interactionId.replace(LIVE_TURN_HIDDEN_RE, "").trim()
      : "";
  if (!interactionId) return null;
  const rawConn = await params.ai.interactions.connect(
    interactionId,
    { transport: "websocket", api_version: "v1beta" },
    { timeout_ms: 20_000 },
  );
  const nextConn = rawConn as unknown as LiveInteractionsConn;
  if (!params.isCurrent()) {
    detachLiveConnSafely(nextConn);
    return null;
  }
  return nextConn;
}

export function buildBidiConnectionCallbacks(params: {
  activeModel: string;
  isCurrent: () => boolean;
  onMessage: (msg: Record<string, unknown>) => void;
  onError: (msg: string) => void;
  onClose: () => void;
}) {
  return {
    onmessage: (msg: unknown) => {
      if (params.isCurrent()) params.onMessage(msg as Record<string, unknown>);
    },
    onerror: (err: unknown) => {
      if (!params.isCurrent()) return;
      const msg = (err instanceof Error ? err.message : String((err as { message?: string })?.message ?? err))
        .replace(LIVE_TURN_HIDDEN_RE, " ")
        .trim();
      console.warn(`[GeminiLive] BidiWS error (${params.activeModel}): ${msg}`);
      params.onError(msg);
    },
    onclose: () => {
      if (params.isCurrent()) params.onClose();
    },
  };
}
