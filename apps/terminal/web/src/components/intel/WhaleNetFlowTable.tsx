import { useMemo } from "react";
import { useI18n } from "../../i18n";
import {
  formatCompactSignedUsd,
  sortWhaleNetFlow,
  summarizeWhaleNetFlow,
  type NetFlowSortMode,
  type WhaleNetFlowRow,
} from "../../whaleNetFlow";
import { formatPcRatio, type WhalePcRatioSummary } from "../../whalePcRatio";
import { CollapsibleAuditSection } from "../CollapsibleAuditSection";

export interface WhaleNetFlowTableProps {
  whaleNetFlowRows: WhaleNetFlowRow[];
  netFlowSort: NetFlowSortMode;
  setNetFlowSort: (mode: NetFlowSortMode) => void;
  whalePcr: WhalePcRatioSummary;
  resolvedUnderlying: string;
  setWhaleSym: (symbol: string) => void;
}

export function WhaleNetFlowTable({
  whaleNetFlowRows,
  netFlowSort,
  setNetFlowSort,
  whalePcr,
  resolvedUnderlying,
  setWhaleSym,
}: WhaleNetFlowTableProps) {
  const { t } = useI18n();
  const sortedNetFlow = useMemo(
    () => sortWhaleNetFlow(whaleNetFlowRows, netFlowSort),
    [whaleNetFlowRows, netFlowSort],
  );
  const netFlowTotals = useMemo(
    () => summarizeWhaleNetFlow(whaleNetFlowRows),
    [whaleNetFlowRows],
  );

  return (
    <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <h3 className="text-sm font-semibold text-slate-100">{t("intel.netFlow.title")}</h3>
          <span className="shrink-0 whitespace-nowrap font-mono text-[10px] text-slate-500">
            {t("intel.netFlow.formula")}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {netFlowTotals.underlyings > 0 && (
            <span className="shrink-0 whitespace-nowrap rounded border border-slate-800 bg-[#090c13] px-2 py-0.5 font-mono text-[10px] tabular-nums text-slate-300">
              {t("intel.netFlow.aggNet")}:{" "}
              <span className={netFlowTotals.netPremium > 0 ? "font-bold text-emerald-400" : netFlowTotals.netPremium < 0 ? "font-bold text-rose-400" : "text-slate-300"}>
                {formatCompactSignedUsd(netFlowTotals.netPremium)}
              </span>
              <span className="ml-1.5 text-slate-500">
                ({t("intel.netFlow.bull")} {netFlowTotals.bullishCount} · {t("intel.netFlow.bear")} {netFlowTotals.bearishCount})
              </span>
            </span>
          )}
          <div className="flex items-center gap-1">
            {(
              [
                { id: "absNet", label: t("intel.netFlow.sortAbs") },
                { id: "netDesc", label: t("intel.netFlow.sortBull") },
                { id: "netAsc", label: t("intel.netFlow.sortBear") },
                { id: "events", label: t("intel.netFlow.sortEvents") },
              ] as const
            ).map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => setNetFlowSort(s.id)}
                className={`shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 font-mono text-[10px] transition ${
                  netFlowSort === s.id
                    ? "bg-cyan-500/20 font-semibold text-cyan-300 ring-1 ring-cyan-500/40"
                    : "bg-slate-900 text-slate-400 hover:text-slate-200"
                }`}
              >
                {s.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {sortedNetFlow.length === 0 ? (
        <div className="rounded border border-dashed border-slate-800 py-5 text-center text-xs text-slate-500">
          {t("intel.netFlow.empty")}
        </div>
      ) : (
        <>
          {whalePcr.grossTotal > 0 && (
            <div className="mb-3">
              <CollapsibleAuditSection
                compact
                storageKey="intel.whale.pcrAudit"
                title={t("intel.pcr.title")}
                count={1}
              >
                <div className="rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-2 font-mono text-[10px] tabular-nums">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                      <span className="font-sans text-[10.5px] font-semibold text-slate-300">
                        {t("intel.pcr.title")}
                      </span>
                      <span
                        className={`font-bold ${
                          whalePcr.regime === "extreme_put" || whalePcr.regime === "put_heavy"
                            ? "text-rose-300"
                            : whalePcr.regime === "extreme_call" || whalePcr.regime === "call_heavy"
                              ? "text-emerald-300"
                              : "text-cyan-300"
                        }`}
                      >
                        {formatPcRatio(whalePcr.putCallRatio, whalePcr.ratioInfinite)}
                      </span>
                      <span className="text-slate-400">
                        C {whalePcr.callSharePct.toFixed(0)}% / P {whalePcr.putSharePct.toFixed(0)}%
                      </span>
                      {whalePcr.mostExtreme && (
                        <span className="text-slate-500">
                          {t("intel.pcr.topSkew")}:{" "}
                          <strong className="text-slate-200">{whalePcr.mostExtreme.underlying}</strong>{" "}
                          ({formatPcRatio(whalePcr.mostExtreme.pcr, whalePcr.mostExtreme.ratioInfinite)})
                        </span>
                      )}
                    </div>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold ${
                        whalePcr.regime === "extreme_put"
                          ? "bg-rose-500/20 text-rose-300"
                          : whalePcr.regime === "put_heavy"
                            ? "bg-amber-500/20 text-amber-200"
                            : whalePcr.regime === "extreme_call"
                              ? "bg-emerald-500/20 text-emerald-300"
                              : whalePcr.regime === "call_heavy"
                                ? "bg-cyan-500/15 text-cyan-300"
                                : "bg-slate-800 text-slate-300"
                      }`}
                    >
                      {whalePcr.regime === "extreme_put"
                        ? t("intel.pcr.extremePut")
                        : whalePcr.regime === "put_heavy"
                          ? t("intel.pcr.putHeavy")
                          : whalePcr.regime === "extreme_call"
                            ? t("intel.pcr.extremeCall")
                            : whalePcr.regime === "call_heavy"
                              ? t("intel.pcr.callHeavy")
                              : t("intel.pcr.balanced")}
                    </span>
                  </div>
                  <div className="mt-1.5 flex h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                    <div
                      className="h-full bg-emerald-500"
                      style={{ width: `${Math.min(100, Math.max(0, whalePcr.callSharePct))}%` }}
                    />
                    <div
                      className="h-full bg-rose-500"
                      style={{ width: `${Math.min(100, Math.max(0, whalePcr.putSharePct))}%` }}
                    />
                  </div>
                </div>
              </CollapsibleAuditSection>
            </div>
          )}
          <div className="overflow-x-auto">
            <table className="w-full font-mono text-[11px] tabular-nums">
              <thead>
                <tr className="border-b border-slate-800 text-[10px] text-slate-400">
                  <th className="py-1.5 pr-3 text-left">{t("intel.netFlow.colSymbol")}</th>
                  <th className="py-1.5 pr-3 text-right">{t("intel.netFlow.colEvents")}</th>
                  <th className="py-1.5 pr-3 text-right">{t("intel.netFlow.colCallNet")}</th>
                  <th className="py-1.5 pr-3 text-right">{t("intel.netFlow.colPutNet")}</th>
                  <th className="py-1.5 pr-3 text-right">{t("intel.netFlow.colNet")}</th>
                  <th className="py-1.5 text-right">{t("intel.netFlow.colBias")}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/50">
                {sortedNetFlow.map((row) => {
                  const isSelected = resolvedUnderlying === row.underlying;
                  const barPct = netFlowTotals.maxAbsNet > 0
                    ? Math.min(100, (Math.abs(row.netPremium) / netFlowTotals.maxAbsNet) * 100)
                    : 0;
                  const biasLabel = row.bias === "bullish"
                    ? t("intel.netFlow.bull")
                    : row.bias === "bearish"
                      ? t("intel.netFlow.bear")
                      : t("intel.netFlow.flat");
                  const biasCls = row.bias === "bullish"
                    ? "bg-emerald-500/20 text-emerald-300"
                    : row.bias === "bearish"
                      ? "bg-rose-500/20 text-rose-300"
                      : "bg-slate-800 text-slate-400";
                  return (
                    <tr
                      key={row.underlying}
                      className={`transition hover:bg-slate-800/35 ${isSelected ? "bg-cyan-950/25" : ""}`}
                    >
                      <td className="py-1.5 pr-3">
                        <button
                          type="button"
                          onClick={() => setWhaleSym(row.underlying)}
                          className={`shrink-0 whitespace-nowrap font-bold transition hover:underline ${
                            isSelected ? "text-cyan-300" : "text-slate-100"
                          }`}
                        >
                          {row.underlying}
                        </button>
                      </td>
                      <td className="py-1.5 pr-3 text-right text-slate-300">{row.events}</td>
                      <td className={`py-1.5 pr-3 text-right ${row.callNet > 0 ? "text-emerald-400" : row.callNet < 0 ? "text-rose-400" : "text-slate-400"}`}>
                        {formatCompactSignedUsd(row.callNet)}
                      </td>
                      <td className={`py-1.5 pr-3 text-right ${row.putNet > 0 ? "text-rose-400" : row.putNet < 0 ? "text-emerald-400" : "text-slate-400"}`}>
                        {formatCompactSignedUsd(row.putNet)}
                      </td>
                      <td className="min-w-[140px] py-1.5 pr-3">
                        <div className="flex items-center justify-end gap-2">
                          <div className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-slate-800 sm:block">
                            <div
                              className={`h-full ${row.netPremium >= 0 ? "bg-emerald-400" : "bg-rose-400"}`}
                              style={{ width: `${barPct}%` }}
                            />
                          </div>
                          <span className={`font-bold ${row.netPremium > 0 ? "text-emerald-400" : row.netPremium < 0 ? "text-rose-400" : "text-slate-300"}`}>
                            {formatCompactSignedUsd(row.netPremium)}
                          </span>
                        </div>
                      </td>
                      <td className="py-1.5 text-right">
                        <span className={`shrink-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[9.5px] font-bold ${biasCls}`}>
                          {biasLabel}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t border-slate-700 bg-[#090c13]/70 text-[10.5px] font-bold text-slate-200">
                  <td className="py-1.5 pr-3">{t("intel.netFlow.total")} ({netFlowTotals.underlyings})</td>
                  <td className="py-1.5 pr-3 text-right">{netFlowTotals.events}</td>
                  <td className={`py-1.5 pr-3 text-right ${netFlowTotals.callNet >= 0 ? "text-emerald-300" : "text-rose-300"}`}>
                    {formatCompactSignedUsd(netFlowTotals.callNet)}
                  </td>
                  <td className={`py-1.5 pr-3 text-right ${netFlowTotals.putNet > 0 ? "text-rose-300" : "text-emerald-300"}`}>
                    {formatCompactSignedUsd(netFlowTotals.putNet)}
                  </td>
                  <td className={`py-1.5 pr-3 text-right ${netFlowTotals.netPremium > 0 ? "text-emerald-300" : netFlowTotals.netPremium < 0 ? "text-rose-300" : "text-slate-300"}`}>
                    {formatCompactSignedUsd(netFlowTotals.netPremium)}
                  </td>
                  <td className="py-1.5 text-right text-slate-400">—</td>
                </tr>
              </tfoot>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
