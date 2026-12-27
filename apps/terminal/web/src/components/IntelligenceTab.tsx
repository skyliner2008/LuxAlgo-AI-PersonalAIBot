import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  BarChart3,
  Building2,
  Download,
  Flame,
  Radar,
  RefreshCw,
  TrendingUp,
} from "lucide-react";
import { api } from "../api";
import { useI18n } from "../i18n";
import {
  buildIntelExportFilename,
  formatIntelSnapshotCsv,
  formatIntelSnapshotJson,
  upsertEdgeComparison,
  type EdgeComparisonEntry,
} from "../intelExport";
import type { TradingViewQuoteView } from "../types";
import type { WhaleRightFilter, WhaleSortMode } from "../whaleFilter";
import type { NetFlowSortMode } from "../whaleNetFlow";
import { computeWhalePcRatio } from "../whalePcRatio";
import { filterTrackers, type TrackerSourceFilter } from "../trackersFilter";
import { summarizeInsiderClusters } from "../insiderCluster";
import { computeInsiderRoleMix } from "../insiderRoleMix";
import { evaluateInstConviction } from "../intelInstConviction";
import { summarizeCongressSkew } from "../congressSkew";
import { summarizeMarketPulse } from "../intelMarketPulse";
import { computeRatingBreadth } from "../intelRatingBreadth";
import { auditContractAwards } from "../contractAwardAudit";
import { auditFedCadence } from "../fedCadenceAudit";
import { evaluateEntityDivergence, type SignalStance } from "../entityDivergence";
import { EdgeStatsPanel } from "./intel/EdgeStatsPanel";
import { WhaleFlowPanel } from "./intel/WhaleFlowPanel";
import { MarketTrackersPanel } from "./intel/MarketTrackersPanel";
import { TradingViewScreenerPanel, type TvMarketId } from "./intel/TradingViewScreenerPanel";
import type { IntelSummaryData, SourceHealth } from "./intel/intelTypes";

interface IntelligenceTabProps {
  activeSymbol: string;
  onToast: (kind: "ok" | "warn" | "err", msg: string) => void;
  onOpenTradingViewSymbol?: (symbol: string) => void;
}

export function IntelligenceTab({ activeSymbol, onToast, onOpenTradingViewSymbol }: IntelligenceTabProps) {
  const { t } = useI18n();
  const [subTab, setSubTab] = useState<"edge" | "whale" | "trackers" | "tv">("edge");
  const [data, setData] = useState<IntelSummaryData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const loadSeqRef = useRef(0);
  const tvSeqRef = useRef(0);

  // TradingView Screener state
  const [tvMarket, setTvMarket] = useState<TvMarketId>("america");
  const [tvQuery, setTvQuery] = useState("");
  const [tvRows, setTvRows] = useState<TradingViewQuoteView[]>([]);
  const [tvLoading, setTvLoading] = useState(false);

  // Edge-Stats controls (DSL syntax: <outcome> [WHERE <boolExpr>])
  const [dsl, setDsl] = useState("closeGreen WHERE orbBroke(15m, 'up')");
  const [selectedPreset, setSelectedPreset] = useState("");
  const [edgeResult, setEdgeResult] = useState<Record<string, unknown> | null>(null);
  const [edgeComparisons, setEdgeComparisons] = useState<EdgeComparisonEntry[]>([]);
  const [edgeRunning, setEdgeRunning] = useState(false);

  // Whale controls
  const [whaleSym, setWhaleSym] = useState(activeSymbol.endsWith("USDT") ? "NVDA" : activeSymbol);
  const [whaleRightFilter, setWhaleRightFilter] = useState<WhaleRightFilter>("all");
  const [whaleMinPremium, setWhaleMinPremium] = useState<number>(0);
  const [whaleSortMode, setWhaleSortMode] = useState<WhaleSortMode>("premium");
  const [netFlowSort, setNetFlowSort] = useState<NetFlowSortMode>("absNet");

  // Trackers controls
  const [searchQ, setSearchQ] = useState("");
  const [trackerSource, setTrackerSource] = useState<TrackerSourceFilter>("all");
  const [searchResults, setSearchResults] = useState<unknown[] | null>(null);
  const [syncingGov, setSyncingGov] = useState(false);

  const loadSummary = useCallback(
    async (sym: string) => {
      const seq = ++loadSeqRef.current;
      setLoading(true);
      try {
        const res = (await api.getIntelSummary(sym)) as unknown as IntelSummaryData & { ok: boolean };
        if (seq !== loadSeqRef.current) return;
        setData(res);
        setLoadError(null);
        if (!selectedPreset && res.edgeStats?.presets?.[0]) {
          setSelectedPreset(res.edgeStats.presets[0].id);
        }
      } catch (e) {
        if (seq !== loadSeqRef.current) return;
        const msg = e instanceof Error ? e.message : String(e);
        setLoadError(msg);
        onToast("err", msg);
      } finally {
        if (seq === loadSeqRef.current) setLoading(false);
      }
    },
    [onToast, selectedPreset],
  );

  useEffect(() => {
    const target = subTab === "whale" ? whaleSym : activeSymbol;
    void loadSummary(target);
  }, [activeSymbol, whaleSym, subTab, loadSummary]);

  const loadTvScreener = useCallback(
    async (mkt: TvMarketId, q: string) => {
      const seq = ++tvSeqRef.current;
      setTvLoading(true);
      try {
        const res = q.trim()
          ? await api.searchTradingView(q.trim(), mkt, 16)
          : await api.getTradingViewScreener(mkt);
        if (seq !== tvSeqRef.current) return;
        setTvRows(res.results ?? []);
      } catch (e) {
        if (seq !== tvSeqRef.current) return;
        onToast("err", e instanceof Error ? e.message : String(e));
      } finally {
        if (seq === tvSeqRef.current) setTvLoading(false);
      }
    },
    [onToast],
  );

  useEffect(() => {
    if (subTab !== "tv") return;
    void loadTvScreener(tvMarket, tvQuery);
  }, [subTab, tvMarket, tvQuery, loadTvScreener]);

  const whaleNetFlowRows = data?.whale.netFlow ?? [];
  const whalePcr = useMemo(() => computeWhalePcRatio(whaleNetFlowRows), [whaleNetFlowRows]);
  const filteredTrackers = useMemo(
    () =>
      filterTrackers(data?.trackers ?? {}, {
        query: searchQ,
        source: trackerSource,
      }),
    [data?.trackers, searchQ, trackerSource],
  );
  const insiderClusters = useMemo(
    () => summarizeInsiderClusters(filteredTrackers.insiders),
    [filteredTrackers.insiders],
  );
  const insiderRoleMix = useMemo(
    () => computeInsiderRoleMix(filteredTrackers.insiders),
    [filteredTrackers.insiders],
  );
  const congressSkew = useMemo(
    () => summarizeCongressSkew(filteredTrackers.congress),
    [filteredTrackers.congress],
  );
  const marketPulse = useMemo(() => summarizeMarketPulse(tvRows), [tvRows]);
  const ratingBreadth = useMemo(() => computeRatingBreadth(tvRows), [tvRows]);
  const contractAudit = useMemo(
    () => auditContractAwards(filteredTrackers.contracts),
    [filteredTrackers.contracts],
  );
  const fedCadence = useMemo(
    () => auditFedCadence(filteredTrackers.fed, Date.now()),
    [filteredTrackers.fed],
  );
  const instConviction = useMemo(
    () =>
      evaluateInstConviction({
        whale: { grossTotal: whalePcr.grossTotal, regime: whalePcr.regime },
        insider: { totalFilings: insiderRoleMix.totalFilings, convictionTier: insiderRoleMix.convictionTier },
        congress: { total: congressSkew.total, bias: congressSkew.bias, isBipartisanBuy: congressSkew.isBipartisanBuy },
        contracts: {
          pricedContracts: contractAudit.pricedContracts,
          megaAwardCount: contractAudit.megaAwardCount,
          totalAwardUsd: contractAudit.totalAwardUsd,
        },
      }),
    [whalePcr, insiderRoleMix, congressSkew, contractAudit],
  );
  const confluence = useMemo(
    () =>
      evaluateEntityDivergence({
        symbol: subTab === "whale" ? whaleSym : activeSymbol,
        whaleNetFlow: whaleNetFlowRows,
        tvRating: data?.tradingviewTa?.rating ?? null,
        congress: data?.trackers.congress,
        insiders: data?.trackers.insiders,
      }),
    [subTab, whaleSym, activeSymbol, whaleNetFlowRows, data?.tradingviewTa?.rating, data?.trackers.congress, data?.trackers.insiders],
  );

  const recordComparisonFromResult = (id: string, label: string, raw: Record<string, unknown>) => {
    const r = raw as {
      query?: { dsl?: string };
      n?: number;
      successes?: number;
      estimate?: number | null;
      ci95?: [number, number] | null;
      guards?: { lowSample?: boolean; refused?: boolean };
      stability?: { firstHalf?: { estimate?: number | null }; secondHalf?: { estimate?: number | null } };
    };
    const entry: EdgeComparisonEntry = {
      id,
      label,
      dsl: String(r.query?.dsl ?? dsl),
      symbol: activeSymbol.toUpperCase(),
      n: typeof r.n === "number" ? r.n : 0,
      successes: typeof r.successes === "number" ? r.successes : 0,
      estimate: typeof r.estimate === "number" ? r.estimate : null,
      ci95: Array.isArray(r.ci95) && r.ci95.length === 2 ? [Number(r.ci95[0]), Number(r.ci95[1])] : null,
      firstHalf: typeof r.stability?.firstHalf?.estimate === "number" ? r.stability.firstHalf.estimate : null,
      secondHalf: typeof r.stability?.secondHalf?.estimate === "number" ? r.stability.secondHalf.estimate : null,
      lowSample: Boolean(r.guards?.lowSample),
      refused: Boolean(r.guards?.refused),
      capturedAt: new Date().toISOString(),
    };
    setEdgeComparisons((prev) => upsertEdgeComparison(prev, entry));
  };

  const handleSeedSnapshotComparisons = () => {
    const snap = data?.edgeStats?.snapshot;
    if (!snap || !snap.edges || snap.edges.length === 0) return;
    const nowIso = new Date().toISOString();
    setEdgeComparisons((prev) => {
      let next = prev;
      for (const e of [...snap.edges].reverse()) {
        next = upsertEdgeComparison(next, {
          id: `snap:${e.id}`,
          label: e.title,
          dsl: e.dsl,
          symbol: snap.resolvedSymbol,
          n: e.n,
          successes: e.rate !== null ? Math.round(e.rate * e.n) : 0,
          estimate: e.rate,
          ci95: e.ci95,
          firstHalf: null,
          secondHalf: null,
          lowSample: e.status.toLowerCase().includes("low"),
          refused: e.status.toLowerCase().includes("refus"),
          capturedAt: nowIso,
        });
      }
      return next;
    });
  };

  const handleExportIntel = (ext: "csv" | "json") => {
    if (!data) return;
    const payload = {
      symbol: activeSymbol,
      ...(data.fetchedAt ? { fetchedAt: data.fetchedAt } : {}),
      ...(data.health ? { health: data.health as Record<string, { ok: boolean; error?: string } | undefined> } : {}),
      edgeSnapshot: data.edgeStats.snapshot,
      edgeComparisons,
      whale: {
        resolvedUnderlying: data.whale.resolvedUnderlying,
        topEvents: data.whale.topEvents,
      },
      trackers: data.trackers,
    };
    const body = ext === "csv" ? formatIntelSnapshotCsv(payload) : formatIntelSnapshotJson(payload);
    const mime = ext === "csv" ? "text/csv;charset=utf-8" : "application/json;charset=utf-8";
    const filename = buildIntelExportFilename(activeSymbol, ext);
    const blob = new Blob([body], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    onToast("ok", `${t("intel.export.done")}: ${filename}`);
  };

  const handleRunDsl = async () => {
    setEdgeRunning(true);
    try {
      const res = (await api.runEdgeQuery({ symbol: activeSymbol, dsl })) as { ok: boolean; result?: Record<string, unknown>; error?: string };
      if (!res.ok) {
        onToast("err", res.error ?? t("intel.invalidDsl"));
      } else if (res.result) {
        setEdgeResult(res.result);
        recordComparisonFromResult(`dsl:${dsl.trim().toLowerCase()}`, dsl.trim(), res.result);
        onToast("ok", t("intel.dslDone"));
      }
    } catch (e) {
      onToast("err", e instanceof Error ? e.message : String(e));
    } finally {
      setEdgeRunning(false);
    }
  };

  const handleRunPreset = async () => {
    if (!selectedPreset) return;
    setEdgeRunning(true);
    try {
      const res = await api.runEdgePreset({ symbol: activeSymbol, presetId: selectedPreset });
      const raw = res.result as Record<string, unknown>;
      setEdgeResult(raw);
      const meta = data?.edgeStats.presets.find((p) => p.id === selectedPreset);
      recordComparisonFromResult(`preset:${selectedPreset}`, meta?.title ?? selectedPreset, raw);
      onToast("ok", `${t("intel.presetDone")}: ${selectedPreset}`);
    } catch (e) {
      onToast("err", e instanceof Error ? e.message : String(e));
    } finally {
      setEdgeRunning(false);
    }
  };

  const handleTrackerSearch = async () => {
    if (!searchQ.trim()) {
      setSearchResults(null);
      return;
    }
    try {
      const res = await api.searchTrackers(searchQ.trim());
      setSearchResults(res.results);
    } catch (e) {
      onToast("err", e instanceof Error ? e.message : String(e));
    }
  };

  const handleSyncGov = async () => {
    setSyncingGov(true);
    try {
      const res = await api.syncTrackers(["federalreserve"]);
      onToast(res.ok ? "ok" : "warn", res.ok ? t("intel.syncOk") : t("intel.syncPartial"));
      await loadSummary(activeSymbol);
    } catch (e) {
      onToast("err", e instanceof Error ? e.message : String(e));
    } finally {
      setSyncingGov(false);
    }
  };

  return (
    <div className="flex h-full flex-col overflow-hidden">
      {/* Intel 360° Header & Sub-Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/90 bg-[#0c1018] px-5 py-2.5">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-1.5 text-sm font-bold text-slate-100">
            <Radar className="h-4 w-4 text-cyan-400" />
            <span>{t("intel.title")}</span>
            <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-xs text-emerald-300">{activeSymbol}</span>
          </div>

          <div className="flex rounded-md border border-slate-800 bg-[#080b11] p-0.5 text-xs">
            <button
              onClick={() => setSubTab("edge")}
              className={`flex items-center gap-1.5 rounded px-2.5 py-1 font-medium transition ${
                subTab === "edge" ? "bg-emerald-500/20 text-emerald-300" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <BarChart3 className="h-3.5 w-3.5" /> {t("intel.subEdge")}
            </button>
            <button
              onClick={() => setSubTab("whale")}
              className={`flex items-center gap-1.5 rounded px-2.5 py-1 font-medium transition ${
                subTab === "whale" ? "bg-cyan-500/20 text-cyan-300" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Flame className="h-3.5 w-3.5" /> {t("intel.subWhale")}
            </button>
            <button
              onClick={() => setSubTab("trackers")}
              className={`flex items-center gap-1.5 rounded px-2.5 py-1 font-medium transition ${
                subTab === "trackers" ? "bg-amber-500/20 text-amber-300" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <Building2 className="h-3.5 w-3.5" /> {t("intel.subTrackers")}
            </button>
            <button
              onClick={() => setSubTab("tv")}
              className={`flex items-center gap-1.5 rounded px-2.5 py-1 font-medium transition ${
                subTab === "tv" ? "bg-sky-500/20 text-sky-300" : "text-slate-400 hover:text-slate-200"
              }`}
            >
              <TrendingUp className="h-3.5 w-3.5" /> {t("intel.subTv")}
            </button>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {data?.health && (() => {
            const entries = [data.health.edgeStats, data.health.whale, data.health.trackers, data.health.tradingviewTa].filter(
              (x): x is SourceHealth => Boolean(x),
            );
            const degraded = entries.filter((x) => !x.ok).length;
            const timeLabel = data.fetchedAt
              ? new Date(data.fetchedAt).toLocaleTimeString([], { hour12: false })
              : "";
            return (
              <>
                <span
                  className={`hidden items-center gap-1 whitespace-nowrap rounded border px-2 py-0.5 font-mono text-[10px] sm:inline-flex ${
                    degraded > 0
                      ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                      : "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                  }`}
                >
                  {degraded > 0 && <AlertTriangle className="h-3 w-3 shrink-0" />}
                  {degraded > 0
                    ? `${entries.length - degraded}/${entries.length} ${t("intel.partialBadge")}`
                    : `${entries.length}/${entries.length} ${t("intel.freshBadge")}`}
                  {timeLabel && <span className="text-slate-400">· {timeLabel}</span>}
                </span>
                {confluence.activeSources >= 2 && (() => {
                  const sLabel = (st: SignalStance) =>
                    st === "bull" ? t("intel.div.bull") : st === "bear" ? t("intel.div.bear") : st === "neutral" ? "—" : "n/a";
                  const tip = `${t("intel.div.whale")}: ${sLabel(confluence.whale)} · ${t("intel.div.ta")}: ${sLabel(confluence.tvTa)} · ${t("intel.div.gov")}: ${sLabel(confluence.gov)} (${confluence.govBuyCount}B/${confluence.govSellCount}S)`;
                  const cls =
                    confluence.verdict === "aligned_bull"
                      ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                      : confluence.verdict === "aligned_bear"
                        ? "border-rose-500/40 bg-rose-500/15 text-rose-300"
                        : confluence.verdict === "divergent"
                          ? "border-amber-500/40 bg-amber-500/15 text-amber-300"
                          : "border-slate-700 bg-slate-800/80 text-slate-300";
                  return (
                    <span
                      title={tip}
                      className={`hidden items-center gap-1 whitespace-nowrap rounded border px-2 py-0.5 font-mono text-[9.5px] font-bold xl:inline-flex ${cls}`}
                    >
                      {t(`intel.div.${confluence.verdict}`)} ({confluence.bullSources}B/{confluence.bearSources}S)
                    </span>
                  );
                })()}
              </>
            );
          })()}
          <button
            type="button"
            disabled={!data}
            onClick={() => handleExportIntel("csv")}
            className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-slate-700 bg-[#090c13] px-2 py-1 text-[11px] text-slate-300 hover:border-emerald-500/50 hover:text-emerald-200 disabled:opacity-40"
          >
            <Download className="h-3 w-3" /> {t("intel.export.csv")}
          </button>
          <button
            type="button"
            disabled={!data}
            onClick={() => handleExportIntel("json")}
            className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded border border-slate-700 bg-[#090c13] px-2 py-1 text-[11px] text-slate-300 hover:border-cyan-500/50 hover:text-cyan-200 disabled:opacity-40"
          >
            <Download className="h-3 w-3" /> {t("intel.export.json")}
          </button>
          <button
            onClick={() => void loadSummary(subTab === "whale" ? whaleSym : activeSymbol)}
            className="flex shrink-0 items-center gap-1 whitespace-nowrap rounded bg-slate-800 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-700"
          >
            <RefreshCw className={`h-3 w-3 ${loading ? "animate-spin" : ""}`} /> {t("intel.refresh")}
          </button>
        </div>
      </div>

      {/* Main Content */}
      <div className="min-h-0 flex-1 overflow-y-auto p-5">
        {!data && loadError ? (
          <div className="mx-auto mt-10 max-w-md rounded-lg border border-rose-500/40 bg-rose-950/20 p-5 text-center text-xs">
            <AlertTriangle className="mx-auto mb-2 h-5 w-5 text-rose-400" />
            <div className="font-semibold text-rose-200">{t("intel.loadErrTitle")}</div>
            <div className="mt-1 font-mono text-[11px] text-slate-400">{loadError}</div>
            <button
              type="button"
              onClick={() => void loadSummary(subTab === "whale" ? whaleSym : activeSymbol)}
              className="mt-3 rounded bg-slate-800 px-3 py-1.5 text-xs font-medium text-slate-100 hover:bg-slate-700"
            >
              {t("intel.retry")}
            </button>
          </div>
        ) : !data ? (
          <div className="flex h-48 items-center justify-center font-mono text-xs text-slate-400">
            {t("intel.loading")}
          </div>
        ) : subTab === "edge" ? (
          <EdgeStatsPanel
            data={data}
            dsl={dsl}
            setDsl={setDsl}
            selectedPreset={selectedPreset}
            setSelectedPreset={setSelectedPreset}
            edgeResult={edgeResult}
            edgeComparisons={edgeComparisons}
            setEdgeComparisons={setEdgeComparisons}
            edgeRunning={edgeRunning}
            onRunDsl={() => void handleRunDsl()}
            onRunPreset={() => void handleRunPreset()}
            onSeedSnapshotComparisons={handleSeedSnapshotComparisons}
          />
        ) : subTab === "whale" ? (
          <WhaleFlowPanel
            data={data}
            setWhaleSym={setWhaleSym}
            whaleRightFilter={whaleRightFilter}
            setWhaleRightFilter={setWhaleRightFilter}
            whaleMinPremium={whaleMinPremium}
            setWhaleMinPremium={setWhaleMinPremium}
            whaleSortMode={whaleSortMode}
            setWhaleSortMode={setWhaleSortMode}
            netFlowSort={netFlowSort}
            setNetFlowSort={setNetFlowSort}
            whaleNetFlowRows={whaleNetFlowRows}
            whalePcr={whalePcr}
          />
        ) : subTab === "tv" ? (
          <TradingViewScreenerPanel
            data={data}
            tvMarket={tvMarket}
            setTvMarket={setTvMarket}
            tvQuery={tvQuery}
            setTvQuery={setTvQuery}
            tvRows={tvRows}
            tvLoading={tvLoading}
            marketPulse={marketPulse}
            ratingBreadth={ratingBreadth}
            onOpenTradingViewSymbol={onOpenTradingViewSymbol}
          />
        ) : (
          <MarketTrackersPanel
            data={data}
            searchQ={searchQ}
            setSearchQ={setSearchQ}
            trackerSource={trackerSource}
            setTrackerSource={setTrackerSource}
            searchResults={searchResults}
            setSearchResults={setSearchResults}
            syncingGov={syncingGov}
            onTrackerSearch={() => void handleTrackerSearch()}
            onSyncGov={() => void handleSyncGov()}
            filteredTrackers={filteredTrackers}
            insiderClusters={insiderClusters}
            insiderRoleMix={insiderRoleMix}
            congressSkew={congressSkew}
            contractAudit={contractAudit}
            fedCadence={fedCadence}
            instConviction={instConviction}
          />
        )}
      </div>
    </div>
  );
}
