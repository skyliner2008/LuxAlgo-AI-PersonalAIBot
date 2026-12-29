import { useI18n } from "../../i18n";
import { evaluateCombinedExposure } from "../../exposureGuard";
import { computeOrderTicketPreview } from "../../orderPreview";
import type { GlobalAppState } from "../../types";

interface OrderTicketPreviewBarsProps {
  state: GlobalAppState;
  activeSymbol: string;
  side: "buy" | "sell";
  livePrice: number;
  notional: string;
  quantity: string;
  useBracket: boolean;
  tpPct: string;
  slPct: string;
}

/**
 * Live Risk-Reward / Fee Preview & Combined Exposure Meter extracted from
 * `OrderTicketPanel.tsx` (Wave 103, Cycle 581) — zero visual/i18n drift.
 */
export function OrderTicketPreviewBars({
  state,
  activeSymbol,
  side,
  livePrice,
  notional,
  quantity,
  useBracket,
  tpPct,
  slPct,
}: OrderTicketPreviewBarsProps) {
  const { t } = useI18n();
  const cap = !state.execution.guardrails.unlimitedPositionSize
    ? state.execution.guardrails.maxPositionSize?.notional
    : undefined;
  const preview = computeOrderTicketPreview({
    side,
    entryPrice: livePrice,
    notional,
    quantity,
    useBracket,
    tpPct,
    slPct,
    dailyHeadroom: state.risk.hud.dailyHeadroom,
    ...(typeof cap === "number" ? { notionalCap: cap } : {}),
  });
  const tierCls =
    preview.rrTier === "strong"
      ? "border-emerald-500/35 bg-emerald-950/20 text-emerald-300"
      : preview.rrTier === "balanced"
        ? "border-cyan-500/35 bg-cyan-950/20 text-cyan-300"
        : preview.rrTier === "poor"
          ? "border-amber-500/35 bg-amber-950/20 text-amber-300"
          : "border-slate-800 bg-[#090c12] text-slate-400";

  const draftNotional =
    Number(notional) > 0
      ? Number(notional)
      : Number(quantity) > 0 && livePrice > 0
        ? Number(quantity) * livePrice
        : 0;
  const draftRisk = useBracket && Number(slPct) > 0 ? draftNotional * (Number(slPct) / 100) : 0;
  const exp = evaluateCombinedExposure({
    positions: state.execution.positions,
    symbol: activeSymbol,
    side,
    draftNotionalUsd: draftNotional,
    draftRiskUsd: draftRisk,
    notionalCapUsd: typeof cap === "number" ? cap : null,
    dailyHeadroomUsd: state.risk.hud.dailyHeadroom,
  });
  const barPct = exp.capUtilizationPct !== null ? Math.min(100, exp.capUtilizationPct) : 0;
  const barCls =
    exp.severity === "blocked"
      ? "bg-rose-500"
      : exp.severity === "warning"
        ? "bg-amber-400"
        : "bg-cyan-400";

  return (
    <>
      <div className={`space-y-1 rounded-md border p-2 font-mono text-[10px] tabular-nums ${tierCls}`}>
        <div className="flex items-center justify-between gap-2">
          <span className="font-bold">
            {useBracket && preview.rrRatio !== null
              ? `R:R 1:${preview.rrRatio.toFixed(1)} · ${t(`term.preview.${preview.rrTier}`)}`
              : t("term.preview.estFee")}
          </span>
          <span className="text-slate-300">
            {t("term.preview.estFee")}: ${preview.estRoundTripFeeUsd.toFixed(2)}
          </span>
        </div>
        {useBracket && preview.tpPrice !== null && preview.slPrice !== null && (
          <>
            <div className="flex items-center justify-between gap-2 text-[9.5px]">
              <span className="text-emerald-300">
                {t("term.preview.netReward")}: +${preview.netRewardUsd.toFixed(2)}
              </span>
              <span className="text-rose-300">
                {t("term.preview.netRisk")}: -${preview.netRiskUsd.toFixed(2)}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2 text-[9.5px] text-slate-400">
              <span>TP {preview.tpPrice.toFixed(preview.priceDecimals)}</span>
              <span>SL {preview.slPrice.toFixed(preview.priceDecimals)}</span>
            </div>
          </>
        )}
        {preview.exceedsHeadroom && (
          <div className="text-[9.5px] font-semibold text-rose-300">{t("term.preview.warnHeadroom")}</div>
        )}
        {preview.exceedsNotionalCap && (
          <div className="text-[9.5px] font-semibold text-amber-300">{t("term.preview.warnCap")}</div>
        )}
      </div>

      {(exp.existingSymbolNotional > 0 || exp.capUtilizationPct !== null) && (
        <div className="space-y-1 rounded-md border border-slate-800 bg-[#090c12] p-2 font-mono text-[9.5px] tabular-nums">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-slate-300">
              {t("term.exp.title")}
              {exp.isReducing && (
                <span className="ml-1 rounded bg-emerald-500/20 px-1 py-0.5 text-[8px] font-bold text-emerald-300">
                  {t("term.exp.reducing")}
                </span>
              )}
            </span>
            <span className={exp.exceedsCap ? "font-bold text-rose-300" : "text-slate-400"}>
              {t("term.exp.existing")} ${Math.round(exp.existingSymbolNotional).toLocaleString()} → {t("term.exp.projected")} ${Math.round(exp.projectedSymbolNotional).toLocaleString()}
            </span>
          </div>
          {exp.capUtilizationPct !== null && (
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
              <div className={`h-full transition-all ${barCls}`} style={{ width: `${barPct}%` }} />
            </div>
          )}
          <div className="flex items-center justify-between gap-2 text-slate-500">
            <span>
              {exp.remainingCapUsd !== null ? `${t("term.exp.capLeft")}: $${Math.round(exp.remainingCapUsd).toLocaleString()}` : "—"}
            </span>
            {exp.capUtilizationPct !== null && (
              <span className={exp.exceedsCap ? "font-bold text-rose-300" : exp.severity === "warning" ? "text-amber-300" : "text-cyan-300"}>
                {exp.capUtilizationPct.toFixed(0)}% cap
              </span>
            )}
          </div>
          {exp.exceedsCap && (
            <div className="font-semibold text-rose-300">{t("term.exp.warnCombinedCap")}</div>
          )}
        </div>
      )}
    </>
  );
}
