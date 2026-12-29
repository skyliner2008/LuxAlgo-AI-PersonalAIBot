import { BarChart3, Tag } from "lucide-react";
import { useI18n } from "../../i18n";
import type { computeSymbolBreakdown } from "../../journalAnalytics";
import { formatSignedUsdCompact } from "../../journalRolling";
import type { rankSymbolsByExpectancy } from "../../journalSymbolRank";
import type { computeTagPerformance } from "../../journalTags";

export interface JournalSymbolAndTagBreakdownsProps {
  symbolRows: ReturnType<typeof computeSymbolBreakdown>;
  symbolRank: ReturnType<typeof rankSymbolsByExpectancy>;
  maxAbsSymPnl: number;
  symbolFilter: string | null;
  setSymbolFilter: (v: string | null) => void;
  tagPerfRows: ReturnType<typeof computeTagPerformance>;
  tagFilter: string | null;
  setTagFilter: (v: string | null) => void;
}

export function JournalSymbolAndTagBreakdowns({
  symbolRows,
  symbolRank,
  maxAbsSymPnl,
  symbolFilter,
  setSymbolFilter,
  tagPerfRows,
  tagFilter,
  setTagFilter,
}: JournalSymbolAndTagBreakdownsProps) {
  const { t } = useI18n();
  return (
    <>
      <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-emerald-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              {t("jrn.symTitle")} ({symbolRows.length})
            </h3>
          </div>
          {symbolFilter && (
            <button
              type="button"
              onClick={() => setSymbolFilter(null)}
              className="rounded border border-cyan-500/40 bg-cyan-500/15 px-2 py-0.5 font-mono text-[10.5px] text-cyan-200 hover:bg-cyan-500/25"
            >
              {t("jrn.symFilterActive")}: {symbolFilter} · {t("jrn.symClearFilter")}
            </button>
          )}
        </div>
        {symbolRows.length === 0 ? (
          <div className="rounded border border-dashed border-slate-800 py-5 text-center text-xs text-slate-500">
            {t("jrn.symEmpty")}
          </div>
        ) : (
          <>
            {(symbolRank.topEdge || symbolRank.worstDrag || symbolRank.lowSampleMode) && (
              <div className="mb-2.5 flex flex-wrap items-center gap-2 font-mono text-[10px] tabular-nums">
                {symbolRank.topEdge && (
                  <button
                    type="button"
                    onClick={() =>
                      setSymbolFilter(
                        symbolFilter === symbolRank.topEdge!.symbol
                          ? null
                          : symbolRank.topEdge!.symbol,
                      )
                    }
                    className="rounded border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-emerald-300 transition hover:bg-emerald-500/20"
                  >
                    <strong className="mr-1">{t("jrn.srank.focus")}:</strong>
                    {symbolRank.topEdge.symbol} · {t("jrn.srank.expLabel")}{" "}
                    {formatSignedUsdCompact(symbolRank.topEdge.expectancyUsd)} ({symbolRank.topEdge.trades}t)
                  </button>
                )}
                {symbolRank.worstDrag && (
                  <button
                    type="button"
                    onClick={() =>
                      setSymbolFilter(
                        symbolFilter === symbolRank.worstDrag!.symbol
                          ? null
                          : symbolRank.worstDrag!.symbol,
                      )
                    }
                    className="rounded border border-rose-500/40 bg-rose-500/10 px-2 py-0.5 text-rose-300 transition hover:bg-rose-500/20"
                  >
                    <strong className="mr-1">{t("jrn.srank.avoid")}:</strong>
                    {symbolRank.worstDrag.symbol} · {t("jrn.srank.expLabel")}{" "}
                    {formatSignedUsdCompact(symbolRank.worstDrag.expectancyUsd)} ({symbolRank.worstDrag.trades}t)
                  </button>
                )}
                {symbolRank.lowSampleMode && (
                  <span className="rounded bg-slate-800/80 px-2 py-0.5 text-slate-400">
                    {t("jrn.srank.lowSample")}
                  </span>
                )}
              </div>
            )}
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {symbolRows.map((row) => {
                const active = symbolFilter === row.symbol;
                const barPct = Math.min(100, Math.max(4, (Math.abs(row.netPnl) / maxAbsSymPnl) * 100));
                return (
                  <button
                    key={row.symbol}
                    type="button"
                    onClick={() => setSymbolFilter(active ? null : row.symbol)}
                    className={`rounded-lg border p-3 text-left font-mono text-xs tabular-nums transition ${
                      active
                        ? "border-cyan-500/65 bg-cyan-950/25"
                        : "border-slate-800/90 bg-[#090c13] hover:border-slate-700"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-bold text-slate-100">{row.symbol}</span>
                      <span className={`font-bold ${row.netPnl >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                        {row.netPnl >= 0 ? "+" : ""}${row.netPnl.toFixed(2)}
                      </span>
                    </div>
                    <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px] text-slate-400">
                      <span>
                        {t("jrn.symTrades")}: {row.trades} ({row.wins}/{row.losses}/{row.breakevens})
                      </span>
                      <span>
                        WR {row.winRatePct.toFixed(0)}% · PF {row.profitFactorInfinite ? "∞" : row.profitFactor !== null ? row.profitFactor.toFixed(2) : "—"}
                      </span>
                    </div>
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className={`h-full rounded-full ${row.netPnl >= 0 ? "bg-emerald-500" : "bg-rose-500"}`}
                        style={{ width: `${barPct}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </>
        )}
      </div>

      {tagPerfRows.length > 0 && (
        <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
          <div className="mb-2.5 flex items-center gap-2">
            <Tag className="h-4 w-4 text-amber-400" />
            <h3 className="text-sm font-semibold text-slate-100">
              {t("jrn.tagPerf.title")} ({tagPerfRows.length})
            </h3>
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {tagPerfRows.map((row) => {
              const active = tagFilter?.toLowerCase() === row.tag.toLowerCase();
              return (
                <button
                  key={row.tag}
                  type="button"
                  onClick={() => setTagFilter(active ? null : row.tag)}
                  className={`rounded-lg border p-2.5 text-left font-mono text-xs tabular-nums transition ${
                    active
                      ? "border-cyan-400 bg-cyan-950/25 ring-1 ring-cyan-400/50"
                      : "border-slate-800 bg-[#090c13] hover:border-slate-700"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="truncate font-sans font-semibold text-slate-100">{row.tag}</span>
                    <span className={row.netPnl >= 0 ? "font-bold text-emerald-400" : "font-bold text-rose-400"}>
                      {row.netPnl >= 0 ? "+" : ""}${row.netPnl.toFixed(0)}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[10px] text-slate-400">
                    <span>{row.trades} {t("jrn.tagPerf.trades")}</span>
                    <span>
                      {t("jrn.tagPerf.wr")} {row.winRatePct !== null ? `${row.winRatePct.toFixed(0)}%` : "—"} · {t("jrn.tagPerf.pf")}{" "}
                      {row.profitFactorIsInfinite ? "∞" : row.profitFactor !== null ? row.profitFactor.toFixed(2) : "—"}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}
