import { useI18n } from "../../i18n";
import { CollapsibleAuditSection } from "../CollapsibleAuditSection";
import { computeExecFillQuality, formatSlippageBps } from "../../execFillQuality";
import { computeOpenOrderGaps, formatRestingAge } from "../../execOpenOrderGap";
import { computeLongShortExposure } from "../../execLongShortExposure";
import { analyzeExecPnlDrivers } from "../../execPnlDriver";
import { auditExecVenueCosts } from "../../execVenueCostAudit";
import { computeExecPositionAges } from "../../execPositionAge";
import { computeExecSideFillRatio } from "../../execSideFillRatio";
import { computeExecPartialFillAudit } from "../../execPartialFillAudit";
import type { GlobalAppState } from "../../types";

export interface OcoBracketAuditSectionProps {
  state: GlobalAppState;
}

export function OcoBracketAuditSection({ state }: OcoBracketAuditSectionProps) {
  const { t } = useI18n();
  const fillQuality = computeExecFillQuality(state.execution.recentOrders);
  const openOrderGaps = computeOpenOrderGaps(
    state.execution.openOrders,
    state.market.ticks,
    state.execution.positions,
  );
  const dirExposure = computeLongShortExposure(state.execution.positions);
  const pnlDrivers = analyzeExecPnlDrivers(state.execution.positions);
  const venueCosts = auditExecVenueCosts(state.execution.recentOrders);
  const posAges = computeExecPositionAges(
    state.execution.positions,
    state.execution.recentOrders,
  );
  const sideFill = computeExecSideFillRatio(state.execution.recentOrders);
  const partialAudit = computeExecPartialFillAudit(state.execution.recentOrders);
  return (
                <CollapsibleAuditSection
                  storageKey="luxalgo.exec.deepAudit"
                  title={t("exec.deepAudit.title")}
                  count={8}
                >
                {fillQuality.terminalOrders > 0 && (
                  <div
                    className={`flex flex-wrap items-center justify-between gap-2 rounded border px-2.5 py-1.5 font-mono text-[10px] tabular-nums ${
                      fillQuality.tier === "degraded"
                        ? "border-rose-500/45 bg-rose-500/5 text-rose-200"
                        : fillQuality.tier === "caution"
                          ? "border-amber-500/40 bg-amber-500/5 text-amber-100"
                          : "border-slate-800/80 bg-[#090c13] text-slate-300"
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                      <span className="font-sans text-[10.5px] font-semibold text-slate-200">
                        {t("exec.fq.title")} ({fillQuality.terminalOrders})
                      </span>
                      <span className="text-emerald-300">
                        {t("exec.fq.filled")} {fillQuality.fillRatePct?.toFixed(0) ?? 0}% ({fillQuality.filledCount})
                      </span>
                      <span className="text-slate-400">
                        {t("exec.fq.canceled")} {fillQuality.cancelRatePct?.toFixed(0) ?? 0}% ({fillQuality.canceledCount})
                      </span>
                      <span className={fillQuality.rejectedCount > 0 ? "font-bold text-rose-300" : "text-slate-400"}>
                        {t("exec.fq.rejected")} {fillQuality.rejectRatePct?.toFixed(0) ?? 0}% ({fillQuality.rejectedCount})
                      </span>
                      {fillQuality.slippageSamples > 0 && (
                        <span
                          className={
                            (fillQuality.avgSlippageBps ?? 0) > 5
                              ? "font-bold text-amber-200"
                              : "text-cyan-300"
                          }
                        >
                          {t("exec.fq.slippage")} {formatSlippageBps(fillQuality.avgSlippageBps)}
                          {fillQuality.worstSlippageBps !== null
                            ? ` (${t("exec.fq.worst")} ${formatSlippageBps(fillQuality.worstSlippageBps)})`
                            : ""}
                        </span>
                      )}
                    </div>
                    <span
                      className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold ${
                        fillQuality.tier === "degraded"
                          ? "bg-rose-500/20 text-rose-300"
                          : fillQuality.tier === "caution"
                            ? "bg-amber-500/20 text-amber-200"
                            : "bg-emerald-500/15 text-emerald-300"
                      }`}
                    >
                      {fillQuality.tier === "degraded"
                        ? t("exec.fq.tierDegraded")
                        : fillQuality.tier === "caution"
                          ? t("exec.fq.tierCaution")
                          : t("exec.fq.tierHealthy")}
                    </span>
                  </div>
                )}
                {openOrderGaps.totalOrders > 0 && (
                  <div
                    className={`flex flex-wrap items-center justify-between gap-2 rounded border px-2.5 py-1.5 font-mono text-[10px] tabular-nums ${
                      openOrderGaps.crossedCount > 0
                        ? "border-rose-500/45 bg-rose-500/5 text-rose-200"
                        : openOrderGaps.nearCount > 0
                          ? "border-cyan-500/40 bg-cyan-500/5 text-cyan-100"
                          : "border-slate-800/80 bg-[#090c13] text-slate-300"
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                      <span className="font-sans text-[10.5px] font-semibold text-slate-300">
                        {t("exec.gap.title")} ({openOrderGaps.totalOrders})
                      </span>
                      {openOrderGaps.crossedCount > 0 && (
                        <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[9px] font-bold text-rose-300">
                          {t("exec.gap.crossed")} {openOrderGaps.crossedCount}
                        </span>
                      )}
                      {openOrderGaps.nearCount > 0 && (
                        <span className="rounded bg-cyan-500/20 px-1.5 py-0.5 text-[9px] font-bold text-cyan-300">
                          {t("exec.gap.near")} ({openOrderGaps.nearCount})
                        </span>
                      )}
                      {openOrderGaps.closestOrder && (
                        <span className="text-slate-300">
                          {t("exec.gap.closest")}:{" "}
                          <strong className="text-slate-100">
                            {openOrderGaps.closestOrder.symbol} {openOrderGaps.closestOrder.side.toUpperCase()}{" "}
                            {openOrderGaps.closestOrder.gapPct !== null
                              ? `${openOrderGaps.closestOrder.gapPct >= 0 ? "+" : ""}${openOrderGaps.closestOrder.gapPct.toFixed(2)}%`
                              : "—"}
                          </strong>
                        </span>
                      )}
                      {openOrderGaps.noMarkCount > 0 && (
                        <span className="text-slate-500">
                          {t("exec.gap.noMark")} {openOrderGaps.noMarkCount}
                        </span>
                      )}
                    </div>
                    <span className="whitespace-nowrap text-slate-400">
                      {t("exec.gap.oldest")}:{" "}
                      <strong className="text-slate-200">{formatRestingAge(openOrderGaps.oldestAgeMs)}</strong>
                    </span>
                  </div>
                )}
                {dirExposure.grossTotalUsd > 0 && (
                  <div className="rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-2 font-mono text-[10px] tabular-nums">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-slate-400">
                        <span className="font-sans text-[10.5px] font-semibold text-slate-300">
                          {t("exec.dir.title")}
                        </span>
                        <span className="text-emerald-300">
                          L ${Math.round(dirExposure.grossLongUsd).toLocaleString()} ({dirExposure.longCount})
                        </span>
                        <span className="text-rose-300">
                          S ${Math.round(dirExposure.grossShortUsd).toLocaleString()} ({dirExposure.shortCount})
                        </span>
                        <span>
                          {t("exec.dir.net")}:{" "}
                          <strong className={dirExposure.netExposureUsd >= 0 ? "text-emerald-300" : "text-rose-300"}>
                            {dirExposure.netExposureUsd >= 0 ? "+" : "-"}$
                            {Math.round(Math.abs(dirExposure.netExposureUsd)).toLocaleString()}
                          </strong>
                        </span>
                        <span className="text-slate-500">
                          {t("exec.dir.hedge")} {dirExposure.hedgeRatioPct.toFixed(0)}%
                        </span>
                      </div>
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold ${
                          dirExposure.bias === "hedged"
                            ? "bg-cyan-500/15 text-cyan-300"
                            : dirExposure.bias === "long_biased"
                              ? "bg-emerald-500/15 text-emerald-300"
                              : "bg-rose-500/20 text-rose-300"
                        }`}
                      >
                        {dirExposure.bias === "hedged"
                          ? t("exec.dir.hedged")
                          : dirExposure.bias === "long_biased"
                            ? t("exec.dir.longBiased")
                            : t("exec.dir.shortBiased")}
                      </span>
                    </div>
                    <div className="mt-1.5 flex h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className="h-full bg-emerald-500"
                        style={{ width: `${Math.min(100, Math.max(0, dirExposure.longSharePct))}%` }}
                      />
                      <div
                        className="h-full bg-rose-500"
                        style={{ width: `${Math.min(100, Math.max(0, dirExposure.shortSharePct))}%` }}
                      />
                    </div>
                  </div>
                )}
                {pnlDrivers.tier !== "flat" && (
                  <div className="rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-2 font-mono text-[10.5px] tabular-nums">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-slate-400">
                        <span className="font-sans text-[10.5px] font-semibold text-slate-200">
                          {t("exec.drv.title")}
                        </span>
                        {pnlDrivers.topContributor && (
                          <span>
                            {t("exec.drv.topWin")}:{" "}
                            <strong className="text-emerald-300">
                              {pnlDrivers.topContributor.symbol} +$
                              {Math.round(pnlDrivers.topContributor.pnlUsd).toLocaleString()}
                            </strong>{" "}
                            <span className="text-slate-500">
                              ({pnlDrivers.topContributor.absSharePct.toFixed(0)}%)
                            </span>
                          </span>
                        )}
                        {pnlDrivers.topDrag && (
                          <span>
                            {t("exec.drv.topDrag")}:{" "}
                            <strong className="text-rose-300">
                              {pnlDrivers.topDrag.symbol} -$
                              {Math.round(Math.abs(pnlDrivers.topDrag.pnlUsd)).toLocaleString()}
                            </strong>{" "}
                            <span className="text-slate-500">
                              ({pnlDrivers.topDrag.absSharePct.toFixed(0)}%)
                            </span>
                          </span>
                        )}
                      </div>
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                          pnlDrivers.tier === "concentrated"
                            ? "bg-amber-500/20 text-amber-200"
                            : "bg-emerald-500/15 text-emerald-300"
                        }`}
                      >
                        {pnlDrivers.tier === "concentrated"
                          ? t("exec.drv.concentrated")
                          : t("exec.drv.balanced")}
                      </span>
                    </div>
                  </div>
                )}
                {venueCosts.totalFills > 0 && (
                  <div className="rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-2 font-mono text-[10.5px] tabular-nums">
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2">
                      <span className="font-sans text-[10.5px] font-semibold text-slate-300">
                        {t("exec.vcost.title")} ({venueCosts.totalPairs})
                      </span>
                      <span
                        className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                          venueCosts.tier === "high_cost"
                            ? "bg-rose-500/20 text-rose-300"
                            : venueCosts.tier === "moderate"
                              ? "bg-amber-500/20 text-amber-200"
                              : "bg-emerald-500/15 text-emerald-300"
                        }`}
                      >
                        {venueCosts.tier === "high_cost"
                          ? t("exec.vcost.highCost")
                          : venueCosts.tier === "moderate"
                            ? t("exec.vcost.moderate")
                            : t("exec.vcost.efficient")}
                      </span>
                    </div>
                    <div className="space-y-1">
                      {venueCosts.rows.map((row) => (
                        <div
                          key={`${row.symbol}:${row.venue}`}
                          className="flex flex-wrap items-center justify-between gap-2 text-[10px] text-slate-400"
                        >
                          <span>
                            <strong className="text-slate-200">{row.symbol}</strong>{" "}
                            <span className="text-slate-500">{row.venue}</span>{" "}
                            <span className="text-slate-600">({row.fills} {t("exec.vcost.fills")})</span>
                          </span>
                          <span className="whitespace-nowrap">
                            {t("exec.vcost.slip")}{" "}
                            <strong
                              className={
                                (row.avgSlippageBps ?? 0) > 15
                                  ? "text-rose-300"
                                  : (row.avgSlippageBps ?? 0) > 5
                                    ? "text-amber-300"
                                    : "text-emerald-300"
                              }
                            >
                              {formatSlippageBps(row.avgSlippageBps)}
                            </strong>
                            {row.avgFeeBps !== null && (
                              <span className="ml-2 text-slate-500">
                                {t("exec.vcost.fee")} {row.avgFeeBps.toFixed(1)} bp
                              </span>
                            )}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {posAges.totalPositions > 0 && (
                  <div
                    className={`rounded border px-2.5 py-1.5 font-mono text-[10px] tabular-nums ${
                      posAges.tier === "aged"
                        ? "border-rose-500/40 bg-rose-950/15 text-rose-100"
                        : posAges.tier === "carry"
                          ? "border-amber-500/40 bg-amber-950/15 text-amber-100"
                          : "border-slate-800/80 bg-[#090c13] text-slate-300"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-sans text-[10px] font-semibold text-slate-200">
                        {t("exec.age.title")} ({posAges.totalPositions})
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        {posAges.knownCount > 0 && (
                          <span className="text-slate-400">
                            {t("exec.age.carry")}{" "}
                            <strong
                              className={
                                posAges.overnightSharePct >= 60
                                  ? "text-rose-300"
                                  : posAges.overnightSharePct >= 25
                                    ? "text-amber-300"
                                    : "text-emerald-300"
                              }
                            >
                              {posAges.overnightSharePct.toFixed(0)}%
                            </strong>
                          </span>
                        )}
                        {posAges.oldestSymbol && posAges.oldestAgeMs !== null && (
                          <span className="text-slate-400">
                            {t("exec.age.oldest")}{" "}
                            <strong className="text-slate-100">
                              {posAges.oldestSymbol} {formatRestingAge(posAges.oldestAgeMs)}
                            </strong>
                          </span>
                        )}
                        <span
                          className={`rounded px-1.5 py-0.5 text-[8.5px] font-bold uppercase ${
                            posAges.tier === "aged"
                              ? "bg-rose-500/20 text-rose-300"
                              : posAges.tier === "carry"
                                ? "bg-amber-500/20 text-amber-200"
                                : posAges.tier === "fresh"
                                  ? "bg-emerald-500/20 text-emerald-300"
                                  : "bg-slate-700/40 text-slate-300"
                          }`}
                        >
                          {posAges.tier === "aged"
                            ? t("exec.age.aged")
                            : posAges.tier === "carry"
                              ? t("exec.age.carry")
                              : posAges.tier === "fresh"
                                ? t("exec.age.fresh")
                                : t("exec.age.unknown")}
                        </span>
                      </div>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[9.5px] text-slate-400">
                      {posAges.buckets
                        .filter((b) => b.count > 0)
                        .map((b) => (
                          <span key={b.bucket}>
                            {b.bucket === "intraday"
                              ? t("exec.age.intraday")
                              : b.bucket === "overnight"
                                ? t("exec.age.overnight")
                                : b.bucket === "multi_day"
                                  ? t("exec.age.multiDay")
                                  : t("exec.age.unknown")}{" "}
                            <strong className="text-slate-200">{b.count}</strong>{" "}
                            <span className="text-slate-500">
                              (${Math.round(b.notionalUsd).toLocaleString()})
                            </span>
                          </span>
                        ))}
                    </div>
                  </div>
                )}
                {sideFill.totalOrders > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-1.5 font-mono text-[10px] tabular-nums">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-slate-400">
                      <span className="font-sans text-[10px] font-semibold text-slate-200">
                        {t("exec.sfill.title")} ({sideFill.totalOrders})
                      </span>
                      <span>
                        <strong className="text-emerald-300">{t("exec.sfill.buy")}</strong>{" "}
                        {sideFill.buy.total} ({sideFill.buy.fillRatePct.toFixed(0)}%{sideFill.buy.canceled + sideFill.buy.rejected > 0 ? ` · ${sideFill.buy.canceled}c/${sideFill.buy.rejected}r` : ""})
                      </span>
                      <span>
                        <strong className="text-rose-300">{t("exec.sfill.sell")}</strong>{" "}
                        {sideFill.sell.total} ({sideFill.sell.fillRatePct.toFixed(0)}%{sideFill.sell.canceled + sideFill.sell.rejected > 0 ? ` · ${sideFill.sell.canceled}c/${sideFill.sell.rejected}r` : ""})
                      </span>
                      <span className="text-slate-500">
                        {t("exec.sfill.fill")} {sideFill.overallFillRatePct.toFixed(0)}%
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      {sideFill.fillGapAlert && (
                        <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[8.5px] font-bold uppercase text-amber-200">
                          {t("exec.sfill.gapWarn")}
                        </span>
                      )}
                      <span
                        className={`rounded px-1.5 py-0.5 text-[8.5px] font-bold uppercase ${
                          sideFill.imbalanceTier === "buy_skew"
                            ? "bg-emerald-500/20 text-emerald-300"
                            : sideFill.imbalanceTier === "sell_skew"
                              ? "bg-rose-500/20 text-rose-300"
                              : "bg-cyan-500/15 text-cyan-300"
                        }`}
                      >
                        {sideFill.imbalanceTier === "buy_skew"
                          ? t("exec.sfill.buySkew")
                          : sideFill.imbalanceTier === "sell_skew"
                            ? t("exec.sfill.sellSkew")
                            : t("exec.sfill.balanced")}
                      </span>
                    </div>
                  </div>
                )}
                {partialAudit.tier !== "none" && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-1.5 font-mono text-[10px] tabular-nums">
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-slate-400">
                      <span className="font-sans font-semibold text-slate-300">
                        {t("exec.part.title")} ({partialAudit.activePartialCount}/{partialAudit.totalPartialCount})
                      </span>
                      <span>
                        {t("exec.part.done")}{" "}
                        <strong className="text-cyan-300">
                          {partialAudit.avgCompletionPct.toFixed(0)}%
                        </strong>
                      </span>
                      {partialAudit.residualNotionalUsd > 0 && (
                        <span>
                          {t("exec.part.resid")}{" "}
                          <strong className="text-amber-200">
                            ${Math.round(partialAudit.residualNotionalUsd).toLocaleString()}
                          </strong>
                        </span>
                      )}
                      {partialAudit.oldestAgeMs !== null && partialAudit.oldestSymbol && (
                        <span>
                          {t("exec.part.oldest")}{" "}
                          <strong className={partialAudit.stalePartial ? "text-rose-300" : "text-slate-200"}>
                            {partialAudit.oldestSymbol} {formatRestingAge(partialAudit.oldestAgeMs)}
                          </strong>
                        </span>
                      )}
                    </div>
                    <span
                      className={`rounded px-1.5 py-0.5 text-[8.5px] font-bold uppercase ${
                        partialAudit.tier === "stale"
                          ? "bg-rose-500/20 text-rose-300"
                          : partialAudit.tier === "active"
                            ? "bg-amber-500/20 text-amber-200"
                            : "bg-slate-700/50 text-slate-300"
                      }`}
                    >
                      {partialAudit.tier === "stale"
                        ? t("exec.part.stale")
                        : partialAudit.tier === "active"
                          ? t("exec.part.active")
                          : t("exec.part.abandoned")}
                    </span>
                  </div>
                )}
                </CollapsibleAuditSection>
  );
}
