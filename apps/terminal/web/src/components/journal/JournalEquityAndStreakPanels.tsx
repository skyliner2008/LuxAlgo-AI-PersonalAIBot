import { useI18n } from "../../i18n";
import type { buildJournalEquitySvg } from "../../journalAnalytics";
import { formatUnderwaterSpan, type computeJournalDrawdownDuration } from "../../journalDrawdownDuration";
import { formatSignedUsdCompact } from "../../journalRolling";
import { formatSideProfitFactor, type computeJournalSideSplit } from "../../journalSideSplit";
import type { computeJournalStreaks } from "../../journalStreaks";

export type JournalEquityModel = NonNullable<ReturnType<typeof buildJournalEquitySvg>>;
export type JournalDrawdownDuration = ReturnType<typeof computeJournalDrawdownDuration>;
export type JournalStreaks = ReturnType<typeof computeJournalStreaks>;
export type JournalSideSplit = ReturnType<typeof computeJournalSideSplit>;

interface JournalEquityCurveBoxProps {
  equityModel: JournalEquityModel | null;
  ddDuration: JournalDrawdownDuration;
  hoveredPoint: JournalEquityModel["points"][number] | null;
  setHoverIdx: (idx: number | null) => void;
}

export function JournalEquityCurveBox({
  equityModel,
  ddDuration,
  hoveredPoint,
  setHoverIdx,
}: JournalEquityCurveBoxProps) {
  const { t } = useI18n();

  return (
    <div className="mt-4 rounded border border-slate-800/80 bg-[#090c13] p-3">
      <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[11px]">
        <div className="flex flex-wrap items-center gap-2 text-slate-400">
          <span className="font-medium">{t("jrn.equityCurve")}</span>
          {equityModel && (
            <>
              <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-mono text-[9.5px] text-amber-300">
                {t("jrn.peakLabel")}: {equityModel.peakValue >= 0 ? "+" : ""}${equityModel.peakValue.toFixed(2)}
              </span>
              {equityModel.maxDrawdownUsd > 0 && (
                <span className="rounded bg-rose-500/15 px-1.5 py-0.5 font-mono text-[9.5px] text-rose-300">
                  {t("jrn.ddTroughLabel")}: -${equityModel.maxDrawdownUsd.toFixed(2)}
                </span>
              )}
            </>
          )}
        </div>
        {hoveredPoint && (
          <span className="font-mono text-[10px] tabular-nums text-cyan-200">
            {hoveredPoint.t.slice(0, 10)} · {hoveredPoint.cumNetPnl >= 0 ? "+" : ""}${hoveredPoint.cumNetPnl.toFixed(2)} · {t("jrn.ddFromPeak")}: -${hoveredPoint.drawdownUsd.toFixed(2)}
          </span>
        )}
      </div>
      {!equityModel ? (
        <div className="flex h-24 items-center justify-center text-xs text-slate-500">
          {t("jrn.closeTwoTrades")}
        </div>
      ) : (
        <svg
          viewBox={`0 0 ${equityModel.width} ${equityModel.height}`}
          className="h-32 w-full"
          onMouseLeave={() => setHoverIdx(null)}
        >
          <defs>
            <linearGradient id="jrnEqFill" x1="0" y1="0" x2="0" y2="1">
              <stop
                offset="0%"
                stopColor={equityModel.isPositive ? "#10b981" : "#f43f5e"}
                stopOpacity="0.28"
              />
              <stop
                offset="100%"
                stopColor={equityModel.isPositive ? "#10b981" : "#f43f5e"}
                stopOpacity="0.02"
              />
            </linearGradient>
          </defs>
          <line
            x1="12"
            x2={equityModel.width - 12}
            y1={equityModel.baselineY}
            y2={equityModel.baselineY}
            stroke="#334155"
            strokeDasharray="4 4"
            strokeWidth="1"
          />
          <path d={equityModel.areaPath} fill="url(#jrnEqFill)" />
          <path
            d={equityModel.linePath}
            fill="none"
            stroke={equityModel.isPositive ? "#10b981" : "#f43f5e"}
            strokeWidth="2.2"
          />
          {equityModel.showPeakDot && (
            <circle cx={equityModel.peakPoint.x} cy={equityModel.peakPoint.y} r="3.6" fill="#f59e0b" />
          )}
          {equityModel.showDdDot && (
            <circle cx={equityModel.ddTroughPoint.x} cy={equityModel.ddTroughPoint.y} r="3.6" fill="#f43f5e" />
          )}
          <circle
            cx={equityModel.endPoint.x}
            cy={equityModel.endPoint.y}
            r="4"
            fill={equityModel.isPositive ? "#34d399" : "#fb7185"}
            stroke="#090c13"
            strokeWidth="1.2"
          />
          {hoveredPoint && (
            <>
              <line
                x1={hoveredPoint.x}
                x2={hoveredPoint.x}
                y1="8"
                y2={equityModel.height - 8}
                stroke="#22d3ee"
                strokeOpacity="0.45"
                strokeDasharray="2 3"
                strokeWidth="1"
              />
              <circle cx={hoveredPoint.x} cy={hoveredPoint.y} r="4.5" fill="#22d3ee" stroke="#090c13" strokeWidth="1.4" />
            </>
          )}
          {equityModel.points.map((pt) => {
            const step = (equityModel.width - 24) / Math.max(1, equityModel.points.length - 1);
            return (
              <rect
                key={pt.index}
                x={pt.x - step / 2}
                y={0}
                width={Math.max(8, step)}
                height={equityModel.height}
                fill="transparent"
                className="cursor-crosshair"
                onMouseEnter={() => setHoverIdx(pt.index)}
              />
            );
          })}
        </svg>
      )}
      {ddDuration.pointCount > 0 && (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/80 pt-2 font-mono text-[10px] tabular-nums">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-sans text-[10px] font-semibold text-slate-300">
              {t("jrn.ddd.title")}
            </span>
            <span className="text-slate-400">
              {t("jrn.ddd.current")}:{" "}
              <strong className={ddDuration.currentlyUnderwater ? "text-amber-200" : "text-emerald-300"}>
                {ddDuration.currentlyUnderwater
                  ? `${formatUnderwaterSpan(ddDuration.currentUnderwaterTrades, ddDuration.currentUnderwaterDays)} (-$${ddDuration.currentDrawdownUsd.toFixed(0)})`
                  : "0t"}
              </strong>
            </span>
            <span className="text-slate-400">
              {t("jrn.ddd.max")}:{" "}
              <strong className="text-slate-200">
                {formatUnderwaterSpan(ddDuration.maxUnderwaterTrades, ddDuration.maxUnderwaterDays)}
              </strong>
            </span>
            <span className="text-slate-400">
              {t("jrn.ddd.recovery")}:{" "}
              <strong className={ddDuration.recoveryProgressPct >= 80 ? "text-emerald-300" : ddDuration.recoveryProgressPct >= 50 ? "text-cyan-300" : "text-rose-300"}>
                {ddDuration.recoveryProgressPct.toFixed(0)}%
              </strong>
            </span>
            <span className="text-slate-500">
              {t("jrn.ddd.episodes")}: {ddDuration.episodeCount}
            </span>
          </div>
          <span
            className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold ${
              ddDuration.tier === "at_peak"
                ? "bg-emerald-500/15 text-emerald-300"
                : ddDuration.tier === "recovering"
                  ? "bg-cyan-500/15 text-cyan-300"
                  : ddDuration.tier === "deep_dd"
                    ? "bg-rose-500/20 text-rose-300"
                    : "bg-amber-500/15 text-amber-200"
            }`}
          >
            {ddDuration.tier === "at_peak"
              ? t("jrn.ddd.tierAtPeak")
              : ddDuration.tier === "recovering"
                ? t("jrn.ddd.tierRecovering")
                : ddDuration.tier === "deep_dd"
                  ? t("jrn.ddd.tierDeepDd")
                  : t("jrn.ddd.tierUnderwater")}
          </span>
        </div>
      )}
    </div>
  );
}

interface JournalStreakAndSideCardsProps {
  streaks: JournalStreaks;
  sideSplit: JournalSideSplit;
}

export function JournalStreakAndSideCards({
  streaks,
  sideSplit,
}: JournalStreakAndSideCardsProps) {
  const { t } = useI18n();

  return (
    <>
      {/* Recovery Factor & Win/Loss Streak Analytics Card */}
      <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-slate-100">{t("jrn.streak.title")}</h3>
          <span
            className={`shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 font-mono text-[10px] font-bold uppercase ring-1 ${
              streaks.tier === "strong"
                ? "bg-emerald-500/15 text-emerald-300 ring-emerald-500/40"
                : streaks.tier === "steady"
                  ? "bg-cyan-500/15 text-cyan-300 ring-cyan-500/40"
                  : streaks.tier === "drawdown"
                    ? "bg-rose-500/15 text-rose-300 ring-rose-500/40"
                    : "bg-slate-800 text-slate-400 ring-slate-700"
            }`}
          >
            {t(`jrn.streak.tier.${streaks.tier}`)}
          </span>
        </div>
        <div className="grid grid-cols-2 gap-2.5 font-mono text-xs tabular-nums sm:grid-cols-5">
          <div className="rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-2">
            <div className="text-[10px] text-slate-500">{t("jrn.streak.current")}</div>
            <div
              className={`mt-0.5 font-bold ${
                streaks.currentStreakKind === "win"
                  ? "text-emerald-400"
                  : streaks.currentStreakKind === "loss"
                    ? "text-rose-400"
                    : "text-slate-300"
              }`}
            >
              {streaks.currentStreakKind === "none"
                ? "—"
                : `${streaks.currentStreakLength} ${t(`jrn.streak.kind.${streaks.currentStreakKind}`)}`}
            </div>
          </div>
          <div className="rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-2">
            <div className="text-[10px] text-slate-500">{t("jrn.streak.maxWin")}</div>
            <div className="mt-0.5 font-bold text-emerald-400">{streaks.longestWinStreak}</div>
          </div>
          <div className="rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-2">
            <div className="text-[10px] text-slate-500">{t("jrn.streak.maxLoss")}</div>
            <div className="mt-0.5 font-bold text-rose-400">{streaks.longestLossStreak}</div>
          </div>
          <div className="rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-2">
            <div className="text-[10px] text-slate-500">{t("jrn.streak.recovery")}</div>
            <div className="mt-0.5 font-bold text-cyan-300">
              {streaks.recoveryFactorInfinite
                ? "∞"
                : streaks.recoveryFactor !== null
                  ? streaks.recoveryFactor.toFixed(2)
                  : "—"}
            </div>
          </div>
          <div className="rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-2">
            <div className="text-[10px] text-slate-500">{t("jrn.streak.expectancy")}</div>
            <div
              className={`mt-0.5 font-bold ${
                streaks.expectancy === null
                  ? "text-slate-400"
                  : streaks.expectancy >= 0
                    ? "text-emerald-400"
                    : "text-rose-400"
              }`}
            >
              {streaks.expectancy !== null
                ? `${streaks.expectancy >= 0 ? "+" : "-"}$${Math.abs(streaks.expectancy).toFixed(2)}`
                : "—"}
            </div>
          </div>
        </div>
      </div>

      {/* Long vs Short Directional Edge Comparison Strip */}
      {sideSplit.totalClosed > 0 && (
        <div className="rounded-lg border border-slate-800 bg-[#0d121c] p-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-semibold text-slate-100">{t("jrn.side.title")}</h3>
            <span
              className={`shrink-0 whitespace-nowrap rounded-full px-2 py-0.5 font-mono text-[10px] font-bold uppercase ring-1 ${
                sideSplit.dominantSide === "long"
                  ? "bg-emerald-500/15 text-emerald-300 ring-emerald-500/40"
                  : sideSplit.dominantSide === "short"
                    ? "bg-rose-500/15 text-rose-300 ring-rose-500/40"
                    : sideSplit.dominantSide === "balanced"
                      ? "bg-cyan-500/15 text-cyan-300 ring-cyan-500/40"
                      : "bg-slate-800 text-slate-400 ring-slate-700"
              }`}
            >
              {sideSplit.dominantSide === "long"
                ? t("jrn.side.longEdge")
                : sideSplit.dominantSide === "short"
                  ? t("jrn.side.shortEdge")
                  : sideSplit.dominantSide === "balanced"
                    ? t("jrn.side.balanced")
                    : t("jrn.side.insufficient")}
            </span>
          </div>
          <div className="mb-3 flex h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
            <div
              className="h-full bg-emerald-500"
              style={{ width: `${Math.min(100, Math.max(0, sideSplit.long.sharePct))}%` }}
            />
            <div
              className="h-full bg-rose-500"
              style={{ width: `${Math.min(100, Math.max(0, sideSplit.short.sharePct))}%` }}
            />
          </div>
          <div className="grid grid-cols-1 gap-2.5 font-mono text-xs tabular-nums sm:grid-cols-2">
            {([sideSplit.long, sideSplit.short] as const).map((bucket) => {
              const isLong = bucket.side === "long";
              const isDominant = sideSplit.dominantSide === bucket.side;
              return (
                <div
                  key={bucket.side}
                  className={`rounded border px-3 py-2 ${
                    isDominant
                      ? isLong
                        ? "border-emerald-500/40 bg-emerald-950/15"
                        : "border-rose-500/40 bg-rose-950/15"
                      : "border-slate-800/80 bg-[#090c13]"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`text-[11px] font-bold uppercase ${
                        isLong ? "text-emerald-400" : "text-rose-400"
                      }`}
                    >
                      {isLong ? "LONG" : "SHORT"} ({bucket.trades} {t("jrn.side.trades")} · {bucket.sharePct.toFixed(0)}%)
                    </span>
                    <span
                      className={`font-bold ${
                        bucket.netPnl > 1e-9
                          ? "text-emerald-300"
                          : bucket.netPnl < -1e-9
                            ? "text-rose-300"
                            : "text-slate-300"
                      }`}
                    >
                      {bucket.trades > 0 ? formatSignedUsdCompact(bucket.netPnl) : "—"}
                    </span>
                  </div>
                  <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[10.5px] text-slate-400">
                    <span>
                      {t("jrn.side.winRate")}:{" "}
                      <strong className="text-slate-200">
                        {bucket.winRatePct !== null ? `${bucket.winRatePct.toFixed(0)}%` : "—"}
                      </strong>
                    </span>
                    <span>
                      {t("jrn.side.pf")}:{" "}
                      <strong className="text-slate-200">{formatSideProfitFactor(bucket)}</strong>
                    </span>
                    <span>
                      {t("jrn.srank.expLabel")}:{" "}
                      <strong
                        className={
                          bucket.expectancyUsd !== null && bucket.expectancyUsd > 1e-9
                            ? "text-emerald-300"
                            : bucket.expectancyUsd !== null && bucket.expectancyUsd < -1e-9
                              ? "text-rose-300"
                              : "text-slate-200"
                        }
                      >
                        {bucket.expectancyUsd !== null ? formatSignedUsdCompact(bucket.expectancyUsd) : "—"}
                      </strong>
                    </span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}
