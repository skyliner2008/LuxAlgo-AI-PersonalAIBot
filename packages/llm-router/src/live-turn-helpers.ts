/**
 * Stateless turn/session/audio helpers extracted from `packages/llm-router/src/live-engine.ts`
 * (Wave 72, Cycle 419) so `live-engine.ts` stays comfortably `< 680` lines with zero API changes.
 */
import { randomUUID } from "node:crypto";
import type { GoogleGenAI, Session } from "@google/genai";
import { pcm24kChunksToWavBase64 } from "./pcm-wav.js";
import type { TpmBudgetGovernor } from "./tpm-governor.js";
import {
  clearPendingTurnTimers,
  normalizeLiveThinkingLevel,
  resolveEffectiveLiveTransport,
  resolveTurnText,
  sanitizeGeminiLiveModel,
  type PendingTurn,
} from "./live-lifecycle.js";
import {
  buildBidiToolResponseEntry,
  buildLiveInteractionsCreatePayload,
  executeAndRecordLiveToolCall,
  type LiveInteractionsConn,
} from "./live-bidi-protocol.js";
import type {
  GeminiLiveThinkingLevel,
  GeminiLiveTransport,
  LiveSessionStatus,
  LlmSettings,
  LlmTurnResult,
  MultimodalTurnInput,
  ToolCallTrace,
  ToolSpec,
} from "./types.js";

export type TpmCanSpendResult = ReturnType<TpmBudgetGovernor["canSpend"]>;
export type TpmStatusSnapshot = ReturnType<TpmBudgetGovernor["getStatus"]>;

export interface CompletedPendingTurn {
  text: string;
  thoughts: string[];
  toolCalls: ToolCallTrace[];
  audioChunksB64: string[];
  tokensUsed: number;
}

const LIVE_TURN_HIDDEN_RE = /[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;

export function buildLiveSettingsHash(settings: LlmSettings, lang: "en" | "th"): string {
  const { model } = sanitizeGeminiLiveModel(settings.liveModel);
  const transport = resolveEffectiveLiveTransport(model, settings.liveTransport);
  const thinking = normalizeLiveThinkingLevel(model, settings.liveThinkingLevel);
  return [
    settings.geminiApiKey.slice(-6),
    model,
    transport,
    settings.liveVoice || "Fola",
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

export function resolvePendingTurnCompletion(params: {
  pending: PendingTurn;
  model: string;
  transport: GeminiLiveTransport;
  reason: string;
}): CompletedPendingTurn {
  const { pending, model, transport, reason } = params;
  clearPendingTurnTimers(pending);
  const text = resolveTurnText(pending);
  const tokensUsed = Math.max(0, pending.latestUsageTokens - pending.baseUsageTokens);
  const elapsedMs = Math.round(performance.now() - pending.startedAtMs);
  console.info(
    `[GeminiLive] Turn OK (${model}/${transport}) reason=${reason} elapsed=${elapsedMs}ms chars=${text.length} audioChunks=${pending.audioChunksB64.length} tools=${pending.toolCalls.length} tok=${tokensUsed}`,
  );
  return {
    text,
    thoughts: pending.thoughts,
    toolCalls: pending.toolCalls,
    audioChunksB64: pending.audioChunksB64,
    tokensUsed,
  };
}

export function resolvePendingTurnTimeout(params: {
  pending: PendingTurn;
  model: string;
  reason: string;
}): { partial: CompletedPendingTurn | null; errorMessage: string } {
  const { pending, model, reason } = params;
  clearPendingTurnTimers(pending);
  const partialText = resolveTurnText(pending);
  const elapsedMs = Math.round(performance.now() - pending.startedAtMs);
  console.warn(
    `[GeminiLive] Turn timeout (${model}) reason=${reason} elapsed=${elapsedMs}ms chars=${partialText.length} audioChunks=${pending.audioChunksB64.length}`,
  );
  if (partialText) {
    return {
      partial: {
        text: partialText,
        thoughts: [
          ...pending.thoughts,
          `Gemini Live turn finished via ${reason} after ${(elapsedMs / 1000).toFixed(1)}s.`,
        ],
        toolCalls: pending.toolCalls,
        audioChunksB64: pending.audioChunksB64,
        tokensUsed: Math.max(0, pending.latestUsageTokens - pending.baseUsageTokens),
      },
      errorMessage: "",
    };
  }
  return {
    partial: null,
    errorMessage: `Gemini Live (${model}) timed out: ${reason}`,
  };
}

export function createPendingTurnRecord(params: {
  resolve: (value: CompletedPendingTurn) => void;
  reject: (err: Error) => void;
  baseUsageTokens: number;
  idleTimeoutMs: number;
  tools: ToolSpec[];
  compactMode: boolean;
}): PendingTurn {
  return {
    resolve: params.resolve,
    reject: params.reject,
    textChunks: [],
    transcriptMap: new Map(),
    thoughts: [],
    toolCalls: [],
    audioChunksB64: [],
    baseUsageTokens: params.baseUsageTokens,
    latestUsageTokens: params.baseUsageTokens,
    startedAtMs: performance.now(),
    idleTimeoutMs: params.idleTimeoutMs,
    idleTimer: null,
    hardTimer: null,
    drainTimer: null,
    toolMap: new Map(params.tools.map((t) => [t.name, t])),
    compactMode: params.compactMode,
  };
}

export function buildTpmBlockedTurnResult(budget: TpmCanSpendResult, startedMs: number): LlmTurnResult {
  const waitSec = Math.ceil(budget.waitMs / 1000);
  return {
    providerUsed: "local-quant",
    modelUsed: "tpm-governor-fallback",
    text: "",
    thoughts: [
      `65,000 TPM Free-Tier budget guard active (${budget.status.usedTpm.toLocaleString()}/${budget.status.limitTpm.toLocaleString()} TPM, ${budget.status.utilizationPct}%). Next live slot in ~${waitSec}s — routed safely to Local Quant Mode.`,
    ],
    toolCalls: [],
    durationMs: Number((performance.now() - startedMs).toFixed(1)),
    fallbackReason: `TPM Budget Guard (${budget.status.utilizationPct}% of ${budget.status.limitTpm.toLocaleString()} TPM; retry in ~${waitSec}s)`,
    tpmStatus: budget.status,
  };
}

export function buildCompletedLiveTurnResult(params: {
  activeModel: string;
  activeTransport: GeminiLiveTransport;
  activeOutputMode: "text+audio" | "text";
  requestedModelNotice: string | null;
  compactMode: boolean;
  completed: CompletedPendingTurn;
  multimodal?: MultimodalTurnInput;
  actualTokens: number;
  tpmStatus: TpmStatusSnapshot;
  startedMs: number;
}): LlmTurnResult {
  const { completed, multimodal } = params;
  const includeAudio =
    (multimodal?.includeAudioOutput ?? params.activeOutputMode === "text+audio") &&
    completed.audioChunksB64.length > 0;
  const audioWavBase64 = includeAudio ? pcm24kChunksToWavBase64(completed.audioChunksB64) : undefined;
  return {
    providerUsed: "gemini-live",
    modelUsed: `${params.activeModel} (${params.activeTransport})`,
    text: completed.text || (audioWavBase64 ? "[Audio response delivered]" : "Completed live analysis."),
    thoughts: [
      ...(params.requestedModelNotice ? [params.requestedModelNotice] : []),
      ...(params.compactMode ? ["Compact TPM mode active to preserve 65,000 TPM Free-Tier budget."] : []),
      ...completed.thoughts,
    ],
    toolCalls: completed.toolCalls,
    durationMs: Number((performance.now() - params.startedMs).toFixed(1)),
    ...(audioWavBase64 ? { audioWavBase64 } : {}),
    tokensUsed: params.actualTokens,
    tpmStatus: params.tpmStatus,
  };
}

export function buildFallbackLiveTurnResult(params: {
  activeModel: string;
  reason: string;
  startedMs: number;
  tpmStatus: TpmStatusSnapshot;
}): LlmTurnResult {
  return {
    providerUsed: "local-quant",
    modelUsed: "deterministic-fallback",
    text: "",
    thoughts: [`Gemini Live (${params.activeModel}) fell back to Local Quant Engine: ${params.reason}`],
    toolCalls: [],
    durationMs: Number((performance.now() - params.startedMs).toFixed(1)),
    fallbackReason: params.reason,
    tpmStatus: params.tpmStatus,
  };
}

export async function dispatchLiveInteractionsToolCall(params: {
  conn: LiveInteractionsConn;
  event: Record<string, unknown>;
  pendingTurn: PendingTurn | null;
  getTools: () => ToolSpec[];
  isCurrent: () => boolean;
}): Promise<string | null> {
  const { conn, event, pendingTurn, getTools, isCurrent } = params;
  const callId = String(event.call_id ?? event.id ?? randomUUID());
  const name = (typeof event.name === "string" ? event.name : "").replace(LIVE_TURN_HIDDEN_RE, "").trim();
  const args = (event.arguments && typeof event.arguments === "object" ? event.arguments : {}) as Record<string, unknown>;
  const toolMap = pendingTurn?.toolMap ?? new Map(getTools().map((t) => [t.name, t]));
  const out = await executeAndRecordLiveToolCall({
    callId,
    name,
    args,
    toolMap,
    compactMode: Boolean(pendingTurn?.compactMode),
    pendingTurn,
  });
  if (!isCurrent()) return null;
  try {
    await conn.send({ event_type: "function_result", call_id: callId, name, is_error: !out.ok, result: out.trimmed });
    return null;
  } catch (sendErr) {
    return isCurrent() ? (sendErr instanceof Error ? sendErr.message : String(sendErr)) : null;
  }
}

export async function dispatchBidiToolCalls(params: {
  bidiSession: Session;
  functionCalls: Array<{ id?: string; name?: string; args?: Record<string, unknown> }>;
  pendingTurn: PendingTurn | null;
  getTools: () => ToolSpec[];
  onTouch?: () => void;
}): Promise<void> {
  const { bidiSession, functionCalls, pendingTurn, getTools, onTouch } = params;
  const toolMap = pendingTurn?.toolMap ?? new Map(getTools().map((t) => [t.name, t]));
  const functionResponses: Array<{ id: string; name: string; response: Record<string, unknown> }> = [];
  for (const call of functionCalls) {
    const callId = call.id || randomUUID();
    const name = (typeof call.name === "string" ? call.name : "").replace(LIVE_TURN_HIDDEN_RE, "").trim();
    const out = await executeAndRecordLiveToolCall({
      callId,
      name,
      args: call.args ?? {},
      toolMap,
      compactMode: Boolean(pendingTurn?.compactMode),
      pendingTurn,
      onTouch,
    });
    functionResponses.push(buildBidiToolResponseEntry({ callId, name, ...out }));
  }
  if (functionResponses.length > 0) {
    bidiSession.sendToolResponse({ functionResponses });
  }
}

export function buildLiveSessionStatus(params: {
  connected: boolean;
  connecting: boolean;
  provider: LiveSessionStatus["provider"];
  model: LiveSessionStatus["model"];
  requestedModelNotice: string | null;
  transport: GeminiLiveTransport;
  interactionId: string | null;
  voice: string;
  thinkingLevel: GeminiLiveThinkingLevel;
  outputMode: "text+audio" | "text";
  lastActivityAt: string | null;
  lastError: string | null;
  reconnections: number;
  tpmStatus: TpmStatusSnapshot;
  pulseMeta: {
    enabled: boolean;
    intervalSec: number;
    running: boolean;
    pulseCount: number;
    lastPulseAt: string | null;
    lastSymbol: string | null;
  };
}): LiveSessionStatus {
  return {
    connected: params.connected,
    connecting: params.connecting,
    provider: params.provider,
    model: params.model,
    requestedModelNotice: params.requestedModelNotice,
    transport: params.transport,
    interactionId: params.interactionId,
    voice: params.voice,
    thinkingLevel: params.thinkingLevel,
    outputMode: params.outputMode,
    lastActivityAt: params.lastActivityAt,
    lastError: params.lastError,
    reconnections: params.reconnections,
    tpm: params.tpmStatus,
    realtimePulse: {
      ...params.pulseMeta,
      effectiveIntervalSec: params.tpmStatus.recommendedPulseIntervalSec,
    },
  };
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
  if (!created?.id) {
    throw new Error("Live Interactions create() returned no interaction id.");
  }
  params.onInteractionId(created.id);
  const conn = (await params.ai.interactions.connect(
    created.id,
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
  const voice = settings.liveVoice || "Fola";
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
  const rawConn = await params.ai.interactions.connect(
    params.interactionId,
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
