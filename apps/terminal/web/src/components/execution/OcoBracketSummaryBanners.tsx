import { AlertTriangle } from "lucide-react";
import { useI18n } from "../../i18n";
import type { computePositionRiskAudit } from "../../positionRiskAudit";
import type { computeOrderMixAudit } from "../../orderMixAudit";
import type { computeExecCapBar } from "../../execCapBar";
import type { auditExecutionBrackets } from "../../execBracketAudit";
import type { OrderView } from "../../types";

export interface OcoBracketSummaryBannersProps {
  posRisk: ReturnType<typeof computePositionRiskAudit>;
  orderMix: ReturnType<typeof computeOrderMixAudit>;
  execCap: ReturnType<typeof computeExecCapBar>;
  bracketAudit: ReturnType<typeof auditExecutionBrackets>;
  orphanBusy: boolean;
  onCancelOrphanedLegs: (orphans: readonly OrderView[]) => Promise<void>;
}

/**
 * Pure summary banners (Position Risk, Order Mix, Execution Cap, OCO Bracket Audit)
 * extracted from `OcoBracketManager.tsx` (Wave 73, Cycle 426) with zero visual drift.
 */
export function OcoBracketSummaryBanners({
  posRisk,
  orderMix,
  execCap,
  bracketAudit,
  orphanBusy,
  onCancelOrphanedLegs,
}: OcoBracketSummaryBannersProps) {
  const { t } = useI18n();
  return (
    <>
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
              onClick={() => void onCancelOrphanedLegs(bracketAudit.orphanedOrders)}
              className="shrink-0 whitespace-nowrap rounded border border-rose-500/45 bg-rose-500/15 px-2 py-0.5 text-[9.5px] font-bold text-rose-200 transition hover:bg-rose-500/25 disabled:opacity-50"
            >
              {orphanBusy ? "…" : `${t("exec.brk.cancelOrphans")} (${bracketAudit.orphanedCount})`}
            </button>
          )}
        </div>
      )}
    </>
  );
}
