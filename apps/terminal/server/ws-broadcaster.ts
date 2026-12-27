import type { TerminalWsEvent } from "@luxalgo-ai/shared";

export const DEFAULT_TICK_COALESCE_MS = 50;
export const DEFAULT_MAX_BUFFERED_BYTES = 256 * 1024;
export const DEFAULT_PENDING_TICK_CAP = 256;

export interface WsClientLike {
  readonly readyState: number;
  readonly OPEN: number;
  readonly bufferedAmount: number;
  send(data: string): void;
  ping(): void;
  terminate(): void;
  close(): void;
}

export interface WsBroadcasterStats {
  activeClients: number;
  coalescedTicks: number;
  flushedTicks: number;
  droppedTicks: number;
  slowClientsPruned: number;
  deadClientsPruned: number;
  sendErrors: number;
  pendingTickQueue: number;
  hasFlushTimer: boolean;
}

export interface WsBroadcasterOptions {
  coalesceMs?: number;
  maxBufferedBytes?: number;
  maxPendingTicks?: number;
}

function safeTerminate(ws: WsClientLike): void {
  try {
    ws.terminate();
  } catch {
    // ignore already-closed socket termination errors
  }
}

function extractTickSymbol(event: TerminalWsEvent): string {
  const payload = event.payload as { symbol?: unknown } | null | undefined;
  if (payload && typeof payload.symbol === "string" && payload.symbol.trim().length > 0) {
    return payload.symbol.trim().toUpperCase();
  }
  return "__GLOBAL__";
}

/**
 * Bounded WebSocket broadcast hub with:
 * - Per-symbol tick burst coalescing (`50ms` default -> max `20` frames/sec per symbol, latest price wins)
 * - Bounded pending tick queue (`256` symbols max) preventing memory growth under symbol floods
 * - Per-socket backpressure pruning (`bufferedAmount > 256 KB`) for slow/stalled clients
 * - Immediate dead/error socket pruning and ping/pong heartbeat watchdog sweep
 * - Immediate (un-coalesced) delivery for critical events (`fill`, `kill_switch`, `execution_update`, etc.)
 */
export function createWsBroadcaster(options: WsBroadcasterOptions = {}) {
  const coalesceMs =
    typeof options.coalesceMs === "number" && Number.isFinite(options.coalesceMs) && options.coalesceMs >= 0
      ? options.coalesceMs
      : DEFAULT_TICK_COALESCE_MS;
  const maxBufferedBytes =
    typeof options.maxBufferedBytes === "number" && Number.isFinite(options.maxBufferedBytes) && options.maxBufferedBytes > 0
      ? options.maxBufferedBytes
      : DEFAULT_MAX_BUFFERED_BYTES;
  const maxPendingTicks =
    typeof options.maxPendingTicks === "number" && Number.isFinite(options.maxPendingTicks) && options.maxPendingTicks >= 1
      ? Math.floor(options.maxPendingTicks)
      : DEFAULT_PENDING_TICK_CAP;

  const clients = new Set<WsClientLike>();
  const aliveFlags = new WeakMap<WsClientLike, boolean>();
  const pendingTicks = new Map<string, TerminalWsEvent>();
  let flushTimer: ReturnType<typeof setTimeout> | null = null;

  let coalescedTicks = 0;
  let flushedTicks = 0;
  let droppedTicks = 0;
  let slowClientsPruned = 0;
  let deadClientsPruned = 0;
  let sendErrors = 0;

  const broadcast = (event: TerminalWsEvent): void => {
    if (clients.size === 0) return;
    const raw = JSON.stringify(event);
    for (const ws of [...clients]) {
      if (ws.readyState !== ws.OPEN) {
        clients.delete(ws);
        deadClientsPruned += 1;
        continue;
      }
      if (ws.bufferedAmount > maxBufferedBytes) {
        clients.delete(ws);
        slowClientsPruned += 1;
        safeTerminate(ws);
        continue;
      }
      try {
        ws.send(raw);
      } catch {
        clients.delete(ws);
        sendErrors += 1;
        safeTerminate(ws);
      }
    }
  };

  const flushTicks = (): number => {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    if (pendingTicks.size === 0) return 0;
    const batch = [...pendingTicks.values()];
    pendingTicks.clear();
    for (const evt of batch) {
      broadcast(evt);
      flushedTicks += 1;
    }
    return batch.length;
  };

  const enqueueTick = (event: TerminalWsEvent): void => {
    if (clients.size === 0) return;
    const key = extractTickSymbol(event);
    if (pendingTicks.has(key)) {
      pendingTicks.delete(key);
      coalescedTicks += 1;
    } else if (pendingTicks.size >= maxPendingTicks) {
      const oldestKey = pendingTicks.keys().next().value;
      if (oldestKey !== undefined) {
        pendingTicks.delete(oldestKey);
        droppedTicks += 1;
      }
    }
    pendingTicks.set(key, event);
    if (coalesceMs === 0) {
      flushTicks();
      return;
    }
    if (!flushTimer) {
      flushTimer = setTimeout(() => {
        flushTicks();
      }, coalesceMs);
      if (typeof flushTimer.unref === "function") {
        flushTimer.unref();
      }
    }
  };

  const addClient = (ws: WsClientLike): void => {
    clients.add(ws);
    aliveFlags.set(ws, true);
  };

  const removeClient = (ws: WsClientLike): void => {
    clients.delete(ws);
  };

  const markAlive = (ws: WsClientLike): void => {
    aliveFlags.set(ws, true);
  };

  const sweepHeartbeats = (): void => {
    for (const ws of [...clients]) {
      if (aliveFlags.get(ws) === false || ws.readyState !== ws.OPEN) {
        clients.delete(ws);
        deadClientsPruned += 1;
        safeTerminate(ws);
        continue;
      }
      aliveFlags.set(ws, false);
      try {
        ws.ping();
      } catch {
        clients.delete(ws);
        deadClientsPruned += 1;
        safeTerminate(ws);
      }
    }
  };

  const closeAll = (): void => {
    if (flushTimer) {
      clearTimeout(flushTimer);
      flushTimer = null;
    }
    pendingTicks.clear();
    for (const ws of [...clients]) {
      try {
        ws.close();
      } catch {
        // ignore close errors on shutdown
      }
    }
    clients.clear();
  };

  const getStats = (): WsBroadcasterStats => ({
    activeClients: clients.size,
    coalescedTicks,
    flushedTicks,
    droppedTicks,
    slowClientsPruned,
    deadClientsPruned,
    sendErrors,
    pendingTickQueue: pendingTicks.size,
    hasFlushTimer: flushTimer !== null,
  });

  return {
    addClient,
    removeClient,
    markAlive,
    broadcast,
    enqueueTick,
    flushTicks,
    sweepHeartbeats,
    closeAll,
    getStats,
  };
}
