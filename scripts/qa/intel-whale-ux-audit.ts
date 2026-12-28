/**
 * Intelligence, Whale & Market-Trackers UX audit checks extracted from `scripts/loop-engineering-qa.ts`
 * (Wave 71, Cycle 414): 20 pure client-helper checks covering Edge-Stats/Whale flow/PCR/
 * pins/tiers/net-flow, Trackers/Congress/Insiders/Contracts/Fed, Entity divergence,
 * Rating breadth, Institutional conviction, Market Pulse & Watchlist filter helpers.
 */
import {
  countWhaleByRight,
  filterAndSortWhaleEvents,
  formatMinNotionalLabel,
  resolveOptionRight,
  summarizeWhaleCallPut,
} from "../../apps/terminal/web/src/whaleFilter.js";
import {
  formatCompactSignedUsd,
  sortWhaleNetFlow,
  summarizeWhaleNetFlow,
} from "../../apps/terminal/web/src/whaleNetFlow.js";
import { filterTrackers } from "../../apps/terminal/web/src/trackersFilter.js";
import {
  classifyWatchlistCategory,
  computeRangePositionPct,
  countWatchlistByCategory,
  filterAndSortWatchlist,
} from "../../apps/terminal/web/src/watchlistFilter.js";
import { evaluateEntityDivergence } from "../../apps/terminal/web/src/entityDivergence.js";
import {
  computeDisclosureLagDays,
  evaluateRecency,
  formatAgeBadge,
  summarizeTrackerRecency,
} from "../../apps/terminal/web/src/trackerRecency.js";
import {
  clusterWhaleExpiries,
  formatPremiumCompact,
} from "../../apps/terminal/web/src/whaleExpiryCluster.js";
import {
  formatClusterUsdCompact,
  summarizeInsiderClusters,
} from "../../apps/terminal/web/src/insiderCluster.js";
import { summarizeCongressSkew } from "../../apps/terminal/web/src/congressSkew.js";
import { summarizeMarketPulse } from "../../apps/terminal/web/src/intelMarketPulse.js";
import { auditContractAwards } from "../../apps/terminal/web/src/contractAwardAudit.js";
import { auditFedCadence } from "../../apps/terminal/web/src/fedCadenceAudit.js";
import { computeWhalePcRatio, formatPcRatio } from "../../apps/terminal/web/src/whalePcRatio.js";
import { classifyInsiderRole, computeInsiderRoleMix } from "../../apps/terminal/web/src/insiderRoleMix.js";
import { gradeEdgeSampleQuality } from "../../apps/terminal/web/src/edgeSampleQuality.js";
import { computeRatingBreadth } from "../../apps/terminal/web/src/intelRatingBreadth.js";
import { computeWhalePinRisk } from "../../apps/terminal/web/src/whalePinRisk.js";
import { computeWhaleSizeTiers } from "../../apps/terminal/web/src/whaleSizeTier.js";
import { evaluateInstConviction } from "../../apps/terminal/web/src/intelInstConviction.js";
import {
  MAX_EDGE_COMPARISONS,
  buildIntelExportFilename,
  computeStabilityDeltaPct,
  escapeCsvCell,
  formatIntelSnapshotCsv,
  formatIntelSnapshotJson,
  removeEdgeComparison,
  upsertEdgeComparison,
  type EdgeComparisonEntry,
} from "../../apps/terminal/web/src/intelExport.js";

export async function runIntelExportUXCheck(): Promise<string> {
  if (
    escapeCsvCell("=SUM(A1)") !== "'=SUM(A1)" ||
    escapeCsvCell('a,"b"') !== '"a,""b"""' ||
    buildIntelExportFilename("OANDA:XAUUSD", "csv", "2026-12-25T10:00:00Z") !== "luxalgo-intel-oanda-xauusd-2026-12-25.csv"
  ) {
    throw new Error("CSV escape or filename slug mismatch");
  }
  const base: EdgeComparisonEntry = {
    id: "preset:gap-fill",
    label: "Gap Fill",
    dsl: "gapFill WHERE gapUp",
    symbol: "SPY",
    n: 120,
    successes: 78,
    estimate: 0.65,
    ci95: [0.56, 0.73],
    firstHalf: 0.60,
    secondHalf: 0.72,
    lowSample: false,
    refused: false,
    capturedAt: "2026-12-25T10:00:00Z",
  };
  let list = upsertEdgeComparison([], base);
  list = upsertEdgeComparison(list, { ...base, estimate: 0.68 });
  const drift = computeStabilityDeltaPct(base);
  if (list.length !== 1 || list[0]?.estimate !== 0.68 || drift === null || Math.abs(drift - 12) > 1e-6) {
    throw new Error(`Unexpected compare dedupe/drift: ${JSON.stringify({ list, drift })}`);
  }
  for (let i = 0; i < MAX_EDGE_COMPARISONS + 2; i++) {
    list = upsertEdgeComparison(list, { ...base, id: `p:${i}`, label: `Preset ${i}` });
  }
  if (list.length !== MAX_EDGE_COMPARISONS) {
    throw new Error(`Expected cap ${MAX_EDGE_COMPARISONS}, got ${list.length}`);
  }
  const removed = removeEdgeComparison(list, list[0]!.id, "SPY");
  if (removed.length !== MAX_EDGE_COMPARISONS - 1) {
    throw new Error(`Unexpected remove result: ${removed.length}`);
  }
  const csv = formatIntelSnapshotCsv({
    symbol: "SPY",
    fetchedAt: "2026-12-25T10:00:00Z",
    edgeSnapshot: {
      resolvedSymbol: "SPY",
      edges: [{ id: "e1", title: "=Formula Edge", dsl: "closeGreen,gapUp", n: 50, rate: 0.6, ci95: [0.46, 0.72], status: "ok" }],
    },
    edgeComparisons: list,
  });
  const jsonRaw = formatIntelSnapshotJson({ symbol: "SPY", edgeComparisons: list }, "2026-12-25T10:00:00Z");
  const parsed = JSON.parse(jsonRaw) as { schema?: string; edgeComparisons?: unknown[] };
  if (!csv.includes("'=Formula Edge") || !csv.includes('"closeGreen,gapUp"') || parsed.schema !== "luxalgo-intel-snapshot-v1" || parsed.edgeComparisons?.length !== MAX_EDGE_COMPARISONS) {
    throw new Error(`Unexpected CSV/JSON export output`);
  }
  return `cap=${MAX_EDGE_COMPARISONS} drift=12.0pp csvGuard=ok jsonSchema=v1`;
}

export async function runWhaleUXCheck(): Promise<string> {
  const events = [
    { id: "e1", ts: 1, underlying: "NVDA", contract: "NVDA270101C00190000", kind: "sweep", side: "buy", premium: 600000, size: 400, score: { total: 72 } },
    { id: "e2", ts: 2, underlying: "NVDA", contract: "NVDA270101P00180000", kind: "block", side: "buy", premium: 300000, size: 1200, right: "P", score: { total: 88 } },
    { id: "e3", ts: 3, underlying: "NVDA", contract: "NVDA270115C00200000", kind: "sweep", side: "sell", premium: 40000, size: 100, right: "call", score: { total: 65 } },
  ];
  const counts = countWhaleByRight(events);
  const cp = summarizeWhaleCallPut(events);
  const callsOnly = filterAndSortWhaleEvents(events, { right: "call", minPremium: 100000, sort: "premium" });
  const byScore = filterAndSortWhaleEvents(events, { right: "all", minPremium: 0, sort: "score" });
  const bySize = filterAndSortWhaleEvents(events, { right: "all", minPremium: 0, sort: "size" });
  const infCp = summarizeWhaleCallPut([events[0]]);
  if (
    resolveOptionRight(events[0]) !== "C" ||
    counts.all !== 3 || counts.call !== 2 || counts.put !== 1 ||
    cp.callPutRatio === null || Math.abs(cp.callPutRatio - 640000 / 300000) > 1e-6 ||
    callsOnly.length !== 1 || callsOnly[0].id !== "e1" ||
    byScore[0].id !== "e2" || bySize[0].id !== "e2" ||
    !infCp.ratioInfinite || infCp.callPutRatio !== null ||
    formatMinNotionalLabel(1000000) !== "$1M" || formatMinNotionalLabel(250000) !== "$250K"
  ) {
    throw new Error(`Unexpected WhaleUX result: ${JSON.stringify({ counts, cp, callsOnly, byScore, bySize, infCp })}`);
  }
  return `counts=3(2C/1P) cp=${cp.callPutRatio.toFixed(2)} min100K=${callsOnly.length}C topScore=e2 infOk=true`;
}

export async function runNetFlowUXCheck(): Promise<string> {
  const sample = [
    { underlying: "tsla", events: 145, callBuyPremium: 9057377, callSellPremium: 14942298, putBuyPremium: 26333970, putSellPremium: 9313303, netPremium: -22905588, callNet: -5884921, putNet: 17020667 },
    { underlying: "NVDA", events: 210, callBuyPremium: 8000000, callSellPremium: 2000000, putBuyPremium: 1500000, putSellPremium: 500000 }, // omit derived fields -> verify fallback
    { underlying: "QQQ", events: 40, callBuyPremium: 1000000, callSellPremium: 1000000, putBuyPremium: 500000, putSellPremium: 500000, netPremium: 0, callNet: 0, putNet: 0 },
    { underlying: "   ", events: 99, callBuyPremium: Number.NaN },
  ];
  const byAbs = sortWhaleNetFlow(sample, "absNet");
  const byBull = sortWhaleNetFlow(sample, "netDesc");
  const byBear = sortWhaleNetFlow(sample, "netAsc");
  const byEv = sortWhaleNetFlow(sample, "events");
  const totals = summarizeWhaleNetFlow(sample);
  if (
    byAbs.length !== 3 ||
    byAbs[0]?.underlying !== "TSLA" ||
    byBull[0]?.underlying !== "NVDA" ||
    byBull[0]?.callNet !== 6000000 ||
    byBull[0]?.putNet !== 1000000 ||
    byBull[0]?.netPremium !== 5000000 ||
    byBear[0]?.underlying !== "TSLA" ||
    byEv[0]?.underlying !== "NVDA" ||
    totals.underlyings !== 3 ||
    totals.events !== 395 ||
    totals.bullishCount !== 1 ||
    totals.bearishCount !== 1 ||
    totals.neutralCount !== 1 ||
    totals.netPremium !== -17905588 ||
    formatCompactSignedUsd(totals.netPremium) !== "-$17.91M" ||
    formatCompactSignedUsd(5000000) !== "+$5.00M" ||
    formatCompactSignedUsd(0) !== "$0" ||
    formatCompactSignedUsd(Number.NaN) !== "—"
  ) {
    throw new Error(`Unexpected NetFlowUX result: ${JSON.stringify({ byAbs: byAbs.map((r) => [r.underlying, r.netPremium]), totals })}`);
  }
  return `rows=3(1B/1R/1F) top=TSLA(${formatCompactSignedUsd(-22905588)}) agg=${formatCompactSignedUsd(totals.netPremium)} fallback=ok`;
}

export async function runTrackersUXCheck(): Promise<string> {
  const sample = {
    congress: [
      { ticker: "NVDA", side: "buy", member: { name: "Nancy Pelosi", party: "D", state: "CA" }, assetDescription: "Call options" },
      { ticker: "AAPL", side: "sell", member: { name: "John Doe", party: "R", state: "TX" }, assetDescription: "Common stock" },
    ],
    insiders: [
      { ticker: "NVDA", issuerName: "NVIDIA Corp", code: "P", insider: { name: "Jensen Huang", title: "CEO" } },
    ],
    contracts: [
      { agency: "DoD", description: "AI compute cluster", recipient: { name: "Palantir", tickers: ["PLTR", "NVDA"] } },
    ],
    fed: [
      { type: "speech", title: "Inflation outlook and rates", speaker: "Chair Powell", date: "2026-12-20" },
    ],
  };
  const all = filterTrackers(sample);
  const nvda = filterTrackers(sample, { query: "nvda" });
  const pelosi = filterTrackers(sample, { query: "pelosi buy" });
  const onlyContracts = filterTrackers(sample, { query: "nvda", source: "contracts" });
  if (
    all.counts.all !== 5 ||
    nvda.counts.all !== 3 ||
    nvda.counts.congress !== 1 ||
    nvda.counts.insiders !== 1 ||
    nvda.counts.contracts !== 1 ||
    nvda.counts.fed !== 0 ||
    pelosi.counts.all !== 1 ||
    onlyContracts.totalVisible !== 1 ||
    onlyContracts.congress.length !== 0
  ) {
    throw new Error(`Unexpected TrackersUX result: ${JSON.stringify({ all: all.counts, nvda: nvda.counts, pelosi: pelosi.counts, onlyContracts: onlyContracts.totalVisible })}`);
  }
  return `all=5 nvda=3(1C/1I/1K/0F) multiToken=1 scoped=1`;
}

export async function runWatchlistFilterUXCheck(): Promise<string> {
  const sample = [
    { symbol: "BTCUSDT", assetClass: "crypto", price: 95000, change24hPct: 2.5, low: 90000, high: 100000 },
    { symbol: "FX:EURUSD", assetClass: "forex", price: 1.07, change24hPct: -0.4, low: 1.06, high: 1.08, pinned: true },
    { symbol: "OANDA:XAUUSD", assetClass: "commodity", price: 2700, change24hPct: 1.2, low: 2680, high: 2700 },
    { symbol: "NASDAQ:NVDA", assetClass: "equity", price: 140, change24hPct: null, low: 138, high: 142 },
    { symbol: "ETHUSDT", assetClass: "crypto", price: 3200, change24hPct: -3.1, low: 3100, high: 3300 },
  ];
  const counts = countWatchlistByCategory(sample);
  const gainers = filterAndSortWatchlist(sample, "all", "gainers");
  const losers = filterAndSortWatchlist(sample, "all", "losers");
  const def = filterAndSortWatchlist(sample, "all", "default");
  const cryptoOnly = filterAndSortWatchlist(sample, "crypto", "gainers");
  if (
    classifyWatchlistCategory({ symbol: "OANDA:XAUUSD" }) !== "metals" ||
    classifyWatchlistCategory({ symbol: "BTCUSDT" }) !== "crypto" ||
    classifyWatchlistCategory({ symbol: "FX:EURUSD" }) !== "fx" ||
    counts.all !== 5 ||
    counts.crypto !== 2 ||
    counts.fx !== 1 ||
    counts.metals !== 1 ||
    counts.us !== 1 ||
    gainers[0]!.symbol !== "BTCUSDT" ||
    gainers[gainers.length - 1]!.symbol !== "NASDAQ:NVDA" ||
    losers[0]!.symbol !== "ETHUSDT" ||
    def[0]!.symbol !== "FX:EURUSD" ||
    cryptoOnly.length !== 2 ||
    computeRangePositionPct(95000, 90000, 100000) !== 50 ||
    computeRangePositionPct(2700, 2680, 2700) !== 100 ||
    computeRangePositionPct(10, 20, 20) !== null
  ) {
    throw new Error(`Unexpected WatchlistFilterUX result: ${JSON.stringify({ counts, gainers, losers, def })}`);
  }
  return `all=5(2C/1FX/1M/1US) top=BTCUSDT(+2.5%) low=ETHUSDT(-3.1%) rng=50%/100%`;
}

export async function runEntityDivUXCheck(): Promise<string> {
  const bull = evaluateEntityDivergence({
    symbol: "NASDAQ:NVDA",
    whaleNetFlow: [{ underlying: "NVDA", netPremium: 1_500_000 }],
    tvRating: "STRONG_BUY",
    congress: [{ side: "Purchase" }],
    insiders: [{ code: "P" }],
  });
  const div = evaluateEntityDivergence({
    symbol: "TSLA",
    whaleNetFlow: [{ underlying: "TSLA", netPremium: -2_000_000 }],
    tvRating: "BUY",
    congress: [{ side: "Sale" }],
    insiders: [{ code: "S" }],
  });
  const mixed = evaluateEntityDivergence({
    whaleNetFlow: [{ underlying: "SPY", netPremium: 0 }],
    tvRating: "BUY",
    congress: [],
    insiders: [],
  });
  const low = evaluateEntityDivergence({ tvRating: "BUY" });
  if (
    bull.verdict !== "aligned_bull" ||
    bull.bullSources !== 3 ||
    bull.govBuyCount !== 2 ||
    div.verdict !== "divergent" ||
    div.bullSources !== 1 ||
    div.bearSources !== 2 ||
    mixed.verdict !== "mixed" ||
    low.verdict !== "insufficient"
  ) {
    throw new Error(`Unexpected EntityDivUX result: ${JSON.stringify({ bull, div, mixed, low })}`);
  }
  return `bull=3/3 div=1B/2S mixed=ok low=ok`;
}

export async function runTrackerAgeUXCheck(): Promise<string> {
  const nowMs = Date.parse("2026-12-26T12:00:00Z");
  const sum = summarizeTrackerRecency({
    congress: [
      { filedAt: "2026-12-25T12:00:00Z", transactedAt: "2026-12-20T12:00:00Z" }, // fresh 1d, lag 5d
      { filedAt: "2026-12-10T12:00:00Z", transactedAt: "2026-11-25T12:00:00Z" }, // aged 16d, lag 15d
    ],
    insiders: [
      { filedAt: "2026-12-22T12:00:00Z" }, // recent 4d
      { filedAt: "invalid-date" },         // unknown
    ],
    nowMs,
  });
  const fresh = evaluateRecency("2026-12-25T12:00:00Z", nowMs);
  const badLag = computeDisclosureLagDays("2026-12-01", "2026-12-05");
  if (
    sum.freshCount !== 1 ||
    sum.recentCount !== 1 ||
    sum.agedCount !== 1 ||
    sum.unknownCount !== 1 ||
    sum.lagSampleCount !== 2 ||
    Math.abs((sum.avgDisclosureLagDays ?? 0) - 10) > 1e-6 ||
    Math.abs((sum.maxDisclosureLagDays ?? 0) - 15) > 1e-6 ||
    fresh.tier !== "fresh" ||
    formatAgeBadge(fresh.ageDays) !== "1d" ||
    badLag !== null
  ) {
    throw new Error(`Unexpected TrackerAgeUX: ${JSON.stringify(sum)}`);
  }
  return `fresh=1 recent=1 aged=1 avgLag=10d maxLag=15d`;
}

export async function runWhaleExpUXCheck(): Promise<string> {
  const nowMs = Date.parse("2026-12-26T12:00:00Z");
  const sum = clusterWhaleExpiries(
    [
      { expiry: "2026-12-29", right: "call", premium: 300_000 }, // 3d -> 0-7d
      { expiry: "2026-12-31", contract: "SPY261231P00580000", premium: 100_000 }, // 5d -> 0-7d (OCC fallback)
      { expiry: "2027-01-15", right: "put", premium: 500_000 }, // 20d -> 8-30d
      { expiry: "2027-03-19", right: "call", premium: 200_000 }, // 83d -> 31d+
      { expiry: "2026-12-01", right: "call", premium: 999_000 }, // expired -> unknown
      { expiry: "invalid", right: "put", premium: 50_000 }, // invalid -> unknown
    ],
    nowMs,
  );
  if (
    sum.totalEvents !== 4 ||
    sum.unknownCount !== 2 ||
    sum.dominantBucket !== "8-30d" ||
    sum.nearTermSkew !== "call" ||
    Math.abs(sum.totalPremiumUsd - 1_100_000) > 1e-6 ||
    sum.buckets[0]?.eventCount !== 2 ||
    sum.buckets[1]?.skew !== "put" ||
    sum.buckets[2]?.totalPremiumUsd !== 200_000 ||
    formatPremiumCompact(1_100_000) !== "$1.10M" ||
    formatPremiumCompact(300_000) !== "$300K"
  ) {
    throw new Error(`Unexpected WhaleExpUX: ${JSON.stringify(sum)}`);
  }
  return `0-7d=$400K(call) 8-30d=$500K(put,dom) 31d+=$200K unknown=2`;
}

export async function runInsiderClusUXCheck(): Promise<string> {
  const sum = summarizeInsiderClusters([
    { ticker: "nvda", code: "P", shares: 1000, pricePerShare: 120, filedAt: "2026-12-24", insider: { name: "Alice Chen" } },
    { ticker: "NASDAQ:NVDA", code: "P", shares: 1500, pricePerShare: 120, filedAt: "2026-12-25", insider: { name: "Bob Patel" } },
    { ticker: "AAPL", code: "P", shares: 500, pricePerShare: 200, filedAt: "2026-12-23", insider: { name: "Tim Cook" } },
    { ticker: "AAPL", code: "P", shares: 250, pricePerShare: 200, filedAt: "2026-12-24", insider: { name: "  tim  cook " } },
    { ticker: "TSLA", code: "S", shares: 400, pricePerShare: 250, filedAt: "2026-12-22", insider: { name: "Jane Doe" } },
    { ticker: "  ", code: "P", shares: Number.NaN, pricePerShare: 10, filedAt: "2026-12-21", insider: { name: "Ghost" } },
  ]);
  const nvda = sum.rows[0];
  const aapl = sum.rows.find((r) => r.ticker === "AAPL");
  const tsla = sum.rows.find((r) => r.ticker === "TSLA");
  if (
    sum.clusterBuyCount !== 1 ||
    sum.skippedTickers !== 1 ||
    nvda?.ticker !== "NVDA" ||
    !nvda.isClusterBuy ||
    nvda.distinctBuyers !== 2 ||
    nvda.totalBuyUsd !== 300_000 ||
    nvda.latestFiledAt !== "2026-12-25" ||
    aapl?.distinctBuyers !== 1 ||
    aapl.isClusterBuy ||
    tsla?.distinctSellers !== 1 ||
    tsla.netUsd !== -100_000 ||
    formatClusterUsdCompact(300_000) !== "$300K" ||
    formatClusterUsdCompact(-100_000) !== "-$100K"
  ) {
    throw new Error(`Unexpected InsiderClusUX: ${JSON.stringify(sum)}`);
  }
  return `clusters=1 top=NVDA(2b,$300K) dedupe=AAPL(1b) sell=TSLA(-$100K) skipped=1`;
}

export async function runCongSkewUXCheck(): Promise<string> {
  const skewed = summarizeCongressSkew([
    { side: "buy", member: { party: "D" } },
    { side: "Purchase", member: { party: "Republican" } },
    { side: "buy", member: { party: "D" } },
    { side: "sale", member: { party: "I" } },
    { side: "exchange", member: { party: null } },
  ]);
  const balanced = summarizeCongressSkew([
    { side: "buy", member: { party: "D" } },
    { side: "sell", member: { party: "R" } },
  ]);
  const empty = summarizeCongressSkew([]);
  const d = skewed.parties.find((p) => p.party === "D");
  const r = skewed.parties.find((p) => p.party === "R");
  if (
    skewed.total !== 5 ||
    skewed.buyCount !== 3 ||
    skewed.sellCount !== 1 ||
    skewed.otherSideCount !== 1 ||
    skewed.bias !== "buy" ||
    !skewed.isBipartisanBuy ||
    d?.count !== 2 ||
    r?.count !== 1 ||
    balanced.bias !== "balanced" ||
    balanced.isBipartisanBuy ||
    empty.bias !== "none" ||
    empty.parties.length !== 0
  ) {
    throw new Error(`Unexpected CongSkewUX: skewed=${JSON.stringify(skewed)} bal=${JSON.stringify(balanced)} empty=${JSON.stringify(empty)}`);
  }
  return `skew=buy(3B/1S,bipartisan=ok,D=2,R=1,I=1,U=1) bal=ok empty=none`;
}

export async function runMarketPulseUXCheck(): Promise<string> {
  const bull = summarizeMarketPulse([
    { symbol: "NVDA", rating: "STRONG_BUY", rsi: 68 },
    { symbol: "MSFT", rating: "buy", rsi: 62 },
    { symbol: "AAPL", rating: "NEUTRAL", rsi: 50 },
    { symbol: "TSLA", rating: "SELL", rsi: 40 },
    { symbol: "BAD", rating: "UNKNOWN", rsi: 999 },
  ]);
  const bear = summarizeMarketPulse([
    { symbol: "BTCUSDT", rating: "STRONG_SELL", rsi: 28 },
    { symbol: "ETHUSDT", rating: "Strong Sell", rsi: 32 },
  ]);
  const empty = summarizeMarketPulse([]);
  if (
    bull.total !== 4 ||
    bull.skipped !== 1 ||
    bull.strongBuyCount !== 1 ||
    bull.bullCount !== 2 ||
    bull.neutralCount !== 1 ||
    bull.bearCount !== 1 ||
    bull.regime !== "risk_on" ||
    bull.avgRsi === null ||
    Math.abs(bull.avgRsi - 55) > 1e-6 ||
    bear.regime !== "risk_off" ||
    bear.avgScore !== -2 ||
    empty.regime !== "empty" ||
    empty.avgRsi !== null
  ) {
    throw new Error(`Unexpected MarketPulseUX: bull=${JSON.stringify(bull)} bear=${JSON.stringify(bear)} empty=${JSON.stringify(empty)}`);
  }
  return `bull=risk_on(50B/25N/25S,rsi=55.0,skip=1) bear=risk_off(-2.0) empty=ok`;
}

export async function runContractAuditUXCheck(): Promise<string> {
  const conc = auditContractAwards([
    { agency: "DoD", amountUsd: 150_000_000, actionDate: "2026-12-20", recipient: { name: "Lockheed", tickers: ["LMT"] } },
    { agency: "DoD", amountUsd: 50_000_000, actionDate: "2026-12-18", recipient: { name: "Raytheon", tickers: ["RTX"] } },
    { agency: "NASA", amountUsd: 50_000_000, actionDate: "2026-12-15", recipient: { name: "SpaceX", tickers: [] } },
    { agency: "DOE", amountUsd: null, actionDate: "2026-12-10", recipient: { name: "Lab", tickers: [] } },
  ]);
  const single = auditContractAwards([
    { agency: "DoD", amountUsd: 120_000_000, recipient: { name: "LMT", tickers: ["LMT"] } },
  ]);
  const empty = auditContractAwards([]);
  if (
    conc.totalContracts !== 4 ||
    conc.pricedContracts !== 3 ||
    conc.skippedUnpriced !== 1 ||
    conc.totalAwardUsd !== 250_000_000 ||
    conc.megaAwardCount !== 1 ||
    conc.topAgency?.agency !== "DoD" ||
    Math.abs((conc.topAgency?.sharePct ?? 0) - 80) > 1e-6 ||
    !conc.isConcentrated ||
    conc.largestAward?.label !== "LMT" ||
    single.isConcentrated ||
    empty.topAgency !== null
  ) {
    throw new Error(`Unexpected ContractAuditUX: conc=${JSON.stringify(conc)} single=${JSON.stringify(single)} empty=${JSON.stringify(empty)}`);
  }
  return `total=$250M top=DoD(80%,concentrated) mega=1 largest=LMT singleSafe=ok`;
}

export async function runFedCadenceUXCheck(): Promise<string> {
  const now = Date.parse("2026-12-26T12:00:00.000Z");
  const res = auditFedCadence([
    { type: "speech", date: "2026-12-25T12:00:00.000Z", speaker: "Powell" }, // 1d -> fresh
    { type: "minutes", date: "2026-12-21T12:00:00.000Z", speaker: "FOMC" }, // 5d -> recent
    { type: "statement", date: "2026-12-17T12:00:00.000Z", speaker: "Powell" }, // 9d -> aged
  ], now);
  const empty = auditFedCadence([], now);
  if (
    res.total !== 3 ||
    res.speechCount !== 1 ||
    res.minutesCount !== 1 ||
    res.statementCount !== 1 ||
    res.uniqueSpeakers !== 2 ||
    res.topSpeaker !== "Powell" ||
    res.latestTier !== "fresh" ||
    res.last7dCount !== 2 ||
    !res.activeWeek ||
    res.avgCadenceDays === null ||
    Math.abs(res.avgCadenceDays - 4) > 1e-6 ||
    empty.latestTier !== "unknown" ||
    empty.activeWeek
  ) {
    throw new Error(`Unexpected FedCadenceUX: res=${JSON.stringify(res)} empty=${JSON.stringify(empty)}`);
  }
  return `total=3(S1/M1/St1) top=Powell cadence=4.0d active7d=2`;
}

export async function runWhalePcrUXCheck(): Promise<string> {
  const putHeavy = computeWhalePcRatio([
    { underlying: "SPY", events: 5, callBuyPremium: 100, callSellPremium: 0, putBuyPremium: 200, putSellPremium: 0 },
    { underlying: "QQQ", events: 3, callBuyPremium: 100, callSellPremium: 0, putBuyPremium: 150, putSellPremium: 0 },
  ]); // call=200 put=350 -> pcr=1.75 (extreme_put), mostExtreme=SPY (2.00)
  const callHeavy = computeWhalePcRatio([
    { underlying: "NVDA", events: 4, callBuyPremium: 400, callSellPremium: 0, putBuyPremium: 100, putSellPremium: 0 },
  ]); // pcr=0.25 (extreme_call)
  const inf = computeWhalePcRatio([
    { underlying: "IWM", events: 1, callBuyPremium: 0, callSellPremium: 0, putBuyPremium: 50, putSellPremium: 0 },
  ]);
  const empty = computeWhalePcRatio([]);
  if (
    putHeavy.regime !== "extreme_put" ||
    formatPcRatio(putHeavy.putCallRatio, putHeavy.ratioInfinite) !== "1.75" ||
    putHeavy.mostExtreme?.underlying !== "SPY" ||
    callHeavy.regime !== "extreme_call" ||
    formatPcRatio(callHeavy.putCallRatio) !== "0.25" ||
    !inf.ratioInfinite ||
    formatPcRatio(inf.putCallRatio, inf.ratioInfinite) !== "∞" ||
    empty.regime !== "empty"
  ) {
    throw new Error(
      `Unexpected WhalePcrUX: put=${JSON.stringify(putHeavy)} call=${JSON.stringify(callHeavy)} inf=${JSON.stringify(inf)} empty=${JSON.stringify(empty)}`,
    );
  }
  return `put=1.75(extreme_put,max=SPY) call=0.25(extreme_call) inf=∞ empty=ok`;
}

export async function runInsiderRoleUXCheck(): Promise<string> {
  const vpNotC = classifyInsiderRole("Executive Vice President");
  const cfoVp = classifyInsiderRole("EVP & CFO");
  const owner = classifyInsiderRole("10% Owner");
  const dir = classifyInsiderRole("Independent Director");
  const cSuiteBuy = computeInsiderRoleMix([
    { code: "P", shares: 1000, pricePerShare: 100, insider: { title: "CEO" } },
    { code: "S", shares: 500, pricePerShare: 100, insider: { title: "Director" } },
    { code: "P", shares: 200, pricePerShare: 50, insider: { title: "10% Owner" } },
    { code: "M", shares: 900, pricePerShare: 10, insider: { title: "CFO" } }, // non-open-market ignored
  ]);
  const mixed = computeInsiderRoleMix([
    { code: "P", shares: 100, pricePerShare: 100, insider: { title: "Chief Financial Officer" } },
    { code: "S", shares: 100, pricePerShare: 100, insider: { title: "President" } },
  ]);
  const nonExec = computeInsiderRoleMix([
    { code: "S", shares: 100, pricePerShare: 20, insider: { title: "Vice President" } },
  ]);
  const empty = computeInsiderRoleMix([]);
  if (
    vpNotC !== "other" ||
    cfoVp !== "c_suite" ||
    owner !== "owner_10pct" ||
    dir !== "director" ||
    cSuiteBuy.totalFilings !== 3 ||
    cSuiteBuy.convictionTier !== "c_suite_buy" ||
    cSuiteBuy.cSuiteNetUsd !== 100_000 ||
    mixed.convictionTier !== "mixed" ||
    nonExec.convictionTier !== "non_exec" ||
    empty.convictionTier !== "empty"
  ) {
    throw new Error(
      `Unexpected InsiderRoleUX: buy=${JSON.stringify(cSuiteBuy)} mixed=${JSON.stringify(mixed)} nonExec=${JSON.stringify(nonExec)}`,
    );
  }
  return `cSuiteBuy=ok(net$100K) vpGuard=ok mixed=ok nonExec=ok empty=ok`;
}

export async function runEdgeQualUXCheck(): Promise<string> {
  const hi = gradeEdgeSampleQuality({
    n: 150,
    estimate: 0.62,
    ci95: [0.54, 0.70], // 16pp <= 25pp
    firstHalfEstimate: 0.60,
    secondHalfEstimate: 0.64, // 4pp <= 15pp
  });
  const mod = gradeEdgeSampleQuality({
    n: 45,
    estimate: 0.55,
    ci95: [0.40, 0.70], // 30pp > 25pp -> wide CI
    firstHalfEstimate: 0.45,
    secondHalfEstimate: 0.65, // 20pp > 15pp -> drift
  });
  const low = gradeEdgeSampleQuality({ n: 12, estimate: 0.5 });
  const refused = gradeEdgeSampleQuality({ n: 2, refused: true });
  const empty = gradeEdgeSampleQuality(null);
  if (
    hi.tier !== "high_conf" ||
    !hi.isActionable ||
    mod.tier !== "moderate" ||
    !mod.isWideCi ||
    !mod.isHalfSplitDrift ||
    mod.isActionable ||
    low.tier !== "low_sample" ||
    refused.tier !== "refused" ||
    empty.tier !== "empty"
  ) {
    throw new Error(
      `Unexpected EdgeQualUX: hi=${JSON.stringify(hi)} mod=${JSON.stringify(mod)} low=${JSON.stringify(low)} ref=${JSON.stringify(refused)}`,
    );
  }
  return `hiConf=150(16pp) mod=45(wide+drift) low=12 refused=ok empty=ok`;
}

export async function runInstConvUXCheck(): Promise<string> {
  const strongBull = evaluateInstConviction({
    whale: { grossTotal: 1_000_000, regime: "call_heavy" },
    insider: { totalFilings: 4, convictionTier: "c_suite_buy" },
    congress: { total: 3, bias: "buy" },
    contracts: { pricedContracts: 2, megaAwardCount: 1, totalAwardUsd: 50_000_000 },
  }); // 4/4 bull -> +100 strong_bull
  const singlePillar = evaluateInstConviction({
    whale: { grossTotal: 1_000_000, regime: "call_heavy" },
    insider: { totalFilings: 0, convictionTier: "empty" },
    congress: { total: 0, bias: "none" },
    contracts: { pricedContracts: 0 },
  }); // 1/1 bull -> +100 score, guarded to lean_bull (needs >=2 pillars for strong!)
  const strongBear = evaluateInstConviction({
    whale: { grossTotal: 500_000, regime: "extreme_put" },
    insider: { totalFilings: 3, convictionTier: "c_suite_sell" },
    congress: { total: 2, bias: "sell" },
    contracts: { pricedContracts: 1, megaAwardCount: 0, totalAwardUsd: 5_000_000 },
  }); // -3/4 = -75 strong_bear
  const empty = evaluateInstConviction({
    whale: {}, insider: {}, congress: {}, contracts: {},
  });
  if (
    strongBull.tier !== "strong_bull" ||
    Math.abs(strongBull.score - 100) > 1e-6 ||
    singlePillar.tier !== "lean_bull" ||
    strongBear.tier !== "strong_bear" ||
    Math.abs(strongBear.score - (-75)) > 1e-6 ||
    empty.tier !== "empty" ||
    empty.activeCount !== 0
  ) {
    throw new Error(
      `Unexpected InstConvUX: sb=${JSON.stringify(strongBull)} sp=${JSON.stringify(singlePillar)} bear=${JSON.stringify(strongBear)} e=${JSON.stringify(empty)}`,
    );
  }
  return `strongBull=+100(4/4) singleGuard=lean_bull strongBear=-75 empty=ok`;
}

export async function runRatingBreadthUXCheck(): Promise<string> {
  const conc = computeRatingBreadth([
    { symbol: "AAPL", exchange: "NASDAQ", rating: "STRONG_BUY", changePct: 4.5 },
    { symbol: "MSFT", exchange: "NASDAQ", rating: "BUY", changePct: 1.2 },
    { symbol: "NVDA", exchange: "nasdaq", rating: "STRONG_BUY", changePct: -0.5 },
    { symbol: "JPM", exchange: "NYSE", rating: "NEUTRAL", changePct: -2.0 },
  ]);
  const div = computeRatingBreadth([
    { symbol: "A", sector: "Tech", rating: "BUY", changePct: 2 },
    { symbol: "B", sector: "Energy", rating: "SELL", changePct: -1 },
    { symbol: "C", sector: "Health", rating: "NEUTRAL", changePct: 0 },
  ]);
  const empty = computeRatingBreadth([]);
  if (
    conc.groupDimension !== "exchange" ||
    conc.topGroupLabel !== "NASDAQ" ||
    Math.abs(conc.topGroupSharePct - 75) > 1e-6 ||
    conc.concentrationTier !== "concentrated" ||
    conc.strongConvictionCount !== 2 ||
    Math.abs(conc.strongConvictionPct - 50) > 1e-6 ||
    conc.advancers !== 2 ||
    conc.decliners !== 2 ||
    conc.topGainer?.symbol !== "AAPL" ||
    conc.topLoser?.symbol !== "JPM" ||
    Math.abs((conc.moverSpreadPct ?? 0) - 6.5) > 1e-6 ||
    div.groupDimension !== "sector" ||
    div.concentrationTier !== "diversified" ||
    empty.concentrationTier !== "empty"
  ) {
    throw new Error(`Unexpected RatingBreadthUX: conc=${JSON.stringify(conc)} div=${JSON.stringify(div)} empty=${JSON.stringify(empty)}`);
  }
  return `conc=NASDAQ(75%,2/2AD,strong=50%,spr=6.5%) sectorDiv=ok empty=ok`;
}

export async function runWhalePinUXCheck(): Promise<string> {
  const pin = computeWhalePinRisk(
    [
      { expiry: "2026-12-30", strike: 140, premium: 600_000 },
      { contract: "NVDA261230C00140000", premium: 400_000 }, // same pair via OCC parse
      { expiry: "2027-01-15", strike: 160, premium: 500_000 },
      { expiry: "2027-02-20", strike: 180, premium: 500_000 },
    ],
    139,
  );
  const empty = computeWhalePinRisk([], 139);
  if (
    pin.totalEvents !== 4 ||
    pin.distinctPairs !== 3 ||
    pin.topStrike !== 140 ||
    pin.topExpiry !== "2026-12-30" ||
    pin.topPremiumUsd !== 1_000_000 ||
    Math.abs(pin.pinSharePct - 50) > 1e-6 ||
    Math.abs(pin.nearSpotSharePct - 50) > 1e-6 ||
    pin.tier !== "high_pin" ||
    empty.tier !== "empty"
  ) {
    throw new Error(`Unexpected WhalePinUX: pin=${JSON.stringify(pin)} empty=${JSON.stringify(empty)}`);
  }
  return `highPin=$140(2026-12-30,50%,near=50%) pairs=3 empty=ok`;
}

export async function runWhaleTierUXCheck(): Promise<string> {
  const res = computeWhaleSizeTiers([
    { contract: "NVDA261230C00140000", premium: 1_200_000 }, // mega call
    { right: "put", premium: 500_000 }, // block put
    { right: "call", premium: 100_000 }, // sweep call
    { right: "call", premium: 0 }, // ignored
  ]);
  const empty = computeWhaleSizeTiers([]);
  if (
    res.totalEvents !== 3 ||
    res.skew !== "mega_led" ||
    res.dominantTier !== "mega" ||
    Math.abs(res.megaSharePct - (1_200_000 / 1_800_000) * 100) > 1e-6 ||
    res.buckets[0]?.bias !== "call" ||
    res.buckets[1]?.bias !== "put" ||
    res.buckets[2]?.bias !== "call" ||
    empty.skew !== "empty"
  ) {
    throw new Error(`Unexpected WhaleTierUX: res=${JSON.stringify(res)} empty=${JSON.stringify(empty)}`);
  }
  return `mega=67%(call) block=28%(put) sweep=6%(call) empty=ok`;
}
