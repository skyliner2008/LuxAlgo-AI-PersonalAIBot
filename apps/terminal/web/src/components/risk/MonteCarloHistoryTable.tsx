import { History, X } from "lucide-react";
import type { Dispatch, SetStateAction } from "react";
import { useI18n } from "../../i18n";
import { computeRiskDelta, removeRiskHistory, saveRiskHistory, type RiskHistoryEntry } from "../../riskHistory";

export interface MonteCarloHistoryTableProps {
  mcHistory: RiskHistoryEntry[];
  setMcHistory: Dispatch<SetStateAction<RiskHistoryEntry[]>>;
}

export function MonteCarloHistoryTable({
  mcHistory,
  setMcHistory,
}: MonteCarloHistoryTableProps) {
  const { t } = useI18n();
  if (mcHistory.length === 0) return null;

  return (
    <div className="mt-4 rounded-lg border border-slate-800 bg-[#090c13] p-3">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-slate-200">
          <History className="h-3.5 w-3.5 text-cyan-400" />
          <span>{t("risk.hist.title")}</span>
        </div>
        <button
          type="button"
          onClick={() => {
            setMcHistory([]);
            saveRiskHistory([]);
          }}
          className="rounded border border-slate-700 px-2 py-0.5 text-[10px] text-slate-400 hover:border-rose-500/50 hover:text-rose-300"
        >
          {t("risk.hist.clear")}
        </button>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full font-mono text-[11px] tabular-nums">
          <thead>
            <tr className="border-b border-slate-800 text-left text-[10px] text-slate-500">
              <th className="py-1 pr-2 font-medium">{t("risk.hist.colScenario")}</th>
              <th className="px-2 py-1 text-right font-medium">{t("risk.hist.colPass")}</th>
              <th className="px-2 py-1 text-right font-medium">{t("risk.hist.colBlown")}</th>
              <th className="px-2 py-1 text-right font-medium">{t("risk.hist.colPayout")}</th>
              <th className="px-2 py-1 text-right font-medium">{t("risk.hist.colEv")}</th>
              <th className="px-2 py-1 text-right font-medium">{t("risk.hist.colDelta")}</th>
              <th className="w-6 py-1" />
            </tr>
          </thead>
          <tbody>
            {mcHistory.map((row, idx) => {
              const latest = mcHistory[0];
              const delta = latest && idx > 0 ? computeRiskDelta(latest, row) : null;
              return (
                <tr key={row.id} className="border-b border-slate-800/60 last:border-b-0">
                  <td className="py-1.5 pr-2 text-slate-200">
                    <span className="font-semibold">{(row.winRate * 100).toFixed(0)}%</span> · {row.avgWinR.toFixed(1)}R · {row.riskPct}%
                    <span className="ml-1.5 text-[9.5px] text-slate-500">{row.mode === "static-initial" ? "STATIC" : "TRAIL"}</span>
                    {idx === 0 && (
                      <span className="ml-1.5 rounded bg-cyan-500/20 px-1 py-0.5 text-[9px] font-bold text-cyan-300">
                        {t("risk.hist.latest")}
                      </span>
                    )}
                  </td>
                  <td className="px-2 py-1.5 text-right text-emerald-300">{(row.passProb * 100).toFixed(1)}%</td>
                  <td className="px-2 py-1.5 text-right text-rose-300">{(row.blownProb * 100).toFixed(1)}%</td>
                  <td className="px-2 py-1.5 text-right text-cyan-300">{(row.payoutProb * 100).toFixed(1)}%</td>
                  <td className="px-2 py-1.5 text-right text-slate-100">${Math.round(row.evTotal).toLocaleString()}</td>
                  <td className="px-2 py-1.5 text-right">
                    {delta ? (
                      <span className={delta.evTotalUsd >= 0 ? "text-emerald-400" : "text-rose-400"}>
                        {delta.evTotalUsd >= 0 ? "+" : ""}${Math.round(delta.evTotalUsd).toLocaleString()}
                      </span>
                    ) : (
                      <span className="text-slate-600">—</span>
                    )}
                  </td>
                  <td className="py-1.5 text-right">
                    <button
                      type="button"
                      aria-label={t("risk.hist.removeCd")}
                      onClick={() => {
                        setMcHistory((prev) => {
                          const next = removeRiskHistory(prev, row.id);
                          saveRiskHistory(next);
                          return next;
                        });
                      }}
                      className="rounded p-0.5 text-slate-500 hover:bg-slate-800 hover:text-rose-300"
                    >
                      <X className="h-3 w-3" />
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
