import { useI18n } from "../../i18n";
import type { computeRiskOptimalFrontier } from "../../riskOptimalFrontier";
import type { computeRiskPfFloor } from "../../riskProfitFactorFloor";
import type { computeRiskSensitivitySlope } from "../../riskSensitivitySlope";
import { CollapsibleAuditSection } from "../CollapsibleAuditSection";

export interface MonteCarloDeepAuditSectionProps {
  riskSlope: ReturnType<typeof computeRiskSensitivitySlope>;
  riskFrontier: ReturnType<typeof computeRiskOptimalFrontier>;
  riskPfFloor: ReturnType<typeof computeRiskPfFloor>;
}

export function MonteCarloDeepAuditSection({
  riskSlope,
  riskFrontier,
  riskPfFloor,
}: MonteCarloDeepAuditSectionProps) {
  const { t } = useI18n();
  return (
    <CollapsibleAuditSection
      storageKey="luxalgo.risk.deepMc"
      title={t("risk.deepMc.title")}
      count={3}
      compact
    >
      {riskSlope.valid && (
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/70 pt-1.5 font-mono text-[10px] tabular-nums">
          <span className="font-sans text-[10px] font-semibold text-slate-300">
            {t("risk.slope.title")}
          </span>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-slate-400">
            <span>
              {t("risk.slope.up")}{" "}
              <strong
                className={
                  riskSlope.upDeltaRuinPp >= 5
                    ? "text-rose-300"
                    : riskSlope.upDeltaRuinPp >= 1.5
                      ? "text-amber-300"
                      : "text-emerald-300"
                }
              >
                {riskSlope.upDeltaRuinPp >= 0 ? "+" : ""}
                {riskSlope.upDeltaRuinPp.toFixed(1)}pp
              </strong>
            </span>
            <span>
              {t("risk.slope.down")}{" "}
              <strong className="text-emerald-300">
                -{Math.max(0, riskSlope.downSaveRuinPp).toFixed(1)}pp
              </strong>
            </span>
            <span
              className={`rounded px-1.5 py-0.5 text-[8.5px] font-bold uppercase ${
                riskSlope.tier === "steep" || riskSlope.tier === "negative_ev"
                  ? "bg-rose-500/20 text-rose-300"
                  : riskSlope.tier === "moderate"
                    ? "bg-amber-500/20 text-amber-200"
                    : "bg-emerald-500/15 text-emerald-300"
              }`}
            >
              {riskSlope.tier === "steep"
                ? t("risk.slope.steep")
                : riskSlope.tier === "moderate"
                  ? t("risk.slope.moderate")
                  : riskSlope.tier === "negative_ev"
                    ? t("risk.slope.negEv")
                    : t("risk.slope.flat")}
            </span>
          </div>
        </div>
      )}
      {riskFrontier.valid && (
        <div className="mt-1.5 space-y-1 border-t border-slate-800/60 pt-1.5 font-mono text-[10px] tabular-nums">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-sans text-[10px] font-semibold text-slate-300">
              {t("risk.front.title")}
            </span>
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-slate-400">
              <span>
                {t("risk.front.maxSafe")}{" "}
                <strong
                  className={
                    riskFrontier.maxSafeRiskPct !== null
                      ? "text-emerald-300"
                      : "text-rose-300"
                  }
                >
                  {riskFrontier.maxSafeRiskPct !== null
                    ? `${riskFrontier.maxSafeRiskPct.toFixed(2)}%`
                    : t("risk.front.none")}
                </strong>
              </span>
              {riskFrontier.bestRatioRiskPct !== null && (
                <span>
                  {t("risk.front.bestRatio")}{" "}
                  <strong className="text-cyan-300">
                    {riskFrontier.bestRatioRiskPct.toFixed(2)}% (
                    {riskFrontier.bestRatioValue.toFixed(2)}x)
                  </strong>
                </span>
              )}
              <span
                className={`rounded px-1.5 py-0.5 text-[8.5px] font-bold uppercase ${
                  riskFrontier.status === "within_cap"
                    ? "bg-emerald-500/15 text-emerald-300"
                    : riskFrontier.status === "over_cap"
                      ? "bg-amber-500/20 text-amber-200"
                      : "bg-rose-500/20 text-rose-300"
                }`}
              >
                {riskFrontier.status === "within_cap"
                  ? t("risk.front.withinCap")
                  : riskFrontier.status === "over_cap"
                    ? t("risk.front.overCap")
                    : riskFrontier.status === "negative_ev"
                      ? t("risk.front.negEv")
                      : t("risk.front.noSafe")}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-1">
            {riskFrontier.points.map((pt) => (
              <span
                key={pt.riskPct}
                className={`rounded border px-1.5 py-0.5 text-[9px] ${
                  pt.isMaxSafe
                    ? "border-emerald-500/60 bg-emerald-500/15 text-emerald-200"
                    : pt.isBestRatio
                      ? "border-cyan-500/50 bg-cyan-500/10 text-cyan-200"
                      : pt.safeUnderCap
                        ? "border-slate-700/80 bg-slate-900/60 text-slate-300"
                        : "border-rose-500/35 bg-rose-950/30 text-rose-300"
                }`}
              >
                {pt.riskPct.toFixed(2)}%: {pt.ruinPct.toFixed(1)}%
              </span>
            ))}
          </div>
        </div>
      )}
      {riskPfFloor.valid && (
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/60 pt-1.5 font-mono text-[10px] tabular-nums">
          <span className="font-sans text-[10px] font-semibold text-slate-300">
            {t("risk.pff.title")}
          </span>
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-slate-400">
            <span>
              {t("risk.pff.beWr")}{" "}
              <strong className="text-slate-200">
                {riskPfFloor.breakEvenWrPct.toFixed(1)}%
              </strong>
            </span>
            <span>
              {t("risk.pff.margin")}{" "}
              <strong
                className={
                  riskPfFloor.wrMarginPp <= 0
                    ? "text-rose-300"
                    : riskPfFloor.wrMarginPp < 5
                      ? "text-amber-300"
                      : "text-emerald-300"
                }
              >
                {riskPfFloor.wrMarginPp >= 0 ? "+" : ""}
                {riskPfFloor.wrMarginPp.toFixed(1)}pp
              </strong>
            </span>
            <span>
              {t("risk.pff.impliedPf")}{" "}
              <strong className="text-cyan-300">
                {riskPfFloor.pfInfinite
                  ? "∞"
                  : riskPfFloor.impliedPf !== null
                    ? riskPfFloor.impliedPf.toFixed(2)
                    : "—"}
              </strong>
            </span>
            {riskPfFloor.minAvgWinRAtCurrentWr !== null && (
              <span>
                {t("risk.pff.minR")}{" "}
                <strong className="text-slate-200">
                  {riskPfFloor.minAvgWinRAtCurrentWr.toFixed(2)}R
                </strong>
              </span>
            )}
            <span
              className={`rounded px-1.5 py-0.5 text-[8.5px] font-bold uppercase ${
                riskPfFloor.tier === "below_be"
                  ? "bg-rose-500/20 text-rose-300"
                  : riskPfFloor.tier === "thin"
                    ? "bg-amber-500/20 text-amber-200"
                    : "bg-emerald-500/15 text-emerald-300"
              }`}
            >
              {riskPfFloor.tier === "robust"
                ? t("risk.pff.robust")
                : riskPfFloor.tier === "solid"
                  ? t("risk.pff.solid")
                  : riskPfFloor.tier === "thin"
                    ? t("risk.pff.thin")
                    : t("risk.pff.belowBe")}
            </span>
          </div>
        </div>
      )}
    </CollapsibleAuditSection>
  );
}
