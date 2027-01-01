import type { GoogleGenAI, Session } from "@google/genai";
import {
  clearPendingTurnTimers,
  type PendingTurn,
} from "./live-lifecycle.js";
import {
  createAndConnectLiveInteractions,
  dispatchLiveInteractionsToolCall,
  resolvePendingTurnCompletion,
  resolvePendingTurnTimeout,
} from "./live-turn-helpers.js";
import type { LiveInteractionsConn } from "./live-bidi-protocol.js";
import {
  connectBidiGenerateContentSession,
  processBidiMessage,
  runLiveInteractionsEventPump,
  scheduleLiveInteractionsReconnect,
} from "./live-event-pump.js";
import type {
  GeminiLiveThinkingLevel,
  GeminiLiveTransport,
  ToolSpec,
} from "./types.js";

/**
 * Callback host surface for transport & pending-turn adapters extracted from
 * `GeminiLiveSessionManager` (`live-engine.ts`, Wave 99 Cycle 559) — strict acyclic DAG.
 */
export interface LiveEngineHost {
  getAi(): GoogleGenAI | null;
  getActiveModel(): "gemini-live-1" | "gemini-4-live" | "gemini-live-duplex-1";
  getActiveTransport(): GeminiLiveTransport;
  getActiveVoice(): string;
  getActiveThinking(): GeminiLiveThinkingLevel;
  getActiveOutputMode(): "text+audio" | "text";
  getSessionEpoch(): number;
  getInteractionId(): string | null;
  setInteractionId(id: string | null): void;
  getLiveConn(): LiveInteractionsConn | null;
  setLiveConn(conn: LiveInteractionsConn | null): void;
  getBidiSession(): Session | null;
  setBidiSession(session: Session | null): void;
  setConnected(connected: boolean): void;
  setLastActivityAt(iso: string): void;
  setLastError(err: string | null): void;
  recordCumulativeTokens(totalTokens: number): void;
  incrementReconnections(): void;
  getReconnectAttempts(): number;
  setReconnectAttempts(n: number): void;
  clearReconnectTimer(): void;
  setReconnectTimer(timer: ReturnType<typeof setTimeout> | null): void;
  getPendingTurn(): PendingTurn | null;
  setPendingTurn(p: PendingTurn | null): void;
  getTools(): ToolSpec[];
  emitStatus(): void;
}

export function rejectHostPendingTurn(host: LiveEngineHost, message: string): void {
  const p = host.getPendingTurn();
  if (!p) return;
  host.setPendingTurn(null);
  clearPendingTurnTimers(p);
  p.reject(new Error(message));
}

export function finishHostPendingTurn(host: LiveEngineHost, p: PendingTurn, reason = "complete"): void {
  if (host.getPendingTurn() === p) host.setPendingTurn(null);
  p.resolve(
    resolvePendingTurnCompletion({
      pending: p,
      model: host.getActiveModel(),
      transport: host.getActiveTransport(),
      reason,
    }),
  );
}

export function handleHostPendingTurnTimeout(host: LiveEngineHost, p: PendingTurn, reason: string): void {
  if (host.getPendingTurn() !== p) return;
  host.setPendingTurn(null);
  const outcome = resolvePendingTurnTimeout({ pending: p, model: host.getActiveModel(), reason });
  if (outcome.partial) {
    p.resolve(outcome.partial);
  } else {
    p.reject(new Error(outcome.errorMessage));
  }
}

export function touchHostPendingTurn(host: LiveEngineHost, p: PendingTurn): void {
  if (host.getPendingTurn() !== p) return;
  if (p.drainTimer) {
    clearTimeout(p.drainTimer);
    p.drainTimer = null;
  }
  if (p.idleTimer) clearTimeout(p.idleTimer);
  const safeIdleMs = Number.isFinite(p.idleTimeoutMs) && p.idleTimeoutMs > 0 ? p.idleTimeoutMs : 15_000;
  p.idleTimer = setTimeout(() => {
    if (host.getPendingTurn() === p) {
      handleHostPendingTurnTimeout(host, p, `inactivity stall (${safeIdleMs / 1000}s)`);
    }
  }, safeIdleMs);
}

export function scheduleHostPendingTurnDrain(
  host: LiveEngineHost,
  p: PendingTurn,
  drainMs: number,
  reason: string,
): void {
  if (host.getPendingTurn() !== p) return;
  if (p.drainTimer) clearTimeout(p.drainTimer);
  const safeDrainMs = Number.isFinite(drainMs) && drainMs >= 0 ? drainMs : 0;
  p.drainTimer = setTimeout(() => {
    if (host.getPendingTurn() === p) {
      finishHostPendingTurn(host, p, reason);
    }
  }, safeDrainMs);
}

export async function openHostLiveInteractionsWs(
  host: LiveEngineHost,
  systemInstruction: string,
  lang: "en" | "th",
  epoch: number,
): Promise<void> {
  const ai = host.getAi();
  if (!ai) throw new Error("GoogleGenAI client not initialized");
  const conn = await createAndConnectLiveInteractions({
    ai,
    model: host.getActiveModel() === "gemini-4-live" ? "gemini-4-live" : "gemini-live-1",
    systemInstruction,
    tools: host.getTools(),
    thinkingLevel: host.getActiveThinking(),
    voice: host.getActiveVoice(),
    lang,
    isCurrent: () => host.getSessionEpoch() === epoch,
    onInteractionId: (id) => {
      host.setInteractionId(id);
    },
  });
  if (!conn) return;
  host.setLiveConn(conn);
  void pumpHostLiveInteractionsEvents(host, conn, epoch);
}

function scheduleHostLiveReconnect(host: LiveEngineHost, conn: LiveInteractionsConn, epoch: number): void {
  const prevId = host.getInteractionId();
  scheduleLiveInteractionsReconnect({
    conn,
    interactionId: prevId,
    ai: host.getAi(),
    reconnectAttempts: host.getReconnectAttempts(),
    isCurrent: () => host.getSessionEpoch() === epoch,
    onDisconnected: () => {
      host.setLiveConn(null);
      host.setConnected(false);
    },
    onExhausted: (message) => {
      host.setLastError(message);
      host.emitStatus();
    },
    onAttemptScheduled: () => {
      host.setReconnectAttempts(host.getReconnectAttempts() + 1);
      host.incrementReconnections();
      host.clearReconnectTimer();
      return {
        setTimer: (timer) => {
          host.setReconnectTimer(timer);
          host.emitStatus();
        },
      };
    },
    shouldRunReconnect: () => {
      host.setReconnectTimer(null);
      return host.getSessionEpoch() === epoch && host.getLiveConn() === null && Boolean(host.getAi()) && Boolean(prevId);
    },
    onReconnected: (nextConn) => {
      host.setLiveConn(nextConn);
      host.setConnected(true);
      host.setReconnectAttempts(0);
      host.emitStatus();
      void pumpHostLiveInteractionsEvents(host, nextConn, epoch);
    },
    onReconnectError: (message) => {
      host.setLastError(message);
      host.setConnected(false);
      host.emitStatus();
    },
  });
}

async function pumpHostLiveInteractionsEvents(
  host: LiveEngineHost,
  conn: LiveInteractionsConn,
  epoch: number,
): Promise<void> {
  await runLiveInteractionsEventPump({
    conn,
    activeModel: host.getActiveModel(),
    outputMode: host.getActiveOutputMode(),
    isActiveConn: () => host.getLiveConn() === conn && host.getSessionEpoch() === epoch,
    onActivity: () => {
      host.setLastActivityAt(new Date().toISOString());
    },
    onRequiresReconnection: () => scheduleHostLiveReconnect(host, conn, epoch),
    onError: (msg) => {
      host.setLastError(msg);
      rejectHostPendingTurn(host, msg);
    },
    onFunctionCall: async (event) => {
      const err = await dispatchLiveInteractionsToolCall({
        conn,
        event,
        pendingTurn: host.getPendingTurn(),
        getTools: () => host.getTools(),
        isCurrent: () => host.getLiveConn() === conn && host.getSessionEpoch() === epoch,
      });
      if (err && host.getSessionEpoch() === epoch) host.setLastError(err);
    },
    getPendingTurn: () => host.getPendingTurn(),
    onTouchTurn: (p) => touchHostPendingTurn(host, p),
    onUsageTokens: (p, totalTokens) => {
      if (Number.isFinite(totalTokens) && totalTokens >= 0) {
        p.latestUsageTokens = totalTokens;
        host.recordCumulativeTokens(totalTokens);
      }
    },
    onDrainTurn: (p, drainMs, reason) => scheduleHostPendingTurnDrain(host, p, drainMs, reason),
    onTerminalError: (p, message) => {
      if (host.getPendingTurn() === p) {
        host.setPendingTurn(null);
        clearPendingTurnTimers(p);
        p.reject(new Error(message));
      }
    },
    onPumpFinally: () => {
      host.setConnected(false);
      host.setLiveConn(null);
      host.emitStatus();
    },
  });
}

export async function openHostBidiGenerateContentWs(
  host: LiveEngineHost,
  systemInstruction: string,
  epoch: number,
): Promise<void> {
  const ai = host.getAi();
  if (!ai) throw new Error("GoogleGenAI client not initialized");
  const session = await connectBidiGenerateContentSession({
    ai,
    activeModel: host.getActiveModel(),
    systemInstruction,
    tools: host.getTools(),
    thinkingLevel: host.getActiveThinking(),
    voice: host.getActiveVoice(),
    outputMode: host.getActiveOutputMode(),
    isCurrent: (opened) => host.getSessionEpoch() === epoch && (!opened || host.getBidiSession() === opened),
    onMessage: (msg) =>
      void processBidiMessage({
        msg,
        bidiSession: host.getBidiSession(),
        pendingTurn: host.getPendingTurn(),
        outputMode: host.getActiveOutputMode(),
        thinkingLevel: host.getActiveThinking(),
        getTools: () => host.getTools(),
        onActivity: () => {
          host.setLastActivityAt(new Date().toISOString());
        },
        onGoAway: () => {
          host.incrementReconnections();
          host.setConnected(false);
        },
        onUsageTokens: (p, totalTokens) => {
          if (Number.isFinite(totalTokens) && totalTokens >= 0) {
            p.latestUsageTokens = totalTokens;
            host.recordCumulativeTokens(totalTokens);
          }
        },
        onTouchTurn: (p) => touchHostPendingTurn(host, p),
        onDrainTurn: (p, drainMs, reason) => scheduleHostPendingTurnDrain(host, p, drainMs, reason),
      }),
    onError: (msg) => {
      host.setLastError(msg);
      rejectHostPendingTurn(host, msg);
    },
    onClose: () => {
      host.setConnected(false);
      host.setBidiSession(null);
      const p = host.getPendingTurn();
      if (p) {
        host.setPendingTurn(null);
        clearPendingTurnTimers(p);
        if (p.textChunks.length > 0 || p.transcriptMap.size > 0) finishHostPendingTurn(host, p, "bidi-close-partial");
        else p.reject(new Error("BidiGenerateContent WebSocket closed before turn completion."));
      }
      host.emitStatus();
    },
  });
  if (!session) return;
  host.setBidiSession(session);
  host.setInteractionId(`bidi:${host.getActiveModel()}`);
}
