import { AlertTriangle, Database, ExternalLink, Search, X } from "lucide-react";
import { useI18n } from "../../i18n";
import type { FilteredTrackersResult, TrackerSourceFilter } from "../../trackersFilter";
import {
  computeDisclosureLagDays,
  evaluateRecency,
  formatAgeBadge,
  summarizeTrackerRecency,
} from "../../trackerRecency";
import { formatClusterUsdCompact, type InsiderClusterSummary } from "../../insiderCluster";
import type { InsiderRoleMixSummary } from "../../insiderRoleMix";
import type { InstConvictionMatrix } from "../../intelInstConviction";
import type { CongressSkewSummary } from "../../congressSkew";
import type { ContractAwardAuditSummary } from "../../contractAwardAudit";
import type { FedCadenceSummary } from "../../fedCadenceAudit";
import { CollapsibleAuditSection } from "../CollapsibleAuditSection";
import type { IntelSummaryData } from "./intelTypes";

export interface MarketTrackersPanelProps {
  data: IntelSummaryData;
  searchQ: string;
  setSearchQ: (value: string) => void;
  trackerSource: TrackerSourceFilter;
  setTrackerSource: (source: TrackerSourceFilter) => void;
  searchResults: unknown[] | null;
  setSearchResults: (results: unknown[] | null) => void;
  syncingGov: boolean;
  onTrackerSearch: () => void;
  onSyncGov: () => void;
  filteredTrackers: FilteredTrackersResult<
    IntelSummaryData["trackers"]["congress"][number],
    IntelSummaryData["trackers"]["insiders"][number],
    IntelSummaryData["trackers"]["contracts"][number],
    IntelSummaryData["trackers"]["fed"][number]
  >;
  insiderClusters: InsiderClusterSummary;
  insiderRoleMix: InsiderRoleMixSummary;
  congressSkew: CongressSkewSummary;
  contractAudit: ContractAwardAuditSummary;
  fedCadence: FedCadenceSummary;
  instConviction: InstConvictionMatrix;
}

export function MarketTrackersPanel({
  data,
  searchQ,
  setSearchQ,
  trackerSource,
  setTrackerSource,
  searchResults,
  setSearchResults,
  syncingGov,
  onTrackerSearch,
  onSyncGov,
  filteredTrackers,
  insiderClusters,
  insiderRoleMix,
  congressSkew,
  contractAudit,
  fedCadence,
  instConviction,
}: MarketTrackersPanelProps) {
  const { t } = useI18n();
  const nowMs = Date.now();
  const recSum = summarizeTrackerRecency({
    congress: filteredTrackers.congress,
    insiders: filteredTrackers.insiders,
    nowMs,
  });
  const hasRecency = recSum.freshCount + recSum.recentCount + recSum.agedCount > 0;
  const hasInstConviction = instConviction.tier !== "empty";
  const summaryAuditCount = (hasRecency ? 1 : 0) + (hasInstConviction ? 1 : 0);
  const insiderAuditCount = (insiderRoleMix.totalFilings > 0 ? 1 : 0) + (insiderClusters.rows.length > 0 ? 1 : 0);

  return (
    <div className="mx-auto max-w-7xl space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-[#0d121c] p-3.5">
        <div className="flex flex-1 items-center gap-2">
          <Search className="h-4 w-4 text-slate-400" />
          <input
            value={searchQ}
            onChange={(e) => setSearchQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") onTrackerSearch();
            }}
            placeholder={t("intel.searchPlaceholder")}
            className="min-w-0 flex-1 bg-transparent text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none"
          />
          {searchQ.trim().length > 0 && (
            <button
              type="button"
              aria-label={t("intel.trk.clearSearch")}
              onClick={() => {
                setSearchQ("");
                setSearchResults(null);
              }}
              className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-200"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <button
            onClick={onTrackerSearch}
            className="rounded bg-slate-800 px-3 py-1 text-xs text-slate-200 hover:bg-slate-700"
          >
            {t("intel.searchBtn")}
          </button>
        </div>
        <button
          disabled={syncingGov}
          onClick={onSyncGov}
          className="flex items-center gap-1.5 rounded bg-amber-500/20 px-3 py-1.5 text-xs font-semibold text-amber-300 ring-1 ring-amber-500/40 hover:bg-amber-500/30 disabled:opacity-50"
        >
          <Database className="h-3.5 w-3.5" />
          {syncingGov ? t("intel.syncingGov") : t("intel.syncGov")}
        </button>
      </div>

      {/* Source Filter Pills with Live Counts */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            { id: "all", label: t("intel.trk.all"), count: filteredTrackers.counts.all },
            { id: "congress", label: t("intel.trk.congress"), count: filteredTrackers.counts.congress },
            { id: "insiders", label: t("intel.trk.insiders"), count: filteredTrackers.counts.insiders },
            { id: "contracts", label: t("intel.trk.contracts"), count: filteredTrackers.counts.contracts },
            { id: "fed", label: t("intel.trk.fed"), count: filteredTrackers.counts.fed },
          ] as const
        ).map((pill) => (
          <button
            key={pill.id}
            type="button"
            onClick={() => setTrackerSource(pill.id)}
            className={`shrink-0 whitespace-nowrap rounded-full border px-2.5 py-0.5 font-mono text-[10.5px] transition ${
              trackerSource === pill.id
                ? "border-amber-500/60 bg-amber-500/15 font-bold text-amber-200"
                : "border-slate-800 bg-[#0d121c] text-slate-400 hover:border-slate-700 hover:text-slate-200"
            }`}
          >
            {pill.label} ({pill.count})
          </button>
        ))}
        {(trackerSource !== "all" || searchQ.trim().length > 0) && (
          <button
            type="button"
            onClick={() => {
              setTrackerSource("all");
              setSearchQ("");
              setSearchResults(null);
            }}
            className="shrink-0 whitespace-nowrap rounded px-2 py-0.5 text-[10.5px] font-medium text-cyan-300 hover:bg-slate-800"
          >
            {t("intel.trk.reset")}
          </button>
        )}
      </div>

      {searchResults && (
        <div className="rounded-lg border border-amber-500/30 bg-amber-950/15 p-3 text-xs">
          <div className="mb-2 font-semibold text-amber-300">
            {t("intel.searchHeading")} ({searchResults.length} {t("intel.matchesFor")} "{searchQ}")
          </div>
          {searchResults.length === 0 ? (
            <div className="text-slate-400">{t("intel.noMatches")} "{searchQ}".</div>
          ) : (
            <div className="space-y-1.5">
              {(searchResults as Array<{ dataset?: string; ticker?: string | null; title?: string; detail?: string; date?: string }>).map(
                (m, idx) => (
                  <div key={idx} className="flex items-center justify-between rounded bg-[#090c13] px-2.5 py-1.5 font-mono text-[11px]">
                    <div>
                      <span className="mr-2 rounded bg-amber-500/20 px-1.5 py-0.5 text-[9px] uppercase text-amber-300">
                        {m.dataset ?? "match"}
                      </span>
                      <span className="font-semibold text-slate-100">{m.title ?? JSON.stringify(m)}</span>
                      {m.detail && <span className="ml-2 font-sans text-slate-400">{m.detail}</span>}
                    </div>
                    {m.date && <span className="text-[10px] text-slate-500">{m.date}</span>}
                  </div>
                ),
              )}
            </div>
          )}
        </div>
      )}

      {data.health?.trackers && !data.health.trackers.ok && (
        <div className="flex items-center gap-2 rounded-lg border border-amber-500/35 bg-amber-950/20 px-3.5 py-2 text-xs text-amber-200">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
          <span>
            {t("intel.sourceDegraded")}: {data.health.trackers.error ?? "market-trackers"}
          </span>
        </div>
      )}

      {/* Secondary Tracker Summary & Institutional Conviction (Progressive Disclosure) */}
      {summaryAuditCount > 0 && (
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
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {/* Congressional PTR Disclosures */}
        {(trackerSource === "all" || trackerSource === "congress") && (
          <div className={`rounded-lg border border-slate-800 bg-[#0d121c] p-4 ${trackerSource === "congress" ? "lg:col-span-2" : ""}`}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-100">
                {t("intel.congressTitle")} ({filteredTrackers.congress.length})
              </h3>
              {congressSkew.bias !== "none" && (
                <div className="flex flex-wrap items-center gap-1.5 font-mono text-[9.5px] tabular-nums">
                  {congressSkew.isBipartisanBuy && (
                    <span className="rounded bg-cyan-500/15 px-1.5 py-0.5 font-bold text-cyan-300">
                      {t("intel.cs.bipartisan")}
                    </span>
                  )}
                  <span
                    className={`rounded px-1.5 py-0.5 font-bold ${
                      congressSkew.bias === "buy"
                        ? "bg-emerald-500/15 text-emerald-300"
                        : congressSkew.bias === "sell"
                          ? "bg-rose-500/15 text-rose-300"
                          : "bg-slate-800 text-slate-300"
                    }`}
                  >
                    {congressSkew.bias === "buy"
                      ? t("intel.cs.buySkew")
                      : congressSkew.bias === "sell"
                        ? t("intel.cs.sellSkew")
                        : t("intel.cs.balanced")}{" "}
                    ({congressSkew.buyCount}B/{congressSkew.sellCount}S)
                  </span>
                </div>
              )}
            </div>
            {congressSkew.total > 0 && (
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
            )}
            <div className="space-y-2 text-xs">
              {filteredTrackers.congress.length === 0 ? (
                <div className="py-4 text-center text-slate-500">{t("intel.emptyRecords")}</div>
              ) : filteredTrackers.congress.map((c) => {
                const age = evaluateRecency(c.filedAt, nowMs);
                const lag = computeDisclosureLagDays(c.filedAt, c.transactedAt);
                return (
                  <div key={c.id} className="rounded border border-slate-800/80 bg-[#090c13] p-2.5">
                    <div className="flex items-center justify-between font-mono">
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${
                            c.side === "buy" ? "bg-emerald-500/20 text-emerald-300" : "bg-rose-500/20 text-rose-300"
                          }`}
                        >
                          {c.side}
                        </span>
                        <span className="font-bold text-slate-100">{c.ticker ?? "N/A"}</span>
                        <span className="text-slate-300">
                          {c.member.name} ({c.member.party ?? "?"}-{c.member.state ?? "?"})
                        </span>
                      </div>
                      <span className="text-amber-300">{c.amountRange.text}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                      <span>{c.assetDescription}</span>
                      <div className="flex items-center gap-1.5">
                        {age.tier !== "unknown" && (
                          <span
                            className={`rounded px-1.5 py-0.5 font-mono text-[9.5px] font-bold ${
                              age.tier === "fresh"
                                ? "bg-emerald-500/15 text-emerald-300"
                                : age.tier === "recent"
                                  ? "bg-amber-500/15 text-amber-300"
                                  : "bg-slate-800 text-slate-400"
                            }`}
                          >
                            {formatAgeBadge(age.ageDays)}
                          </span>
                        )}
                        {lag !== null && lag >= 1 && (
                          <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[9.5px] text-slate-300">
                            {t("intel.age.lag")} {Math.round(lag)}d
                          </span>
                        )}
                        <a
                          href={c.provenance.sourceUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1 text-cyan-400 hover:underline"
                        >
                          {c.filedAt} <ExternalLink className="h-3 w-3" />
                        </a>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* SEC Form 4 Insiders */}
        {(trackerSource === "all" || trackerSource === "insiders") && (
          <div className={`rounded-lg border border-slate-800 bg-[#0d121c] p-4 ${trackerSource === "insiders" ? "lg:col-span-2" : ""}`}>
            <h3 className="mb-3 flex flex-wrap items-center justify-between gap-2 text-sm font-semibold text-slate-100">
              <span>{t("intel.insidersTitle")} ({filteredTrackers.insiders.length})</span>
              {insiderClusters.clusterBuyCount > 0 && (
                <span className="rounded border border-emerald-500/40 bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-bold text-emerald-300">
                  {t("intel.icl.clusterBadge")} · {insiderClusters.clusterBuyCount}
                </span>
              )}
            </h3>
            {insiderAuditCount > 0 && (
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
            )}
            <div className="space-y-2 text-xs">
              {filteredTrackers.insiders.length === 0 ? (
                <div className="py-4 text-center text-slate-500">{t("intel.emptyRecords")}</div>
              ) : filteredTrackers.insiders.map((ins) => {
                const age = evaluateRecency(ins.filedAt, nowMs);
                return (
                  <div key={ins.id} className="rounded border border-slate-800/80 bg-[#090c13] p-2.5">
                    <div className="flex items-center justify-between font-mono">
                      <div className="flex items-center gap-2">
                        <span
                          className={`rounded px-1.5 py-0.5 text-[10px] font-bold ${
                            ins.code === "P" ? "bg-emerald-500/20 text-emerald-300" : "bg-rose-500/20 text-rose-300"
                          }`}
                        >
                          Code {ins.code ?? "?"}
                        </span>
                        <span className="font-bold text-slate-100">{ins.ticker}</span>
                        <span className="text-slate-300">{ins.insider.name}</span>
                      </div>
                      <span className="text-slate-200">
                        {ins.shares?.toLocaleString()} sh @ ${ins.pricePerShare?.toFixed(2) ?? "—"}
                      </span>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                      <span>{ins.insider.title ?? ins.issuerName}</span>
                      <div className="flex items-center gap-1.5">
                        {age.tier !== "unknown" && (
                          <span
                            className={`rounded px-1.5 py-0.5 font-mono text-[9.5px] font-bold ${
                              age.tier === "fresh"
                                ? "bg-emerald-500/15 text-emerald-300"
                                : age.tier === "recent"
                                  ? "bg-amber-500/15 text-amber-300"
                                  : "bg-slate-800 text-slate-400"
                            }`}
                          >
                            {formatAgeBadge(age.ageDays)}
                          </span>
                        )}
                        <span>Filed {ins.filedAt}</span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Federal Contracts */}
        {(trackerSource === "all" || trackerSource === "contracts") && (
          <div className={`rounded-lg border border-slate-800 bg-[#0d121c] p-4 ${trackerSource === "contracts" ? "lg:col-span-2" : ""}`}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-100">
                {t("intel.contractsTitle")} ({filteredTrackers.contracts.length})
              </h3>
              {contractAudit.pricedContracts > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 font-mono text-[9.5px] tabular-nums">
                  {contractAudit.megaAwardCount > 0 && (
                    <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-bold text-emerald-300">
                      {t("intel.ca.mega")} ×{contractAudit.megaAwardCount}
                    </span>
                  )}
                  {contractAudit.isConcentrated && (
                    <span className="rounded bg-amber-500/15 px-1.5 py-0.5 font-bold text-amber-200">
                      {t("intel.ca.concentrated")}
                    </span>
                  )}
                </div>
              )}
            </div>
            {contractAudit.pricedContracts > 0 && (
              <div className="mb-2.5">
                <CollapsibleAuditSection
                  compact
                  storageKey="intel.trackers.contractAudit"
                  title={t("intel.ca.auditTitle")}
                  count={1}
                >
                  <div className="rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-2 font-mono text-[10px] tabular-nums">
                    <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                      <span className="text-slate-400">
                        {t("intel.ca.total")}:{" "}
                        <strong className="text-emerald-300">
                          {formatClusterUsdCompact(contractAudit.totalAwardUsd)}
                        </strong>
                      </span>
                      {contractAudit.topAgency && (
                        <span className="min-w-0 truncate text-slate-400">
                          {t("intel.ca.topAgency")}:{" "}
                          <strong className={contractAudit.isConcentrated ? "text-amber-200" : "text-slate-200"}>
                            {contractAudit.topAgency.agency} ({contractAudit.topAgency.sharePct.toFixed(0)}%)
                          </strong>
                        </span>
                      )}
                      {contractAudit.largestAward && (
                        <span className="text-slate-400">
                          {t("intel.ca.largest")}:{" "}
                          <strong className="text-cyan-300">
                            {contractAudit.largestAward.label} {formatClusterUsdCompact(contractAudit.largestAward.amountUsd)}
                          </strong>
                        </span>
                      )}
                    </div>
                    {contractAudit.topAgency && (
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-slate-800">
                        <div
                          className={`h-full ${contractAudit.isConcentrated ? "bg-amber-400" : "bg-cyan-400"}`}
                          style={{ width: `${Math.min(100, contractAudit.topAgency.sharePct).toFixed(1)}%` }}
                        />
                      </div>
                    )}
                  </div>
                </CollapsibleAuditSection>
              </div>
            )}
            <div className="space-y-2 text-xs">
              {filteredTrackers.contracts.length === 0 ? (
                <div className="py-4 text-center text-slate-500">{t("intel.emptyRecords")}</div>
              ) : filteredTrackers.contracts.map((ct) => (
                <div key={ct.id} className="rounded border border-slate-800/80 bg-[#090c13] p-2.5">
                  <div className="flex items-center justify-between font-mono">
                    <span className="font-bold text-emerald-300">
                      {ct.recipient.tickers.join(", ") || ct.recipient.name}
                    </span>
                    <span className="font-bold text-slate-100">
                      ${((ct.amountUsd ?? 0) / 1e6).toFixed(1)}M
                    </span>
                  </div>
                  <div className="mt-1 text-[11px] text-slate-300">{ct.description}</div>
                  <div className="mt-1 text-[10px] text-slate-500">
                    {ct.agency} • {ct.actionDate}
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Federal Reserve / FOMC Comms */}
        {(trackerSource === "all" || trackerSource === "fed") && (
          <div className={`rounded-lg border border-slate-800 bg-[#0d121c] p-4 ${trackerSource === "fed" ? "lg:col-span-2" : ""}`}>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm font-semibold text-slate-100">
                {t("intel.fedTitle")} ({filteredTrackers.fed.length})
              </h3>
              {fedCadence.total > 0 && (
                <div className="flex flex-wrap items-center gap-1.5 font-mono text-[9.5px] tabular-nums">
                  {fedCadence.activeWeek && (
                    <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 font-bold text-indigo-200">
                      {t("intel.fc.activeWeek")} ({fedCadence.last7dCount})
                    </span>
                  )}
                  {fedCadence.latestTier !== "unknown" && (
                    <span
                      className={`rounded px-1.5 py-0.5 font-bold ${
                        fedCadence.latestTier === "fresh"
                          ? "bg-emerald-500/15 text-emerald-300"
                          : fedCadence.latestTier === "recent"
                            ? "bg-amber-500/15 text-amber-300"
                            : "bg-slate-800 text-slate-400"
                      }`}
                    >
                      {formatAgeBadge(fedCadence.latestAgeDays)}
                    </span>
                  )}
                </div>
              )}
            </div>
            {fedCadence.total > 0 && (
              <div className="mb-2.5">
                <CollapsibleAuditSection
                  compact
                  storageKey="intel.trackers.fedAudit"
                  title={t("intel.fc.auditTitle")}
                  count={1}
                >
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded border border-slate-800/80 bg-[#090c13] px-2.5 py-1.5 font-mono text-[10px] tabular-nums text-slate-400">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                      <span>{t("intel.fc.speech")} <strong className="text-indigo-200">{fedCadence.speechCount}</strong></span>
                      <span>{t("intel.fc.minutes")} <strong className="text-cyan-300">{fedCadence.minutesCount}</strong></span>
                      <span>{t("intel.fc.stmt")} <strong className="text-slate-200">{fedCadence.statementCount}</strong></span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
                      {fedCadence.avgCadenceDays !== null && (
                        <span>
                          {t("intel.fc.cadence")}:{" "}
                          <strong className="text-slate-200">{fedCadence.avgCadenceDays.toFixed(1)}d</strong>
                        </span>
                      )}
                      {fedCadence.topSpeaker && (
                        <span className="truncate">
                          {t("intel.fc.topSpk")}:{" "}
                          <strong className="text-slate-200">{fedCadence.topSpeaker}</strong>
                        </span>
                      )}
                    </div>
                  </div>
                </CollapsibleAuditSection>
              </div>
            )}
            <div className="space-y-2 text-xs">
              {filteredTrackers.fed.length === 0 ? (
                <div className="py-4 text-center text-slate-500">{t("intel.emptyRecords")}</div>
              ) : filteredTrackers.fed.map((f) => (
                <div key={f.id} className="rounded border border-slate-800/80 bg-[#090c13] p-2.5">
                  <div className="flex items-center justify-between">
                    <span className="rounded bg-indigo-500/20 px-1.5 py-0.5 font-mono text-[10px] uppercase text-indigo-300">
                      {f.type}
                    </span>
                    <span className="font-mono text-[10px] text-slate-400">{f.date}</span>
                  </div>
                  <a
                    href={f.url}
                    target="_blank"
                    rel="noreferrer"
                    className="mt-1.5 block font-medium text-slate-100 hover:text-cyan-300"
                  >
                    {f.title}
                  </a>
                  {f.speaker && <div className="mt-0.5 text-[11px] text-slate-400">{f.speaker}</div>}
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
