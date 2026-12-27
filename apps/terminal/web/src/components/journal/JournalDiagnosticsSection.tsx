import { useI18n } from "../../i18n";
import { formatSignedUsdCompact } from "../../journalRolling";
import { formatSideProfitFactor } from "../../journalSideSplit";
import type { auditJournalOutliers } from "../../journalOutlierAudit";
import type { evaluateJournalFeeDrag } from "../../journalFeeDrag";
import type { evaluateJournalPfStability } from "../../journalPfStability";
import type { computeJournalHoldEfficiency } from "../../journalHoldEfficiency";
import type { computeJournalSizingDiscipline } from "../../journalSizingDiscipline";
import type { computeJournalMistakeCost } from "../../journalMistakeCost";
import { CollapsibleAuditSection } from "../CollapsibleAuditSection";

export interface JournalDiagnosticsSectionProps {
  closedTrades: number;
  outlierAudit: ReturnType<typeof auditJournalOutliers>;
  sizingAudit: ReturnType<typeof computeJournalSizingDiscipline>;
  mistakeCost: ReturnType<typeof computeJournalMistakeCost>;
  feeDrag: ReturnType<typeof evaluateJournalFeeDrag>;
  pfStability: ReturnType<typeof evaluateJournalPfStability>;
  holdEfficiency: ReturnType<typeof computeJournalHoldEfficiency>;
}

export function JournalDiagnosticsSection({
  closedTrades,
  outlierAudit,
  sizingAudit,
  mistakeCost,
  feeDrag,
  pfStability,
  holdEfficiency,
}: JournalDiagnosticsSectionProps) {
  const { t } = useI18n();
  return (
        <CollapsibleAuditSection
          storageKey="luxalgo.jrn.deepDiagnostics"
          title={t("jrn.deepDiag.title")}
          count={6}
        >
        {/* Top-3 Best/Worst Outlier & Tail-Risk Audit */}
        {outlierAudit.totalClosed > 0 && (
          <div className="rounded-lg border border-slate-800 bg-[#0d121c] px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10.5px] tabular-nums">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-400">
                <span className="font-sans text-xs font-semibold text-slate-200">
                  {t("jrn.out.title")}
                </span>
                <span>
                  {t("jrn.out.top3Win")}:{" "}
                  <strong className="text-emerald-300">
                    {outlierAudit.topWins.length > 0 ? formatSignedUsdCompact(outlierAudit.top3WinSum) : "—"}
                  </strong>
                  {outlierAudit.top3WinShareOfGpPct !== null && (
                    <span className="ml-1 text-slate-500">
                      ({outlierAudit.top3WinShareOfGpPct.toFixed(0)}% {t("jrn.out.vsGp")})
                    </span>
                  )}
                </span>
                <span>
                  {t("jrn.out.worst3")}:{" "}
                  <strong className={outlierAudit.worstLosses.length > 0 ? "text-rose-300" : "text-slate-300"}>
                    {outlierAudit.worstLosses.length > 0 ? formatSignedUsdCompact(outlierAudit.worst3LossSum) : "—"}
                  </strong>
                  {outlierAudit.worstLossVsGpPct !== null && (
                    <span className="ml-1 text-slate-500">
                      ({outlierAudit.worstLossVsGpPct.toFixed(0)}% {t("jrn.out.vsGp")})
                    </span>
                  )}
                </span>
                <span>
                  {t("jrn.out.exTop1")}:{" "}
                  <strong className={outlierAudit.netExcludingTopWin >= 0 ? "text-cyan-300" : "text-rose-300"}>
                    {formatSignedUsdCompact(outlierAudit.netExcludingTopWin)}
                  </strong>
                </span>
              </div>
              <span
                className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                  outlierAudit.tier === "tail_risk"
                    ? "bg-rose-500/20 text-rose-300"
                    : outlierAudit.tier === "outlier_dependent"
                      ? "bg-amber-500/20 text-amber-200"
                      : "bg-emerald-500/15 text-emerald-300"
                }`}
              >
                {outlierAudit.tier === "tail_risk"
                  ? t("jrn.out.tailRisk")
                  : outlierAudit.tier === "outlier_dependent"
                    ? t("jrn.out.outlierDep")
                    : t("jrn.out.balanced")}
              </span>
            </div>
          </div>
        )}

        {/* Position-Sizing Discipline & Oversized-Trade Tilt Audit */}
        {sizingAudit.tier !== "empty" && sizingAudit.tier !== "insufficient" && (
          <div className="rounded-lg border border-slate-800 bg-[#0d121c] px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10.5px] tabular-nums">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-400">
                <span className="font-sans text-xs font-semibold text-slate-200">
                  {t("jrn.size.title")}
                </span>
                <span>
                  {t("jrn.size.median")}:{" "}
                  <strong className="text-slate-200">
                    ${Math.round(sizingAudit.medianNotional).toLocaleString()}
                  </strong>{" "}
                  <span className="text-slate-500">
                    ({t("jrn.size.cv")} {(sizingAudit.cv * 100).toFixed(0)}%)
                  </span>
                </span>
                <span>
                  {t("jrn.size.oversized")}:{" "}
                  <strong className={sizingAudit.oversized.netPnl < 0 ? "text-rose-300" : sizingAudit.oversized.count > 0 ? "text-amber-200" : "text-slate-300"}>
                    {sizingAudit.oversized.count}/{sizingAudit.totalClosed}
                  </strong>
                  {sizingAudit.oversized.count > 0 && (
                    <span className="ml-1 text-slate-500">
                      ({sizingAudit.oversized.winRatePct.toFixed(0)}% ·{" "}
                      {formatSignedUsdCompact(sizingAudit.oversized.netPnl)})
                    </span>
                  )}
                </span>
                {sizingAudit.disciplined.count > 0 && (
                  <span>
                    {t("jrn.size.base")}:{" "}
                    <strong className={sizingAudit.disciplined.netPnl >= 0 ? "text-emerald-300" : "text-rose-300"}>
                      {sizingAudit.disciplined.winRatePct.toFixed(0)}% ·{" "}
                      {formatSignedUsdCompact(sizingAudit.disciplined.netPnl)}
                    </strong>
                  </span>
                )}
              </div>
              <span
                className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                  sizingAudit.tier === "tilted"
                    ? "bg-rose-500/20 text-rose-300"
                    : sizingAudit.tier === "erratic"
                      ? "bg-amber-500/20 text-amber-200"
                      : "bg-emerald-500/15 text-emerald-300"
                }`}
              >
                {sizingAudit.tier === "tilted"
                  ? t("jrn.size.tilted")
                  : sizingAudit.tier === "erratic"
                    ? t("jrn.size.erratic")
                    : t("jrn.size.disciplined")}
              </span>
            </div>
          </div>
        )}

        {/* Mistake-Tag Cost Attribution Strip */}
        {mistakeCost.tier !== "empty" && (
          <div className="rounded-lg border border-slate-800 bg-[#0d121c] px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10.5px] tabular-nums">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-400">
                <span className="font-sans text-xs font-semibold text-slate-200">
                  {t("jrn.mst.title")} ({mistakeCost.taggedTradeCount})
                </span>
                {mistakeCost.topMistake && (
                  <span>
                    {t("jrn.mst.top")}:{" "}
                    <strong className="text-rose-300">
                      {mistakeCost.topMistake.label}
                    </strong>{" "}
                    ({mistakeCost.topMistake.count}t ·{" "}
                    {formatSignedUsdCompact(mistakeCost.topMistake.netPnlUsd)})
                  </span>
                )}
                {mistakeCost.totalMistakeLossUsd > 0 && (
                  <span>
                    {t("jrn.mst.lossShare")}:{" "}
                    <strong
                      className={
                        mistakeCost.tier === "severe"
                          ? "text-rose-300"
                          : mistakeCost.tier === "moderate"
                            ? "text-amber-200"
                            : "text-slate-200"
                      }
                    >
                      {mistakeCost.mistakeShareOfGrossLossPct.toFixed(0)}%
                    </strong>
                  </span>
                )}
              </div>
              <span
                className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                  mistakeCost.tier === "severe"
                    ? "bg-rose-500/20 text-rose-300"
                    : mistakeCost.tier === "moderate"
                      ? "bg-amber-500/20 text-amber-200"
                      : "bg-emerald-500/15 text-emerald-300"
                }`}
              >
                {mistakeCost.tier === "severe"
                  ? t("jrn.mst.severe")
                  : mistakeCost.tier === "moderate"
                    ? t("jrn.mst.moderate")
                    : t("jrn.mst.contained")}
              </span>
            </div>
          </div>
        )}

        {/* Fee-to-PnL Efficiency & Overtrading Pace Guard */}
        {feeDrag.tier !== "empty" && (
          <div className="rounded-lg border border-slate-800 bg-[#0d121c] px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10.5px] tabular-nums">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-400">
                <span className="font-sans text-xs font-semibold text-slate-200">
                  {t("jrn.fee.title")}
                </span>
                <span>
                  {t("jrn.fee.fees")}:{" "}
                  <strong className={feeDrag.isHeavyFees ? "text-rose-300" : "text-amber-300"}>
                    ${feeDrag.feesUsd.toFixed(2)}
                  </strong>
                  {feeDrag.feeShareOfGpPct !== null && (
                    <span className="ml-1 text-slate-500">
                      ({feeDrag.feeShareOfGpPct.toFixed(1)}% {t("jrn.out.vsGp")})
                    </span>
                  )}
                </span>
                <span>
                  {t("jrn.fee.avgPerDay")}:{" "}
                  <strong className={feeDrag.isOvertrading ? "text-rose-300" : "text-cyan-300"}>
                    {feeDrag.avgTradesPerDay.toFixed(1)} {t("jrn.fee.perDayUnit")}
                  </strong>
                  <span className="ml-1 text-slate-500">
                    ({t("jrn.fee.peakDay")} {feeDrag.peakDayTrades})
                  </span>
                </span>
              </div>
              <span
                className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                  feeDrag.tier === "overtrading"
                    ? "bg-rose-500/20 text-rose-300"
                    : feeDrag.tier === "heavy_fees"
                      ? "bg-amber-500/20 text-amber-200"
                      : "bg-emerald-500/15 text-emerald-300"
                }`}
              >
                {feeDrag.tier === "overtrading"
                  ? t("jrn.fee.overtrading")
                  : feeDrag.tier === "heavy_fees"
                    ? t("jrn.fee.heavyFees")
                    : t("jrn.fee.efficient")}
              </span>
            </div>
          </div>
        )}

        {/* Profit-Factor Stability & Win-Loss Asymmetry Strip */}
        {pfStability.tier !== "insufficient" && (
          <div className="rounded-lg border border-slate-800 bg-[#0d121c] px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2 font-mono text-[10.5px] tabular-nums">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-400">
                <span className="font-sans text-xs font-semibold text-slate-200">
                  {t("jrn.pf.title")}
                </span>
                <span>
                  {t("jrn.pf.pf")}:{" "}
                  <strong className="text-slate-300">
                    {pfStability.firstHalf.profitFactorIsInfinite
                      ? "∞"
                      : pfStability.firstHalf.profitFactor !== null
                        ? pfStability.firstHalf.profitFactor.toFixed(2)
                        : "—"}
                  </strong>
                  <span className="mx-1 text-slate-600">→</span>
                  <strong
                    className={
                      pfStability.tier === "expanding"
                        ? "text-emerald-300"
                        : pfStability.tier === "decaying"
                          ? "text-rose-300"
                          : "text-cyan-300"
                    }
                  >
                    {pfStability.secondHalf.profitFactorIsInfinite
                      ? "∞"
                      : pfStability.secondHalf.profitFactor !== null
                        ? pfStability.secondHalf.profitFactor.toFixed(2)
                        : "—"}
                  </strong>
                  {pfStability.pfDelta !== null && (
                    <span className="ml-1 text-slate-500">
                      ({pfStability.pfDelta >= 0 ? "+" : ""}
                      {pfStability.pfDelta.toFixed(2)})
                    </span>
                  )}
                </span>
                <span>
                  {t("jrn.pf.wlRatio")}:{" "}
                  <strong className="text-slate-300">
                    {pfStability.firstHalf.winLossRatio !== null ? `${pfStability.firstHalf.winLossRatio.toFixed(2)}x` : "—"}
                  </strong>
                  <span className="mx-1 text-slate-600">→</span>
                  <strong className="text-slate-100">
                    {pfStability.secondHalf.winLossRatio !== null ? `${pfStability.secondHalf.winLossRatio.toFixed(2)}x` : "—"}
                  </strong>
                  {pfStability.asymmetryDelta !== null && (
                    <span className="ml-1 text-slate-500">
                      ({pfStability.asymmetryDelta >= 0 ? "+" : ""}
                      {pfStability.asymmetryDelta.toFixed(2)}x)
                    </span>
                  )}
                </span>
                <span className="text-[10px] text-slate-500">
                  {t("jrn.pf.h1")} {pfStability.firstHalf.trades} · {t("jrn.pf.h2")} {pfStability.secondHalf.trades}
                </span>
              </div>
              <span
                className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                  pfStability.tier === "expanding"
                    ? "bg-emerald-500/15 text-emerald-300"
                    : pfStability.tier === "decaying"
                      ? "bg-rose-500/20 text-rose-300"
                      : "bg-cyan-500/15 text-cyan-300"
                }`}
              >
                {pfStability.tier === "expanding"
                  ? t("jrn.pf.expanding")
                  : pfStability.tier === "decaying"
                    ? t("jrn.pf.decaying")
                    : t("jrn.pf.stable")}
              </span>
            </div>
          </div>
        )}

        {/* Holding-Time vs Return Efficiency Strip */}
        {holdEfficiency.totalClosed > 0 && (
          <div className="rounded-lg border border-slate-800 bg-[#0d121c] px-4 py-3 font-mono text-[10.5px] tabular-nums">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <span className="font-sans text-xs font-semibold text-slate-200">
                {t("jrn.heff.title")}
              </span>
              {holdEfficiency.bestEfficiencyId && (
                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold uppercase text-emerald-300">
                  {t("jrn.heff.bestEff")}:{" "}
                  {holdEfficiency.buckets.find((b) => b.id === holdEfficiency.bestEfficiencyId)?.label}
                </span>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {holdEfficiency.buckets.map((b) => {
                const isBest = holdEfficiency.bestEfficiencyId === b.id;
                const col =
                  b.trades === 0
                    ? "text-slate-500"
                    : b.netPnlUsd > 0
                      ? "text-emerald-300"
                      : b.netPnlUsd < 0
                        ? "text-rose-300"
                        : "text-slate-300";
                return (
                  <div
                    key={b.id}
                    className={`rounded border px-2.5 py-1.5 ${
                      isBest
                        ? "border-emerald-500/35 bg-emerald-950/15"
                        : "border-slate-800/80 bg-[#090c13]"
                    }`}
                  >
                    <div className="flex items-center justify-between text-[9.5px] text-slate-400">
                      <span className="font-semibold text-slate-200">{b.label}</span>
                      <span>
                        {b.trades}t{b.winRatePct !== null ? ` · ${b.winRatePct.toFixed(0)}%` : ""}
                      </span>
                    </div>
                    <div className={`mt-0.5 font-bold ${col}`}>
                      {b.pnlPerHourUsd !== null
                        ? `${formatSignedUsdCompact(b.pnlPerHourUsd)}${t("jrn.heff.perHr")}`
                        : "—"}
                    </div>
                    <div className="text-[9.5px] text-slate-500">
                      {b.expectancyUsd !== null
                        ? `${formatSignedUsdCompact(b.expectancyUsd)}${t("jrn.heff.perTr")}`
                        : "—"}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
        </CollapsibleAuditSection>
  );
}

