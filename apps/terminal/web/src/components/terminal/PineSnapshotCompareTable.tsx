import type { Dispatch, SetStateAction } from "react";
import { X } from "lucide-react";
import { useI18n } from "../../i18n";
import {
  computePineSnapshotDelta,
  removePineSnapshot,
  savePineSnapshots,
  type PineRunSnapshot,
} from "../../pineCompare";
import {
  computePineCompareDelta,
  formatDeltaPf,
  formatDeltaPp,
  formatDeltaUsd,
} from "../../pineCompareDelta";
import { shortSymbolLabel } from "../../recentSymbols";

export interface PineSnapshotCompareTableProps {
  pineSnapshots: PineRunSnapshot[];
  setPineSnapshots: Dispatch<SetStateAction<PineRunSnapshot[]>>;
}

export function PineSnapshotCompareTable({
  pineSnapshots,
  setPineSnapshots,
}: PineSnapshotCompareTableProps) {
  const { t } = useI18n();
  if (pineSnapshots.length === 0) return null;

  return (
    <div className="rounded border border-slate-800 bg-[#090c13] p-2.5 font-mono text-[10px] tabular-nums">
      <div className="mb-1.5 flex items-center justify-between gap-2">
        <span className="font-sans text-[10.5px] font-semibold text-slate-200">
          {t("term.pineCmp.title")}
        </span>
        <button
          type="button"
          onClick={() => {
            setPineSnapshots([]);
            savePineSnapshots([]);
          }}
          className="rounded border border-slate-700 px-1.5 py-0.5 text-[9.5px] text-slate-400 hover:border-rose-500/50 hover:text-rose-300"
        >
          {t("term.pineCmp.clear")}
        </button>
      </div>
      {(() => {
        const latestSnap = pineSnapshots[0];
        const prevSnap = pineSnapshots[1];
        if (!latestSnap || !prevSnap) return null;
        const d = computePineCompareDelta(latestSnap, prevSnap);
        return (
          <div className="mb-1.5 flex flex-wrap items-center gap-1 rounded border border-slate-800/80 bg-[#0d121d] px-2 py-1 text-[9px]">
            <span className="text-slate-500">{t("term.pineDelta.label")}:</span>
            <span
              className={`rounded px-1 py-0.5 font-bold uppercase ${
                d.verdict === "better"
                  ? "bg-emerald-500/20 text-emerald-300"
                  : d.verdict === "worse"
                    ? "bg-rose-500/20 text-rose-300"
                    : d.verdict === "mixed"
                      ? "bg-amber-500/15 text-amber-300"
                      : "bg-slate-800 text-slate-400"
              }`}
            >
              {d.verdict === "better"
                ? t("term.pineDelta.better")
                : d.verdict === "worse"
                  ? t("term.pineDelta.worse")
                  : d.verdict === "mixed"
                    ? t("term.pineDelta.mixed")
                    : t("term.pineDelta.even")}
            </span>
            <span className={d.netProfitUsd >= 0 ? "font-semibold text-emerald-300" : "font-semibold text-rose-300"}>
              Net {formatDeltaUsd(d.netProfitUsd)}
            </span>
            {d.winRatePp !== null && (
              <span className={d.winRatePp >= 0 ? "text-emerald-300" : "text-rose-300"}>
                WR {formatDeltaPp(d.winRatePp)}
              </span>
            )}
            <span className={d.pfImproved ? "text-cyan-300" : d.pfRegressed ? "text-rose-300" : "text-slate-400"}>
              {t("term.pineDelta.pf")} {formatDeltaPf(d)}
            </span>
            <span className={d.ddImproved ? "text-emerald-300" : d.maxDrawdownPp > 0.05 ? "text-rose-300" : "text-slate-400"}>
              DD {formatDeltaPp(d.maxDrawdownPp)}
            </span>
          </div>
        );
      })()}
      <div className="overflow-x-auto">
        <table className="w-full text-[10px]">
          <thead>
            <tr className="border-b border-slate-800 text-left text-[9px] text-slate-500">
              <th className="py-1 pr-1.5 font-medium">{t("term.pineCmp.colStrategy")}</th>
              <th className="px-1 py-1 text-right font-medium">{t("term.pineCmp.colNet")}</th>
              <th className="px-1 py-1 text-right font-medium">{t("term.pineCmp.colPf")}</th>
              <th className="px-1 py-1 text-right font-medium">{t("term.pineCmp.colDd")}</th>
              <th className="px-1 py-1 text-right font-medium">{t("term.pineCmp.colDelta")}</th>
              <th className="w-4 py-1" />
            </tr>
          </thead>
          <tbody>
            {pineSnapshots.map((row, idx) => {
              const latest = pineSnapshots[0];
              const delta = latest && idx > 0 ? computePineSnapshotDelta(latest, row) : null;
              const pfStr = row.profitFactorInfinite
                ? "∞"
                : row.profitFactor !== null
                  ? row.profitFactor.toFixed(2)
                  : "—";
              return (
                <tr key={row.id} className="border-b border-slate-800/60 last:border-b-0">
                  <td className="max-w-[120px] py-1 pr-1.5">
                    <div className="flex items-center gap-1 truncate text-slate-200">
                      <span className="truncate font-semibold">{row.strategyName}</span>
                      {idx === 0 && (
                        <span className="shrink-0 rounded bg-cyan-500/20 px-1 text-[8px] font-bold text-cyan-300">
                          {t("term.pineCmp.latest")}
                        </span>
                      )}
                    </div>
                    <div className="truncate text-[8.5px] text-slate-500">
                      {shortSymbolLabel(row.symbol)} · {row.timeframe} · {row.closedTrades}t
                    </div>
                  </td>
                  <td className={`px-1 py-1 text-right font-bold ${row.netProfit >= 0 ? "text-emerald-400" : "text-rose-400"}`}>
                    {row.netProfit >= 0 ? "+" : "-"}${Math.abs(Math.round(row.netProfit)).toLocaleString()}
                  </td>
                  <td className="px-1 py-1 text-right text-cyan-300">{pfStr}</td>
                  <td className="px-1 py-1 text-right text-rose-300">{row.maxDrawdownPct.toFixed(1)}%</td>
                  <td className="px-1 py-1 text-right">
                    {delta ? (
                      <span className={delta.netProfitUsd >= 0 ? "text-emerald-400" : "text-rose-400"}>
                        {delta.netProfitUsd >= 0 ? "+" : "-"}${Math.abs(Math.round(delta.netProfitUsd)).toLocaleString()}
                      </span>
                    ) : (
                      <span className="text-slate-600">—</span>
                    )}
                  </td>
                  <td className="py-1 text-right">
                    <button
                      type="button"
                      aria-label={t("term.pineCmp.removeCd")}
                      onClick={() => {
                        setPineSnapshots((prev) => {
                          const next = removePineSnapshot(prev, row.id);
                          savePineSnapshots(next);
                          return next;
                        });
                      }}
                      className="rounded p-0.5 text-slate-500 hover:bg-slate-800 hover:text-rose-300"
                    >
                      <X className="h-2.5 w-2.5" />
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
