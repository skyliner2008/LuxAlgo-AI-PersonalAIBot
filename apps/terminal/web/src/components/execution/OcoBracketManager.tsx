import { useI18n } from "../../i18n";
import {
  AlertTriangle,
  Pencil,
  Save,
  Search,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";
import { api } from "../../api";
import { computePositionRiskAudit } from "../../positionRiskAudit";
import { computeOrderMixAudit } from "../../orderMixAudit";
import { computeExecCapBar } from "../../execCapBar";
import { auditExecutionBrackets } from "../../execBracketAudit";
import { computeExecFillQuality, formatSlippageBps } from "../../execFillQuality";
import { computeOpenOrderGaps, formatRestingAge } from "../../execOpenOrderGap";
import { computeLongShortExposure } from "../../execLongShortExposure";
import { analyzeExecPnlDrivers } from "../../execPnlDriver";
import { auditExecVenueCosts } from "../../execVenueCostAudit";
import { computeExecPositionAges } from "../../execPositionAge";
import { computeExecSideFillRatio } from "../../execSideFillRatio";
import { computeExecPartialFillAudit } from "../../execPartialFillAudit";
import { CollapsibleAuditSection } from "../CollapsibleAuditSection";
import {
  classifyWorkingOrderKind,
  countOrdersByKind,
  filterWorkingOrders,
  groupOrdersBySymbol,
  summarizeOrderNotional,
} from "../../ordersFilter";
import {
  countPositionsBySide,
  filterAndSortPositions,
  summarizeFilteredPositions,
  type PositionSideFilter,
  type PositionSortMode,
} from "../../executionFilter";
import type {
  ExecutionVenueId,
  GlobalAppState,
  OrderView,
} from "../../types";

export interface OcoBracketManagerProps {
  state: GlobalAppState;
  activeVenueId: ExecutionVenueId;
  posSideFilter: PositionSideFilter;
  setPosSideFilter: (v: PositionSideFilter) => void;
  posQuery: string;
  setPosQuery: (v: string) => void;
  posSortMode: PositionSortMode;
  setPosSortMode: (v: PositionSortMode) => void;
  editingOrderId: string | null;
  setEditingOrderId: (v: string | null) => void;
  editPriceText: string;
  setEditPriceText: (v: string) => void;
  editQtyText: string;
  setEditQtyText: (v: string) => void;
  orderBusyId: string | null;
  openEditOrder: (ord: OrderView) => void;
  handleSaveOrderEdit: (ord: OrderView) => Promise<void>;
  handleCancelLeg: (ord: OrderView) => Promise<void>;
  orphanBusy: boolean;
  handleCancelOrphanedLegs: (orphans: readonly OrderView[]) => Promise<void>;
  orderSymFilter: string | null;
  setOrderSymFilter: (v: string | null) => void;
  confirmBulkCancelSym: string | null;
  setConfirmBulkCancelSym: (v: string | null) => void;
  bulkCanceling: boolean;
  handleBulkCancelSymbol: (symbol: string) => Promise<void>;
  onRefresh: () => Promise<void>;
  onToast: (kind: "ok" | "warn" | "err", msg: string) => void;
}

export function OcoBracketManager({
  state,
  activeVenueId,
  posSideFilter,
  setPosSideFilter,
  posQuery,
  setPosQuery,
  posSortMode,
  setPosSortMode,
  editingOrderId,
  setEditingOrderId,
  editPriceText,
  setEditPriceText,
  editQtyText,
  setEditQtyText,
  orderBusyId,
  openEditOrder,
  handleSaveOrderEdit,
  handleCancelLeg,
  orphanBusy,
  handleCancelOrphanedLegs,
  orderSymFilter,
  setOrderSymFilter,
  confirmBulkCancelSym,
  setConfirmBulkCancelSym,
  bulkCanceling,
  handleBulkCancelSymbol,
  onRefresh,
  onToast,
}: OcoBracketManagerProps) {
  const { t } = useI18n();
  const g = state.execution.guardrails;
  // Wave 2: Open Positions & OCO Bracket Leg Manager + Fee Breakdown
  return (
        <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-100">
                <ShieldCheck className="h-4 w-4 text-cyan-400" />
                {t("exec.ocoTitle")}
              </h3>
              <p className="font-mono text-[10.5px] text-slate-400 tabular-nums">
                {t("exec.ocoFees")}: Gross {state.journal.metrics.grossPnl >= 0 ? "+" : ""}${state.journal.metrics.grossPnl.toFixed(2)} · Fees ${state.journal.metrics.fees.toFixed(2)} · Net{" "}
                <span className={state.journal.metrics.netPnl >= 0 ? "text-emerald-300" : "text-rose-300"}>
                  {state.journal.metrics.netPnl >= 0 ? "+" : ""}${state.journal.metrics.netPnl.toFixed(2)}
                </span>
              </p>
            </div>
            <span className="rounded bg-slate-800 px-2 py-0.5 font-mono text-[10px] text-slate-300">
              {state.execution.positions.length} Pos · {state.execution.openOrders.length} Legs
            </span>
          </div>

          {state.execution.positions.length === 0 && state.execution.openOrders.length === 0 ? (
            <div className="rounded border border-dashed border-slate-800 py-5 text-center text-xs text-slate-500">
              {t("exec.ocoEmpty")}
            </div>
          ) : (() => {
            const sideCounts = countPositionsBySide(state.execution.positions);
            const filteredPositions = filterAndSortPositions(
              state.execution.positions,
              posSideFilter,
              posQuery,
              posSortMode,
            );
            const posSummary = summarizeFilteredPositions(filteredPositions);
            const posRisk = computePositionRiskAudit(state.execution.positions, state.execution.openOrders);
            const orderMix = computeOrderMixAudit(state.execution.positions, state.execution.openOrders);
            const execCap = computeExecCapBar({
              openNotionalUsd: posRisk.totalNotionalUsd,
              maxPositionNotional: g.maxPositionSize?.notional,
              unlimitedPositionSize: g.unlimitedPositionSize,
              killSwitchOn: state.execution.status.killSwitch.on,
            });
            const bracketAudit = auditExecutionBrackets(
              state.execution.positions,
              state.execution.openOrders,
            );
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
              <div className="space-y-2.5">
                {posRisk.positionCount > 0 && (
                  <div
                    className={`flex flex-wrap items-center justify-between gap-2 rounded border px-2.5 py-1.5 font-mono text-[10.5px] tabular-nums ${
                      posRisk.unprotectedCount > 0
                        ? "border-amber-500/45 bg-amber-950/20 text-amber-100"
                        : "border-slate-800/80 bg-[#090c13] text-slate-300"
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5">
                      <span className="font-sans text-[10.5px] font-semibold text-slate-200">
                        {t("exec.posRisk.title")} ({posRisk.positionCount})
                      </span>
                      <span>
                        <span className="text-slate-500">{t("exec.posRisk.exposure")}: </span>
                        <strong className="text-slate-100">${Math.round(posRisk.totalNotionalUsd).toLocaleString()}</strong>
                      </span>
                      <span>
                        <span className="text-slate-500">{t("exec.posRisk.slRisk")}: </span>
                        <strong className="text-cyan-300">${Math.round(posRisk.totalRiskToSlUsd).toLocaleString()}</strong>
                      </span>
                      <span>
                        <span className="text-slate-500">{t("exec.posRisk.rr")}: </span>
                        <strong className="text-emerald-300">
                          {posRisk.weightedRewardRiskRatio !== null ? `1:${posRisk.weightedRewardRiskRatio.toFixed(1)}` : "—"}
                        </strong>
                      </span>
                    </div>
                    {posRisk.unprotectedCount > 0 ? (
                      <span
                        className="inline-flex items-center gap-1 rounded bg-amber-500/20 px-1.5 py-0.5 text-[9.5px] font-bold text-amber-300"
                        title={posRisk.unprotectedSymbols.join(", ")}
                      >
                        <AlertTriangle className="h-3 w-3 shrink-0" />
                        {t("exec.posRisk.noSl")} ({posRisk.unprotectedCount})
                      </span>
                    ) : (
                      <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9.5px] font-bold text-emerald-300">
                        {t("exec.posRisk.allProtected")}
                      </span>
                    )}
                  </div>
                )}
                {(orderMix.kindMix.total > 0 || orderMix.symbolShares.length > 0) && (
                  <div
                    className={`flex flex-col gap-1.5 rounded border px-2.5 py-1.5 font-mono text-[10px] tabular-nums ${
                      orderMix.hasOverweightWarning
                        ? "border-amber-500/35 bg-amber-500/5"
                        : "border-slate-800/80 bg-[#0b1019]"
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-sans text-[10.5px] font-semibold text-slate-200">
                          {t("exec.mix.title")}
                        </span>
                        <span className="text-slate-500">
                          {t("exec.mix.orders")}:{" "}
                          <strong className="text-slate-200">{orderMix.kindMix.total}</strong>
                        </span>
                        {orderMix.kindMix.total === 0 ? (
                          <span className="text-slate-500">· {t("exec.mix.noWorking")}</span>
                        ) : (
                          <>
                            {orderMix.kindMix.market > 0 && (
                              <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[9px] font-bold text-slate-200">
                                MKT {orderMix.kindMix.market}
                              </span>
                            )}
                            {orderMix.kindMix.limit > 0 && (
                              <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 text-[9px] font-bold text-cyan-300">
                                LMT {orderMix.kindMix.limit}
                              </span>
                            )}
                            {orderMix.kindMix.stop > 0 && (
                              <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-bold text-amber-300">
                                STP {orderMix.kindMix.stop}
                              </span>
                            )}
                            {orderMix.kindMix.tp > 0 && (
                              <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold text-emerald-300">
                                TP {orderMix.kindMix.tp}
                              </span>
                            )}
                            {orderMix.kindMix.sl > 0 && (
                              <span className="rounded bg-rose-500/15 px-1.5 py-0.5 text-[9px] font-bold text-rose-300">
                                SL {orderMix.kindMix.sl}
                              </span>
                            )}
                          </>
                        )}
                      </div>
                      {orderMix.symbolShares.length > 0 && (
                        orderMix.hasOverweightWarning ? (
                          <span className="inline-flex items-center gap-1 rounded bg-amber-500/20 px-1.5 py-0.5 text-[9.5px] font-bold text-amber-200">
                            <AlertTriangle className="h-3 w-3 shrink-0" />
                            {t("exec.mix.overweight")} ({orderMix.overweightCount})
                          </span>
                        ) : (
                          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9.5px] font-bold text-emerald-300">
                            {t("exec.mix.balanced")}
                          </span>
                        )
                      )}
                    </div>
                    {orderMix.symbolShares.length > 0 && (
                      <div className="flex flex-wrap items-center gap-1.5 text-[9.5px]">
                        <span className="text-slate-500">{t("exec.mix.concentration")}:</span>
                        {orderMix.symbolShares.slice(0, 4).map((row) => (
                          <span
                            key={row.symbol}
                            className={`rounded px-1.5 py-0.5 font-semibold ${
                              row.overweight
                                ? "bg-rose-500/15 text-rose-300 ring-1 ring-rose-500/30"
                                : "bg-slate-800/80 text-slate-300"
                            }`}
                          >
                            {row.symbol} {row.sharePct.toFixed(1)}%
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                )}
                <div
                  className={`rounded border px-2.5 py-1.5 font-mono text-[10px] tabular-nums ${
                    execCap.tier === "over_cap"
                      ? "border-rose-500/40 bg-rose-500/5"
                      : execCap.tier === "near_cap"
                        ? "border-amber-500/35 bg-amber-500/5"
                        : "border-slate-800/80 bg-[#0b1019]"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5">
                      <span className="font-sans text-[10.5px] font-semibold text-slate-200">
                        {t("exec.cap.title")}
                      </span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                          execCap.tier === "over_cap"
                            ? "bg-rose-500/20 text-rose-300"
                            : execCap.tier === "near_cap"
                              ? "bg-amber-500/20 text-amber-200"
                              : execCap.tier === "safe"
                                ? "bg-emerald-500/15 text-emerald-300"
                                : "bg-slate-800 text-slate-400"
                        }`}
                      >
                        {execCap.tier === "over_cap"
                          ? t("exec.cap.over")
                          : execCap.tier === "near_cap"
                            ? t("exec.cap.near")
                            : execCap.tier === "safe"
                              ? t("exec.cap.safe")
                              : t("exec.cap.unlimited")}
                      </span>
                    </div>
                    {execCap.capped && execCap.capUsd !== null && execCap.utilizationPct !== null ? (
                      <div className="flex flex-wrap items-center gap-2 text-[10px]">
                        <span className="text-slate-300">
                          ${Math.round(execCap.openNotionalUsd).toLocaleString()} / ${Math.round(execCap.capUsd).toLocaleString()}{" "}
                          <strong className="text-slate-100">({execCap.utilizationPct.toFixed(0)}%)</strong>
                        </span>
                        {execCap.overageUsd > 0 ? (
                          <span className="font-bold text-rose-300">
                            {t("exec.cap.overage")}: +${Math.round(execCap.overageUsd).toLocaleString()}
                          </span>
                        ) : (
                          <span className="text-slate-400">
                            {t("exec.cap.remaining")}:{" "}
                            <strong className="text-emerald-300">
                              ${Math.round(execCap.remainingUsd ?? 0).toLocaleString()}
                            </strong>
                          </span>
                        )}
                      </div>
                    ) : (
                      <span className="text-[10px] text-slate-400">
                        ${Math.round(execCap.openNotionalUsd).toLocaleString()}
                      </span>
                    )}
                  </div>
                  {execCap.capped && (
                    <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                      <div
                        className={`h-full rounded-full transition-all ${
                          execCap.tier === "over_cap"
                            ? "bg-rose-400"
                            : execCap.tier === "near_cap"
                              ? "bg-amber-400"
                              : "bg-emerald-400"
                        }`}
                        style={{ width: `${execCap.barPct.toFixed(1)}%` }}
                      />
                    </div>
                  )}
                </div>
                {(bracketAudit.hasIssues || bracketAudit.positionAudits.length > 0) && (
                  <div
                    className={`flex flex-wrap items-center justify-between gap-2 rounded border px-2.5 py-1.5 font-mono text-[10px] tabular-nums ${
                      bracketAudit.orphanedCount > 0
                        ? "border-rose-500/45 bg-rose-500/5 text-rose-200"
                        : bracketAudit.hasIssues
                          ? "border-amber-500/40 bg-amber-500/5 text-amber-100"
                          : "border-emerald-500/25 bg-[#090c13] text-emerald-300"
                    }`}
                  >
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                      <span className="font-sans text-[10.5px] font-semibold text-slate-200">
                        {t("exec.brk.title")}
                      </span>
                      {!bracketAudit.hasIssues ? (
                        <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[9px] font-bold text-emerald-300">
                          {t("exec.brk.allComplete")} ({bracketAudit.completeCount})
                        </span>
                      ) : (
                        <>
                          {bracketAudit.orphanedCount > 0 && (
                            <span className="rounded bg-rose-500/20 px-1.5 py-0.5 text-[9px] font-bold text-rose-300">
                              {t("exec.brk.orphaned")} {bracketAudit.orphanedCount}
                            </span>
                          )}
                          {bracketAudit.tpOnlyCount > 0 && (
                            <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-200">
                              {t("exec.brk.tpOnly")} {bracketAudit.tpOnlyCount}
                            </span>
                          )}
                          {bracketAudit.slOnlyCount > 0 && (
                            <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] font-bold text-amber-200">
                              {t("exec.brk.slOnly")} {bracketAudit.slOnlyCount}
                            </span>
                          )}
                          {bracketAudit.unbracketedCount > 0 && (
                            <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[9px] font-bold text-slate-300">
                              {t("exec.brk.none")} {bracketAudit.unbracketedCount}
                            </span>
                          )}
                        </>
                      )}
                    </div>
                    {bracketAudit.orphanedCount > 0 && (
                      <button
                        type="button"
                        disabled={orphanBusy}
                        onClick={() => void handleCancelOrphanedLegs(bracketAudit.orphanedOrders)}
                        className="shrink-0 whitespace-nowrap rounded border border-rose-500/45 bg-rose-500/15 px-2 py-0.5 text-[9.5px] font-bold text-rose-200 transition hover:bg-rose-500/25 disabled:opacity-50"
                      >
                        {orphanBusy ? "…" : `${t("exec.brk.cancelOrphans")} (${bracketAudit.orphanedCount})`}
                      </button>
                    )}
                  </div>
                )}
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
                {state.execution.positions.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-2 text-[10.5px]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(
                        [
                          ["all", t("exec.pos.all")],
                          ["long", t("exec.pos.long")],
                          ["short", t("exec.pos.short")],
                        ] as const
                      ).map(([key, label]) => {
                        const active = posSideFilter === key;
                        return (
                          <button
                            key={key}
                            type="button"
                            onClick={() => setPosSideFilter(key)}
                            className={`rounded-full border px-2 py-0.5 font-medium transition ${
                              active
                                ? key === "long"
                                  ? "border-emerald-500/60 bg-emerald-500/20 text-emerald-200"
                                  : key === "short"
                                    ? "border-rose-500/60 bg-rose-500/20 text-rose-200"
                                    : "border-cyan-500/60 bg-cyan-500/20 text-cyan-200"
                                : "border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200"
                            }`}
                          >
                            {label} <span className="font-mono text-[9.5px] opacity-80">{sideCounts[key]}</span>
                          </button>
                        );
                      })}
                      <div className="relative">
                        <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-slate-500" />
                        <input
                          value={posQuery}
                          onChange={(e) => setPosQuery(e.target.value)}
                          placeholder={t("exec.pos.searchPlaceholder")}
                          className="w-32 rounded border border-slate-800 bg-[#06090f] py-0.5 pl-6 pr-5 font-mono text-[10.5px] text-slate-100 placeholder:text-slate-500 focus:border-cyan-500/50 focus:outline-none"
                        />
                        {posQuery && (
                          <button
                            type="button"
                            onClick={() => setPosQuery("")}
                            className="absolute right-1 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-200"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] tabular-nums">
                      <span className="text-slate-400">
                        {t("exec.pos.exposure")}: <span className="text-slate-200">${posSummary.totalNotional.toFixed(0)}</span> ·{" "}
                        <span className={posSummary.totalUnrealizedPnl >= 0 ? "text-emerald-300" : "text-rose-300"}>
                          {posSummary.totalUnrealizedPnl >= 0 ? "+" : ""}${posSummary.totalUnrealizedPnl.toFixed(2)}
                        </span>
                      </span>
                      <div className="flex items-center gap-1">
                        {(
                          [
                            ["pnl", t("exec.pos.sortPnl")],
                            ["size", t("exec.pos.sortSize")],
                            ["symbol", t("exec.pos.sortSymbol")],
                          ] as const
                        ).map(([mode, label]) => (
                          <button
                            key={mode}
                            type="button"
                            onClick={() => setPosSortMode(mode)}
                            className={`rounded border px-1.5 py-0.5 text-[9.5px] font-semibold ${
                              posSortMode === mode
                                ? "border-cyan-500/50 bg-cyan-500/15 text-cyan-200"
                                : "border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200"
                            }`}
                          >
                            {label}
                          </button>
                        ))}
                      </div>
                    </div>
                  </div>
                )}
                {state.execution.positions.length > 0 && filteredPositions.length === 0 ? (
                  <div className="rounded border border-dashed border-slate-800 py-4 text-center text-xs text-slate-400">
                    <div>{t("exec.pos.emptyFiltered")}</div>
                    <button
                      type="button"
                      onClick={() => {
                        setPosSideFilter("all");
                        setPosQuery("");
                      }}
                      className="mt-1.5 rounded border border-slate-700 px-2.5 py-0.5 text-[10.5px] text-slate-300 hover:text-white"
                    >
                      {t("exec.pos.reset")}
                    </button>
                  </div>
                ) : (
                  filteredPositions.map((pos) => {
                const posSym = pos.symbol.toUpperCase();
                const legs = state.execution.openOrders.filter((o) => o.symbol.toUpperCase() === posSym);
                const estEntryFee = Math.abs(pos.quantity * pos.averageEntryPrice) * 0.0004;
                const estExitFee = Math.abs(pos.quantity * pos.currentPrice) * 0.0004;
                const pxDec = pos.currentPrice > 0 && pos.currentPrice < 10 ? 5 : 2;
                return (
                  <div key={pos.symbol} className="rounded-lg border border-slate-800 bg-[#090c13] p-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2 font-mono text-xs tabular-nums">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            pos.quantity > 0 ? "bg-emerald-500/20 text-emerald-300" : "bg-rose-500/20 text-rose-300"
                          }`}
                        >
                          {pos.quantity > 0 ? "LONG" : "SHORT"}
                        </span>
                        <span className="font-bold text-slate-100">{pos.symbol}</span>
                        <span className="text-slate-300">
                          {Math.abs(pos.quantity)} @ ${pos.averageEntryPrice.toFixed(pxDec)}
                        </span>
                        <span className="text-slate-500">→ ${pos.currentPrice.toFixed(pxDec)}</span>
                        <span className={pos.unrealizedPnl >= 0 ? "font-bold text-emerald-400" : "font-bold text-rose-400"}>
                          {pos.unrealizedPnl >= 0 ? "+" : ""}${pos.unrealizedPnl.toFixed(2)} ({pos.unrealizedPnlPct.toFixed(2)}%)
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                          {t("exec.ocoEstTaker")}: ${estEntryFee.toFixed(2)} / ${estExitFee.toFixed(2)}
                        </span>
                        <button
                          type="button"
                          onClick={async () => {
                            const res = await api.placeOrder({ action: "close", symbol: pos.symbol });
                            onToast(res.ok ? "ok" : "err", res.ok ? `Closed ${pos.symbol}` : (res.error ?? "Close failed"));
                            await onRefresh();
                          }}
                          className="rounded bg-rose-500/20 px-2 py-0.5 text-[10.5px] font-semibold text-rose-300 hover:bg-rose-500/30"
                        >
                          {t("exec.ocoClosePos")}
                        </button>
                      </div>
                    </div>

                    {legs.length > 0 && (
                      <div className="mt-2 space-y-1.5 border-t border-slate-800/80 pt-2">
                        {legs.map((ord) => {
                          const isTp = Boolean(ord.clientOrderId?.endsWith(":tp")) || ord.type === "limit";
                          const isSl = Boolean(ord.clientOrderId?.endsWith(":sl")) || ord.type === "stop" || ord.type === "stop_limit";
                          const legTag = ord.clientOrderId?.endsWith(":tp") ? "TP" : ord.clientOrderId?.endsWith(":sl") ? "SL" : ord.type.toUpperCase();
                          const level = ord.limitPrice ?? ord.stopPrice ?? 0;
                          const isEditing = editingOrderId === ord.id;
                          return (
                            <div
                              key={ord.id}
                              className="flex flex-wrap items-center justify-between gap-2 rounded border border-slate-800/80 bg-[#0d121c] px-2.5 py-1.5 font-mono text-[11px] tabular-nums"
                            >
                              <div className="flex items-center gap-2">
                                <span
                                  className={`rounded px-1.5 py-0.5 text-[9.5px] font-bold ${
                                    isTp
                                      ? "bg-emerald-500/15 text-emerald-300"
                                      : isSl
                                        ? "bg-rose-500/15 text-rose-300"
                                        : "bg-slate-800 text-slate-300"
                                  }`}
                                >
                                  {legTag}
                                </span>
                                <span className="uppercase text-slate-400">{ord.side}</span>
                                {isEditing ? (
                                  <div className="flex items-center gap-1.5">
                                    <input
                                      type="number"
                                      step="any"
                                      value={editPriceText}
                                      onChange={(e) => setEditPriceText(e.target.value)}
                                      className="w-28 rounded border border-cyan-500/60 bg-[#080b11] px-1.5 py-0.5 text-[11px] text-slate-100 focus:outline-none"
                                    />
                                    <input
                                      type="number"
                                      step="any"
                                      value={editQtyText}
                                      onChange={(e) => setEditQtyText(e.target.value)}
                                      placeholder="qty"
                                      className="w-20 rounded border border-slate-700 bg-[#080b11] px-1.5 py-0.5 text-[11px] text-slate-200 focus:outline-none"
                                    />
                                  </div>
                                ) : (
                                  <span className="text-slate-100">
                                    {ord.quantity ?? "—"} @ ${level > 0 ? level.toFixed(pxDec) : "MKT"}
                                  </span>
                                )}
                              </div>
                              <div className="flex items-center gap-1.5">
                                {isEditing ? (
                                  <>
                                    <button
                                      type="button"
                                      disabled={orderBusyId === ord.id}
                                      onClick={() => void handleSaveOrderEdit(ord)}
                                      className="inline-flex items-center gap-1 rounded bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 hover:bg-emerald-500/30 disabled:opacity-50"
                                    >
                                      <Save className="h-3 w-3" /> {t("exec.ocoSave")}
                                    </button>
                                    <button
                                      type="button"
                                      onClick={() => setEditingOrderId(null)}
                                      className="rounded p-0.5 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
                                    >
                                      <X className="h-3 w-3" />
                                    </button>
                                  </>
                                ) : (
                                  <>
                                    {activeVenueId === "simulator" && (ord.type === "limit" || ord.type === "stop" || ord.type === "stop_limit") && (
                                      <button
                                        type="button"
                                        onClick={() => openEditOrder(ord)}
                                        className="inline-flex items-center gap-1 rounded bg-slate-800 px-2 py-0.5 text-[10px] text-cyan-300 hover:bg-slate-700"
                                      >
                                        <Pencil className="h-3 w-3" /> {t("exec.ocoEdit")}
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      disabled={orderBusyId === ord.id}
                                      onClick={() => void handleCancelLeg(ord)}
                                      className="rounded bg-rose-500/15 px-2 py-0.5 text-[10px] font-semibold text-rose-300 hover:bg-rose-500/25 disabled:opacity-50"
                                    >
                                      {t("exec.ocoCancelLeg")}
                                    </button>
                                  </>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              }))}

              {(() => {
                const allOrders = state.execution.openOrders;
                if (allOrders.length === 0) return null;
                const posSyms = new Set(state.execution.positions.map((p) => p.symbol.toUpperCase()));
                const groups = groupOrdersBySymbol(allOrders);
                const visibleOrders = filterWorkingOrders(allOrders, orderSymFilter);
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
                          {t("exec.ord.confirmCancel")} <strong>{filterWorkingOrders(allOrders, confirmBulkCancelSym).length}</strong> · <strong>{confirmBulkCancelSym}</strong>?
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
              })()}
            </div>
          );
          })()}
        </div>
  );
}
