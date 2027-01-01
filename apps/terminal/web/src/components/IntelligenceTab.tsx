import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { api } from "../api";
import { useI18n } from "../i18n";
import { upsertEdgeComparison, type EdgeComparisonEntry } from "../intelExport";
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
import { evaluateEntityDivergence } from "../entityDivergence";
import { EdgeStatsPanel } from "./intel/EdgeStatsPanel";
import { WhaleFlowPanel } from "./intel/WhaleFlowPanel";
import { MarketTrackersPanel } from "./intel/MarketTrackersPanel";
import { TradingViewScreenerPanel, type TvMarketId } from "./intel/TradingViewScreenerPanel";
import { NewsAndMacroPanel } from "./intel/NewsAndMacroPanel";
import { MarketLabPanel } from "./intel/MarketLabPanel";
import { IntelligenceHeaderBar, type IntelSubTab } from "./intel/IntelligenceHeaderBar";
import {
  buildEdgeComparisonEntry,
  downloadIntelSnapshot,
  seedEdgeComparisonsFromSnapshot,
} from "./intel/intelExportActions";
import type { IntelSummaryData } from "./intel/intelTypes";

interface IntelligenceTabProps {
  activeSymbol: string;
  onToast: (kind: "ok" | "warn" | "err", msg: string) => void;
  onOpenTradingViewSymbol?: (symbol: string) => void;
}

export function IntelligenceTab({ activeSymbol, onToast, onOpenTradingViewSymbol }: IntelligenceTabProps) {
  const { t } = useI18n();
  const [subTab, setSubTab] = useState<IntelSubTab>("edge");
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
    const entry = buildEdgeComparisonEntry(id, label, dsl, activeSymbol, raw);
    setEdgeComparisons((prev) => upsertEdgeComparison(prev, entry));
  };

  const handleSeedSnapshotComparisons = () => {
    const snap = data?.edgeStats?.snapshot;
    if (!snap || !snap.edges || snap.edges.length === 0) return;
    setEdgeComparisons((prev) => seedEdgeComparisonsFromSnapshot(prev, snap));
  };

  const handleExportIntel = (ext: "csv" | "json") => {
    if (!data) return;
    const filename = downloadIntelSnapshot(data, activeSymbol, edgeComparisons, ext);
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
      <IntelligenceHeaderBar
        activeSymbol={activeSymbol}
        subTab={subTab}
        onSelectSubTab={setSubTab}
        data={data}
        loading={loading}
        confluence={confluence}
        onExport={handleExportIntel}
        onRefresh={() => void loadSummary(subTab === "whale" ? whaleSym : activeSymbol)}
      />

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
        ) : subTab === "news" ? (
          <NewsAndMacroPanel activeSymbol={activeSymbol} onToast={onToast} />
        ) : subTab === "lab" ? (
          <MarketLabPanel
            activeSymbol={activeSymbol}
            onToast={onToast}
            onOpenSymbol={onOpenTradingViewSymbol}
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
