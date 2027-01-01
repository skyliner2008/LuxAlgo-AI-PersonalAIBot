import type { GoogleGenAI, Session } from "@google/genai";
import type { TpmBudgetGovernor } from "./tpm-governor.js";
import {
  LIVE_RECONNECT_MAX_ATTEMPTS,
  computeLiveReconnectDelayMs,
  isTransientLiveNetworkDrop,
  type PendingTurn,
} from "./live-lifecycle.js";
import {
  buildBidiConnectionCallbacks,
  buildCompletedLiveTurnResult,
  buildFallbackLiveTurnResult,
  buildTpmBlockedTurnResult,
  closeBidiSessionSafely,
  createPendingTurnRecord,
  detachLiveConnSafely,
  dispatchBidiToolCalls,
  reconnectLiveInteractions,
  type CompletedPendingTurn,
} from "./live-turn-helpers.js";
import {
  applyBidiServerContent,
  applyLiveInteractionsTurnEvent,
  buildBidiConnectConfig,
  dispatchBidiMultimodal,
  dispatchLiveInteractionsMultimodal,
  type LiveInteractionsConn,
} from "./live-bidi-protocol.js";
import type {
  GeminiLiveThinkingLevel,
  GeminiLiveTransport,
  LlmSettings,
  LlmTurnResult,
  MultimodalTurnInput,
  ToolSpec,
} from "./types.js";

export function scheduleLiveInteractionsReconnect(params: {
  conn: LiveInteractionsConn;
  interactionId: string | null;
  ai: GoogleGenAI | null;
  reconnectAttempts: number;
  isCurrent: () => boolean;
  onDisconnected: () => void;
  onExhausted: (message: string) => void;
  onAttemptScheduled: () => { setTimer: (timer: ReturnType<typeof setTimeout>) => void };
  shouldRunReconnect: () => boolean;
  onReconnected: (nextConn: LiveInteractionsConn) => void;
  onReconnectError: (message: string) => void;
}): void {
  const {
    conn,
    interactionId,
    ai,
    reconnectAttempts,
    isCurrent,
    onDisconnected,
    onExhausted,
    onAttemptScheduled,
    shouldRunReconnect,
    onReconnected,
    onReconnectError,
  } = params;

  detachLiveConnSafely(conn);
  if (!isCurrent()) return;
  onDisconnected();

  if (reconnectAttempts >= LIVE_RECONNECT_MAX_ATTEMPTS || !ai || !interactionId) {
    onExhausted(`Live reconnect exhausted after ${reconnectAttempts}/${LIVE_RECONNECT_MAX_ATTEMPTS} attempt(s).`);
    return;
  }

  const delayMs = computeLiveReconnectDelayMs(reconnectAttempts);
  const { setTimer } = onAttemptScheduled();
  const timer = setTimeout(() => {
    if (!shouldRunReconnect()) return;
    void reconnectLiveInteractions({ ai, interactionId, isCurrent })
      .then((nextConn) => {
        if (!nextConn) return;
        onReconnected(nextConn);
      })
      .catch((reErr) => {
        if (isCurrent()) {
          onReconnectError(reErr instanceof Error ? reErr.message : String(reErr));
        }
      });
  }, delayMs);
  setTimer(timer);
}

export async function runLiveInteractionsEventPump(params: {
  conn: LiveInteractionsConn;
  activeModel: string;
  outputMode: "text+audio" | "text";
  isActiveConn: () => boolean;
  onActivity: () => void;
  onRequiresReconnection: () => void;
  onError: (msg: string) => void;
  onFunctionCall: (event: Record<string, unknown>) => Promise<void>;
  getPendingTurn: () => PendingTurn | null;
  onTouchTurn: (p: PendingTurn) => void;
  onUsageTokens: (p: PendingTurn, totalTokens: number) => void;
  onDrainTurn: (p: PendingTurn, drainMs: number, reason: string) => void;
  onTerminalError: (p: PendingTurn, message: string) => void;
  onPumpFinally: () => void;
}): Promise<void> {
  const {
    conn,
    activeModel,
    outputMode,
    isActiveConn,
    onActivity,
    onRequiresReconnection,
    onError,
    onFunctionCall,
    getPendingTurn,
    onTouchTurn,
    onUsageTokens,
    onDrainTurn,
    onTerminalError,
    onPumpFinally,
  } = params;

  try {
    for await (const raw of conn.receive()) {
      if (!isActiveConn()) break;
      const event = raw as Record<string, unknown>;
      const evType = String(event.event_type ?? "");
      onActivity();

      if (evType === "interaction.requires_reconnection") {
        onRequiresReconnection();
        return;
      }
      if (evType === "error") {
        const errObj = event.error as { code?: string; message?: string } | undefined;
        let fallbackEv = "error";
        if (!errObj?.message) {
          try {
            fallbackEv = JSON.stringify(event) ?? "error";
          } catch {
            fallbackEv = "error";
          }
        }
        const msg = `${errObj?.code ?? "live_error"}: ${errObj?.message ?? fallbackEv}`;
        console.warn(`[GeminiLive] Server error (${activeModel}): ${msg}`);
        onError(msg);
        continue;
      }
      if (evType === "function_call") {
        const pBefore = getPendingTurn();
        if (pBefore) onTouchTurn(pBefore);
        await onFunctionCall(event);
        const pAfter = getPendingTurn();
        if (pAfter) onTouchTurn(pAfter);
        continue;
      }
      const p = getPendingTurn();
      if (!p) continue;
      applyLiveInteractionsTurnEvent({
        evType,
        event,
        pendingTurn: p,
        outputMode,
        onTouch: () => onTouchTurn(p),
        onUsageTokens: (totalTokens) => onUsageTokens(p, totalTokens),
        onDrain: (drainMs, reason) => onDrainTurn(p, drainMs, reason),
        onTerminalError: (message) => {
          console.warn(`[GeminiLive] ${message}`);
          onTerminalError(p, message);
        },
      });
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    console.warn(`[GeminiLive] LiveInteractions event pump error: ${msg}`);
    onError(msg);
    if (isActiveConn() && isTransientLiveNetworkDrop(msg)) {
      onRequiresReconnection();
      return;
    }
  } finally {
    if (isActiveConn()) {
      onPumpFinally();
    }
  }
}

export async function processBidiMessage(params: {
  msg: Record<string, unknown>;
  bidiSession: Session | null;
  pendingTurn: PendingTurn | null;
  outputMode: "text+audio" | "text";
  thinkingLevel: GeminiLiveThinkingLevel;
  getTools: () => ToolSpec[];
  onActivity: () => void;
  onGoAway: () => void;
  onUsageTokens: (p: PendingTurn, totalTokens: number) => void;
  onTouchTurn: (p: PendingTurn) => void;
  onDrainTurn: (p: PendingTurn, drainMs: number, reason: string) => void;
}): Promise<void> {
  const {
    msg,
    bidiSession,
    pendingTurn,
    outputMode,
    thinkingLevel,
    getTools,
    onActivity,
    onGoAway,
    onUsageTokens,
    onTouchTurn,
    onDrainTurn,
  } = params;

  onActivity();
  if (msg.goAway) onGoAway();

  const usageMeta = msg.usageMetadata as { totalTokenCount?: number } | undefined;
  if (
    typeof usageMeta?.totalTokenCount === "number" &&
    Number.isFinite(usageMeta.totalTokenCount) &&
    usageMeta.totalTokenCount > 0 &&
    pendingTurn
  ) {
    onUsageTokens(pendingTurn, usageMeta.totalTokenCount);
  }

  const toolCall = msg.toolCall as {
    functionCalls?: Array<{ id?: string; name?: string; args?: Record<string, unknown> }>;
  } | undefined;
  if (Array.isArray(toolCall?.functionCalls) && toolCall.functionCalls.length > 0 && bidiSession) {
    if (pendingTurn) onTouchTurn(pendingTurn);
    await dispatchBidiToolCalls({
      bidiSession,
      functionCalls: toolCall.functionCalls,
      pendingTurn,
      getTools,
      onTouch: pendingTurn ? () => onTouchTurn(pendingTurn) : undefined,
    });
    if (pendingTurn) onTouchTurn(pendingTurn);
    return;
  }

  const sc = msg.serverContent as Record<string, unknown> | undefined;
  if (!pendingTurn || !sc) return;
  applyBidiServerContent({
    serverContent: sc,
    pendingTurn,
    outputMode,
    thinkingLevel,
    onTouch: () => onTouchTurn(pendingTurn),
    onDrain: (drainMs, reason) => onDrainTurn(pendingTurn, drainMs, reason),
  });
}

export async function executeLiveTurnTask(params: {
  settings: LlmSettings;
  systemInstruction: string;
  prompt: string;
  tools: ToolSpec[];
  multimodal?: MultimodalTurnInput;
  timeoutMs?: number;
  tpm: TpmBudgetGovernor;
  isConnected: () => boolean;
  ensureConnected: (settings: LlmSettings, systemInstruction: string, lang: "en" | "th") => Promise<unknown>;
  getCumulativeSessionTokens: () => number;
  getActiveModel: () => "gemini-live-1" | "gemini-4-live" | "gemini-live-duplex-1";
  getActiveTransport: () => GeminiLiveTransport;
  getActiveOutputMode: () => "text+audio" | "text";
  getRequestedModelNotice: () => string | null;
  getPulseIntervalSec: () => number;
  getLiveConn: () => LiveInteractionsConn | null;
  getBidiSession: () => Session | null;
  setPendingTurn: (p: PendingTurn) => void;
  isPendingTurn: (p: PendingTurn) => boolean;
  onTouchTurn: (p: PendingTurn) => void;
  onTimeoutTurn: (p: PendingTurn, reason: string) => void;
  onEmitStatus: (settings: LlmSettings) => void;
  onError: (reason: string) => void;
  disconnect: () => Promise<void>;
}): Promise<LlmTurnResult> {
  const started = performance.now();
  const { settings, systemInstruction, tools, multimodal, tpm } = params;
  const prompt = typeof params.prompt === "string" ? params.prompt : "";
  tpm.setLimitTpm(
    Number.isFinite(settings.liveTpmLimit) && settings.liveTpmLimit > 0 ? settings.liveTpmLimit : 65_000,
  );

  const estimatedTokens = tpm.estimateTurnTokens({
    text: prompt,
    systemInstruction: params.isConnected() ? undefined : systemInstruction,
    toolCount: params.isConnected() ? 0 : tools.length,
    multimodal,
  });
  const budget = tpm.canSpend(estimatedTokens);
  if (!budget.allowed) {
    return buildTpmBlockedTurnResult(budget, started);
  }

  tpm.record(estimatedTokens, "request");
  let dispatched = false;

  try {
    const lang = multimodal?.lang ?? (/[\u0E00-\u0E7F]/.test(prompt) ? "th" : "en");
    await params.ensureConnected(settings, systemInstruction, lang);

    const idleTimeoutMs =
      params.timeoutMs !== undefined && Number.isFinite(params.timeoutMs) && params.timeoutMs > 0
        ? params.timeoutMs
        : 28_000;
    const maxTurnMs = Math.max(120_000, idleTimeoutMs * 3);
    const baseUsage = params.getCumulativeSessionTokens();

    const turnPromise = new Promise<CompletedPendingTurn>((resolve, reject) => {
      const pending = createPendingTurnRecord({
        resolve,
        reject,
        baseUsageTokens: baseUsage,
        idleTimeoutMs,
        tools,
        compactMode: budget.compactMode,
      });
      pending.hardTimer = setTimeout(() => {
        if (params.isPendingTurn(pending)) {
          params.onTimeoutTurn(pending, `max turn cap (${maxTurnMs / 1000}s)`);
        }
      }, maxTurnMs);
      params.setPendingTurn(pending);
      params.onTouchTurn(pending);
    });

    const liveConn = params.getLiveConn();
    const bidiSession = params.getBidiSession();
    const transport = params.getActiveTransport();
    if (transport === "live-interactions" && liveConn) {
      dispatched = true;
      await dispatchLiveInteractionsMultimodal(liveConn, prompt, multimodal);
    } else if (transport === "bidi-ws" && bidiSession) {
      dispatched = true;
      dispatchBidiMultimodal(bidiSession, prompt, multimodal);
    } else {
      throw new Error("No active Gemini Live connection available.");
    }

    const completed = await turnPromise;
    const actualTokens =
      completed.tokensUsed > 0
        ? completed.tokensUsed
        : estimatedTokens + Math.ceil((completed.text.length || 0) / 3);
    const tpmStatus = tpm.reconcile(estimatedTokens, actualTokens);
    params.onEmitStatus(settings);
    return buildCompletedLiveTurnResult({
      activeModel: params.getActiveModel(),
      activeTransport: transport,
      activeOutputMode: params.getActiveOutputMode(),
      requestedModelNotice: params.getRequestedModelNotice(),
      compactMode: budget.compactMode,
      completed,
      multimodal,
      actualTokens,
      tpmStatus,
      startedMs: started,
    });
  } catch (err) {
    if (!dispatched) {
      tpm.reconcile(estimatedTokens, 0);
    }
    const reason = err instanceof Error ? err.message : String(err);
    params.onError(reason);
    await params.disconnect().catch(() => {});
    return buildFallbackLiveTurnResult({
      activeModel: params.getActiveModel(),
      reason,
      startedMs: started,
      tpmStatus: tpm.getStatus(params.getPulseIntervalSec()),
    });
  }
}

export async function connectBidiGenerateContentSession(params: {
  ai: GoogleGenAI;
  activeModel: string;
  systemInstruction: string;
  tools: ToolSpec[];
  thinkingLevel: GeminiLiveThinkingLevel;
  voice: string;
  outputMode: "text+audio" | "text";
  isCurrent: (openedSession: Session | null) => boolean;
  onMessage: (msg: Record<string, unknown>) => void;
  onError: (msg: string) => void;
  onClose: () => void;
}): Promise<Session | null> {
  const config = buildBidiConnectConfig({
    systemInstruction: params.systemInstruction,
    tools: params.tools,
    thinkingLevel: params.thinkingLevel,
    voice: params.voice,
    outputMode: params.outputMode,
  });

  let openedSession: Session | null = null;
  const session = await params.ai.live.connect({
    model: params.activeModel,
    config: config as Parameters<typeof params.ai.live.connect>[0]["config"],
    callbacks: buildBidiConnectionCallbacks({
      activeModel: params.activeModel,
      isCurrent: () => params.isCurrent(openedSession),
      onMessage: params.onMessage,
      onError: params.onError,
      onClose: params.onClose,
    }),
  });

  openedSession = session;
  if (!params.isCurrent(openedSession)) {
    closeBidiSessionSafely(session);
    return null;
  }
  return session;
}
