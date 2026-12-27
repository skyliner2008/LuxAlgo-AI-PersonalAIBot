import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import type { PriceAlert, PriceTick, TerminalWsEvent, Timeframe } from "@luxalgo-ai/shared";
import { resolveGlobalHotkey } from "./commandPalette";
import type { GlobalAppState, LiveInsightView, LiveSessionStatusView } from "./types";
import { computeWsBackoffMs, isWsFeedStale } from "./wsReconnect";

/**
 * Unified real-time WebSocket (/ws) hook with exponential backoff,
 * stale-feed watchdog (60s), heartbeat ping (25s), and reconnect resync.
 */
export function useTerminalLiveStream(params: {
  setState: Dispatch<SetStateAction<GlobalAppState | null>>;
  setLatestTick: Dispatch<SetStateAction<PriceTick | null>>;
  scheduleRefresh: () => void;
  pushToast: (kind: "ok" | "warn" | "err", msg: string) => void;
  refreshDiagnostics: () => Promise<void>;
}): { wsConnected: boolean } {
  const { setState, setLatestTick, scheduleRefresh, pushToast, refreshDiagnostics } = params;
  const [wsConnected, setWsConnected] = useState(false);

  useEffect(() => {
    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let heartbeatTimer: ReturnType<typeof setInterval> | null = null;
    let disposed = false;
    let reconnectAttempt = 0;
    let everConnected = false;
    let lastMessageAtMs = 0;

    const clearTimers = () => {
      if (reconnectTimer) {
        clearTimeout(reconnectTimer);
        reconnectTimer = null;
      }
      if (heartbeatTimer) {
        clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
    };

    const scheduleReconnect = () => {
      if (disposed || reconnectTimer) return;
      const delayMs = computeWsBackoffMs(reconnectAttempt);
      reconnectAttempt += 1;
      reconnectTimer = setTimeout(() => {
        reconnectTimer = null;
        connect();
      }, delayMs);
    };

    const connect = () => {
      if (disposed) return;
      const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
      ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      const activeWs = ws;
      ws.onopen = () => {
        if (disposed) return;
        const isReconnect = everConnected;
        everConnected = true;
        reconnectAttempt = 0;
        lastMessageAtMs = Date.now();
        setWsConnected(true);
        // Resync missed ticks/fills/alerts after any disconnect
        if (isReconnect) {
          scheduleRefresh();
          void refreshDiagnostics();
        }
        if (heartbeatTimer) clearInterval(heartbeatTimer);
        heartbeatTimer = setInterval(() => {
          if (disposed || activeWs.readyState !== WebSocket.OPEN) return;
          if (isWsFeedStale(lastMessageAtMs, Date.now(), 60_000)) {
            activeWs.close();
            return;
          }
          try {
            activeWs.send(JSON.stringify({ type: "ping", at: Date.now() }));
          } catch {
            activeWs.close();
          }
        }, 25_000);
      };
      ws.onclose = () => {
        if (heartbeatTimer) {
          clearInterval(heartbeatTimer);
          heartbeatTimer = null;
        }
        setWsConnected(false);
        scheduleReconnect();
      };
      ws.onerror = () => {
        // Trigger clean close -> exponential reconnect path
        if (activeWs.readyState === WebSocket.OPEN || activeWs.readyState === WebSocket.CONNECTING) {
          activeWs.close();
        }
      };
      ws.onmessage = (ev) => {
        lastMessageAtMs = Date.now();
        try {
          const msg = JSON.parse(String(ev.data)) as TerminalWsEvent | { type: "pong" };
          if (msg.type === "pong") return;
          if (msg.type === "tick") {
            const tick = msg.payload as PriceTick;
            setLatestTick(tick);
          } else if (
            msg.type === "fill" ||
            msg.type === "execution_update" ||
            msg.type === "journal_update" ||
            msg.type === "kill_switch" ||
            msg.type === "decision_mark" ||
            msg.type === "mode_changed"
          ) {
            scheduleRefresh();
          } else if (msg.type === "risk_update") {
            setState((prev) =>
              prev ? { ...prev, risk: { ...prev.risk, hud: msg.payload as GlobalAppState["risk"]["hud"] } } : prev,
            );
          } else if (msg.type === "pine_signal") {
            const sig = msg.payload as { action: string; symbol: string; message: string };
            pushToast("ok", `PineTS Signal: ${sig.action.toUpperCase()} ${sig.symbol}`);
            scheduleRefresh();
          } else if (msg.type === "alerts_update") {
            scheduleRefresh();
          } else if (msg.type === "alert_triggered") {
            const alert = msg.payload as PriceAlert;
            const dec = alert.targetPrice < 10 ? 5 : 2;
            const op = alert.condition === "above" ? ">=" : "<=";
            const suffix = alert.note ? ` · ${alert.note}` : "";
            pushToast("warn", `🔔 ${alert.symbol} ${op} ${alert.targetPrice.toFixed(dec)}${suffix}`);
            scheduleRefresh();
          } else if (msg.type === "live_status") {
            setState((prev) =>
              prev && prev.agents
                ? {
                    ...prev,
                    agents: {
                      ...prev.agents,
                      liveStatus: msg.payload as LiveSessionStatusView,
                    },
                  }
                : prev,
            );
          } else if (msg.type === "live_insight") {
            const insight = msg.payload as LiveInsightView;
            setState((prev) =>
              prev && prev.agents
                ? {
                    ...prev,
                    agents: {
                      ...prev.agents,
                      liveInsights: [insight, ...(prev.agents.liveInsights ?? []).slice(0, 19)],
                    },
                  }
                : prev,
            );
          }
        } catch {
          // ignore malformed event
        }
      };
    };

    connect();
    return () => {
      disposed = true;
      clearTimers();
      ws?.close();
    };
  }, [scheduleRefresh, pushToast, refreshDiagnostics, setLatestTick, setState]);

  return { wsConnected };
}

/**
 * Global keyboard shortcuts (Ctrl+K / Cmd+K palette, 1-6 timeframes, D diagnostics, A alerts, ? guide).
 */
export function useGlobalTerminalHotkeys(params: {
  paletteOpen: boolean;
  modalBlocking: boolean;
  onTogglePalette: () => void;
  onSelectTimeframe: (tf: Timeframe) => void;
  onOpenDiagnostics: () => void;
  onOpenAlerts: () => void;
  onOpenShortcuts: () => void;
}): void {
  const {
    paletteOpen,
    modalBlocking,
    onTogglePalette,
    onSelectTimeframe,
    onOpenDiagnostics,
    onOpenAlerts,
    onOpenShortcuts,
  } = params;

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      const action = resolveGlobalHotkey(
        {
          key: ev.key,
          ctrlKey: ev.ctrlKey,
          metaKey: ev.metaKey,
          altKey: ev.altKey,
          shiftKey: ev.shiftKey,
          target: ev.target as { tagName?: string; isContentEditable?: boolean } | null,
        },
        {
          paletteOpen,
          modalBlocking,
        },
      );
      if (!action) return;
      if (action.kind === "toggle_palette") {
        ev.preventDefault();
        onTogglePalette();
      } else if (action.kind === "timeframe") {
        ev.preventDefault();
        onSelectTimeframe(action.timeframe);
      } else if (action.kind === "open_diagnostics") {
        ev.preventDefault();
        onOpenDiagnostics();
      } else if (action.kind === "open_alerts") {
        ev.preventDefault();
        onOpenAlerts();
      } else if (action.kind === "open_shortcuts") {
        ev.preventDefault();
        onOpenShortcuts();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [modalBlocking, onOpenAlerts, onOpenDiagnostics, onOpenShortcuts, onSelectTimeframe, onTogglePalette, paletteOpen]);
}
