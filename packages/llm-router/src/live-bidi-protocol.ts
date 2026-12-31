/**
 * Gemini Live Interactions & BidiGenerateContent WebSocket protocol payload builders,
 * event/serverContent parsers, tool-call dispatchers, and multimodal frame senders.
 * Extracted from `live-engine.ts` (Cycle 349).
 */

import { randomUUID } from "node:crypto";
import { GoogleGenAI, Modality, type Session } from "@google/genai";
import { extractRawPcm16kBase64 } from "./pcm-wav.js";
import {
  LIVE_TOOL_CALL_TIMEOUT_MS,
  executeToolWithTimeout,
  flushAudioBufferOnBargeIn,
  normalizeLiveThinkingLevel,
  previewJson,
  sanitizeGeminiLiveModel,
  stripDataUrlPrefix,
  type PendingTurn,
} from "./live-lifecycle.js";
import type { GeminiLiveThinkingLevel, LlmSettings, MultimodalTurnInput, ToolSpec } from "./types.js";

export interface LiveInteractionsConn {
  id: string;
  send: (input: unknown) => Promise<void>;
  receive: () => AsyncGenerator<Record<string, unknown>>;
  complete: () => Promise<void>;
  detach: () => void;
  cancel: () => Promise<void>;
}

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
  const liveTools = params.tools.map((t) => ({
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

export function buildBidiConnectConfig(params: {
  systemInstruction: string;
  tools: ToolSpec[];
  thinkingLevel: GeminiLiveThinkingLevel;
  voice: string;
  outputMode: "text+audio" | "text";
}): Record<string, unknown> {
  const isThinkingActive = params.thinkingLevel !== "minimal";
  // BidiGenerateContent requires UPPERCASE thinkingLevel ("MINIMAL" | "LOW" | "MEDIUM" | "HIGH")
  const thinkingLevelUpper = params.thinkingLevel.toUpperCase() as "MINIMAL" | "LOW" | "MEDIUM" | "HIGH";
  const functionDeclarations = params.tools.map((t) => ({
    name: t.name,
    description: t.description,
    parametersJsonSchema: t.parameters,
    ...(isThinkingActive ? { behavior: "NON_BLOCKING" as const } : {}),
  }));
  const wantAudio = params.outputMode === "text+audio";
  return {
    responseModalities: [wantAudio ? Modality.AUDIO : Modality.TEXT],
    systemInstruction: { parts: [{ text: params.systemInstruction }] },
    tools: [{ functionDeclarations }],
    thinkingConfig: { thinkingLevel: thinkingLevelUpper },
    ...(wantAudio
      ? {
          inputAudioTranscription: {},
          outputAudioTranscription: {},
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: params.voice },
            },
          },
        }
      : {}),
  };
}

export async function executeAndRecordLiveToolCall(params: {
  callId: string;
  name: string;
  args: Record<string, unknown>;
  toolMap: Map<string, ToolSpec>;
  compactMode: boolean;
  pendingTurn: PendingTurn | null;
  onTouch?: () => void;
}): Promise<{ ok: boolean; rawSerialized: string; trimmed: unknown; result: unknown }> {
  const spec = params.toolMap.get(params.name);
  const t0 = performance.now();
  let ok = true;
  let result: unknown;
  if (!spec) {
    ok = false;
    result = { ok: false, error: "unknown_tool", tool: params.name, message: `Unknown tool: ${params.name}` };
  } else {
    const execOut = await executeToolWithTimeout(params.name, () => spec.execute(params.args), LIVE_TOOL_CALL_TIMEOUT_MS);
    ok = execOut.ok;
    result = execOut.result;
  }
  if (params.pendingTurn) {
    params.onTouch?.();
    params.pendingTurn.toolCalls.push({
      id: params.callId,
      name: params.name,
      args: params.args,
      resultPreview: previewJson(result),
      durationMs: Number((performance.now() - t0).toFixed(1)),
      ok,
    });
  }
  const compactLimit = params.compactMode ? 900 : 2800;
  let rawSerialized: string;
  try {
    rawSerialized = JSON.stringify(result) ?? "null";
  } catch {
    rawSerialized = String(result ?? "");
  }
  const trimmed =
    rawSerialized.length > compactLimit
      ? { truncated: true, preview: rawSerialized.slice(0, compactLimit) }
      : result;
  return { ok, rawSerialized, trimmed, result };
}

export function applyLiveInteractionsTurnEvent(params: {
  evType: string;
  event: Record<string, unknown>;
  pendingTurn: PendingTurn;
  outputMode: "text+audio" | "text";
  onTouch: () => void;
  onUsageTokens: (totalTokens: number) => void;
  onDrain: (drainMs: number, reason: string) => void;
  onTerminalError: (message: string) => void;
}): void {
  const { evType, event, pendingTurn: p } = params;
  if (evType === "output.transcript.delta" || evType === "output.transcript.stop") {
    params.onTouch();
    const source = String(event.source ?? "model");
    const tid = String(event.transcript_id ?? "default");
    const text = typeof event.text === "string" ? event.text : "";
    if (source === "model" && text) {
      const prev = p.transcriptMap.get(tid) ?? "";
      p.transcriptMap.set(tid, evType === "output.transcript.delta" ? prev + text : text.length >= prev.length ? text : prev);
    }
  } else if (evType === "step.delta") {
    params.onTouch();
    const delta = event.delta as { type?: string; text?: string; thought?: string } | undefined;
    if (delta?.type === "text" && delta.text) {
      p.textChunks.push(delta.text);
    } else if (delta?.type === "thought" && (delta.thought || delta.text)) {
      p.thoughts.push(delta.thought || delta.text || "");
    }
  } else if (evType === "output.audio.append") {
    params.onTouch();
    const data = typeof event.data === "string" ? event.data : "";
    if (data && params.outputMode === "text+audio") {
      p.audioChunksB64.push(data);
    }
  } else if (evType === "output.audio.stop") {
    params.onTouch();
  } else if (evType === "output.interrupted") {
    const dropped = flushAudioBufferOnBargeIn(p.audioChunksB64);
    console.info(`[GeminiLive] LiveInteractions barge-in interrupted -> flushed ${dropped} buffered audio chunk(s).`);
    params.onTouch();
  } else if (evType === "interaction.status_update") {
    const status = String(event.status ?? "");
    const usage = event.usage as { total_tokens?: number; totalTokens?: number } | undefined;
    const totalTokens = Number(usage?.total_tokens ?? usage?.totalTokens ?? 0);
    if (totalTokens > 0) params.onUsageTokens(totalTokens);
    if (status === "in_progress" || status === "requires_action") {
      params.onTouch();
    } else if (status === "idle" || status === "completed") {
      // Brief 350ms drain so trailing output.transcript.stop / output.audio.append chunks are never clipped!
      params.onDrain(350, `status=${status}`);
    } else if (status === "failed" || status === "cancelled") {
      params.onTerminalError(`Live interaction ended with status: ${status}`);
    }
  } else if (evType === "interaction.completed" || evType === "interaction.cancelled") {
    params.onDrain(250, evType);
  }
}

export function applyBidiServerContent(params: {
  serverContent: Record<string, unknown>;
  pendingTurn: PendingTurn;
  outputMode: "text+audio" | "text";
  thinkingLevel: GeminiLiveThinkingLevel;
  onTouch: () => void;
  onDrain: (drainMs: number, reason: string) => void;
}): void {
  const p = params.pendingTurn;
  const sc = params.serverContent as {
    interrupted?: boolean;
    modelTurn?: { parts?: Array<{ text?: string; thought?: boolean; inlineData?: { data?: string; mimeType?: string } }> };
    outputTranscription?: { text?: string };
    generationComplete?: boolean;
    turnComplete?: boolean;
    interactionStatus?: string;
  };
  if (sc.interrupted) {
    const dropped = flushAudioBufferOnBargeIn(p.audioChunksB64);
    console.info(`[GeminiLive] BidiWS barge-in interrupted -> flushed ${dropped} buffered audio chunk(s).`);
    params.onTouch();
    return;
  }
  if (sc.modelTurn?.parts) {
    params.onTouch();
    for (const part of sc.modelTurn.parts) {
      if (part.thought && part.text) {
        p.thoughts.push(part.text);
      } else if (part.text) {
        p.textChunks.push(part.text);
      }
      if (part.inlineData?.data && params.outputMode === "text+audio") {
        p.audioChunksB64.push(part.inlineData.data);
      }
    }
  }
  if (sc.outputTranscription?.text) {
    params.onTouch();
    const prev = p.transcriptMap.get("bidi") ?? "";
    p.transcriptMap.set("bidi", prev + sc.outputTranscription.text);
  }
  if (sc.generationComplete) {
    params.onTouch();
  }
  // Under LOW/MEDIUM/HIGH thinking, wait for interactionStatus === "IDLE";
  // under MINIMAL/default, turnComplete === true ends the turn (after a brief 250ms trailing-chunk drain).
  const done = params.thinkingLevel !== "minimal"
    ? sc.interactionStatus === "IDLE"
    : Boolean(sc.turnComplete || sc.interactionStatus === "IDLE");
  if (done) {
    params.onDrain(250, sc.turnComplete ? "bidi-turnComplete" : "bidi-IDLE");
  }
}

export async function dispatchLiveInteractionsMultimodal(
  conn: LiveInteractionsConn,
  prompt: string,
  multimodal?: MultimodalTurnInput,
): Promise<void> {
  if (multimodal?.videoFrameBase64) {
    await conn.send({ event_type: "input.video.append", data: stripDataUrlPrefix(multimodal.videoFrameBase64) });
  }
  if (multimodal?.audioBase64) {
    const rawPcm = extractRawPcm16kBase64(multimodal.audioBase64);
    const rawBuf = Buffer.from(rawPcm, "base64");
    const chunkBytes = 16_000;
    for (let i = 0; i < rawBuf.length; i += chunkBytes) {
      await conn.send({ event_type: "input.audio.append", data: rawBuf.subarray(i, i + chunkBytes).toString("base64") });
    }
    await conn.send({ event_type: "input.audio.stop" });
  }
  const contentParts: Array<Record<string, unknown>> = [];
  if (multimodal?.images?.length) {
    for (const img of multimodal.images) {
      contentParts.push({
        type: "image",
        data: stripDataUrlPrefix(img.dataB64),
        mime_type: img.mimeType || "image/jpeg",
      });
    }
  }
  if (prompt.trim()) {
    contentParts.push({ type: "text", text: prompt });
  }
  if (contentParts.length > 0) {
    await conn.send({ event_type: "input", content: contentParts, mode: multimodal?.mode ?? "queue" });
  }
}

export function dispatchBidiMultimodal(
  session: Session,
  prompt: string,
  multimodal?: MultimodalTurnInput,
): void {
  if (multimodal?.videoFrameBase64) {
    session.sendRealtimeInput({ video: { data: stripDataUrlPrefix(multimodal.videoFrameBase64), mimeType: "image/jpeg" } });
  }
  if (multimodal?.images?.length) {
    for (const img of multimodal.images) {
      session.sendRealtimeInput({
        video: { data: stripDataUrlPrefix(img.dataB64), mimeType: img.mimeType || "image/jpeg" },
      });
    }
  }
  if (multimodal?.audioBase64) {
    const rawPcm = extractRawPcm16kBase64(multimodal.audioBase64);
    session.sendRealtimeInput({ audio: { data: rawPcm, mimeType: "audio/pcm;rate=16000" } });
    session.sendRealtimeInput({ audioStreamEnd: true });
  }
  if (prompt.trim()) {
    session.sendRealtimeInput({ text: prompt });
  }
}

export function buildBidiToolResponseEntry(params: {
  callId?: string;
  name?: string;
  ok: boolean;
  rawSerialized: string;
  trimmed: unknown;
  result: unknown;
}): { id: string; name: string; response: Record<string, unknown> } {
  const safeOutput =
    typeof params.trimmed === "object" && params.trimmed !== null && "truncated" in params.trimmed
      ? (params.trimmed as Record<string, unknown>)
      : { output: params.result };
  return {
    id: params.callId || randomUUID(),
    name: params.name || "",
    response: params.ok ? safeOutput : { error: params.rawSerialized },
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
    .replace(/[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, "")
    .trim();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is required to mint a Browser WebRTC Gemini Live session token.");
  }

  const { model: sanitized, notice } = sanitizeGeminiLiveModel(params.modelOverride || params.settings.liveModel);
  let activeWebrtcModel: "gemini-live-1" | "gemini-live-duplex-1" =
    sanitized === "gemini-live-duplex-1" ? "gemini-live-duplex-1" : "gemini-live-1";
  let thinkingLevel = normalizeLiveThinkingLevel(activeWebrtcModel, params.settings.liveThinkingLevel);
  const voice = params.settings.liveVoice || "Fola";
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

  if (!interaction?.id) {
    throw new Error("Failed to create Live Interaction for browser WebRTC.");
  }
  const tokenRes = (await serverAi.interactions.authTokens.create(
    interaction.id,
    { api_version: "v1beta" },
    { maxRetries: 0 },
  )) as unknown as { auth_token?: string };
  if (!tokenRes?.auth_token) {
    throw new Error("Failed to mint interaction-scoped auth_token.");
  }

  params.onSessionTokenRecorded();
  return {
    interactionId: interaction.id,
    authToken: tokenRes.auth_token,
    model: activeWebrtcModel,
    voice,
    language,
    thinkingLevel,
    webrtcUrl: `https://generativelanguage.googleapis.com/v1beta/interactions/${encodeURIComponent(interaction.id)}:webrtc`,
    notice:
      fallbackNotice ??
      (sanitized === "gemini-4-live"
        ? "Browser WebRTC uses gemini-live-1 (Live Interactions v1beta); server Bidi WS continues using gemini-4-live."
        : notice),
  };
}
