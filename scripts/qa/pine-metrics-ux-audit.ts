/**
 * PineTS Studio metric & audit UX checks (extracted from `chart-terminal-ux-audit.ts`,
 * Wave 76, Cycle 440): 9 pure client-helper checks covering PineTS Dirty/Freshness/Open-Trade/
 * Diagnostics-Health/Calmar/Regime/Recovery/Clustering/Streak helpers.
 */
import { computePineDirtyState, formatPineDirtyDelta } from "../../apps/terminal/web/src/pineDirtyGuard.js";
import { evaluatePineSignalFreshness, formatSignalAge } from "../../apps/terminal/web/src/pineSignalFreshness.js";
import { auditPineOpenTrades } from "../../apps/terminal/web/src/pineOpenTradeAudit.js";
import { evaluatePineDiagHealth } from "../../apps/terminal/web/src/pineDiagHealth.js";
import { computePineRecoveryTime } from "../../apps/terminal/web/src/pineRecoveryTime.js";
import { computePineTradeClustering } from "../../apps/terminal/web/src/pineTradeClustering.js";
import { computePineWinLossStreak } from "../../apps/terminal/web/src/pineWinLossStreak.js";
import { computePineCalmar, formatCalmarValue } from "../../apps/terminal/web/src/pineCalmarPill.js";
import { computePineRegimeDensity, formatRegimePct, formatTradesPer100 } from "../../apps/terminal/web/src/pineRegimeDensity.js";

export async function runPineDirtyUXCheck(): Promise<string> {
  const clean = computePineDirtyState("a = 1\r\nb = 2", "a = 1\nb = 2");
  const edited = computePineDirtyState("a = 1\nb = 2\nc = 3", "a = 1\nb = 99\nc = 3\nd = 4");
  const reordered = computePineDirtyState("line1\nline2", "line2\nline1");
  const noBase = computePineDirtyState(null, "a = 1");
  if (
    clean.isDirty ||
    clean.changedLines !== 0 ||
    !edited.isDirty ||
    edited.addedLines !== 2 ||
    edited.removedLines !== 1 ||
    formatPineDirtyDelta(edited) !== "+2 / -1" ||
    !reordered.isDirty ||
    !reordered.reorderedOrWhitespaceOnly ||
    formatPineDirtyDelta(reordered) !== "~" ||
    noBase.isDirty
  ) {
    throw new Error(`Unexpected PineDirtyUX: clean=${JSON.stringify(clean)} edited=${JSON.stringify(edited)} reord=${JSON.stringify(reordered)} noBase=${JSON.stringify(noBase)}`);
  }
  return `clean=crlfOk edit=+2/-1 reorder=~ noBase=clean`;
}

export async function runPineFreshUXCheck(): Promise<string> {
  const refSec = 1_766_750_400; // exact unix seconds
  const fresh = evaluatePineSignalFreshness(
    {
      timeframe: "15m",
      latestSignal: { action: "buy", price: 2650, time: refSec - 1800 }, // 2 bars ago (30m)
      trades: [],
    },
    refSec * 1000,
  );
  const aging = evaluatePineSignalFreshness(
    {
      timeframe: "15m",
      latestSignal: null,
      trades: [
        {
          id: 1,
          entryId: "S1",
          entryPrice: 2660,
          entryTime: (refSec - 7200) * 1000, // 8 bars ago (2.0h) in ms
          size: -1,
          status: "open",
        },
      ],
    },
    refSec * 1000,
  );
  const stale = evaluatePineSignalFreshness(
    {
      timeframe: "15m",
      latestSignal: { action: "sell", price: 2640, time: refSec - 86_400 }, // 96 bars ago (1.0d)
      trades: [],
    },
    refSec * 1000,
  );
  const none = evaluatePineSignalFreshness(
    { timeframe: "15m", latestSignal: null, trades: [] },
    refSec * 1000,
  );
  if (
    fresh.tier !== "fresh" ||
    fresh.barsAgo !== 2 ||
    formatSignalAge(fresh.elapsedMs) !== "30m" ||
    aging.tier !== "aging" ||
    aging.action !== "sell" ||
    aging.source !== "trade" ||
    aging.barsAgo !== 8 ||
    stale.tier !== "stale" ||
    stale.barsAgo !== 96 ||
    formatSignalAge(stale.elapsedMs) !== "1.0d" ||
    none.tier !== "none"
  ) {
    throw new Error(
      `Unexpected PineFreshUX: fresh=${JSON.stringify(fresh)} aging=${JSON.stringify(aging)} stale=${JSON.stringify(stale)} none=${JSON.stringify(none)}`,
    );
  }
  return `fresh=2b(30m) aging=8b(trade-fb) stale=96b(1.0d) none=ok`;
}

export async function runPineOpenUXCheck(): Promise<string> {
  const refSec = 1_766_750_400;
  const mixed = auditPineOpenTrades(
    [
      {
        id: 1,
        entryId: "L1",
        entryPrice: 100,
        entryTime: refSec - 7200, // 2h ago
        size: 1,
        status: "open",
      },
      {
        id: 2,
        entryId: "S1",
        entryPrice: 104,
        entryTime: refSec - 3600, // 1h ago
        size: -1,
        status: "open",
      },
      {
        id: 3,
        entryId: "L0",
        entryPrice: 95,
        entryTime: refSec - 14400,
        exitPrice: 98,
        exitTime: refSec - 10800,
        size: 1,
        status: "closed",
      },
    ],
    102, // long +2%, short +1.923% -> avg +1.96%
    refSec * 1000,
  );
  const flat = auditPineOpenTrades([], 102, refSec * 1000);
  if (
    mixed.totalTrades !== 3 ||
    mixed.openCount !== 2 ||
    mixed.closedCount !== 1 ||
    mixed.netOpenBias !== "hedged" ||
    mixed.avgOpenDriftPct === null ||
    Math.abs(mixed.avgOpenDriftPct - 1.9615) > 0.01 ||
    mixed.oldestOpenAgeMs !== 7_200_000 ||
    flat.netOpenBias !== "flat"
  ) {
    throw new Error(`Unexpected PineOpenUX: mixed=${JSON.stringify(mixed)} flat=${JSON.stringify(flat)}`);
  }
  return `open=2(hedged,+1.96%) closed=1 age=2.0h flat=ok`;
}

export async function runPineHealthUXCheck(): Promise<string> {
  const clean = evaluatePineDiagHealth({
    barsEvaluated: 250,
    boxes: [1, 2, 3, 4],
    lines: Array(20).fill(0),
    labels: Array(15).fill(0),
    tables: [1],
    alerts: [1, 2],
    warnings: [],
  });
  const noisy = evaluatePineDiagHealth({
    barsEvaluated: 100,
    alerts: Array(12).fill(0),
    warnings: [],
  });
  const heavy = evaluatePineDiagHealth({
    barsEvaluated: 250,
    lines: Array(310).fill(0),
    warnings: [{ message: "w1" }],
  });
  const warnOnly = evaluatePineDiagHealth({
    barsEvaluated: 250,
    warnings: [{ message: "w1" }],
  });
  const empty = evaluatePineDiagHealth(null);
  if (
    clean.tier !== "clean" ||
    clean.totalDrawObjects !== 40 ||
    noisy.tier !== "warn" ||
    !noisy.isNoisyAlerts ||
    Math.abs(noisy.alertsPer100Bars - 12) > 1e-6 ||
    warnOnly.tier !== "warn" ||
    heavy.tier !== "heavy" ||
    empty.tier !== "clean"
  ) {
    throw new Error(
      `Unexpected PineHealthUX: clean=${JSON.stringify(clean)} noisy=${JSON.stringify(noisy)} heavy=${JSON.stringify(heavy)}`,
    );
  }
  return `clean=40/300(0w) noisy=12/100b(warn) warn1=warn heavy=310/300 empty=ok`;
}

export async function runPineCalmarUXCheck(): Promise<string> {
  const strong = computePineCalmar({ netProfit: 3000, returnPct: 12, maxDrawdown: 1000, maxDrawdownPct: 4, closedTrades: 15 });
  const moderate = computePineCalmar({ netProfit: 1500, returnPct: 6, maxDrawdown: 1200, maxDrawdownPct: 5, closedTrades: 10 });
  const weak = computePineCalmar({ netProfit: 200, returnPct: 2, maxDrawdown: 1000, maxDrawdownPct: 5, closedTrades: 8 });
  const neg = computePineCalmar({ netProfit: -500, returnPct: -5, maxDrawdown: 1000, maxDrawdownPct: 10, closedTrades: 6 });
  const infZeroDd = computePineCalmar({ netProfit: 800, returnPct: 8, maxDrawdown: 0, maxDrawdownPct: 0, closedTrades: 4 });
  const empty = computePineCalmar(null);
  if (
    strong.tier !== "strong" ||
    strong.calmarRatio === null ||
    Math.abs(strong.calmarRatio - 3.0) > 1e-6 ||
    strong.recoveryFactor === null ||
    Math.abs(strong.recoveryFactor - 3.0) > 1e-6 ||
    moderate.tier !== "moderate" ||
    weak.tier !== "weak" ||
    neg.tier !== "negative" ||
    infZeroDd.tier !== "strong" ||
    infZeroDd.calmarIsInfinite !== true ||
    formatCalmarValue(infZeroDd.calmarRatio, infZeroDd.calmarIsInfinite) !== "∞" ||
    empty.tier !== "no_data"
  ) {
    throw new Error(
      `Unexpected PineCalmarUX: s=${JSON.stringify(strong)} m=${JSON.stringify(moderate)} w=${JSON.stringify(weak)} n=${JSON.stringify(neg)} inf=${JSON.stringify(infZeroDd)} e=${JSON.stringify(empty)}`,
    );
  }
  return `strong=3.00x mod=1.20x weak=0.40x neg=-0.50x zeroDd=∞ empty=ok`;
}

export async function runPineRegimeUXCheck(): Promise<string> {
  const chop = computePineRegimeDensity({
    bars: [
      { high: 100.2, low: 100.0, close: 100.0 },
      { high: 100.2, low: 100.0, close: 100.0 },
      { high: 99.0, low: 101.0, close: 100.0 }, // invalid: high < low
      { high: Number.NaN, low: 100.0, close: 100.0 }, // invalid: NaN
    ],
    barsEvaluated: 50,
    closedTrades: 5,
    openTrades: 1,
  });
  const volActive = computePineRegimeDensity({
    bars: [
      { high: 103.0, low: 100.0, close: 100.0 },
      { high: 102.0, low: 100.0, close: 100.0 },
    ],
    barsEvaluated: 100,
    closedTrades: 9,
  });
  const balanced = computePineRegimeDensity({
    bars: [{ high: 100.8, low: 100.0, close: 100.0 }],
    barsEvaluated: 100,
    closedTrades: 4,
  });
  const noBars = computePineRegimeDensity({
    bars: [],
    barsEvaluated: 200,
    closedTrades: 6,
  });
  const empty = computePineRegimeDensity(null);
  if (
    chop.tier !== "overactive_chop" ||
    chop.validBars !== 2 ||
    chop.skippedBars !== 2 ||
    formatRegimePct(chop.avgBarRangePct) !== "0.20%" ||
    formatTradesPer100(chop.tradesPer100Bars) !== "12.0" ||
    volActive.tier !== "high_vol_active" ||
    balanced.tier !== "balanced" ||
    noBars.volRegime !== "unknown" ||
    noBars.tier !== "balanced" ||
    noBars.avgBarRangePct !== null ||
    formatRegimePct(noBars.avgBarRangePct) !== "—" ||
    empty.tier !== "no_data"
  ) {
    throw new Error(
      `Unexpected PineRegimeUX: chop=${JSON.stringify(chop)} vol=${JSON.stringify(volActive)} bal=${JSON.stringify(balanced)} nb=${JSON.stringify(noBars)} e=${JSON.stringify(empty)}`,
    );
  }
  return `chop=0.20%/12.0t(skip=2) volAct=2.50%/9.0t bal=0.80%/4.0t noBars=ok empty=ok`;
}

export async function runPineRecovUXCheck(): Promise<string> {
  const recovered = computePineRecoveryTime([
    { equity: 1000 },
    { equity: 950 }, // ep1 len 1
    { equity: 970 }, // ep1 len 2
    { equity: 1020 }, // recovered ep1
    { equity: 990 }, // ep2 len 1
    { equity: 1050 }, // recovered ep2
  ]);
  const stillUnderwater = computePineRecoveryTime([
    { equity: 1000 },
    { equity: 980 },
    { equity: 960 },
  ]);
  const atHigh = computePineRecoveryTime([
    { equity: 1000 },
    { equity: 1010 },
    { equity: 1030 },
  ]);
  const empty = computePineRecoveryTime([{ equity: 1000 }]);
  if (
    recovered.episodeCount !== 2 ||
    recovered.recoveredEpisodes !== 2 ||
    recovered.maxUnderwaterTrades !== 2 ||
    Math.abs((recovered.avgRecoveryTrades ?? 0) - 1.5) > 1e-6 ||
    Math.abs(recovered.underwaterPct - 60) > 1e-6 ||
    recovered.tier !== "moderate" ||
    stillUnderwater.tier !== "recovering" ||
    stillUnderwater.currentUnderwaterTrades !== 2 ||
    atHigh.tier !== "at_high" ||
    empty.tier !== "no_data"
  ) {
    throw new Error(
      `Unexpected PineRecovUX: rec=${JSON.stringify(recovered)} uw=${JSON.stringify(stillUnderwater)} hi=${JSON.stringify(atHigh)} e=${JSON.stringify(empty)}`,
    );
  }
  return `ep=2 max=2t avg=1.5t uw=60% recov=ok atHigh=ok empty=ok`;
}

export async function runPineClusterUXCheck(): Promise<string> {
  const base = 1_700_000_000;
  const tf = 900; // 15m in seconds
  const over = computePineTradeClustering({
    timeframe: "15m",
    trades: [
      { entryTime: base + 0 * tf, status: "closed", profit: -10 },
      { entryTime: base + 2 * tf, status: "closed", profit: -5 }, // gap 2
      { entryTime: base + 3 * tf, status: "closed", profit: 20 }, // gap 1
      { entryTime: base + 5 * tf, status: "closed", profit: -12 }, // gap 2 => run=4
      { entryTime: base + 25 * tf, status: "closed", profit: 40 }, // steady
    ],
  });
  const steady = computePineTradeClustering({
    timeframe: "15m",
    trades: [
      { entryTime: base + 0 * tf, status: "closed", profit: 15 },
      { entryTime: base + 12 * tf, status: "closed", profit: 10 },
      { entryTime: base + 24 * tf, status: "closed", profit: -5 },
    ],
  });
  const empty = computePineTradeClustering({ timeframe: "15m", trades: [{ entryTime: base }] });
  if (
    over.tier !== "overtrading" ||
    over.burstTrades !== 4 ||
    over.maxBurstRun !== 4 ||
    Math.abs(over.burstSharePct - 80) > 1e-6 ||
    over.burstWinRatePct !== 25 ||
    over.steadyWinRatePct !== 100 ||
    steady.tier !== "steady" ||
    steady.burstTrades !== 0 ||
    empty.tier !== "no_data"
  ) {
    throw new Error(
      `Unexpected PineClusterUX: over=${JSON.stringify(over)} steady=${JSON.stringify(steady)} empty=${JSON.stringify(empty)}`,
    );
  }
  return `over=4/5(run=4,WR=25%/100%) steady=ok empty=ok`;
}

export async function runPineStreakUXCheck(): Promise<string> {
  const tilt = computePineWinLossStreak([
    { status: "closed", profit: 10, exitTime: 100 },
    { status: "closed", profit: 15, exitTime: 200 },
    { status: "closed", profit: -5, exitTime: 300 },
    { status: "closed", profit: -8, exitTime: 400 },
    { status: "closed", profit: -6, exitTime: 500 },
    { status: "closed", profit: 20, exitTime: 600 }, // rebound win after L3
    { status: "open", profit: -999, exitTime: 700 }, // open ignored
    { status: "closed", profit: -4, exitTime: 800 },
    { status: "closed", profit: -3, exitTime: 900 },
    { status: "closed", profit: -2, exitTime: 1000 }, // current 3L => loss_tilt
  ]);
  const hot = computePineWinLossStreak([
    { status: "closed", profit: 5, exitTime: 10 },
    { status: "closed", profit: 8, exitTime: 20 },
    { status: "closed", profit: 12, exitTime: 30 },
    { status: "closed", profit: 6, exitTime: 40 },
  ]);
  const flat = computePineWinLossStreak([
    { status: "closed", profit: 0, exitTime: 10 },
    { status: "closed", profit: 5, exitTime: 20 },
  ]);
  const empty = computePineWinLossStreak([]);
  if (
    tilt.tier !== "loss_tilt" ||
    tilt.totalClosed !== 9 ||
    tilt.maxWinStreak !== 2 ||
    tilt.maxLossStreak !== 3 ||
    tilt.currentKind !== "loss" ||
    tilt.currentCount !== 3 ||
    tilt.reboundSamples !== 5 ||
    tilt.reboundWins !== 1 ||
    tilt.reboundWinRatePct === null ||
    Math.abs(tilt.reboundWinRatePct - 20) > 1e-6 ||
    hot.tier !== "hot_run" ||
    hot.maxWinStreak !== 4 ||
    flat.tier !== "balanced" ||
    flat.flats !== 1 ||
    empty.tier !== "no_data"
  ) {
    throw new Error(
      `Unexpected PineStreakUX: tilt=${JSON.stringify(tilt)} hot=${JSON.stringify(hot)} flat=${JSON.stringify(flat)} empty=${JSON.stringify(empty)}`,
    );
  }
  return `tilt=2W/3L(now=3L,reb=20%) hot=4W flat=ok empty=ok`;
}
