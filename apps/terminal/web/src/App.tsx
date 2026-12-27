import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Activity,
  Award,
  BookOpen,
  Bot,
  CandlestickChart,
  Command,
  Globe,
  Radar,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Sliders,
  Sparkles,
  Zap,
} from "lucide-react";
import type { AutonomyMode, FeedMode, PriceTick, TerminalWsEvent, Timeframe } from "@luxalgo-ai/shared";
import { computeWsBackoffMs, isWsFeedStale } from "./wsReconnect";
import { api } from "./api";
import { resolveGlobalHotkey, type PaletteCommandItem } from "./commandPalette";
import { AiCommandDrawer } from "./components/AiCommandDrawer";
import { TerminalTab } from "./components/TerminalTab";
import { summarizeEngineHealth } from "./diagnostics";
import { useI18n } from "./i18n";
import type { GlobalAppState, SystemDiagnosticsView, WorkspaceTab } from "./types";

const AlertsPanelModal = lazy(() =>
  import("./components/AlertsPanelModal").then((m) => ({ default: m.AlertsPanelModal })),
);
const CommandPaletteModal = lazy(() =>
  import("./components/CommandPaletteModal").then((m) => ({ default: m.CommandPaletteModal })),
);
const AgentsTab = lazy(() => import("./components/AgentsTab").then((m) => ({ default: m.AgentsTab })));
const ExecutionTab = lazy(() => import("./components/ExecutionTab").then((m) => ({ default: m.ExecutionTab })));
const IntelligenceTab = lazy(() =>
  import("./components/IntelligenceTab").then((m) => ({ default: m.IntelligenceTab })),
);
const JournalTab = lazy(() => import("./components/JournalTab").then((m) => ({ default: m.JournalTab })));
const RiskTab = lazy(() => import("./components/RiskTab").then((m) => ({ default: m.RiskTab })));
const SystemDiagnosticsModal = lazy(() =>
  import("./components/SystemDiagnosticsModal").then((m) => ({ default: m.SystemDiagnosticsModal })),
);
const ShortcutsHelpModal = lazy(() =>
  import("./components/ShortcutsHelpModal").then((m) => ({ default: m.ShortcutsHelpModal })),
);
const TradingViewSearchModal = lazy(() =>
  import("./components/TradingViewSearchModal").then((m) => ({ default: m.TradingViewSearchModal })),
);
const WorkspaceBackupModal = lazy(() =>
  import("./components/WorkspaceBackupModal").then((m) => ({ default: m.WorkspaceBackupModal })),
);

interface ToastItem {
  id: string;
  kind: "ok" | "warn" | "err";
  msg: string;
}

export function App() {
  const { lang, setLang, t } = useI18n();
  const [state, setState] = useState<GlobalAppState | null>(null);
  const [activeTab, setActiveTab] = useState<WorkspaceTab>("terminal");
  const [aiDrawerOpen, setAiDrawerOpen] = useState(false);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [tvSearchOpen, setTvSearchOpen] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [backupOpen, setBackupOpen] = useState(false);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [quickOrderOpen, setQuickOrderOpen] = useState(false);
  const [diagnostics, setDiagnostics] = useState<SystemDiagnosticsView | null>(null);
  const [diagnosticsLoading, setDiagnosticsLoading] = useState(false);
  const [diagnosticsError, setDiagnosticsError] = useState<string | null>(null);
  const [latestTick, setLatestTick] = useState<PriceTick | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const [bootError, setBootError] = useState<string | null>(null);
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const selectionSeqRef = useRef(0);

  const pushToast = useCallback((kind: "ok" | "warn" | "err", msg: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, kind, msg }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const refreshState = useCallback(async () => {
    try {
      const data = await api.getState();
      setState(data);
      setBootError(null);
    } catch (e) {
      setBootError(e instanceof Error ? e.message : String(e));
    }
  }, []);

  const scheduleRefresh = useCallback(() => {
    if (refreshTimerRef.current) return;
    refreshTimerRef.current = setTimeout(() => {
      refreshTimerRef.current = null;
      void refreshState();
    }, 250);
  }, [refreshState]);

  const refreshDiagnostics = useCallback(async () => {
    setDiagnosticsLoading(true);
    try {
      const data = await api.getSystemDiagnostics();
      setDiagnostics(data);
      setDiagnosticsError(null);
    } catch (e) {
      setDiagnosticsError(e instanceof Error ? e.message : String(e));
    } finally {
      setDiagnosticsLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshState();
  }, [refreshState]);

  useEffect(() => {
    void refreshDiagnostics();
    const timer = setInterval(() => {
      void refreshDiagnostics();
    }, 30_000);
    return () => clearInterval(timer);
  }, [refreshDiagnostics]);

  // Unified Real-Time WebSocket (/ws) with exponential backoff, stale-feed watchdog & reconnect resync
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
            const alert = msg.payload as import("@luxalgo-ai/shared").PriceAlert;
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
                      liveStatus: msg.payload as import("./types").LiveSessionStatusView,
                    },
                  }
                : prev,
            );
          } else if (msg.type === "live_insight") {
            const insight = msg.payload as import("./types").LiveInsightView;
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
  }, [scheduleRefresh, pushToast, refreshDiagnostics]);

  const handleSelectMarket = useCallback(async (next: { feedMode?: FeedMode; symbol?: string; timeframe?: Timeframe }) => {
    const seq = ++selectionSeqRef.current;
    try {
      const res = await api.selectMarket(next);
      // Drop stale responses from slower earlier symbol/timeframe switches
      if (seq !== selectionSeqRef.current) return;
      setLatestTick(null);
      setState((prev) =>
        prev
          ? {
              ...prev,
              market: {
                ...prev.market,
                feedMode: res.feedMode as FeedMode,
                activeSymbol: res.activeSymbol,
                activeTimeframe: res.activeTimeframe as Timeframe,
                source: res.source,
                bars: res.bars,
              },
              pine: { ...prev.pine, lastResult: res.pineResult },
              decisionMarks: res.decisionMarks,
            }
          : prev,
      );
      pushToast("ok", `Switched to ${res.activeSymbol} (${res.source})`);
    } catch (e) {
      if (seq !== selectionSeqRef.current) return;
      pushToast("err", e instanceof Error ? e.message : String(e));
    }
  }, [pushToast]);

  // Global keyboard shortcuts (Ctrl+K / Cmd+K palette, 1-6 timeframes, D diagnostics, A alerts)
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
          modalBlocking: tvSearchOpen || diagnosticsOpen || alertsOpen || backupOpen || shortcutsOpen || quickOrderOpen,
        },
      );
      if (!action) return;
      if (action.kind === "toggle_palette") {
        ev.preventDefault();
        setPaletteOpen((v) => !v);
      } else if (action.kind === "timeframe") {
        ev.preventDefault();
        void handleSelectMarket({ timeframe: action.timeframe });
      } else if (action.kind === "open_diagnostics") {
        ev.preventDefault();
        setDiagnosticsOpen(true);
        void refreshDiagnostics();
      } else if (action.kind === "open_alerts") {
        ev.preventDefault();
        setAlertsOpen(true);
      } else if (action.kind === "open_shortcuts") {
        ev.preventDefault();
        setShortcutsOpen(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [alertsOpen, backupOpen, diagnosticsOpen, handleSelectMarket, paletteOpen, quickOrderOpen, refreshDiagnostics, shortcutsOpen, tvSearchOpen]);

  const paletteItems = useMemo<PaletteCommandItem[]>(() => {
    const symbols = state?.market.symbols ?? [];
    const activeAlerts = (state?.alerts ?? []).filter((a) => a.active && !a.triggered).length;
    const tfs: Array<{ tf: Timeframe; key: string }> = [
      { tf: "1m", key: "1" },
      { tf: "5m", key: "2" },
      { tf: "15m", key: "3" },
      { tf: "1h", key: "4" },
      { tf: "4h", key: "5" },
      { tf: "1d", key: "6" },
    ];
    return [
      { id: "act:alerts", kind: "action", title: t("cmd.actAlerts"), subtitle: t("alert.subtitle"), shortcut: "A", ...(activeAlerts > 0 ? { badge: String(activeAlerts) } : {}), keywords: "alert price bell notification" },
      { id: "act:diag", kind: "action", title: t("cmd.actDiagnostics"), subtitle: t("diag.subtitle"), shortcut: "D", keywords: "health diagnostics status 9 engines" },
      { id: "act:shortcuts", kind: "action", title: t("cmd.actShortcuts"), subtitle: t("shortcuts.subtitle"), shortcut: "?", keywords: "keyboard shortcuts hotkeys help guide" },
      { id: "act:backup", kind: "action", title: t("cmd.actBackup"), subtitle: t("backup.subtitle"), keywords: "backup restore export import json secret alerts strategies" },
      { id: "act:tv-search", kind: "action", title: t("cmd.actTvSearch"), subtitle: t("tv.modalSub"), keywords: "tradingview search symbol stock forex gold set" },
      { id: "act:ai", kind: "action", title: t("cmd.actAiDrawer"), subtitle: t("ai.subtitle"), keywords: "gemini live ai chat copilot" },
      { id: "act:lang", kind: "action", title: t("cmd.actToggleLang"), subtitle: lang === "th" ? "English" : "ภาษาไทย", keywords: "language english thai" },
      { id: "tab:terminal", kind: "tab", title: t("nav.terminal"), subtitle: t("cmd.tabTerminalSub"), keywords: "chart pine order vela" },
      { id: "tab:intelligence", kind: "tab", title: t("nav.intelligence"), subtitle: t("cmd.tabIntelSub"), keywords: "whale edge stats trackers" },
      { id: "tab:risk", kind: "tab", title: t("nav.risk"), subtitle: t("cmd.tabRiskSub"), keywords: "monte carlo prop drawdown" },
      { id: "tab:execution", kind: "tab", title: t("nav.execution"), subtitle: t("cmd.tabExecSub"), keywords: "broker oco orders positions" },
      { id: "tab:journal", kind: "tab", title: t("nav.journal"), subtitle: t("cmd.tabJournalSub"), keywords: "csv trades edge score" },
      { id: "tab:agents", kind: "tab", title: t("nav.agents"), subtitle: t("cmd.tabAgentsSub"), keywords: "agents gemini pulse memory" },
      ...tfs.map(({ tf, key }) => ({
        id: `tf:${tf}`,
        kind: "timeframe" as const,
        title: `${t("cmd.switchTf")} ${tf}`,
        subtitle: state?.market.activeSymbol ?? "",
        shortcut: key,
        keywords: `timeframe chart ${tf}`,
      })),
      ...symbols.map((s) => ({
        id: `sym:${s.feedMode}:${s.symbol}`,
        kind: "symbol" as const,
        title: s.symbol,
        subtitle: `${s.name} · ${s.exchange}`,
        badge: s.feedMode === "crypto-live" ? "CRYPTO" : s.feedMode === "tradingview" ? "TV" : "SIM",
        keywords: `${s.symbol} ${s.name} ${s.exchange} ${s.assetClass}`,
      })),
    ];
  }, [lang, state?.alerts, state?.market.activeSymbol, state?.market.symbols, t]);

  const executePaletteItem = useCallback(
    (id: string) => {
      if (id === "act:alerts") {
        setAlertsOpen(true);
      } else if (id === "act:diag") {
        setDiagnosticsOpen(true);
        void refreshDiagnostics();
      } else if (id === "act:shortcuts") {
        setShortcutsOpen(true);
      } else if (id === "act:backup") {
        setBackupOpen(true);
      } else if (id === "act:tv-search") {
        setTvSearchOpen(true);
      } else if (id === "act:ai") {
        setAiDrawerOpen((v) => !v);
      } else if (id === "act:lang") {
        const next = lang === "th" ? "en" : "th";
        setLang(next);
        pushToast("ok", next === "th" ? "เปลี่ยนภาษาเป็นภาษาไทยแล้ว" : "Language switched to English");
      } else if (id.startsWith("tab:")) {
        setActiveTab(id.slice(4) as WorkspaceTab);
      } else if (id.startsWith("tf:")) {
        void handleSelectMarket({ timeframe: id.slice(3) as Timeframe });
      } else if (id.startsWith("sym:")) {
        const rest = id.slice(4);
        const sep = rest.indexOf(":");
        if (sep > 0) {
          const feedMode = rest.slice(0, sep) as FeedMode;
          const symbol = rest.slice(sep + 1);
          setActiveTab("terminal");
          void handleSelectMarket({ feedMode, symbol });
        }
      }
    },
    [handleSelectMarket, lang, pushToast, refreshDiagnostics, setLang],
  );

  if (bootError && !state) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#090b10] p-6 text-slate-200">
        <div className="max-w-md rounded-lg border border-rose-500/40 bg-rose-950/20 p-5 text-center">
          <div className="text-sm font-semibold text-rose-300">Failed to connect to LuxAlgo-AI Kernel</div>
          <div className="mt-1 font-mono text-xs text-slate-400">{bootError}</div>
          <button
            onClick={() => void refreshState()}
            className="mt-4 rounded bg-slate-800 px-3 py-1.5 text-xs text-slate-100 hover:bg-slate-700"
          >
            {t("boot.retry")}
          </button>
        </div>
      </div>
    );
  }

  if (!state) {
    return (
      <div className="flex h-screen items-center justify-center bg-[#090b10] font-mono text-xs text-slate-400">
        {t("boot.loading")}
      </div>
    );
  }

  const activeSymbol = state.market.activeSymbol;
  const activeTimeframe = state.market.activeTimeframe;
  const matchedTick =
    latestTick &&
    latestTick.symbol.toUpperCase() === activeSymbol.toUpperCase() &&
    latestTick.timeframe === activeTimeframe &&
    Number.isFinite(latestTick.price) &&
    latestTick.price > 0
      ? latestTick
      : null;
  const activePrice = matchedTick?.price ?? state.market.bars[state.market.bars.length - 1]?.close ?? 0;
  const activePriceDecimals = activePrice > 0 && activePrice < 10 ? 5 : 2;
  const changePct =
    matchedTick?.change24hPct ??
    (state.market.ticks.find((t) => t.symbol.toUpperCase() === activeSymbol.toUpperCase())?.change24hPct ?? 0);
  const killOn = state.execution.status.killSwitch.on;
  const diagSummary = diagnostics ? summarizeEngineHealth(diagnostics) : null;
  const healthOk = wsConnected && (diagSummary ? diagSummary.allHealthy : true);
  const modeSymbols = state.market.symbols.filter((s) => s.feedMode === state.market.feedMode);

  const navItems: Array<{
    id: WorkspaceTab;
    label: string;
    icon: typeof CandlestickChart;
    badge?: string | number;
  }> = [
    { id: "terminal", label: t("nav.terminal"), icon: CandlestickChart },
    { id: "intelligence", label: t("nav.intelligence"), icon: Radar },
    { id: "risk", label: t("nav.risk"), icon: Sliders },
    {
      id: "execution",
      label: t("nav.execution"),
      icon: ShieldCheck,
      ...(state.execution.positions.length > 0 ? { badge: state.execution.positions.length } : {}),
    },
    {
      id: "journal",
      label: t("nav.journal"),
      icon: BookOpen,
      ...(state.journal.metrics.totalTrades > 0 ? { badge: state.journal.metrics.totalTrades } : {}),
    },
    {
      id: "agents",
      label: t("nav.agents"),
      icon: Bot,
      ...(state.agents?.toolCount ? { badge: state.agents.toolCount } : {}),
    },
  ];

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden bg-[#090b10] text-slate-100">
      {/* Master Kill Switch Emergency Banner */}
      {killOn && (
        <div className="flex items-center justify-between bg-rose-600 px-4 py-1.5 text-xs font-semibold text-white">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4" />
            <span>
              {t("kill.banner")} ({state.execution.status.killSwitch.reason ?? "manual"})
            </span>
          </div>
          <button
            onClick={async () => {
              await api.setKillSwitch(false, "Resumed from banner");
              pushToast("ok", "Kill Switch DISARMED");
              await refreshState();
            }}
            className="rounded bg-white/15 px-2.5 py-0.5 text-xs hover:bg-white/25"
          >
            {t("kill.disarmResume")}
          </button>
        </div>
      )}

      {/* Global Unified Control Strip */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-2 overflow-hidden border-b border-slate-800/90 bg-[#0b0f17] px-2.5">
        {/* Left: Brand + 1-Click Feed Mode Switcher + Symbol Selector */}
        <div className="flex min-w-0 items-center gap-2">
          <div className="flex shrink-0 items-center gap-1.5 pr-0.5">
            <div className="flex h-7 w-7 items-center justify-center rounded-md bg-gradient-to-br from-emerald-400 to-cyan-500 text-slate-950 shadow-sm shadow-emerald-500/30">
              <Zap className="h-4 w-4" />
            </div>
            <div className="hidden leading-none whitespace-nowrap xl:block">
              <div className="text-xs font-bold tracking-tight text-white">LuxAlgo-AI</div>
              <div className="font-mono text-[9px] text-emerald-400">{t("brand.subtitle")}</div>
            </div>
          </div>

          <div className="hidden h-5 w-px bg-slate-800 xl:block" />

          {/* 1-Click Crypto Live <-> TradingView Live <-> Synthetic US Toggle */}
          <div className="flex shrink-0 rounded-md border border-slate-800 bg-[#080b11] p-0.5 text-[10px]">
            <button
              onClick={() => void handleSelectMarket({ feedMode: "crypto-live" })}
              className={`whitespace-nowrap rounded px-1.5 py-0.5 font-medium transition ${
                state.market.feedMode === "crypto-live"
                  ? "bg-emerald-500/20 text-emerald-300"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {t("feed.cryptoLive")}
            </button>
            <button
              onClick={() => void handleSelectMarket({ feedMode: "tradingview" })}
              className={`whitespace-nowrap rounded px-1.5 py-0.5 font-medium transition ${
                state.market.feedMode === "tradingview"
                  ? "bg-sky-500/25 text-sky-300"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {t("feed.tradingview")}
            </button>
            <button
              onClick={() => void handleSelectMarket({ feedMode: "synthetic-us" })}
              className={`whitespace-nowrap rounded px-1.5 py-0.5 font-medium transition ${
                state.market.feedMode === "synthetic-us"
                  ? "bg-indigo-500/25 text-indigo-300"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {t("feed.syntheticUs")}
            </button>
          </div>

          {/* Symbol Picker + TradingView Global Search Trigger */}
          <div className="flex min-w-0 items-center gap-1">
            <select
              value={activeSymbol}
              onChange={(e) => void handleSelectMarket({ symbol: e.target.value })}
              className="max-w-[128px] truncate rounded-md border border-slate-700/90 bg-[#0e131f] px-1.5 py-1 font-mono text-[11px] font-semibold text-slate-100 focus:border-emerald-500 focus:outline-none 2xl:max-w-[165px]"
            >
              {modeSymbols.map((s) => (
                <option key={s.symbol} value={s.symbol}>
                  {s.symbol} — {s.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => setTvSearchOpen(true)}
              title={t("tv.searchTooltip")}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-700/90 bg-[#0e131f] text-sky-400 transition hover:border-sky-500/60 hover:bg-sky-950/40"
            >
              <Search className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={() => setPaletteOpen(true)}
              title={t("cmd.tooltip")}
              aria-label={t("cmd.title")}
              className="flex h-7 shrink-0 items-center gap-1 rounded-md border border-slate-700/90 bg-[#0e131f] px-1.5 font-mono text-[10px] text-slate-300 transition hover:border-emerald-500/50 hover:text-emerald-300"
            >
              <Command className="h-3 w-3 shrink-0" />
              <span className="hidden 2xl:inline">Ctrl+K</span>
            </button>
          </div>

          <div className="hidden items-baseline gap-1.5 font-mono tabular-nums sm:flex">
            <span className="text-sm font-bold text-white">${activePrice.toFixed(activePriceDecimals)}</span>
            <span className={`text-[11px] font-medium ${changePct >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
              {changePct >= 0 ? "+" : ""}
              {changePct}%
            </span>
          </div>
        </div>

        {/* Center: Live Account, Risk Floor & Edge Score HUD */}
        <div className="hidden min-w-0 shrink items-center gap-2 font-mono text-[10.5px] tabular-nums xl:flex">
          <button
            type="button"
            onClick={() => setActiveTab("execution")}
            title={t("hud.venueTooltip")}
            className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
              state.execution.activeEnvironment === "live"
                ? "bg-rose-500/25 text-rose-300 ring-1 ring-rose-500/50"
                : state.execution.activeVenueId && state.execution.activeVenueId !== "simulator"
                  ? "bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-500/40"
                  : "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30"
            }`}
          >
            {state.execution.activeVenueId === "simulator" || !state.execution.activeVenueId
              ? "SIM"
              : `${state.execution.activeVenueId} (${state.execution.activeEnvironment ?? "paper"})`}
          </button>
          <div className="whitespace-nowrap">
            <span className="text-[10px] text-slate-500">{t("hud.equity")} </span>
            <span className="font-bold text-slate-100">${state.execution.equity.equity.toLocaleString()}</span>
          </div>
          <div className="hidden whitespace-nowrap 2xl:block">
            <span className="text-[10px] text-slate-500">{t("hud.unrealized")} </span>
            <span className={state.execution.unrealizedPnl >= 0 ? "font-bold text-emerald-400" : "font-bold text-rose-400"}>
              {state.execution.unrealizedPnl >= 0 ? "+" : ""}${state.execution.unrealizedPnl.toFixed(2)}
            </span>
          </div>
          <div className="hidden items-center gap-1 whitespace-nowrap rounded border border-slate-800 bg-[#0e131f] px-1.5 py-0.5 text-[10.5px] 2xl:flex">
            <ShieldCheck className="h-3 w-3 text-cyan-400" />
            <span className="text-slate-400">{t("hud.dd")}</span>
            <span className="font-semibold text-cyan-300">${state.risk.hud.dailyHeadroom.toLocaleString()}</span>
          </div>
          <div className="hidden items-center gap-1 whitespace-nowrap rounded border border-slate-800 bg-[#0e131f] px-1.5 py-0.5 text-[10.5px] 2xl:flex">
            <Award className="h-3 w-3 text-emerald-400" />
            <span className="text-slate-400">{t("hud.edge")}</span>
            <span className="font-semibold text-emerald-300">
              {state.journal.edgeScore.score !== null ? state.journal.edgeScore.score.toFixed(1) : "—"}
            </span>
          </div>
        </div>

        {/* Right: Autonomy Switch + Language Toggle + WS Pulse + AI + Master Kill Switch */}
        <div className="flex shrink-0 items-center gap-1.5">
          <div className="hidden shrink-0 items-center gap-0.5 rounded-md border border-slate-800 bg-[#080b11] p-0.5 text-[10px] lg:flex">
            {(["full-auto", "co-pilot", "paused"] as AutonomyMode[]).map((m) => (
              <button
                key={m}
                onClick={async () => {
                  await api.setAutonomyMode(m);
                  pushToast("ok", `${t("ag.mode")} ${t(`autonomy.${m}`)}`);
                  await refreshState();
                }}
                className={`whitespace-nowrap rounded px-2 py-0.5 font-mono text-[10px] uppercase transition ${
                  state.app.autonomyMode === m
                    ? m === "full-auto"
                      ? "bg-emerald-500/25 font-bold text-emerald-300"
                      : m === "co-pilot"
                        ? "bg-cyan-500/20 font-bold text-cyan-300"
                        : "bg-slate-700 font-bold text-slate-200"
                    : "text-slate-500 hover:text-slate-300"
                }`}
              >
                {t(`autonomy.${m}`)}
              </button>
            ))}
          </div>

          {/* Language Switcher (EN / ไทย) */}
          <div
            className="flex items-center rounded-md border border-slate-800 bg-[#080b11] p-0.5 font-mono text-[10px]"
            title="Switch Language / เปลี่ยนภาษา"
            aria-label="Language Switcher"
          >
            <Globe className="mx-1 h-3 w-3 text-slate-400" />
            <button
              type="button"
              onClick={() => {
                setLang("en");
                pushToast("ok", "Language switched to English");
              }}
              className={`rounded px-1.5 py-0.5 font-semibold transition ${
                lang === "en" ? "bg-cyan-500/25 text-cyan-300" : "text-slate-500 hover:text-slate-200"
              }`}
            >
              EN
            </button>
            <button
              type="button"
              onClick={() => {
                setLang("th");
                pushToast("ok", "เปลี่ยนภาษาเป็นภาษาไทยแล้ว");
              }}
              className={`rounded px-1.5 py-0.5 font-semibold transition ${
                lang === "th" ? "bg-emerald-500/25 text-emerald-300" : "text-slate-500 hover:text-slate-200"
              }`}
            >
              ไทย
            </button>
          </div>

          <button
            type="button"
            onClick={() => {
              setDiagnosticsOpen(true);
              void refreshDiagnostics();
            }}
            aria-label={t("diag.pillTooltip")}
            title={
              diagSummary
                ? `${wsConnected ? t("hud.wsConnected") : t("hud.wsReconnecting")} · ${diagSummary.healthyCount}/${diagSummary.totalCount} Engines · ${Math.round(diagSummary.tpmUsed)}/${diagSummary.tpmLimit} TPM · ${diagSummary.mcpToolsCount} MCP`
                : wsConnected
                  ? t("hud.wsConnected")
                  : t("hud.wsReconnecting")
            }
            className={`flex shrink-0 items-center gap-1 rounded-md border px-1.5 py-1 font-mono text-[10px] font-semibold transition ${
              healthOk
                ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300 hover:bg-emerald-500/20"
                : "border-amber-500/40 bg-amber-500/15 text-amber-300 hover:bg-amber-500/25"
            }`}
          >
            <span
              className={`h-1.5 w-1.5 shrink-0 rounded-full ${healthOk ? "bg-emerald-400" : "bg-amber-400"}`}
            />
            <Activity className="h-3 w-3 shrink-0" />
            {diagSummary && (
              <span className="hidden tabular-nums xl:inline">
                {diagSummary.healthyCount}/{diagSummary.totalCount}
              </span>
            )}
          </button>

          <button
            onClick={() => setAiDrawerOpen((v) => !v)}
            className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2.5 py-1 font-mono text-[11px] font-semibold transition ${
              aiDrawerOpen
                ? "bg-emerald-500 text-slate-950"
                : "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/40 hover:bg-emerald-500/25"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            {t("topbar.ai")}
          </button>

          <button
            onClick={async () => {
              await api.setKillSwitch(!killOn, killOn ? "TopBar resume" : "TopBar Master Kill Switch");
              pushToast(killOn ? "ok" : "err", killOn ? "Kill Switch DISARMED" : "MASTER KILL SWITCH ARMED");
              await refreshState();
            }}
            className={`flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md px-2.5 py-1 font-mono text-[11px] font-bold transition ${
              killOn
                ? "bg-emerald-500 text-slate-950 hover:bg-emerald-400"
                : "bg-rose-600/90 text-white shadow-sm shadow-rose-600/40 hover:bg-rose-500"
            }`}
          >
            <ShieldOff className="h-3.5 w-3.5" />
            {killOn ? t("topbar.resume") : t("topbar.kill")}
          </button>
        </div>
      </header>

      {/* Main Body: Left Navigation Rail + Active Workspace View */}
      <div className="flex min-h-0 flex-1 overflow-hidden">
        <nav className="flex w-[72px] shrink-0 flex-col items-center gap-1 border-r border-slate-800/80 bg-[#0b0e15] py-2.5">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                onClick={() => setActiveTab(item.id)}
                className={`relative flex w-[64px] flex-col items-center gap-1 rounded-lg px-1 py-2 text-[10px] font-medium transition ${
                  active
                    ? "bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30"
                    : "text-slate-400 hover:bg-slate-800/60 hover:text-slate-200"
                }`}
              >
                <Icon className="h-4 w-4" />
                <span className="text-center leading-tight">{item.label}</span>
                {item.badge !== undefined && (
                  <span className="absolute right-1 top-1 rounded bg-slate-800 px-1 font-mono text-[8px] text-slate-300">
                    {item.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>

        <main className="min-w-0 flex-1 overflow-hidden bg-[#090b10]">
          {activeTab === "terminal" && (
            <TerminalTab
              state={state}
              latestTick={matchedTick}
              onRefresh={refreshState}
              onToast={pushToast}
              onSelectTimeframe={(tf) => handleSelectMarket({ timeframe: tf })}
              onSelectSymbol={(symbol, feedMode) =>
                handleSelectMarket({ symbol, ...(feedMode ? { feedMode } : {}) })
              }
              onOpenAlerts={() => setAlertsOpen(true)}
              onQuickOrderOpenChange={setQuickOrderOpen}
            />
          )}
          <Suspense
            fallback={
              <div className="flex h-full items-center justify-center font-mono text-xs text-slate-400">
                {t("boot.loading")}
              </div>
            }
          >
            {activeTab === "intelligence" && (
              <IntelligenceTab
                activeSymbol={activeSymbol}
                onToast={pushToast}
                onOpenTradingViewSymbol={(sym) => {
                  setActiveTab("terminal");
                  void handleSelectMarket({ feedMode: "tradingview", symbol: sym });
                }}
              />
            )}
            {activeTab === "risk" && <RiskTab state={state} onRefresh={refreshState} onToast={pushToast} />}
            {activeTab === "execution" && (
              <ExecutionTab
                state={state}
                onRefresh={refreshState}
                onToast={pushToast}
                onOpenBackup={() => setBackupOpen(true)}
              />
            )}
            {activeTab === "journal" && <JournalTab state={state} onRefresh={refreshState} onToast={pushToast} />}
            {activeTab === "agents" && <AgentsTab state={state} onRefresh={refreshState} onToast={pushToast} />}
          </Suspense>
        </main>
      </div>

      {/* Global Slide-Over AI Command Drawer (accessible from every tab) */}
      <AiCommandDrawer
        open={aiDrawerOpen}
        activeSymbol={activeSymbol}
        liveStatus={state.agents?.liveStatus ?? null}
        onClose={() => setAiDrawerOpen(false)}
        onAfterAction={refreshState}
      />

      {/* Global TradingView Symbol Search Modal */}
      {tvSearchOpen && (
        <Suspense fallback={null}>
          <TradingViewSearchModal
            onClose={() => setTvSearchOpen(false)}
            onSelectSymbol={(sym) => {
              setActiveTab("terminal");
              void handleSelectMarket({ feedMode: "tradingview", symbol: sym });
            }}
          />
        </Suspense>
      )}

      {/* Global Command Palette (Ctrl+K / Cmd+K) */}
      {paletteOpen && (
        <Suspense fallback={null}>
          <CommandPaletteModal
            items={paletteItems}
            onExecute={executePaletteItem}
            onOpenGlobalSearch={() => setTvSearchOpen(true)}
            onClose={() => setPaletteOpen(false)}
          />
        </Suspense>
      )}

      {/* Global Persistent Price Alerts Modal */}
      {alertsOpen && (
        <Suspense fallback={null}>
          <AlertsPanelModal
            alerts={state.alerts ?? []}
            activeSymbol={activeSymbol}
            livePrice={activePrice}
            onRefresh={refreshState}
            onToast={pushToast}
            onClose={() => setAlertsOpen(false)}
          />
        </Suspense>
      )}

      {/* Global Live System Diagnostics Modal */}
      {diagnosticsOpen && (
        <Suspense fallback={null}>
          <SystemDiagnosticsModal
            diagnostics={diagnostics}
            loading={diagnosticsLoading}
            error={diagnosticsError}
            wsConnected={wsConnected}
            onRefresh={() => void refreshDiagnostics()}
            onOpenBackup={() => {
              setDiagnosticsOpen(false);
              setBackupOpen(true);
            }}
            onClose={() => setDiagnosticsOpen(false)}
          />
        </Suspense>
      )}

      {/* Global Workspace Backup & Safe Restore Modal */}
      {backupOpen && (
        <Suspense fallback={null}>
          <WorkspaceBackupModal
            onRefresh={refreshState}
            onToast={pushToast}
            onClose={() => setBackupOpen(false)}
          />
        </Suspense>
      )}

      {/* Global Keyboard Shortcuts Guide Modal (?) */}
      {shortcutsOpen && (
        <Suspense fallback={null}>
          <ShortcutsHelpModal onClose={() => setShortcutsOpen(false)} />
        </Suspense>
      )}

      {/* Live Toast Notifications */}
      <div className="pointer-events-none fixed bottom-4 right-4 z-50 flex flex-col gap-2">
        {toasts.map((t) => (
          <div
            key={t.id}
            className={`pointer-events-auto max-w-sm rounded-md border px-3 py-2 font-mono text-xs shadow-lg backdrop-blur ${
              t.kind === "ok"
                ? "border-emerald-500/40 bg-emerald-950/90 text-emerald-200"
                : t.kind === "warn"
                  ? "border-amber-500/40 bg-amber-950/90 text-amber-200"
                  : "border-rose-500/50 bg-rose-950/90 text-rose-200"
            }`}
          >
            {t.msg}
          </div>
        ))}
      </div>
    </div>
  );
}
