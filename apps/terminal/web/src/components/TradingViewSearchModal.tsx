import { useCallback, useEffect, useState } from "react";
import { CandlestickChart, Loader2, Search, TrendingUp, X } from "lucide-react";
import { api } from "../api";
import { useI18n } from "../i18n";
import type { TradingViewQuoteView, TradingViewRating } from "../types";

interface TradingViewSearchModalProps {
  onClose: () => void;
  onSelectSymbol: (symbol: string) => void;
}

export function ratingBadgeClass(rating: TradingViewRating): string {
  switch (rating) {
    case "STRONG_BUY":
      return "bg-emerald-500/25 text-emerald-300 ring-1 ring-emerald-500/40";
    case "BUY":
      return "bg-emerald-500/15 text-emerald-400";
    case "STRONG_SELL":
      return "bg-rose-500/25 text-rose-300 ring-1 ring-rose-500/40";
    case "SELL":
      return "bg-rose-500/15 text-rose-400";
    default:
      return "bg-slate-800 text-slate-300";
  }
}

export function TradingViewSearchModal({ onClose, onSelectSymbol }: TradingViewSearchModalProps) {
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const [market, setMarket] = useState<"all" | "america" | "thailand" | "crypto" | "forex" | "cfd">("all");
  const [results, setResults] = useState<TradingViewQuoteView[]>([]);
  const [loading, setLoading] = useState(false);

  const runSearch = useCallback(async (q: string, mkt: typeof market) => {
    setLoading(true);
    try {
      const res = await api.searchTradingView(q, mkt, 16);
      setResults(res.results ?? []);
    } catch {
      setResults([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => {
      void runSearch(query, market);
    }, query ? 260 : 0);
    return () => clearTimeout(timer);
  }, [query, market, runSearch]);

  const markets: Array<{ id: typeof market; label: string }> = [
    { id: "all", label: t("tv.mktAll") },
    { id: "america", label: t("tv.mktUs") },
    { id: "thailand", label: t("tv.mktTh") },
    { id: "crypto", label: t("tv.mktCrypto") },
    { id: "forex", label: t("tv.mktForex") },
    { id: "cfd", label: t("tv.mktCfd") },
  ];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
      <div className="w-full max-w-3xl rounded-xl border border-slate-700/90 bg-[#0b1019] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-800 px-5 py-3.5">
          <div className="flex items-center gap-2">
            <TrendingUp className="h-4 w-4 text-sky-400" />
            <div>
              <h3 className="text-sm font-bold text-slate-100">{t("tv.modalTitle")}</h3>
              <p className="text-[11px] text-slate-400">{t("tv.modalSub")}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded p-1.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Search Input + Market Tabs */}
        <div className="space-y-3 border-b border-slate-800/80 px-5 py-3">
          <div className="flex items-center gap-2 rounded-lg border border-slate-700 bg-[#070a11] px-3 py-2 focus-within:border-sky-500">
            <Search className="h-4 w-4 text-slate-400" />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && results[0]) {
                  onSelectSymbol(results[0].symbol);
                  onClose();
                } else if (e.key === "Escape") {
                  onClose();
                }
              }}
              placeholder={t("tv.searchPlaceholder")}
              className="w-full bg-transparent text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
            />
            {loading && <Loader2 className="h-3.5 w-3.5 animate-spin text-sky-400" />}
          </div>

          <div className="flex flex-wrap gap-1.5">
            {markets.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => setMarket(m.id)}
                className={`rounded-md px-2.5 py-1 text-[11px] font-medium transition ${
                  market === m.id
                    ? "bg-sky-500/25 text-sky-300 ring-1 ring-sky-500/40"
                    : "bg-slate-800/80 text-slate-400 hover:text-slate-200"
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>
        </div>

        {/* Live Results */}
        <div className="max-h-[56vh] overflow-y-auto p-4">
          {results.length === 0 && !loading ? (
            <div className="rounded-lg border border-dashed border-slate-800 py-10 text-center text-xs text-slate-500">
              {t("tv.noResults")}
            </div>
          ) : (
            <div className="space-y-1.5">
              {results.map((item) => (
                <button
                  key={item.symbol}
                  type="button"
                  onClick={() => {
                    onSelectSymbol(item.symbol);
                    onClose();
                  }}
                  className="flex w-full items-center justify-between gap-3 rounded-lg border border-slate-800/90 bg-[#0e1420] px-3.5 py-2.5 text-left transition hover:border-sky-500/50 hover:bg-sky-950/20"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 font-mono text-xs">
                      <span className="font-bold text-slate-100">{item.symbol}</span>
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[9px] uppercase text-slate-400">
                        {item.exchange}
                      </span>
                      <span className={`rounded px-1.5 py-0.5 text-[9px] font-bold ${ratingBadgeClass(item.rating)}`}>
                        {item.rating.replace("_", " ")}
                      </span>
                    </div>
                    <div className="mt-0.5 truncate text-[11px] text-slate-400">{item.description}</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-4 font-mono text-xs tabular-nums">
                    {item.rsi !== null && (
                      <div className="hidden text-right text-[10px] sm:block">
                        <div className="text-slate-500">RSI 14</div>
                        <div className={item.rsi > 70 ? "text-rose-400" : item.rsi < 30 ? "text-emerald-400" : "text-slate-300"}>
                          {item.rsi.toFixed(1)}
                        </div>
                      </div>
                    )}
                    <div className="text-right">
                      <div className="font-bold text-slate-100">{item.close.toLocaleString()}</div>
                      {item.changePct !== null && (
                        <div className={`text-[10px] ${item.changePct >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                          {item.changePct >= 0 ? "+" : ""}
                          {item.changePct.toFixed(2)}%
                        </div>
                      )}
                    </div>
                    <span className="inline-flex items-center gap-1 rounded bg-sky-500/20 px-2 py-1 text-[10px] font-semibold text-sky-300">
                      <CandlestickChart className="h-3 w-3" /> {t("tv.openChart")}
                    </span>
                  </div>
                </button>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
