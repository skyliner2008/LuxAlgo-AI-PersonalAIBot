import { useI18n } from "../../i18n";
import type { TrackerRecencySummary } from "../../trackerRecency";
import { formatClusterUsdCompact, type InsiderClusterSummary } from "../../insiderCluster";
import type { InsiderRoleMixSummary } from "../../insiderRoleMix";
import type { InstConvictionMatrix } from "../../intelInstConviction";
import type { CongressSkewSummary } from "../../congressSkew";
import { CollapsibleAuditSection } from "../CollapsibleAuditSection";

export function TrackerDeepSummaryAudit({
  recSum,
  hasRecency,
  hasInstConviction,
  instConviction,
  summaryAuditCount,
}: {
  recSum: TrackerRecencySummary;
  hasRecency: boolean;
  hasInstConviction: boolean;
  instConviction: InstConvictionMatrix;
  summaryAuditCount: number;
}) {
  const { t } = useI18n();
  return (
    <CollapsibleAuditSection
      storageKey="intel.trackers.deepAudit"
      title={t("intel.deepTrackers.title")}
      count={summaryAuditCount}
    >
      {hasRecency && (
        <div className="flex flex-wrap items-center gap-2 font-mono text-[10px] tabular-nums">
          <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-semibold text-emerald-300">
            {t("intel.age.fresh")}: {recSum.freshCount}
          </span>
          <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-semibold text-amber-300">
            {t("intel.age.recent")}: {recSum.recentCount}
          </span>
          <span className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-300">
            {t("intel.age.aged")}: {recSum.agedCount}
          </span>
          {recSum.avgDisclosureLagDays !== null && (
            <span className="rounded border border-slate-700/80 bg-[#090c13] px-1.5 py-0.5 text-cyan-300">
              {t("intel.age.avgLag")}: {recSum.avgDisclosureLagDays.toFixed(1)}d
            </span>
          )}
        </div>
      )}
      {hasInstConviction && (
        <div className="rounded-lg border border-slate-800 bg-[#0d121c] px-3.5 py-2.5 font-mono text-[10.5px] tabular-nums">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-sans text-xs font-semibold text-slate-200">
                {t("intel.ic.title")}
              </span>
              <span
                className={`font-bold ${
                  instConviction.score > 0
                    ? "text-emerald-300"
                    : instConviction.score < 0
                      ? "text-rose-300"
                      : "text-slate-300"
                }`}
              >
                {instConviction.score > 0 ? "+" : ""}
                {instConviction.score.toFixed(0)}
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                {instConviction.pillars.map((p) => (
                  <span
                    key={p.id}
                    className={`rounded border px-1.5 py-0.5 text-[9.5px] font-semibold ${
                      p.signal === "bull"
                        ? "border-emerald-500/35 bg-emerald-500/15 text-emerald-300"
                        : p.signal === "bear"
                          ? "border-rose-500/35 bg-rose-500/15 text-rose-300"
                          : p.signal === "neutral"
                            ? "border-slate-700 bg-slate-800/80 text-slate-300"
                            : "border-slate-800 bg-[#090c13] text-slate-600"
                    }`}
                  >
                    {p.id === "whale"
                      ? t("intel.ic.whale")
                      : p.id === "insider"
                        ? t("intel.ic.insider")
                        : p.id === "congress"
                          ? t("intel.ic.congress")
                          : t("intel.ic.contracts")}{" "}
                    {p.signal === "bull" ? "▲" : p.signal === "bear" ? "▼" : p.signal === "neutral" ? "•" : "—"}
                  </span>
                ))}
              </div>
            </div>
            <span
              className={`shrink-0 rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                instConviction.tier === "strong_bull"
                  ? "bg-emerald-500/20 text-emerald-300"
                  : instConviction.tier === "lean_bull"
                    ? "bg-cyan-500/15 text-cyan-300"
                    : instConviction.tier === "strong_bear"
                      ? "bg-rose-500/20 text-rose-300"
                      : instConviction.tier === "lean_bear"
                        ? "bg-amber-500/20 text-amber-200"
                        : "bg-slate-800 text-slate-300"
              }`}
            >
              {instConviction.tier === "strong_bull"
                ? t("intel.ic.strongBull")
                : instConviction.tier === "lean_bull"
                  ? t("intel.ic.leanBull")
                  : instConviction.tier === "strong_bear"
                    ? t("intel.ic.strongBear")
                    : instConviction.tier === "lean_bear"
                      ? t("intel.ic.leanBear")
                      : t("intel.ic.mixed")}
            </span>
          </div>
        </div>
      )}
    </CollapsibleAuditSection>
  );
}

export function CongressSkewAudit({ congressSkew }: { congressSkew: CongressSkewSummary }) {
  const { t } = useI18n();
  return (
    <div className="mb-2.5">
      <CollapsibleAuditSection
        compact
        storageKey="intel.trackers.congressSkew"
        title={t("intel.cs.skewTitle")}
        count={1}
      >
        <div className="rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-2 font-mono text-[10px] tabular-nums">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              {congressSkew.parties.map((p) => (
                <span
                  key={p.party}
                  className={`rounded px-1.5 py-0.5 text-[9.5px] font-bold ${
                    p.party === "D"
                      ? "bg-sky-500/15 text-sky-300"
                      : p.party === "R"
                        ? "bg-rose-500/15 text-rose-300"
                        : p.party === "I"
                          ? "bg-violet-500/15 text-violet-300"
                          : "bg-slate-800 text-slate-400"
                  }`}
                >
                  {p.party} {p.count} ({p.sharePct.toFixed(0)}%)
                </span>
              ))}
            </div>
            <div className="text-[9.5px] text-slate-400">
              <span className="text-emerald-300">
                {t("intel.cs.buy")} {congressSkew.buySharePct.toFixed(0)}%
              </span>
              {" · "}
              <span className="text-rose-300">
                {t("intel.cs.sell")} {congressSkew.sellSharePct.toFixed(0)}%
              </span>
              {congressSkew.otherSideCount > 0 && (
                <span className="text-slate-500">
                  {" · "}
                  {t("intel.cs.other")} {congressSkew.otherSideCount}
                </span>
              )}
            </div>
          </div>
          {(congressSkew.buyCount > 0 || congressSkew.sellCount > 0) && (
            <div className="mt-1.5 flex h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
              {congressSkew.buySharePct > 0 && (
                <div
                  className="h-full bg-emerald-400"
                  style={{ width: `${congressSkew.buySharePct.toFixed(1)}%` }}
                />
              )}
              {congressSkew.sellSharePct > 0 && (
                <div
                  className="h-full bg-rose-400"
                  style={{ width: `${congressSkew.sellSharePct.toFixed(1)}%` }}
                />
              )}
            </div>
          )}
        </div>
      </CollapsibleAuditSection>
    </div>
  );
}

export function InsiderDeepAudit({
  insiderAuditCount,
  insiderRoleMix,
  insiderClusters,
  searchQ,
  setSearchQ,
}: {
  insiderAuditCount: number;
  insiderRoleMix: InsiderRoleMixSummary;
  insiderClusters: InsiderClusterSummary;
  searchQ: string;
  setSearchQ: (value: string) => void;
}) {
  const { t } = useI18n();
  return (
    <div className="mb-3">
      <CollapsibleAuditSection
        compact
        storageKey="intel.trackers.insiderAudit"
        title={t("intel.deepInsider.title")}
        count={insiderAuditCount}
      >
        {insiderRoleMix.totalFilings > 0 && (
          <div className="rounded border border-slate-800/80 bg-[#090c13] p-2">
            <div className="mb-1.5 flex items-center justify-between gap-2 text-[10px]">
              <span className="font-semibold text-slate-300">{t("intel.irole.title")}</span>
              <span
                className={`rounded border px-1.5 py-0.5 font-mono text-[9.5px] font-bold ${
                  insiderRoleMix.convictionTier === "c_suite_buy"
                    ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                    : insiderRoleMix.convictionTier === "c_suite_sell"
                      ? "border-rose-500/40 bg-rose-500/15 text-rose-300"
                      : insiderRoleMix.convictionTier === "mixed"
                        ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                        : "border-slate-700 bg-slate-800/60 text-slate-400"
                }`}
              >
                {insiderRoleMix.convictionTier === "c_suite_buy"
                  ? t("intel.irole.cSuiteBuy")
                  : insiderRoleMix.convictionTier === "c_suite_sell"
                    ? t("intel.irole.cSuiteSell")
                    : insiderRoleMix.convictionTier === "mixed"
                      ? t("intel.irole.mixed")
                      : t("intel.irole.nonExec")}
              </span>
            </div>
            <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4">
              {insiderRoleMix.rows.map((r) => (
                <div
                  key={r.role}
                  className={`rounded border px-2 py-1 font-mono text-[10px] ${
                    r.totalCount === 0
                      ? "border-slate-800/50 bg-slate-900/30 text-slate-500"
                      : insiderRoleMix.dominantRole === r.role
                        ? "border-sky-500/40 bg-sky-500/10 text-slate-200"
                        : "border-slate-800/80 bg-[#0d121c] text-slate-300"
                  }`}
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-[9.5px] text-slate-400">
                      {r.role === "c_suite"
                        ? t("intel.irole.c_suite")
                        : r.role === "director"
                          ? t("intel.irole.director")
                          : r.role === "owner_10pct"
                            ? t("intel.irole.owner_10pct")
                            : t("intel.irole.other")}
                    </span>
                    <span className="font-bold">{r.totalCount}</span>
                  </div>
                  {r.totalCount > 0 && (
                    <div className="mt-0.5 flex items-center justify-between gap-1 text-[9.5px]">
                      <span>
                        <span className="text-emerald-300">P{r.buyCount}</span>
                        <span className="text-slate-600">/</span>
                        <span className="text-rose-300">S{r.sellCount}</span>
                      </span>
                      <span className={r.netUsd >= 0 ? "text-emerald-300" : "text-rose-300"}>
                        {formatClusterUsdCompact(r.netUsd)}
                      </span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
        {insiderClusters.rows.length > 0 && (
          <div className="rounded border border-slate-800/80 bg-[#090c13] p-2">
            <div className="mb-1.5 flex items-center justify-between text-[10px] text-slate-400">
              <span className="font-semibold text-slate-300">{t("intel.icl.title")}</span>
              {insiderClusters.clusterBuyCount === 0 && (
                <span>{t("intel.icl.none")}</span>
              )}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {insiderClusters.rows.slice(0, 6).map((cl) => {
                const isActiveFilter = searchQ.trim().toUpperCase() === cl.ticker;
                return (
                  <button
                    key={cl.ticker}
                    type="button"
                    title={t("intel.icl.clickFilter")}
                    onClick={() => setSearchQ(isActiveFilter ? "" : cl.ticker)}
                    className={`flex items-center gap-1 rounded border px-1.5 py-0.5 font-mono text-[10px] transition ${
                      cl.isClusterBuy
                        ? isActiveFilter
                          ? "border-emerald-400 bg-emerald-500/30 text-emerald-100"
                          : "border-emerald-500/45 bg-emerald-500/15 text-emerald-300 hover:bg-emerald-500/25"
                        : isActiveFilter
                          ? "border-sky-400 bg-sky-500/25 text-sky-100"
                          : "border-slate-700 bg-slate-800/60 text-slate-300 hover:border-slate-600"
                    }`}
                  >
                    <span className="font-bold">{cl.ticker}</span>
                    {cl.distinctBuyers > 0 && (
                      <span className="text-emerald-300">
                        {cl.distinctBuyers} {t("intel.icl.buyers")}
                      </span>
                    )}
                    {cl.distinctBuyers === 0 && cl.distinctSellers > 0 && (
                      <span className="text-rose-300">
                        {cl.distinctSellers} {t("intel.icl.sellers")}
                      </span>
                    )}
                    <span className={cl.netUsd >= 0 ? "text-emerald-200" : "text-rose-300"}>
                      {formatClusterUsdCompact(cl.totalBuyUsd > 0 ? cl.totalBuyUsd : cl.netUsd)}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </CollapsibleAuditSection>
    </div>
  );
}
