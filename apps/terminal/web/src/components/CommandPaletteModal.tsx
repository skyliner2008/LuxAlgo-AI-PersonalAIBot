import { useEffect, useMemo, useRef, useState } from "react";
import { Activity, Clock, Command, CornerDownLeft, Search, TrendingUp, X, Zap } from "lucide-react";
import {
  filterAndRankPaletteItems,
  type PaletteCommandItem,
  type PaletteItemKind,
} from "../commandPalette";
import { useI18n } from "../i18n";

interface CommandPaletteModalProps {
  items: PaletteCommandItem[];
  onExecute: (id: string) => void;
  onOpenGlobalSearch: (query: string) => void;
  onClose: () => void;
}

const KIND_BADGE_CLASS: Record<PaletteItemKind, string> = {
  symbol: "border-emerald-500/35 bg-emerald-500/15 text-emerald-300",
  tab: "border-cyan-500/35 bg-cyan-500/15 text-cyan-300",
  timeframe: "border-indigo-500/35 bg-indigo-500/15 text-indigo-300",
  action: "border-amber-500/35 bg-amber-500/15 text-amber-300",
};

function renderKindIcon(kind: PaletteItemKind) {
  switch (kind) {
    case "symbol":
      return <TrendingUp className="h-3.5 w-3.5 text-emerald-300" />;
    case "tab":
      return <Activity className="h-3.5 w-3.5 text-cyan-300" />;
    case "timeframe":
      return <Clock className="h-3.5 w-3.5 text-indigo-300" />;
    case "action":
      return <Zap className="h-3.5 w-3.5 text-amber-300" />;
  }
}

export function CommandPaletteModal({
  items,
  onExecute,
  onOpenGlobalSearch,
  onClose,
}: CommandPaletteModalProps) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const shouldRestoreFocusRef = useRef(true);

  const filtered = useMemo(() => filterAndRankPaletteItems(items, query, 28), [items, query]);

  useEffect(() => {
    const active = document.activeElement;
    if (active instanceof HTMLElement && active !== document.body) {
      previousFocusRef.current = active;
    }
    inputRef.current?.focus();
    return () => {
      if (shouldRestoreFocusRef.current && previousFocusRef.current?.isConnected) {
        previousFocusRef.current.focus();
      }
    };
  }, []);

  useEffect(() => {
    setActiveIndex(0);
  }, [query]);

  useEffect(() => {
    const activeEl = listRef.current?.querySelector<HTMLButtonElement>(`[data-idx="${activeIndex}"]`);
    activeEl?.scrollIntoView({ block: "nearest" });
  }, [activeIndex]);

  useEffect(() => {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        ev.preventDefault();
        onClose();
      } else if (ev.key === "ArrowDown") {
        ev.preventDefault();
        if (filtered.length > 0) setActiveIndex((prev) => (prev + 1) % filtered.length);
      } else if (ev.key === "ArrowUp") {
        ev.preventDefault();
        if (filtered.length > 0) setActiveIndex((prev) => (prev - 1 + filtered.length) % filtered.length);
      } else if (ev.key === "Enter") {
        ev.preventDefault();
        const picked = filtered[activeIndex];
        if (picked) {
          shouldRestoreFocusRef.current = false;
          onExecute(picked.id);
          onClose();
        } else if (query.trim()) {
          shouldRestoreFocusRef.current = false;
          onOpenGlobalSearch(query.trim());
          onClose();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeIndex, filtered, onClose, onExecute, onOpenGlobalSearch, query]);

  const kindLabel = (kind: PaletteItemKind): string => {
    switch (kind) {
      case "symbol":
        return t("cmd.kindSymbol");
      case "tab":
        return t("cmd.kindTab");
      case "timeframe":
        return t("cmd.kindTimeframe");
      case "action":
        return t("cmd.kindAction");
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center bg-black/75 px-4 pt-[12vh] backdrop-blur-sm"
      onClick={(ev) => {
        if (ev.target === ev.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t("cmd.title")}
        className="flex max-h-[70vh] w-full max-w-xl flex-col overflow-hidden rounded-xl border border-slate-700/90 bg-[#0b1019] shadow-2xl"
      >
        {/* Search Header */}
        <div className="flex items-center gap-2.5 border-b border-slate-800 px-4 py-3">
          <Command className="h-4 w-4 shrink-0 text-emerald-400" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t("cmd.placeholder")}
            aria-label={t("cmd.title")}
            className="w-full bg-transparent text-sm text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />
          <kbd className="hidden rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-slate-400 sm:inline">
            ESC
          </kbd>
          <button
            type="button"
            onClick={onClose}
            aria-label={t("cmd.close")}
            className="rounded p-1 text-slate-400 transition hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Results */}
        <div ref={listRef} className="flex-1 overflow-y-auto p-2">
          {filtered.length === 0 ? (
            <button
              type="button"
              onClick={() => {
                shouldRestoreFocusRef.current = false;
                onOpenGlobalSearch(query.trim());
                onClose();
              }}
              className="flex w-full items-center gap-2.5 rounded-lg border border-dashed border-sky-500/40 bg-sky-500/10 px-3 py-3 text-left text-xs text-sky-200 transition hover:bg-sky-500/20"
            >
              <Search className="h-4 w-4 shrink-0 text-sky-300" />
              <div className="min-w-0 flex-1">
                <div className="font-semibold">{t("cmd.emptySearchTv")}</div>
                <div className="truncate font-mono text-[10.5px] text-sky-300/80">{query.trim()}</div>
              </div>
              <CornerDownLeft className="h-3.5 w-3.5 shrink-0 text-sky-300" />
            </button>
          ) : (
            <div className="space-y-0.5">
              {filtered.map((item, idx) => {
                const active = idx === activeIndex;
                return (
                  <button
                    key={item.id}
                    data-idx={idx}
                    type="button"
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => {
                      shouldRestoreFocusRef.current = false;
                      onExecute(item.id);
                      onClose();
                    }}
                    className={`flex w-full items-center justify-between gap-2.5 rounded-lg px-3 py-2 text-left transition ${
                      active
                        ? "bg-slate-800/95 text-white ring-1 ring-emerald-500/35"
                        : "text-slate-300 hover:bg-slate-800/50"
                    }`}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2.5">
                      <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-slate-700/80 bg-[#0d121d]">
                        {renderKindIcon(item.kind)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="truncate text-xs font-semibold text-slate-100">{item.title}</span>
                          {item.badge && (
                            <span className="shrink-0 rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[9px] text-slate-400">
                              {item.badge}
                            </span>
                          )}
                        </div>
                        <div className="truncate text-[11px] text-slate-400">{item.subtitle}</div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      <span
                        className={`rounded border px-1.5 py-0.5 font-mono text-[9px] font-semibold uppercase ${KIND_BADGE_CLASS[item.kind]}`}
                      >
                        {kindLabel(item.kind)}
                      </span>
                      {item.shortcut && (
                        <kbd className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-slate-300">
                          {item.shortcut}
                        </kbd>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Footer Hints */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/90 bg-[#090d14] px-4 py-2 font-mono text-[10px] text-slate-500">
          <div className="flex items-center gap-3">
            <span>↑↓ {t("cmd.hintNavigate")}</span>
            <span>↵ {t("cmd.hintSelect")}</span>
            <span>1–6 {t("cmd.hintTimeframe")}</span>
          </div>
          <span>D {t("cmd.hintDiag")} · A {t("cmd.hintAlerts")}</span>
        </div>
      </div>
    </div>
  );
}
