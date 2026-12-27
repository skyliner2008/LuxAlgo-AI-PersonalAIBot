import { Check, Layers, Search, X, XCircle } from "lucide-react";
import { api } from "../../api";
import { useI18n } from "../../i18n";
import type { GlobalAppState } from "../../types";

export interface VelaIndicatorOption {
  type: string;
  title: string;
  shortTitle: string;
  overlay: boolean;
}

interface VelaIndicatorPickerProps {
  availableVelaIndicators: VelaIndicatorOption[];
  filteredVelaIndicators: VelaIndicatorOption[];
  activeNativeIndicators: string[];
  indicatorSearch: string;
  setIndicatorSearch: (value: string) => void;
  indicatorTab: "all" | "active";
  setIndicatorTab: (tab: "all" | "active") => void;
  onToggleIndicator: (type: string) => void;
  onClose: () => void;
}

export function VelaIndicatorPicker({
  availableVelaIndicators,
  filteredVelaIndicators,
  activeNativeIndicators,
  indicatorSearch,
  setIndicatorSearch,
  indicatorTab,
  setIndicatorTab,
  onToggleIndicator,
  onClose,
}: VelaIndicatorPickerProps) {
  return (
    <div className="absolute left-4 top-3 z-30 flex max-h-[78%] w-80 flex-col rounded-xl border border-cyan-500/35 bg-[#0c111b]/95 shadow-2xl backdrop-blur">
      <div className="flex items-center justify-between border-b border-slate-800 px-3 py-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-cyan-300">
          <Layers className="h-3.5 w-3.5" />
          Vela Indicator Library ({availableVelaIndicators.length})
        </div>
        <button
          onClick={onClose}
          className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
      <div className="space-y-1.5 border-b border-slate-800 p-2">
        <div className="flex items-center gap-1.5 rounded border border-slate-700 bg-[#080b12] px-2 py-1">
          <Search className="h-3.5 w-3.5 text-slate-500" />
          <input
            type="text"
            value={indicatorSearch}
            onChange={(e) => setIndicatorSearch(e.target.value)}
            placeholder="Search RSI, MACD, Supertrend, VWAP, VPVR..."
            className="w-full bg-transparent text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />
        </div>
        <div className="flex items-center gap-1.5">
          <button
            onClick={() => setIndicatorTab("active")}
            className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
              indicatorTab === "active"
                ? "bg-emerald-500/20 text-emerald-300 ring-1 ring-emerald-500/50"
                : "bg-slate-800/70 text-slate-300 hover:bg-slate-800"
            }`}
          >
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            On Chart ({activeNativeIndicators.length})
          </button>
          <button
            onClick={() => setIndicatorTab("all")}
            className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
              indicatorTab === "all"
                ? "bg-cyan-500/20 text-cyan-300 ring-1 ring-cyan-500/50"
                : "bg-slate-800/70 text-slate-400 hover:bg-slate-800"
            }`}
          >
            All ({availableVelaIndicators.length})
          </button>
        </div>
      </div>
      <div className="flex-1 overflow-y-auto p-1.5">
        {filteredVelaIndicators.length === 0 ? (
          <div className="py-6 text-center text-xs text-slate-500">
            {indicatorTab === "active" ? "No active indicators on chart" : "No matching indicators"}
          </div>
        ) : (
          filteredVelaIndicators.map((ind) => {
            const active = activeNativeIndicators.includes(ind.type);
            return (
              <button
                key={ind.type}
                onClick={() => onToggleIndicator(ind.type)}
                className={`mb-1 flex w-full items-center justify-between rounded-md px-2.5 py-1.5 text-left text-xs transition ${
                  active
                    ? "bg-cyan-500/15 text-cyan-200 ring-1 ring-cyan-500/40"
                    : "text-slate-300 hover:bg-slate-800/80"
                }`}
              >
                <div className="min-w-0 pr-2">
                  <div className="truncate font-medium">{ind.title}</div>
                  <div className="text-[10px] text-slate-500">
                    {ind.overlay ? "Overlay" : "Sub-Pane"} · {ind.type}
                  </div>
                </div>
                {active ? (
                  indicatorTab === "active" ? (
                    <span className="flex shrink-0 items-center gap-0.5 rounded bg-rose-500/20 px-1.5 py-0.5 text-[10px] font-semibold text-rose-300">
                      <X className="h-3 w-3" /> Off
                    </span>
                  ) : (
                    <Check className="h-3.5 w-3.5 shrink-0 text-cyan-300" />
                  )
                ) : (
                  <span className="shrink-0 text-[10px] text-slate-500">+ Add</span>
                )}
              </button>
            );
          })
        )}
      </div>
    </div>
  );
}

interface PositionsOrdersDockProps {
  activePositions: GlobalAppState["execution"]["positions"];
  openOrders: GlobalAppState["execution"]["openOrders"];
  onCloseSymbol: (symbol: string) => Promise<void>;
  onRefresh: () => Promise<void>;
  onToast: (kind: "ok" | "warn" | "err", msg: string) => void;
}

export function PositionsOrdersDock({
  activePositions,
  openOrders,
  onCloseSymbol,
  onRefresh,
  onToast,
}: PositionsOrdersDockProps) {
  const { t } = useI18n();
  return (
    <div className="h-44 shrink-0 overflow-y-auto border-t border-slate-800/80 bg-[#0b0e15] px-3 py-2">
      <div className="mb-1.5 flex items-center justify-between">
        <div className="flex items-center gap-3 text-xs font-medium text-slate-300">
          <span>{t("term.livePositions")} ({activePositions.length})</span>
          <span className="text-slate-600">•</span>
          <span className="text-slate-400">{t("term.workingOrders")} ({openOrders.length})</span>
        </div>
        {(activePositions.length > 0 || openOrders.length > 0) && (
          <button
            onClick={async () => {
              await api.flattenAll();
              onToast("warn", "Flattened all positions & canceled open orders");
              await onRefresh();
            }}
            className="flex items-center gap-1 rounded bg-rose-500/15 px-2 py-0.5 text-[11px] font-medium text-rose-300 ring-1 ring-rose-500/30 hover:bg-rose-500/25"
          >
            <XCircle className="h-3 w-3" /> {t("term.flattenAll")}
          </button>
        )}
      </div>

      {activePositions.length === 0 && openOrders.length === 0 ? (
        <div className="flex h-24 items-center justify-center rounded border border-dashed border-slate-800 text-xs text-slate-500">
          {t("term.noPositions")}
        </div>
      ) : (
        <div className="space-y-1.5">
          {activePositions.map((pos) => (
            <div
              key={pos.symbol}
              className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded border border-slate-800/90 bg-[#101521] px-2.5 py-1.5 font-mono text-xs tabular-nums"
            >
              <div className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-0.5">
                <span
                  className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${
                    pos.quantity > 0 ? "bg-emerald-500/20 text-emerald-300" : "bg-rose-500/20 text-rose-300"
                  }`}
                >
                  {pos.quantity > 0 ? "LONG" : "SHORT"}
                </span>
                <span className="font-semibold text-slate-100">{pos.symbol}</span>
                <span className="whitespace-nowrap text-slate-400">Qty {Math.abs(pos.quantity)}</span>
                <span className="whitespace-nowrap text-slate-400">Avg ${pos.averageEntryPrice.toFixed(2)}</span>
                <span className="whitespace-nowrap text-slate-300">Mark ${pos.currentPrice.toFixed(2)}</span>
              </div>
              <div className="flex shrink-0 items-center gap-2.5">
                <span className={pos.unrealizedPnl >= 0 ? "whitespace-nowrap font-semibold text-emerald-400" : "whitespace-nowrap font-semibold text-rose-400"}>
                  {pos.unrealizedPnl >= 0 ? "+" : ""}${pos.unrealizedPnl.toFixed(2)} ({pos.unrealizedPnlPct}%)
                </span>
                <button
                  onClick={() => void onCloseSymbol(pos.symbol)}
                  className="rounded bg-slate-800 px-2 py-0.5 text-[11px] text-slate-200 hover:bg-rose-600/80"
                >
                  {t("term.close")}
                </button>
              </div>
            </div>
          ))}

          {openOrders.map((ord) => (
            <div
              key={ord.id}
              className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded border border-slate-800/60 bg-[#0e121c] px-2.5 py-1 font-mono text-[11px] tabular-nums text-slate-300"
            >
              <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] uppercase text-amber-300">
                  {ord.clientOrderId?.endsWith(":tp")
                    ? "OCO TP"
                    : ord.clientOrderId?.endsWith(":sl")
                      ? "OCO SL"
                      : ord.type}
                </span>
                <span>{ord.side.toUpperCase()}</span>
                <span className="font-semibold text-slate-100">{ord.symbol}</span>
                <span className="text-slate-400">
                  Qty {ord.quantity !== undefined ? Number(ord.quantity.toFixed(6)) : "—"}
                </span>
                <span className="text-slate-300">
                  @ ${(ord.limitPrice ?? ord.stopPrice ?? 0).toFixed(2)}
                </span>
              </div>
              <button
                onClick={async () => {
                  await api.cancelOrder(ord.id);
                  onToast("warn", `Canceled ${ord.symbol} order`);
                  await onRefresh();
                }}
                className="text-slate-400 hover:text-rose-400"
              >
                {t("term.cancel")}
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
