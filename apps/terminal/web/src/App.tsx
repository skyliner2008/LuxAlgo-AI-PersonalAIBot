import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { BookOpen, Bot, CandlestickChart, Radar, ShieldCheck, Sliders } from "lucide-react";
import type { FeedMode, PriceTick, Timeframe } from "@luxalgo-ai/shared";
import { api } from "./api";
import type { PaletteCommandItem } from "./commandPalette";
import { AiCommandDrawer } from "./components/AiCommandDrawer";
import { TerminalHeader } from "./components/TerminalHeader";
import { TerminalTab } from "./components/TerminalTab";
import { summarizeEngineHealth } from "./diagnostics";
import { useI18n } from "./i18n";
import type { GlobalAppState, SystemDiagnosticsView, WorkspaceTab } from "./types";
import { useGlobalTerminalHotkeys, useTerminalLiveStream } from "./useTerminalLiveStream";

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

  const { wsConnected } = useTerminalLiveStream({
    setState,
    setLatestTick,
    scheduleRefresh,
    pushToast,
    refreshDiagnostics,
  });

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

  useGlobalTerminalHotkeys({
    paletteOpen,
    modalBlocking: tvSearchOpen || diagnosticsOpen || alertsOpen || backupOpen || shortcutsOpen || quickOrderOpen,
    onTogglePalette: useCallback(() => setPaletteOpen((v) => !v), []),
    onSelectTimeframe: useCallback((tf) => {
      void handleSelectMarket({ timeframe: tf });
    }, [handleSelectMarket]),
    onOpenDiagnostics: useCallback(() => {
      setDiagnosticsOpen(true);
      void refreshDiagnostics();
    }, [refreshDiagnostics]),
    onOpenAlerts: useCallback(() => setAlertsOpen(true), []),
    onOpenShortcuts: useCallback(() => setShortcutsOpen(true), []),
  });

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
      <TerminalHeader
        state={state}
        activeSymbol={activeSymbol}
        activePrice={activePrice}
        activePriceDecimals={activePriceDecimals}
        changePct={changePct}
        killOn={killOn}
        wsConnected={wsConnected}
        healthOk={healthOk}
        diagSummary={diagSummary}
        aiDrawerOpen={aiDrawerOpen}
        modeSymbols={modeSymbols}
        onSelectMarket={handleSelectMarket}
        onSelectTab={setActiveTab}
        onOpenTvSearch={() => setTvSearchOpen(true)}
        onOpenPalette={() => setPaletteOpen(true)}
        onOpenDiagnostics={() => {
          setDiagnosticsOpen(true);
          void refreshDiagnostics();
        }}
        onToggleAiDrawer={() => setAiDrawerOpen((v) => !v)}
        onRefreshState={refreshState}
        onToast={pushToast}
      />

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
