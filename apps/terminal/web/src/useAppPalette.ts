import { useCallback, useMemo } from "react";
import type { FeedMode, Timeframe } from "@luxalgo-ai/shared";
import type { PaletteCommandItem } from "./commandPalette";
import { useI18n } from "./i18n";
import type { GlobalAppState, WorkspaceTab } from "./types";

interface UseAppPaletteArgs {
  state: GlobalAppState | null;
  setActiveTab: (tab: WorkspaceTab) => void;
  setAlertsOpen: (open: boolean) => void;
  setDiagnosticsOpen: (open: boolean) => void;
  setShortcutsOpen: (open: boolean) => void;
  setBackupOpen: (open: boolean) => void;
  setTvSearchOpen: (open: boolean) => void;
  setAiDrawerOpen: (fn: (v: boolean) => boolean) => void;
  handleSelectMarket: (next: { feedMode?: FeedMode; symbol?: string; timeframe?: Timeframe }) => Promise<void>;
  refreshDiagnostics: () => Promise<void>;
  pushToast: (kind: "ok" | "warn" | "err", msg: string) => void;
}

export function useAppPalette({
  state,
  setActiveTab,
  setAlertsOpen,
  setDiagnosticsOpen,
  setShortcutsOpen,
  setBackupOpen,
  setTvSearchOpen,
  setAiDrawerOpen,
  handleSelectMarket,
  refreshDiagnostics,
  pushToast,
}: UseAppPaletteArgs) {
  const { lang, setLang, t } = useI18n();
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
    [
      handleSelectMarket,
      lang,
      pushToast,
      refreshDiagnostics,
      setActiveTab,
      setAiDrawerOpen,
      setAlertsOpen,
      setBackupOpen,
      setDiagnosticsOpen,
      setLang,
      setShortcutsOpen,
      setTvSearchOpen,
    ],
  );

  return { paletteItems, executePaletteItem };
}
