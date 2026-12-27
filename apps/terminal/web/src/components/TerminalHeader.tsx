import {
  Activity,
  Award,
  Command,
  Globe,
  Search,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  Sparkles,
  Zap,
} from "lucide-react";
import type { AutonomyMode, FeedMode, Timeframe } from "@luxalgo-ai/shared";
import { api } from "../api";
import type { summarizeEngineHealth } from "../diagnostics";
import { useI18n } from "../i18n";
import type { GlobalAppState, WorkspaceTab } from "../types";

interface TerminalHeaderProps {
  state: GlobalAppState;
  activeSymbol: string;
  activePrice: number;
  activePriceDecimals: number;
  changePct: number;
  killOn: boolean;
  wsConnected: boolean;
  healthOk: boolean;
  diagSummary: ReturnType<typeof summarizeEngineHealth> | null;
  aiDrawerOpen: boolean;
  modeSymbols: GlobalAppState["market"]["symbols"];
  onSelectMarket: (next: { feedMode?: FeedMode; symbol?: string; timeframe?: Timeframe }) => Promise<void>;
  onSelectTab: (tab: WorkspaceTab) => void;
  onOpenTvSearch: () => void;
  onOpenPalette: () => void;
  onOpenDiagnostics: () => void;
  onToggleAiDrawer: () => void;
  onRefreshState: () => Promise<void>;
  onToast: (kind: "ok" | "warn" | "err", msg: string) => void;
}

export function TerminalHeader({
  state,
  activeSymbol,
  activePrice,
  activePriceDecimals,
  changePct,
  killOn,
  wsConnected,
  healthOk,
  diagSummary,
  aiDrawerOpen,
  modeSymbols,
  onSelectMarket,
  onSelectTab,
  onOpenTvSearch,
  onOpenPalette,
  onOpenDiagnostics,
  onToggleAiDrawer,
  onRefreshState,
  onToast,
}: TerminalHeaderProps) {
  const { lang, setLang, t } = useI18n();

  return (
    <>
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
              onToast("ok", "Kill Switch DISARMED");
              await onRefreshState();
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
              onClick={() => void onSelectMarket({ feedMode: "crypto-live" })}
              className={`whitespace-nowrap rounded px-1.5 py-0.5 font-medium transition ${
                state.market.feedMode === "crypto-live"
                  ? "bg-emerald-500/20 text-emerald-300"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {t("feed.cryptoLive")}
            </button>
            <button
              onClick={() => void onSelectMarket({ feedMode: "tradingview" })}
              className={`whitespace-nowrap rounded px-1.5 py-0.5 font-medium transition ${
                state.market.feedMode === "tradingview"
                  ? "bg-sky-500/25 text-sky-300"
                  : "text-slate-400 hover:text-slate-200"
              }`}
            >
              {t("feed.tradingview")}
            </button>
            <button
              onClick={() => void onSelectMarket({ feedMode: "synthetic-us" })}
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
              onChange={(e) => void onSelectMarket({ symbol: e.target.value })}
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
              onClick={onOpenTvSearch}
              title={t("tv.searchTooltip")}
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-700/90 bg-[#0e131f] text-sky-400 transition hover:border-sky-500/60 hover:bg-sky-950/40"
            >
              <Search className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onOpenPalette}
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
            onClick={() => onSelectTab("execution")}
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
                  onToast("ok", `${t("ag.mode")} ${t(`autonomy.${m}`)}`);
                  await onRefreshState();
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
                onToast("ok", "Language switched to English");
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
                onToast("ok", "เปลี่ยนภาษาเป็นภาษาไทยแล้ว");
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
            onClick={onOpenDiagnostics}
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
            onClick={onToggleAiDrawer}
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
              onToast(killOn ? "ok" : "err", killOn ? "Kill Switch DISARMED" : "MASTER KILL SWITCH ARMED");
              await onRefreshState();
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
    </>
  );
}
