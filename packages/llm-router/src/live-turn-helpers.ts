/**
 * Stateless turn/session/audio helpers extracted from `packages/llm-router/src/live-engine.ts`
 * (Wave 72, Cycle 419) so `live-engine.ts` stays comfortably `< 680` lines with zero API changes.
 */
import { randomUUID } from "node:crypto";
import type { Session } from "@google/genai";
import { pcm24kChunksToWavBase64 } from "./pcm-wav.js";
import type { TpmBudgetGovernor } from "./tpm-governor.js";
import {
  clearPendingTurnTimers,
  resolveTurnText,
  type PendingTurn,
} from "./live-lifecycle.js";
import {
  buildBidiToolResponseEntry,
  executeAndRecordLiveToolCall,
  type LiveInteractionsConn,
} from "./live-bidi-protocol.js";
import { LIVE_TURN_HIDDEN_RE } from "./live-turn-connect.js";
import type {
  GeminiLiveThinkingLevel,
  GeminiLiveTransport,
  LiveSessionStatus,
  LlmTurnResult,
  MultimodalTurnInput,
  ToolCallTrace,
  ToolSpec,
} from "./types.js";

export {
  buildBidiConnectionCallbacks,
  buildLiveSettingsHash,
  closeBidiSessionSafely,
  createAndConnectLiveInteractions,
  detachLiveConnSafely,
  reconnectLiveInteractions,
  resolveLiveConnectTargets,
} from "./live-turn-connect.js";

export type TpmCanSpendResult = ReturnType<TpmBudgetGovernor["canSpend"]>;
export type TpmStatusSnapshot = ReturnType<TpmBudgetGovernor["getStatus"]>;

export interface CompletedPendingTurn {
  text: string;
  thoughts: string[];
  toolCalls: ToolCallTrace[];
  audioChunksB64: string[];
  tokensUsed: number;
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
  const rawTokDelta = pending.latestUsageTokens - pending.baseUsageTokens;
  const tokensUsed = Number.isFinite(rawTokDelta) && rawTokDelta > 0 ? rawTokDelta : 0;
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
        tokensUsed:
          Number.isFinite(pending.latestUsageTokens - pending.baseUsageTokens) &&
          pending.latestUsageTokens > pending.baseUsageTokens
            ? pending.latestUsageTokens - pending.baseUsageTokens
            : 0,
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
    toolMap: new Map(
      (Array.isArray(params.tools) ? params.tools : [])
        .filter((t) => t && typeof t.name === "string" && t.name.length > 0)
        .map((t) => [t.name, t]),
    ),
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
  const rawCallId = typeof event.call_id === "string" ? event.call_id : typeof event.id === "string" ? event.id : "";
  const callId = rawCallId.replace(LIVE_TURN_HIDDEN_RE, "").trim() || randomUUID();
  const name = (typeof event.name === "string" ? event.name : "").replace(LIVE_TURN_HIDDEN_RE, "").trim();
  const args = (
    event.arguments && typeof event.arguments === "object" && !Array.isArray(event.arguments)
      ? event.arguments
      : {}
  ) as Record<string, unknown>;
  const toolList = getTools();
  const toolMap = pendingTurn?.toolMap ?? new Map((Array.isArray(toolList) ? toolList : []).map((t) => [t.name, t]));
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
  const toolList = getTools();
  const toolMap = pendingTurn?.toolMap ?? new Map((Array.isArray(toolList) ? toolList : []).map((t) => [t.name, t]));
  const functionResponses: Array<{ id: string; name: string; response: Record<string, unknown> }> = [];
  if (Array.isArray(functionCalls)) {
    for (const call of functionCalls) {
      const callId = (typeof call.id === "string" ? call.id : "").replace(LIVE_TURN_HIDDEN_RE, "").trim() || randomUUID();
      const name = (typeof call.name === "string" ? call.name : "").replace(LIVE_TURN_HIDDEN_RE, "").trim();
      const out = await executeAndRecordLiveToolCall({
        callId,
        name,
        args: call.args && typeof call.args === "object" && !Array.isArray(call.args) ? call.args : {},
        toolMap,
        compactMode: Boolean(pendingTurn?.compactMode),
        pendingTurn,
        onTouch,
      });
      functionResponses.push(buildBidiToolResponseEntry({ callId, name, ...out }));
    }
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
