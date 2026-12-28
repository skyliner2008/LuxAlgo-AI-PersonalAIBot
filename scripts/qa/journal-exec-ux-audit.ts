/**
 * Journal & Execution UX audit checks extracted from `scripts/loop-engineering-qa.ts`
 * (Wave 71, Cycle 414): 23 pure client-helper checks covering Journal analytics/tags/
 * calendar/streaks/sessions/monthly/rolling/hour/hold/fees and Execution guardrails/
 * filters/audit/venue-matrix/latency/risk/caps/direction/PnL-drivers/venue-costs.
 */
import { computeExecutionAudit } from "../../apps/terminal/web/src/executionAudit.js";
import { computeJournalStreaks } from "../../apps/terminal/web/src/journalStreaks.js";
import { buildVenueCapabilityMatrix } from "../../apps/terminal/web/src/venueMatrix.js";
import { classifyUtcSession, classifyUtcWeekday, computeJournalSessions, filterTradesBySessionAndWeekday } from "../../apps/terminal/web/src/journalSessions.js";
import { computeFillLatencyAudit } from "../../apps/terminal/web/src/fillLatencyAudit.js";
import { classifyConsistency, computeJournalMonthly } from "../../apps/terminal/web/src/journalMonthly.js";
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
import { buildDailyPnlCalendar, filterTradesByUtcDay, formatShortUtcDay } from "../../apps/terminal/web/src/journalCalendar.js";
import { countPositionsBySide, filterAndSortPositions, getPositionNotional, summarizeFilteredPositions } from "../../apps/terminal/web/src/executionFilter.js";
import { NOTIONAL_PRESETS, formatPresetLabel, isGuardrailDraftDirty, parseGuardrailDraft } from "../../apps/terminal/web/src/guardrailValidation.js";
import { buildJournalEquitySvg, computeSymbolBreakdown } from "../../apps/terminal/web/src/journalAnalytics.js";
import { MAX_TAGS_PER_TRADE, PRESET_SETUP_TAGS, addCustomTag, countTradesByTag, filterTradesByTag, normalizeTag, toggleTag } from "../../apps/terminal/web/src/journalTags.js";

export async function runJournalUXCheck(): Promise<string> {
  const svg = buildJournalEquitySvg([
    { t: "2026-12-03T00:00:00Z", cumNetPnl: -100 }, // out-of-order point
    { t: "2026-12-01T00:00:00Z", cumNetPnl: 200 },
    { t: "2026-12-02T00:00:00Z", cumNetPnl: 500 }, // peak
    { t: "2026-12-04T00:00:00Z", cumNetPnl: 300 },
    { t: "2026-12-05T00:00:00Z", cumNetPnl: Number.NaN }, // dropped
  ]);
  if (
    !svg ||
    svg.points.length !== 4 ||
    svg.peakValue !== 500 ||
    svg.maxDrawdownUsd !== 600 ||
    !svg.showPeakDot ||
    !svg.showDdDot ||
    svg.ddTroughPoint.cumNetPnl !== -100 ||
    !svg.linePath.startsWith("M") ||
    svg.linePath.includes("NaN")
  ) {
    throw new Error(`Unexpected journal equity SVG geometry: ${JSON.stringify(svg)}`);
  }
  const breakdown = computeSymbolBreakdown([
    { symbol: "eurusd", status: "win", netPnl: 120 },
    { symbol: "EURUSD", status: "win", netPnl: 80 },
    { symbol: "btcusdt", status: "win", netPnl: 300 },
    { symbol: "BTCUSDT", status: "breakeven", netPnl: 0 },
    { symbol: "BTCUSDT", status: "loss", netPnl: -100 },
    { symbol: "AAPL", status: "open", netPnl: 500 }, // excluded
  ]);
  if (
    breakdown.length !== 2 ||
    breakdown[0]?.symbol !== "BTCUSDT" ||
    breakdown[0].trades !== 3 ||
    breakdown[0].wins !== 1 ||
    breakdown[0].breakevens !== 1 ||
    Math.abs(breakdown[0].netPnl - 200) > 1e-6 ||
    Math.abs((breakdown[0].profitFactor ?? 0) - 3.0) > 1e-6 ||
    breakdown[1]?.symbol !== "EURUSD" ||
    !breakdown[1].profitFactorInfinite ||
    breakdown[1].profitFactor !== null
  ) {
    throw new Error(`Unexpected symbol breakdown: ${JSON.stringify(breakdown)}`);
  }
  return "pts=4 peak=$500 maxDd=$600 nanDropped=ok syms=2 btcPf=3.0 eurPfInf=ok openExcluded=ok";
}

export async function runGuardrailUXCheck(): Promise<string> {
  const base = {
    maxOrdersPerDay: "100",
    maxDailyLoss: "5000",
    maxPosNotional: "25000",
    dedupeWindowSec: "15",
    cooldownSec: "5",
  };
  const ok = parseGuardrailDraft(base, 100_000);
  if (!ok.valid || !ok.parsed || ok.warnings.length !== 0 || ok.parsed.maxPositionNotional !== 25_000) {
    throw new Error(`Expected valid guardrail draft: ${JSON.stringify(ok)}`);
  }
  if (isGuardrailDraftDirty({ ...base, maxDailyLoss: "5000.00" }, base)) {
    throw new Error("Numeric equivalent draft should not be dirty");
  }
  if (!isGuardrailDraftDirty({ ...base, maxPosNotional: "10000" }, base)) {
    throw new Error("Changed notional should be dirty");
  }
  const bad = parseGuardrailDraft({
    maxOrdersPerDay: "10.5",
    maxDailyLoss: "-50",
    maxPosNotional: " ",
    dedupeWindowSec: "999",
    cooldownSec: "NaN",
  });
  if (
    bad.valid ||
    bad.errors.maxOrdersPerDay !== "intOnly" ||
    bad.errors.maxDailyLoss !== "dailyLossRange" ||
    bad.errors.maxPosNotional !== "notionalRange" ||
    bad.errors.dedupeWindowSec !== "dedupeRange" ||
    bad.errors.cooldownSec !== "cooldownRange"
  ) {
    throw new Error(`Unexpected guardrail errors: ${JSON.stringify(bad)}`);
  }
  const highLoss = parseGuardrailDraft({ ...base, maxDailyLoss: "60000" }, 100_000);
  if (!highLoss.valid || !highLoss.warnings.includes("highDailyLoss")) {
    throw new Error(`Expected highDailyLoss soft warning: ${JSON.stringify(highLoss)}`);
  }
  const presetLabels = NOTIONAL_PRESETS.map(formatPresetLabel).join("/");
  if (presetLabels !== "$5K/$10K/$25K/$50K") {
    throw new Error(`Unexpected notional preset labels: ${presetLabels}`);
  }
  return `valid=ok dirtyEq=ok errors=5/5 warn=highDailyLoss presets=${presetLabels}`;
}

export async function runJournalTagUXCheck(): Promise<string> {
  if (PRESET_SETUP_TAGS.length < 5 || normalizeTag("#  SMC   OB  ") !== "SMC OB") {
    throw new Error(`Unexpected preset/normalize: ${JSON.stringify(PRESET_SETUP_TAGS)}`);
  }
  const added = addCustomTag(["SMC OB"], "  fvg ");
  if (!added.ok || added.tags.length !== 2 || added.tags[1] !== "fvg") {
    throw new Error(`Unexpected addCustomTag: ${JSON.stringify(added)}`);
  }
  const dup = addCustomTag(added.tags, "smc ob");
  const empty = addCustomTag(added.tags, "   # ");
  if (dup.ok || dup.reason !== "duplicate" || empty.ok || empty.reason !== "empty") {
    throw new Error(`Expected duplicate/empty rejections, got ${JSON.stringify({ dup, empty })}`);
  }
  const toggledOff = toggleTag(added.tags, "FVG");
  if (toggledOff.length !== 1 || toggledOff[0] !== "SMC OB") {
    throw new Error(`Unexpected toggleTag off: ${JSON.stringify(toggledOff)}`);
  }
  let capped: string[] = [];
  for (let i = 0; i < MAX_TAGS_PER_TRADE; i++) {
    const r = addCustomTag(capped, `T${i}`);
    if (!r.ok) throw new Error(`Unexpected limit at ${i}`);
    capped = r.tags;
  }
  const overflow = addCustomTag(capped, "Overflow");
  if (overflow.ok || overflow.reason !== "limit") {
    throw new Error(`Expected limit rejection at ${MAX_TAGS_PER_TRADE}, got ${JSON.stringify(overflow)}`);
  }
  const sample = [
    { id: 1, annotations: { tags: ["SMC OB", "FVG"] } },
    { id: 2, annotations: { tags: ["smc ob", "Breakout"] } },
    { id: 3, annotations: { tags: [] } },
  ];
  const counts = countTradesByTag(sample);
  const filtered = filterTradesByTag(sample, "SMC OB");
  if (
    counts[0]?.tag !== "SMC OB" ||
    counts[0]?.count !== 2 ||
    counts.length !== 3 ||
    filtered.length !== 2 ||
    filterTradesByTag(sample, null).length !== 3
  ) {
    throw new Error(`Unexpected tag counts/filter: ${JSON.stringify({ counts, filtered })}`);
  }
  return `presets=${PRESET_SETUP_TAGS.length} max=${MAX_TAGS_PER_TRADE} top=SMC_OB(2) filtered=2 dedupe=ok`;
}

export async function runExecutionFilterUXCheck(): Promise<string> {
  const sample = [
    { symbol: "XAUUSD", quantity: -5, marketValue: 0, averageEntryPrice: 2650, currentPrice: 2640, unrealizedPnl: 50, unrealizedPnlPct: 0.38 },
    { symbol: "BTCUSDT", quantity: 0.3, marketValue: 27000, averageEntryPrice: 88000, currentPrice: 90000, unrealizedPnl: 600, unrealizedPnlPct: 2.27 },
    { symbol: "AAPL", quantity: 10, marketValue: 2200, averageEntryPrice: 225, currentPrice: 220, unrealizedPnl: -50, unrealizedPnlPct: -2.22 },
  ];
  const counts = countPositionsBySide(sample);
  const longs = filterAndSortPositions(sample, "long", "", "pnl");
  const bySize = filterAndSortPositions(sample, "all", "", "size");
  const bySym = filterAndSortPositions(sample, "all", "", "symbol");
  const searched = filterAndSortPositions(sample, "all", "xau", "pnl");
  const sum = summarizeFilteredPositions(longs);
  if (
    counts.all !== 3 || counts.long !== 2 || counts.short !== 1 ||
    longs[0]?.symbol !== "BTCUSDT" ||
    bySize[0]?.symbol !== "BTCUSDT" ||
    bySym[0]?.symbol !== "AAPL" ||
    searched.length !== 1 || searched[0]?.symbol !== "XAUUSD" ||
    Math.abs(getPositionNotional(sample[0]!) - 13200) > 1e-4 ||
    Math.abs(sum.totalUnrealizedPnl - 550) > 1e-4 ||
    sum.winners !== 1 || sum.losers !== 1
  ) {
    throw new Error(`Unexpected ExecutionFilterUX result: ${JSON.stringify({ counts, longs, bySize, bySym, sum })}`);
  }
  return `counts=3(2L/1S) pnlTop=BTCUSDT sizeTop=BTCUSDT exposure=$${sum.totalNotional.toFixed(0)}`;
}

export async function runJournalCalUXCheck(): Promise<string> {
  const sample = [
    { id: "1", status: "win" as const, closedAt: "2026-12-20T10:00:00Z", netPnl: 120 },
    { id: "2", status: "win" as const, closedAt: "2026-12-21T14:00:00Z", netPnl: 80 },
    { id: "3", status: "loss" as const, closedAt: "2026-12-22T09:00:00Z", netPnl: -150 },
    { id: "4", status: "win" as const, closedAt: "2026-12-23T12:00:00Z", netPnl: 200 },
    { id: "5", status: "win" as const, closedAt: "2026-12-23T16:00:00Z", netPnl: 100 },
    { id: "6", status: "win" as const, closedAt: "2026-12-24T11:00:00Z", netPnl: 50 },
    { id: "7", status: "win" as const, closedAt: "2026-12-25T08:00:00Z", netPnl: 60 },
    { id: "8", status: "open" as const, openedAt: "2026-12-25T10:00:00Z", netPnl: 999 },
    { id: "9", status: "loss" as const, closedAt: "2026-12-25T11:00:00Z", netPnl: Number.NaN },
  ];
  const cal = buildDailyPnlCalendar(sample, 30);
  const dec23 = filterTradesByUtcDay(sample, "2026-12-23");
  if (
    cal.totalDays !== 6 ||
    cal.greenDays !== 5 ||
    cal.redDays !== 1 ||
    cal.currentGreenStreak !== 3 ||
    cal.maxGreenStreak !== 3 ||
    cal.bestDay?.day !== "2026-12-23" ||
    cal.bestDay?.netPnl !== 300 ||
    cal.worstDay?.day !== "2026-12-22" ||
    cal.worstDay?.netPnl !== -150 ||
    dec23.length !== 2 ||
    formatShortUtcDay("2026-12-25") !== "12/25"
  ) {
    throw new Error(`Unexpected JournalCalUX result: ${JSON.stringify({ cal, dec23Count: dec23.length })}`);
  }
  return `days=${cal.totalDays}(${cal.greenDays}G/${cal.redDays}R) streak=${cal.currentGreenStreak}/${cal.maxGreenStreak} best=$${cal.bestDay.netPnl} dayFilter=2`;
}

export async function runExecAuditUXCheck(): Promise<string> {
  const sampleTrades = [
    { status: "win", quantity: 0.5, avgEntry: 50000, avgExit: 51000, netPnl: 479.8, executionCount: 2 },
    { status: "loss", quantity: 10, avgEntry: 100, avgExit: 98, netPnl: -20.8, executionCount: 2 },
    { status: "open", quantity: 99, avgEntry: 50000, netPnl: 9999, executionCount: 1 },
    { status: "win", quantity: Number.NaN, avgEntry: 100, netPnl: 50 },
  ];
  const opt = computeExecutionAudit({
    trades: sampleTrades,
    grossPnl: 480,
    netPnl: 459,
    fees: 21,
    startingEquity: 100000,
    currentEquity: 100459,
  });
  const zeroGross = computeExecutionAudit({ trades: sampleTrades, grossPnl: 0, netPnl: -10, fees: 10 });
  const empty = computeExecutionAudit({ trades: [], grossPnl: 0, netPnl: 0, fees: 0 });
  if (
    opt.closedTradesCount !== 2 ||
    opt.totalFills !== 4 ||
    opt.tier !== "optimal" ||
    opt.feeDragPct === null ||
    Math.abs(opt.feeDragPct - 4.375) > 0.01 ||
    opt.netEfficiencyPct === null ||
    Math.abs(opt.netEfficiencyPct - 95.625) > 0.05 ||
    !zeroGross.feeDragInfinite ||
    zeroGross.tier !== "negative_gross" ||
    empty.tier !== "no_data"
  ) {
    throw new Error(`Unexpected ExecAuditUX result: ${JSON.stringify({ opt, zeroGross, empty })}`);
  }
  return `closed=2 fills=4 drag=${opt.feeDragPct.toFixed(1)}% eff=${opt.netEfficiencyPct.toFixed(1)}% bps=${opt.effectiveFeeBps.toFixed(2)} infGuard=ok`;
}

export async function runJournalStreakUXCheck(): Promise<string> {
  const trades = [
    { status: "win", closedAt: "2026-12-20T10:00:00Z", netPnl: 200 },
    { status: "win", closedAt: "2026-12-21T10:00:00Z", netPnl: 300 },
    { status: "loss", closedAt: "2026-12-22T10:00:00Z", netPnl: -100 },
    { status: "loss", closedAt: "2026-12-23T10:00:00Z", netPnl: -50 },
    { status: "win", closedAt: "2026-12-24T10:00:00Z", netPnl: 150 },
    { status: "open", closedAt: "2026-12-25T10:00:00Z", netPnl: 9999 },
    { status: "win", closedAt: "2026-12-26T10:00:00Z", netPnl: Number.NaN },
  ];
  const s = computeJournalStreaks(trades);
  const allWins = computeJournalStreaks([
    { status: "win", closedAt: "2026-12-20T10:00:00Z", netPnl: 100 },
    { status: "win", closedAt: "2026-12-21T10:00:00Z", netPnl: 200 },
  ]);
  const empty = computeJournalStreaks([]);
  if (
    s.closedTrades !== 5 ||
    s.longestWinStreak !== 2 ||
    s.longestLossStreak !== 2 ||
    s.currentStreakKind !== "win" ||
    s.currentStreakLength !== 1 ||
    s.maxDrawdown !== 150 ||
    s.recoveryFactor === null ||
    Math.abs(s.recoveryFactor - 500 / 150) > 1e-4 ||
    s.expectancy !== 100 ||
    s.tier !== "strong" ||
    !allWins.recoveryFactorInfinite ||
    empty.tier !== "no_data"
  ) {
    throw new Error(`Unexpected JournalStreakUX result: ${JSON.stringify({ s, allWins, empty })}`);
  }
  return `closed=5 W/Lmax=2/2 cur=1W rf=${s.recoveryFactor.toFixed(2)} exp=$${s.expectancy} infOk=true`;
}

export async function runVenueMatrixUXCheck(): Promise<string> {
  const sample = [
    { id: "simulator", label: "Sim", environment: "simulated", active: true, configured: true, capabilities: { orderTypes: ["market", "limit", "stop"], brackets: true, trailing: true, notionalMarket: true, fractional: true }, requiresLiveAcknowledgement: false, lastError: null },
    { id: "alpaca", label: "Alpaca", environment: "paper", active: false, configured: true, capabilities: { orderTypes: ["market", "limit"], brackets: true, trailing: false, notionalMarket: true, fractional: true }, requiresLiveAcknowledgement: false, lastError: "timeout" },
    { id: "live-x", label: "LiveX", environment: "live", active: false, configured: false, capabilities: { orderTypes: ["market"], brackets: false, trailing: false, notionalMarket: false, fractional: false }, requiresLiveAcknowledgement: true },
  ];
  const m = buildVenueCapabilityMatrix(sample);
  if (
    m.totalVenues !== 3 ||
    m.configuredCount !== 2 ||
    m.liveVenuesCount !== 1 ||
    m.errorCount !== 1 ||
    m.activeVenueId !== "simulator" ||
    m.topCapabilityVenueId !== "simulator" ||
    m.rows[0]?.capabilityPct !== 100 ||
    m.rows[1]?.capabilityScore !== 3 ||
    !m.rows[2]?.liveAckRequired
  ) {
    throw new Error(`Unexpected VenueMatrixUX result: ${JSON.stringify(m)}`);
  }
  return `venues=3 cfg=2/3 live=1 err=1 top=simulator(4/4)`;
}

export async function runJournalSessionUXCheck(): Promise<string> {
  const sample = [
    { status: "win", openedAt: "2026-12-07T02:30:00Z", netPnl: 200 }, // Mon Asia
    { status: "win", openedAt: "2026-12-07T05:00:00Z", netPnl: 100 }, // Mon Asia
    { status: "loss", openedAt: "2026-12-08T10:15:00Z", netPnl: -80 }, // Tue London
    { status: "breakeven", openedAt: "2026-12-09T14:00:00Z", netPnl: 0 }, // Wed NY (exact BE)
    { status: "win", closedAt: "2026-12-09T16:30:00Z", netPnl: 50 }, // Wed NY (closedAt fallback)
    { status: "open", openedAt: "2026-12-10T15:00:00Z", netPnl: 999 }, // excluded open
    { status: "win", openedAt: "not-a-date", netPnl: 500 }, // excluded invalid ts
    { status: "win", openedAt: "2026-12-11T09:00:00Z", netPnl: Number.NaN }, // excluded NaN
  ];
  const stats = computeJournalSessions(sample);
  const asia = stats.sessions.find((s) => s.session === "asia")!;
  const london = stats.sessions.find((s) => s.session === "london")!;
  const ny = stats.sessions.find((s) => s.session === "ny")!;
  const mon = stats.weekdays[0]!;
  const sun = stats.weekdays[6]!;
  const filtered = filterTradesBySessionAndWeekday(sample, "asia", 1);
  if (
    classifyUtcSession("2026-12-07T07:59:59Z") !== "asia" ||
    classifyUtcSession("2026-12-07T08:00:00Z") !== "london" ||
    classifyUtcSession("2026-12-07T13:00:00Z") !== "ny" ||
    classifyUtcWeekday("2026-12-07T02:00:00Z") !== 1 ||
    stats.closedTrades !== 5 ||
    asia.trades !== 2 ||
    !asia.profitFactorInfinite ||
    london.netPnl !== -80 ||
    ny.breakevens !== 1 ||
    ny.wins !== 1 ||
    mon.key !== "mon" ||
    sun.key !== "sun" ||
    stats.bestSession?.session !== "asia" ||
    stats.worstSession?.session !== "london" ||
    stats.bestWeekday?.key !== "mon" ||
    filtered.length !== 2
  ) {
    throw new Error(`Unexpected JournalSessionUX result: ${JSON.stringify({ stats, filteredCount: filtered.length })}`);
  }
  return `closed=5 asia=+$300(infPF) lon=-$80 ny=1W/1BE best=asia/mon filter=2`;
}

export async function runFillLatencyUXCheck(): Promise<string> {
  const sample = [
    {
      status: "executed",
      latencyMs: 80,
      decisions: [
        { rule: "killSwitch", outcome: "pass" },
        { rule: "maxPositionSize", outcome: "pass" },
      ],
    },
    {
      status: "rejected",
      latencyMs: 120,
      decisions: [
        { rule: "killSwitch", outcome: "pass" },
        { rule: "duplicateSignal", outcome: "reject" },
        { rule: "cooldown", outcome: "skip" },
      ],
    },
    {
      status: "rejected",
      latencyMs: 600,
      decisions: [{ rule: "duplicateSignal", outcome: "reject" }],
    },
    { status: "error", latencyMs: Number.NaN },
  ];
  const audit = computeFillLatencyAudit(sample);
  if (
    audit.totalSignals !== 4 ||
    audit.executedCount !== 1 ||
    audit.rejectedCount !== 2 ||
    audit.errorCount !== 1 ||
    audit.passRatePct !== 25 ||
    audit.verdictPassCount !== 3 ||
    audit.verdictRejectCount !== 2 ||
    audit.verdictSkipCount !== 1 ||
    audit.p95LatencyMs !== 600 ||
    audit.maxLatencyMs !== 600 ||
    audit.tier !== "slow" ||
    audit.topRejectRules[0]?.rule !== "duplicateSignal" ||
    audit.topRejectRules[0]?.count !== 2
  ) {
    throw new Error(`Unexpected FillLatencyUX result: ${JSON.stringify(audit)}`);
  }
  const empty = computeFillLatencyAudit([]);
  if (empty.tier !== "no_data" || empty.passRatePct !== null) {
    throw new Error(`Expected no_data on empty signals: ${JSON.stringify(empty)}`);
  }
  return `sigs=4 pass=25% p95=600ms(slow) topReject=duplicateSignal(2) P/R/S=3/2/1`;
}

export async function runJournalMonthlyUXCheck(): Promise<string> {
  const trades = [
    { status: "closed", closedAt: "2026-12-01T10:00:00Z", netPnl: 250 },
    { status: "closed", closedAt: "2026-12-02T10:00:00Z", netPnl: 250 },
    { status: "closed", closedAt: "2026-12-03T10:00:00Z", netPnl: 250 },
    { status: "closed", closedAt: "2026-12-04T10:00:00Z", netPnl: 250 },
    { status: "closed", closedAt: "2026-11-05T10:00:00Z", netPnl: 380 },
    { status: "closed", closedAt: "2026-11-06T10:00:00Z", netPnl: 620 },
    { status: "open", openedAt: "2026-12-05T10:00:00Z", netPnl: 9999 },
    { status: "closed", closedAt: "bad-date", netPnl: 500 },
  ];
  const sum = computeJournalMonthly(trades);
  const dec = sum.months[0]!;
  const nov = sum.months[1]!;
  const warnCheck = classifyConsistency(1000, 350);
  const noProf = classifyConsistency(-200, 100);
  if (
    sum.closedTrades !== 6 ||
    sum.months.length !== 2 ||
    dec.month !== "2026-12" ||
    dec.netPnl !== 1000 ||
    dec.tradingDays !== 4 ||
    dec.consistencyStatus !== "pass" ||
    Math.abs((dec.bestDaySharePct ?? 0) - 25) > 1e-6 ||
    nov.month !== "2026-11" ||
    nov.consistencyStatus !== "breach" ||
    Math.abs((nov.bestDaySharePct ?? 0) - 62) > 1e-6 ||
    warnCheck.status !== "warn" ||
    noProf.status !== "no_profit"
  ) {
    throw new Error(`Unexpected JournalMonthlyUX: ${JSON.stringify(sum)}`);
  }
  return `months=${sum.months.length} dec=25%(pass) nov=62%(breach) warn35%=ok`;
}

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
