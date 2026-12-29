import { Trash2 } from "lucide-react";
import { useI18n } from "../../i18n";
import {
  classifyWorkingOrderKind,
  countOrdersByKind,
  filterWorkingOrders,
  groupOrdersBySymbol,
  summarizeOrderNotional,
} from "../../ordersFilter";
import type { OrderView, PositionView } from "../../types";

export interface OcoWorkingOrdersSectionProps {
  positions: readonly PositionView[];
  allOrders: readonly OrderView[];
  orderSymFilter: string | null;
  setOrderSymFilter: (v: string | null) => void;
  confirmBulkCancelSym: string | null;
  setConfirmBulkCancelSym: (v: string | null) => void;
  bulkCanceling: boolean;
  orderBusyId: string | null;
  handleBulkCancelSymbol: (symbol: string) => Promise<void>;
  handleCancelLeg: (ord: OrderView) => Promise<void>;
}

/**
 * Working Orders summary, symbol filter pills, bulk-cancel confirmation, and standalone rows.
 * Extracted from `OcoBracketManager.tsx` (Wave 93, Cycle 528 modular headroom refactor).
 */
export function OcoWorkingOrdersSection({
  positions,
  allOrders,
  orderSymFilter,
  setOrderSymFilter,
  confirmBulkCancelSym,
  setConfirmBulkCancelSym,
  bulkCanceling,
  orderBusyId,
  handleBulkCancelSymbol,
  handleCancelLeg,
}: OcoWorkingOrdersSectionProps) {
  const { t } = useI18n();
  if (allOrders.length === 0) return null;

  const posSyms = new Set(positions.map((p) => p.symbol.toUpperCase()));
  const groups = groupOrdersBySymbol([...allOrders]);
  const visibleOrders = filterWorkingOrders([...allOrders], orderSymFilter);
  const kindCounts = countOrdersByKind(visibleOrders);
  const totalNotional = summarizeOrderNotional(visibleOrders);
  const displayRows = orderSymFilter
    ? visibleOrders
    : visibleOrders.filter((o) => !posSyms.has(o.symbol.toUpperCase()));

  return (
    <div className="space-y-2 rounded-lg border border-slate-800/80 bg-[#090c13] p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 font-mono text-[10.5px] tabular-nums">
          <span className="font-sans font-semibold uppercase tracking-wide text-slate-300">
            {t("exec.ord.summaryTitle")} ({visibleOrders.length})
          </span>
          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-emerald-300">TP {kindCounts.tp}</span>
          <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-rose-300">SL {kindCounts.sl}</span>
          <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-cyan-300">LMT {kindCounts.limit}</span>
          <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-300">STP {kindCounts.stop}</span>
          <span className="text-slate-400">
            {t("exec.ord.notional")}: ${Math.round(totalNotional).toLocaleString()}
          </span>
        </div>
        {orderSymFilter && confirmBulkCancelSym !== orderSymFilter && (
          <button
            type="button"
            disabled={bulkCanceling}
            onClick={() => setConfirmBulkCancelSym(orderSymFilter)}
            className="inline-flex items-center gap-1 rounded border border-rose-500/40 bg-rose-500/15 px-2 py-0.5 text-[10px] font-semibold text-rose-200 hover:bg-rose-500/25 disabled:opacity-50"
          >
            <Trash2 className="h-3 w-3" /> {t("exec.ord.cancelSymbol")} ({orderSymFilter})
          </button>
        )}
      </div>

      <div className="flex flex-wrap items-center gap-1">
        <button
          type="button"
          onClick={() => {
            setOrderSymFilter(null);
            setConfirmBulkCancelSym(null);
          }}
          className={`rounded px-2 py-0.5 font-mono text-[10px] font-semibold transition ${
            orderSymFilter === null
              ? "bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-500/40"
              : "bg-slate-800/80 text-slate-400 hover:text-slate-200"
          }`}
        >
          {t("exec.ord.all")} ({allOrders.length})
        </button>
        {groups.map((grp) => (
          <button
            key={grp.symbol}
            type="button"
            onClick={() => {
              const next = orderSymFilter === grp.symbol ? null : grp.symbol;
              setOrderSymFilter(next);
              setConfirmBulkCancelSym(null);
            }}
            className={`rounded px-2 py-0.5 font-mono text-[10px] font-semibold transition ${
              orderSymFilter === grp.symbol
                ? "bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-500/40"
                : "bg-slate-800/80 text-slate-400 hover:text-slate-200"
            }`}
          >
            {grp.symbol} ({grp.orders.length})
          </button>
        ))}
      </div>

      {confirmBulkCancelSym && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-rose-500/45 bg-rose-950/25 px-2.5 py-1.5 text-[11px] text-rose-200">
          <span>
            {t("exec.ord.confirmCancel")} <strong>{filterWorkingOrders([...allOrders], confirmBulkCancelSym).length}</strong> · <strong>{confirmBulkCancelSym}</strong>?
          </span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={bulkCanceling}
              onClick={() => setConfirmBulkCancelSym(null)}
              className="rounded bg-slate-800 px-2 py-0.5 text-[10px] text-slate-300 hover:bg-slate-700"
            >
              {t("exec.ord.keepBtn")}
            </button>
            <button
              type="button"
              disabled={bulkCanceling}
              onClick={() => void handleBulkCancelSymbol(confirmBulkCancelSym)}
              className="rounded bg-rose-600 px-2.5 py-0.5 text-[10px] font-bold text-white hover:bg-rose-500 disabled:opacity-50"
            >
              {bulkCanceling ? t("exec.ord.canceling") : t("exec.ord.cancelSymbol")}
            </button>
          </div>
        </div>
      )}

      {displayRows.length > 0 && (
        <div className="space-y-1.5 border-t border-slate-800/70 pt-2">
          {!orderSymFilter && (
            <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500">
              {t("exec.ocoStandalone")}
            </div>
          )}
          {displayRows.map((ord) => {
            const level = ord.limitPrice ?? ord.stopPrice ?? 0;
            const pxDec = level > 0 && level < 10 ? 5 : 2;
            const kind = classifyWorkingOrderKind(ord);
            const isStandalone = !posSyms.has(ord.symbol.toUpperCase());
            return (
              <div
                key={ord.id}
                className="flex flex-wrap items-center justify-between gap-2 font-mono text-[11px] tabular-nums"
              >
                <div className="flex flex-wrap items-center gap-1.5 text-slate-200">
                  <span
                    className={`rounded px-1 py-0.5 text-[9px] font-bold uppercase ${
                      kind === "tp"
                        ? "bg-emerald-500/20 text-emerald-300"
                        : kind === "sl"
                          ? "bg-rose-500/20 text-rose-300"
                          : kind === "limit"
                            ? "bg-cyan-500/20 text-cyan-300"
                            : "bg-amber-500/20 text-amber-300"
                    }`}
                  >
                    {kind}
                  </span>
                  <span>
                    {ord.symbol} · {ord.side.toUpperCase()} {ord.quantity ?? "—"} @ ${level > 0 ? level.toFixed(pxDec) : "MKT"}
                  </span>
                  {isStandalone && (
                    <span className="rounded bg-slate-800 px-1 py-0.5 text-[9px] text-slate-400">
                      {t("exec.ord.standaloneTag")}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  disabled={orderBusyId === ord.id || bulkCanceling}
                  onClick={() => void handleCancelLeg(ord)}
                  className="rounded bg-rose-500/15 px-2 py-0.5 text-[10px] font-semibold text-rose-300 hover:bg-rose-500/25 disabled:opacity-50"
                >
                  {t("exec.ocoCancelLeg")}
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
