/**
 * Journal & Execution UX audit checks — part 2 (extracted from `journal-exec-ux-audit.ts`,
 * Wave 76, Cycle 440): 12 pure client-helper checks covering Position Risk/Caps/Direction/
 * PnL Drivers/Venue Costs and Journal Rolling/Hours/Hold-Buckets/Symbol-Rank/Side/Outliers/Fees.
 */
import { computePositionRiskAudit } from "../../apps/terminal/web/src/positionRiskAudit.js";
import { computeJournalRollingEdge, formatSignedDeltaPts, formatSignedUsdCompact } from "../../apps/terminal/web/src/journalRolling.js";
import { computeJournalHourBlocks } from "../../apps/terminal/web/src/journalHours.js";
import { canAcceptOrderWithinCap, computeExecCapBar } from "../../apps/terminal/web/src/execCapBar.js";
import { computeJournalHoldBuckets } from "../../apps/terminal/web/src/journalHoldBuckets.js";
import { rankSymbolsByExpectancy } from "../../apps/terminal/web/src/journalSymbolRank.js";
import { computeJournalSideSplit, formatSideProfitFactor } from "../../apps/terminal/web/src/journalSideSplit.js";
import { auditJournalOutliers } from "../../apps/terminal/web/src/journalOutlierAudit.js";
import { computeLongShortExposure } from "../../apps/terminal/web/src/execLongShortExposure.js";
import { evaluateJournalFeeDrag } from "../../apps/terminal/web/src/journalFeeDrag.js";
import { analyzeExecPnlDrivers } from "../../apps/terminal/web/src/execPnlDriver.js";
import { auditExecVenueCosts } from "../../apps/terminal/web/src/execVenueCostAudit.js";

export async function runPosRiskUXCheck(): Promise<string> {
  const positions = [
    { symbol: "BTCUSDT", quantity: 0.1, averageEntryPrice: 50000, currentPrice: 50500, unrealizedPnl: 50 },
    { symbol: "SOLUSDT", quantity: -10, averageEntryPrice: 150, currentPrice: 148, unrealizedPnl: 20 },
    { symbol: "ETHUSDT", quantity: 2, averageEntryPrice: 2500, currentPrice: 2500, unrealizedPnl: -10 },
    { symbol: "BTCUSDT", quantity: 1e-10, averageEntryPrice: 50000, currentPrice: 50000, unrealizedPnl: 0 },
  ];
  const orders = [
    { symbol: "BTCUSDT", side: "sell", type: "stop" as const, clientOrderId: "b:sl", stopPrice: 49000, status: "new" },
    { symbol: "BTCUSDT", side: "sell", type: "limit" as const, clientOrderId: "b:tp", limitPrice: 52000, status: "new" },
    { symbol: "SOLUSDT", side: "buy", type: "stop" as const, clientOrderId: "s:sl", stopPrice: 155, status: "new" },
    { symbol: "SOLUSDT", side: "buy", type: "limit" as const, clientOrderId: "s:tp", limitPrice: 140, status: "new" },
    // Same-side buy limit on ETH must NOT count as protective SL/TP
    { symbol: "ETHUSDT", side: "buy", type: "stop" as const, stopPrice: 2400, status: "new" },
    // Canceled SL leg must NOT count
    { symbol: "ETHUSDT", side: "sell", type: "stop" as const, stopPrice: 2400, status: "canceled" },
  ];
  const res = computePositionRiskAudit(positions, orders);
  if (
    res.positionCount !== 3 ||
    Math.abs(res.totalNotionalUsd - 11530) > 1e-4 ||
    Math.abs(res.totalRiskToSlUsd - 150) > 1e-4 ||
    Math.abs(res.totalUnrealizedPnlUsd - 60) > 1e-4 ||
    res.unprotectedCount !== 1 ||
    res.unprotectedSymbols[0] !== "ETHUSDT" ||
    res.weightedRewardRiskRatio === null ||
    Math.abs(res.weightedRewardRiskRatio - 2.0) > 1e-4
  ) {
    throw new Error(`Unexpected PosRiskUX: ${JSON.stringify(res)}`);
  }
  return `pos=${res.positionCount} exp=$${Math.round(res.totalNotionalUsd)} slRisk=$${res.totalRiskToSlUsd} rr=1:${res.weightedRewardRiskRatio.toFixed(1)} noSl=${res.unprotectedCount}(ETHUSDT)`;
}

export async function runJournalRollUXCheck(): Promise<string> {
  const mk = (day: number, netPnl: number) => ({
    status: "closed",
    closedAt: `2026-12-${String(day).padStart(2, "0")}T12:00:00Z`,
    netPnl,
  });
  const earlyWeak = Array.from({ length: 10 }, (_, i) => mk(i + 1, i < 4 ? 100 : -100));
  const recentStrong = Array.from({ length: 10 }, (_, i) => mk(i + 11, i < 7 ? 100 : -100));
  const improving = computeJournalRollingEdge([...earlyWeak, ...recentStrong], 10);

  const earlyStrong = Array.from({ length: 10 }, (_, i) => mk(i + 1, i < 6 ? 100 : -100));
  const recentWeak = Array.from({ length: 10 }, (_, i) => mk(i + 11, i < 3 ? 100 : -100));
  const fading = computeJournalRollingEdge([...earlyStrong, ...recentWeak], 10);

  const tiny = computeJournalRollingEdge([mk(1, 50), { status: "closed", netPnl: Number.NaN }, { status: "open", netPnl: 200 }], 10);
  if (
    improving.status !== "improving" ||
    Math.abs((improving.winRateDeltaPts ?? 0) - 15) > 1e-6 ||
    Math.abs((improving.expectancyDeltaUsd ?? 0) - 30) > 1e-6 ||
    fading.status !== "fading" ||
    tiny.status !== "insufficient" ||
    tiny.baseline.trades !== 1 ||
    formatSignedDeltaPts(15) !== "+15.0pp" ||
    formatSignedUsdCompact(-30) !== "-$30.00"
  ) {
    throw new Error(
      `Unexpected JournalRollUX: imp=${JSON.stringify(improving)} fade=${JSON.stringify(fading)} tiny=${JSON.stringify(tiny)}`,
    );
  }
  return `improving=+15.0pp/+$30 fading=ok insufficient=1`;
}

export async function runJournalHourUXCheck(): Promise<string> {
  const sum = computeJournalHourBlocks([
    { status: "closed", closedAt: "2026-12-26T02:15:00Z", netPnl: 120 },  // 00-05
    { status: "closed", closedAt: "2026-12-26T08:30:00Z", netPnl: -200 }, // 06-11
    { status: "closed", closedAt: "2026-12-26T14:00:00Z", netPnl: 300 },  // 12-17
    { status: "closed", closedAt: "2026-12-26T16:45:00Z", netPnl: 100 },  // 12-17
    { status: "closed", closedAt: "invalid", netPnl: 999 },               // ignored
    { status: "open", openedAt: "2026-12-26T20:00:00Z", netPnl: 500 },    // ignored
  ]);
  if (
    sum.totalClosed !== 4 ||
    sum.bestBlock !== "12-17" ||
    sum.worstBlock !== "06-11" ||
    sum.blocks[2]?.trades !== 2 ||
    sum.blocks[2]?.netPnlUsd !== 400 ||
    sum.blocks[2]?.intensityPct !== 100 ||
    sum.blocks[3]?.trades !== 0
  ) {
    throw new Error(`Unexpected JournalHourUX: ${JSON.stringify(sum)}`);
  }
  return `best=12-17(+$400,100%WR) worst=06-11(-$200) total=4`;
}

export async function runExecCapUXCheck(): Promise<string> {
  const safe = computeExecCapBar({ openNotionalUsd: 4000, maxPositionNotional: 10000 });
  const near = computeExecCapBar({ openNotionalUsd: 8000, maxPositionNotional: 10000 });
  const over = computeExecCapBar({ openNotionalUsd: 12500, maxPositionNotional: 10000 });
  const unlim = computeExecCapBar({ openNotionalUsd: 12500, unlimitedPositionSize: true, maxPositionNotional: 10000 });
  const killed = computeExecCapBar({ openNotionalUsd: 1000, maxPositionNotional: 10000, killSwitchOn: true });
  if (
    safe.tier !== "safe" ||
    safe.remainingUsd !== 6000 ||
    !canAcceptOrderWithinCap(safe, 5000) ||
    canAcceptOrderWithinCap(safe, 6500) ||
    near.tier !== "near_cap" ||
    over.tier !== "over_cap" ||
    over.overageUsd !== 2500 ||
    unlim.tier !== "unlimited" ||
    !canAcceptOrderWithinCap(unlim, 50000) ||
    canAcceptOrderWithinCap(killed, 100)
  ) {
    throw new Error(
      `Unexpected ExecCapUX: safe=${JSON.stringify(safe)} near=${JSON.stringify(near)} over=${JSON.stringify(over)} unlim=${JSON.stringify(unlim)}`,
    );
  }
  return `safe=40%(rem=$6K) near=80% over=125%(+$2.5K) unlim=ok killBlock=ok`;
}

export async function runJournalHoldUXCheck(): Promise<string> {
  const base = Date.parse("2026-12-26T10:00:00.000Z");
  const mk = (minHold: number, netPnl: number, status = "closed") => ({
    status,
    openedAt: new Date(base).toISOString(),
    closedAt: new Date(base + minHold * 60_000).toISOString(),
    netPnl,
  });
  const res = computeJournalHoldBuckets([
    mk(10, 100), // lt15m win
    mk(12, -50), // lt15m loss
    mk(30, 300), // 15m-1h win (best)
    mk(120, -150), // 1h-4h loss (worst)
    mk(300, 0), // gt4h breakeven
    mk(10, 999, "open"), // ignored
    mk(-5, 50), // invalid negative hold -> skipped
    { status: "closed", openedAt: "", closedAt: "", netPnl: 10 }, // skipped
  ]);
  const lt15 = res.buckets.find((b) => b.id === "lt15m");
  const gt4 = res.buckets.find((b) => b.id === "gt4h");
  if (
    res.totalClosed !== 5 ||
    res.skippedCount !== 2 ||
    res.bestBucket !== "15m-1h" ||
    res.worstBucket !== "1h-4h" ||
    lt15?.trades !== 2 ||
    lt15.winRatePct !== 50 ||
    lt15.netPnlUsd !== 50 ||
    gt4?.breakevens !== 1 ||
    gt4.winRatePct !== 0
  ) {
    throw new Error(`Unexpected JournalHoldUX: ${JSON.stringify(res)}`);
  }
  return `total=5 best=15m-1h(+$300) worst=1h-4h(-$150) lt15m=50%WR skipped=2`;
}

export async function runJrnSymRankUXCheck(): Promise<string> {
  const mkRow = (symbol: string, trades: number, netPnl: number, winRatePct: number) => ({
    symbol,
    trades,
    wins: Math.round((winRatePct / 100) * trades),
    losses: trades - Math.round((winRatePct / 100) * trades),
    breakevens: 0,
    netPnl,
    winRatePct,
    profitFactor: netPnl > 0 ? 2 : 0.5,
    profitFactorInfinite: false,
  });
  const ranked = rankSymbolsByExpectancy([
    mkRow("NVDA", 1, 900, 100), // 1 trade -> watch (not topEdge despite huge $/trade)
    mkRow("BTCUSDT", 4, 400, 75), // exp = +$100 -> focus
    mkRow("ETHUSDT", 2, 100, 50), // exp = +$50
    mkRow("SOLUSDT", 3, -150, 33.3), // exp = -$50 -> avoid
  ], 2);
  const lowSample = rankSymbolsByExpectancy([mkRow("AAPL", 1, 200, 100)], 2);
  if (
    ranked.eligibleCount !== 3 ||
    ranked.lowSampleMode ||
    ranked.topEdge?.symbol !== "BTCUSDT" ||
    ranked.topEdge.expectancyUsd !== 100 ||
    ranked.worstDrag?.symbol !== "SOLUSDT" ||
    ranked.worstDrag.expectancyUsd !== -50 ||
    !lowSample.lowSampleMode ||
    lowSample.topEdge !== null
  ) {
    throw new Error(`Unexpected JrnSymRankUX: ranked=${JSON.stringify(ranked)} low=${JSON.stringify(lowSample)}`);
  }
  return `focus=BTCUSDT(+$100/t) avoid=SOLUSDT(-$50/t) singleGated=NVDA`;
}

export async function runJrnSideUXCheck(): Promise<string> {
  const split = computeJournalSideSplit([
    { direction: "long", status: "win", netPnl: 300 },
    { direction: "long", status: "loss", netPnl: -100 },
    { direction: "short", status: "win", netPnl: 120 },
    { direction: "short", status: "win", netPnl: 180 },
    { direction: "long", status: "open", netPnl: 9999 }, // open ignored
  ]);
  const low = computeJournalSideSplit([{ direction: "long", status: "win", netPnl: 50 }]);
  if (
    split.totalClosed !== 4 ||
    split.skippedOpen !== 1 ||
    split.long.trades !== 2 ||
    split.long.winRatePct !== 50 ||
    split.long.profitFactor !== 3 ||
    split.long.expectancyUsd !== 100 ||
    split.short.trades !== 2 ||
    split.short.profitFactorIsInfinite !== true ||
    formatSideProfitFactor(split.short) !== "∞" ||
    split.short.expectancyUsd !== 150 ||
    split.dominantSide !== "short" ||
    low.dominantSide !== "insufficient"
  ) {
    throw new Error(`Unexpected JrnSideUX: split=${JSON.stringify(split)} low=${JSON.stringify(low)}`);
  }
  return `long=50%WR(PF3.00,+$100/t) short=100%WR(PF∞,+$150/t) edge=short`;
}

export async function runJrnOutlierUXCheck(): Promise<string> {
  const dep = auditJournalOutliers([
    { symbol: "BTCUSDT", status: "win", netPnl: 500 },
    { symbol: "ETHUSDT", status: "loss", netPnl: -150 },
    { symbol: "SOLUSDT", status: "loss", netPnl: -100 },
    { symbol: "NVDA", status: "open", netPnl: 9999 }, // open ignored
  ]); // net=+250, exTop1=-250 (outlier_dependent!), worst=150 vs gp=500 (30% <=50%)
  const tail = auditJournalOutliers([
    { symbol: "BTCUSDT", status: "win", netPnl: 200 },
    { symbol: "ETHUSDT", status: "loss", netPnl: -140 }, // 70% of GP > 50% -> tail_risk
  ]);
  const empty = auditJournalOutliers([]);
  if (
    dep.totalClosed !== 3 ||
    !dep.isOutlierDependent ||
    dep.isTailRisk ||
    dep.tier !== "outlier_dependent" ||
    dep.netExcludingTopWin !== -250 ||
    !tail.isTailRisk ||
    tail.tier !== "tail_risk" ||
    empty.tier !== "empty"
  ) {
    throw new Error(`Unexpected JrnOutlierUX: dep=${JSON.stringify(dep)} tail=${JSON.stringify(tail)} empty=${JSON.stringify(empty)}`);
  }
  return `dep=exTop1(-$250,outlier_dependent) tail=70%GP(tail_risk) empty=ok`;
}

export async function runExecDirUXCheck(): Promise<string> {
  const hedged = computeLongShortExposure([
    { quantity: 1, marketValue: 6000 },
    { quantity: -1, marketValue: -4000 },
    { quantity: 1e-10, marketValue: 0.01 }, // dust skipped
  ]); // hedge = 2*4000/10000 = 80% -> hedged
  const shortBiased = computeLongShortExposure([
    { quantity: 1, currentPrice: 1000 },
    { quantity: -5, currentPrice: 1000 },
  ]); // net = -4000, hedge = 33.3% -> short_biased
  const flat = computeLongShortExposure([]);
  if (
    hedged.grossLongUsd !== 6000 ||
    hedged.grossShortUsd !== 4000 ||
    hedged.netExposureUsd !== 2000 ||
    Math.abs(hedged.hedgeRatioPct - 80) > 1e-6 ||
    hedged.bias !== "hedged" ||
    shortBiased.bias !== "short_biased" ||
    shortBiased.netExposureUsd !== -4000 ||
    flat.bias !== "flat"
  ) {
    throw new Error(
      `Unexpected ExecDirUX: hedged=${JSON.stringify(hedged)} short=${JSON.stringify(shortBiased)} flat=${JSON.stringify(flat)}`,
    );
  }
  return `hedged=80%(L6K/S4K) shortBiased=net-$4K flat=ok`;
}

export async function runJrnFeeUXCheck(): Promise<string> {
  const efficient = evaluateJournalFeeDrag({
    closedTrades: 10,
    feesUsd: 25,
    grossPnlUsd: 500,
    netPnlUsd: 475,
    grossProfitUsd: 600, // 4.2%
    dailyStats: [{ trades: 3 }, { trades: 4 }, { trades: 3 }],
  });
  const heavy = evaluateJournalFeeDrag({
    closedTrades: 6,
    feesUsd: 120,
    grossPnlUsd: 80,
    netPnlUsd: -40, // feeFlippedSign!
    grossProfitUsd: 200,
    dailyStats: [{ trades: 3 }, { trades: 3 }],
  });
  const overtrade = evaluateJournalFeeDrag({
    closedTrades: 18,
    feesUsd: 40,
    grossPnlUsd: 400,
    netPnlUsd: 360,
    grossProfitUsd: 500,
    dailyStats: [{ trades: 10 }, { trades: 8 }], // avg 9.0 t/d
  });
  const empty = evaluateJournalFeeDrag({
    closedTrades: 0,
    feesUsd: 0,
    grossPnlUsd: 0,
    netPnlUsd: 0,
    grossProfitUsd: 0,
    dailyStats: [],
  });
  if (
    efficient.tier !== "efficient" ||
    heavy.tier !== "heavy_fees" ||
    !heavy.feeFlippedSign ||
    overtrade.tier !== "overtrading" ||
    Math.abs(overtrade.avgTradesPerDay - 9.0) > 1e-6 ||
    empty.tier !== "empty"
  ) {
    throw new Error(
      `Unexpected JrnFeeUX: eff=${JSON.stringify(efficient)} heavy=${JSON.stringify(heavy)} over=${JSON.stringify(overtrade)} empty=${JSON.stringify(empty)}`,
    );
  }
  return `efficient=4.2%(3.3t/d) heavyFees=flipped overtrade=9.0t/d empty=ok`;
}

export async function runPnlDriverUXCheck(): Promise<string> {
  const conc = analyzeExecPnlDrivers([
    { symbol: "BTCUSDT", quantity: 1, unrealizedPnl: 800 },
    { symbol: "ETHUSDT", quantity: 1, unrealizedPnl: -200 },
    { symbol: "DUST", quantity: 1e-10, unrealizedPnl: 500 }, // dust skipped
  ]); // grossAbs=1000, BTC=80% -> concentrated
  const bal = analyzeExecPnlDrivers([
    { symbol: "SPY", quantity: 1, unrealizedPnl: 300 },
    { symbol: "QQQ", quantity: 1, unrealizedPnl: -250 },
  ]); // max share=54.5% -> balanced
  const single = analyzeExecPnlDrivers([
    { symbol: "NVDA", quantity: 1, unrealizedPnl: 500 },
  ]); // single position -> balanced (no false concentrated noise)
  const flat = analyzeExecPnlDrivers([]);
  if (
    conc.tier !== "concentrated" ||
    conc.topContributor?.symbol !== "BTCUSDT" ||
    conc.topDrag?.symbol !== "ETHUSDT" ||
    Math.abs(conc.topContributor.absSharePct - 80) > 1e-6 ||
    bal.tier !== "balanced" ||
    single.tier !== "balanced" ||
    flat.tier !== "flat"
  ) {
    throw new Error(
      `Unexpected PnlDriverUX: conc=${JSON.stringify(conc)} bal=${JSON.stringify(bal)} single=${JSON.stringify(single)} flat=${JSON.stringify(flat)}`,
    );
  }
  return `conc=80%(BTC+$800/ETH-$200) bal=55% singleSafe=ok flat=ok`;
}

export async function runVenueCostUXCheck(): Promise<string> {
  const res = auditExecVenueCosts([
    // BTC/alpaca buy filled 20 bps worse + 4 bps fee = 24 bps (high_cost, rank #1)
    { symbol: "BTCUSDT", venue: "alpaca", side: "buy", type: "limit", status: "filled", limitPrice: 50_000, filledQuantity: 0.2, filledAvgPrice: 50_100, feeUsd: 4.008 },
    // ETH/binance sell filled 2 bps better (price improvement) + 0 fee = -2 bps (efficient, best)
    { symbol: "ETHUSDT", venue: "binance", side: "sell", type: "limit", status: "filled", limitPrice: 3_000, filledQuantity: 1.0, filledAvgPrice: 3_000.6 },
    // Ignored non-filled order
    { symbol: "SOLUSDT", venue: "sim", side: "buy", type: "limit", status: "canceled", limitPrice: 150, filledQuantity: 0 },
  ]);
  const empty = auditExecVenueCosts([]);
  if (
    res.totalFills !== 2 ||
    res.totalPairs !== 2 ||
    res.tier !== "high_cost" ||
    res.worstRow?.symbol !== "BTCUSDT" ||
    res.bestRow?.symbol !== "ETHUSDT" ||
    res.worstRow.avgSlippageBps === null ||
    Math.abs(res.worstRow.avgSlippageBps - 20.0) > 1e-4 ||
    res.worstRow.avgFeeBps === null ||
    Math.abs(res.worstRow.avgFeeBps - 4.0) > 1e-4 ||
    res.bestRow.avgSlippageBps === null ||
    Math.abs(res.bestRow.avgSlippageBps - (-2.0)) > 1e-4 ||
    empty.tier !== "no_data"
  ) {
    throw new Error(`Unexpected VenueCostUX: res=${JSON.stringify(res)} empty=${JSON.stringify(empty)}`);
  }
  return `pairs=2 worst=BTC/alpaca(+20bp+4bp=high) best=ETH/binance(-2bp) empty=ok`;
}
