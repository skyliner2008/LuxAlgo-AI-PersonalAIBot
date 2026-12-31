import { useI18n } from "../../i18n";
import { formatRestingAge } from "../../execOpenOrderGap";
import { computeExecPositionAges } from "../../execPositionAge";
import { computeExecSideFillRatio } from "../../execSideFillRatio";
import { computeExecPartialFillAudit } from "../../execPartialFillAudit";
import type { GlobalAppState } from "../../types";

export interface OcoBracketAuditDetailsProps {
  state: GlobalAppState;
}

/**
 * Position-age, buy/sell fill-ratio, and partial-fill audit blocks extracted from
 * `OcoBracketAuditSection.tsx` (Wave 132, Cycle 726) to keep both modules cleanly below 360 lines.
 */
export function OcoBracketAuditDetails({ state }: OcoBracketAuditDetailsProps) {
  const { t } = useI18n();
  const posAges = computeExecPositionAges(
    state.execution.positions,
    state.execution.recentOrders,
  );
  const sideFill = computeExecSideFillRatio(state.execution.recentOrders);
  const partialAudit = computeExecPartialFillAudit(state.execution.recentOrders);
  return (
    <>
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
    </>
  );
}
