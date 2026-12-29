/**
 * Challenge, Consistency, Guardrail-Trend, Payout-Checklist, Breach-Gauge & Burn-Rate
 * UX audit checks extracted from `scripts/qa/risk-core-ux-audit.ts` (Wave 86, Cycle 494).
 */
import { computePayoutTracker } from "../../apps/terminal/web/src/payoutTracker.js";
import { evaluateRiskConsistencyGate } from "../../apps/terminal/web/src/riskConsistencyGate.js";
import { evaluateChallengeTradingDays } from "../../apps/terminal/web/src/riskChallengeTimer.js";
import { computeGuardrailTrend } from "../../apps/terminal/web/src/guardrailTrend.js";
import { buildRiskPayoutChecklist } from "../../apps/terminal/web/src/riskPayoutChecklist.js";
import { evaluateRiskBreachGauge } from "../../apps/terminal/web/src/riskBreachGauge.js";
import { computeRiskBurnRate } from "../../apps/terminal/web/src/riskBurnRate.js";

export async function runRiskConsistUXCheck(): Promise<string> {
  const passGate = evaluateRiskConsistencyGate([
    { status: "closed", closedAt: "2026-12-01T10:00:00Z", netPnl: 250 },
    { status: "closed", closedAt: "2026-12-02T10:00:00Z", netPnl: 250 },
    { status: "closed", closedAt: "2026-12-03T10:00:00Z", netPnl: 250 },
    { status: "closed", closedAt: "2026-12-04T10:00:00Z", netPnl: 250 },
  ]);
  const breachGate = evaluateRiskConsistencyGate([
    { status: "closed", closedAt: "2026-12-01T10:00:00Z", netPnl: 600 },
    { status: "closed", closedAt: "2026-12-02T10:00:00Z", netPnl: 400 },
  ]);
  const lossGate = evaluateRiskConsistencyGate([
    { status: "closed", closedAt: "2026-12-01T10:00:00Z", netPnl: 300 },
    { status: "closed", closedAt: "2026-12-02T10:00:00Z", netPnl: -500 },
  ]);
  if (
    passGate.status !== "pass" ||
    !passGate.payoutEligible ||
    passGate.extraProfitNeededUsd !== 0 ||
    breachGate.status !== "breach" ||
    breachGate.payoutEligible ||
    Math.abs(breachGate.extraProfitNeededUsd - 1000) > 1e-6 ||
    lossGate.status !== "no_profit" ||
    Math.abs(lossGate.extraProfitNeededUsd - 1200) > 1e-6
  ) {
    throw new Error(
      `Unexpected RiskConsistUX: pass=${JSON.stringify(passGate)} breach=${JSON.stringify(breachGate)} loss=${JSON.stringify(lossGate)}`,
    );
  }
  return `pass=25%(need=$0) breach=60%(need=+$1000) lossNet=-$200(need=+$1200)`;
}

export async function runRiskDaysUXCheck(): Promise<string> {
  const nowMs = Date.parse("2026-12-04T15:00:00Z");
  const trades = [
    { status: "closed", closedAt: "2026-12-01T10:00:00Z", netPnl: 100 },
    { status: "closed", closedAt: "2026-12-01T18:00:00Z", netPnl: 50 }, // same UTC day deduped
    { status: "closed", closedAt: "2026-12-02T12:00:00Z", netPnl: 80 },
    { status: "open", openedAt: "2026-12-04T09:00:00Z" },
    { status: "closed", closedAt: "not-a-date", openedAt: "" },
  ];
  const inProg = evaluateChallengeTradingDays({
    trades,
    minTradingDays: 4,
    nowMs,
    profitTargetMet: true,
    consistencyPassed: true,
  });
  const ready = evaluateChallengeTradingDays({
    trades: [...trades, { status: "closed", closedAt: "2026-12-03T11:00:00Z", netPnl: 60 }],
    minTradingDays: 4,
    nowMs,
    profitTargetMet: true,
    consistencyPassed: true,
  });
  const empty = evaluateChallengeTradingDays({ trades: [], minTradingDays: -2, nowMs });
  if (
    inProg.completedDays !== 3 ||
    inProg.remainingDays !== 1 ||
    !inProg.todayActive ||
    inProg.status !== "in_progress" ||
    inProg.challengeReady ||
    ready.completedDays !== 4 ||
    !ready.daysMet ||
    !ready.challengeReady ||
    ready.status !== "ready" ||
    empty.minTradingDays !== 4 ||
    empty.status !== "not_started"
  ) {
    throw new Error(
      `Unexpected RiskDaysUX: inProg=${JSON.stringify(inProg)} ready=${JSON.stringify(ready)} empty=${JSON.stringify(empty)}`,
    );
  }
  return `inProg=3/4(rem=1d,today=ok) ready=4/4(challengeReady=ok) badMinFallback=4`;
}

export async function runGuardTrendUXCheck(): Promise<string> {
  const mkRun = (id: string, hour: number, action: string, rule?: string, role: "execution" | "risk-officer" = "execution") => ({
    id,
    startedAt: `2026-12-26T${String(hour).padStart(2, "0")}:00:00Z`,
    symbol: "BTCUSDT",
    trigger: "auto",
    providerUsed: "gemini",
    modelUsed: "gemini-2.5-flash",
    finalAction: action,
    stages: rule
      ? [
          {
            role,
            title: role,
            status: "blocked",
            summary: rule,
            thoughts: [],
            toolCalls: [],
            data:
              role === "execution"
                ? { ok: false, signalRecord: { guardrailFailed: rule } }
                : { reasons: [`${rule}: limit reached`] },
          },
        ]
      : [],
  });
  const tightening = computeGuardrailTrend([
    mkRun("1", 1, "executed"),
    mkRun("2", 2, "executed"),
    mkRun("3", 3, "blocked", "duplicateSignal"),
    mkRun("4", 4, "blocked", "duplicateSignal"),
    mkRun("5", 5, "blocked", "daily-loss", "risk-officer"),
    mkRun("6", 6, "hold"),
  ]);
  const easing = computeGuardrailTrend([
    mkRun("1", 1, "blocked", "maxPositionSize"),
    mkRun("2", 2, "blocked", "maxPositionSize"),
    mkRun("3", 3, "executed"),
    mkRun("4", 4, "executed"),
  ]);
  const tiny = computeGuardrailTrend([mkRun("1", 1, "blocked", "killSwitch")]);
  if (
    tightening.direction !== "tightening" ||
    tightening.topRules[0]?.rule !== "duplicateSignal" ||
    tightening.topRules[0]?.count !== 2 ||
    tightening.topRules[1]?.rule !== "daily-loss" ||
    easing.direction !== "easing" ||
    tiny.direction !== "insufficient" ||
    tiny.blockedRuns !== 1
  ) {
    throw new Error(
      `Unexpected GuardTrendUX: tight=${JSON.stringify(tightening)} ease=${JSON.stringify(easing)} tiny=${JSON.stringify(tiny)}`,
    );
  }
  return `tight=${Math.round(tightening.earlierBlockRatePct ?? 0)}%->${Math.round(tightening.recentBlockRatePct ?? 0)}% top=duplicateSignal(2),daily-loss(1) ease=ok tiny=insufficient`;
}

export async function runRiskReadyUXCheck(): Promise<string> {
  const passPayout = computePayoutTracker({
    startingEquity: 100_000,
    currentEquity: 110_000,
    profitTargetPct: 10,
    maxHeadroomUsd: 10_000,
  });
  const pendingPayout = computePayoutTracker({
    startingEquity: 100_000,
    currentEquity: 105_000,
    profitTargetPct: 10,
    maxHeadroomUsd: 10_000,
  });
  const passConsist = evaluateRiskConsistencyGate([
    { status: "closed", closedAt: "2026-12-01T10:00:00Z", netPnl: 2500 },
    { status: "closed", closedAt: "2026-12-02T10:00:00Z", netPnl: 2500 },
    { status: "closed", closedAt: "2026-12-03T10:00:00Z", netPnl: 2500 },
    { status: "closed", closedAt: "2026-12-04T10:00:00Z", netPnl: 2500 },
  ]);
  const breachConsist = evaluateRiskConsistencyGate([
    { status: "closed", closedAt: "2026-12-01T10:00:00Z", netPnl: 6000 },
    { status: "closed", closedAt: "2026-12-02T10:00:00Z", netPnl: 4000 },
  ]);
  const metDays = evaluateChallengeTradingDays({
    trades: [
      { status: "closed", closedAt: "2026-12-01T10:00:00Z" },
      { status: "closed", closedAt: "2026-12-02T10:00:00Z" },
      { status: "closed", closedAt: "2026-12-03T10:00:00Z" },
      { status: "closed", closedAt: "2026-12-04T10:00:00Z" },
    ],
    minTradingDays: 4,
  });
  const ready = buildRiskPayoutChecklist({ payout: passPayout, consistency: passConsist, tradingDays: metDays });
  const pending = buildRiskPayoutChecklist({ payout: pendingPayout, consistency: passConsist, tradingDays: metDays });
  const breachBlock = buildRiskPayoutChecklist({ payout: passPayout, consistency: breachConsist, tradingDays: metDays });
  const killBlock = buildRiskPayoutChecklist({ payout: passPayout, consistency: passConsist, tradingDays: metDays, killSwitchArmed: true });
  if (
    !ready.payoutReady ||
    ready.passedCount !== 3 ||
    pending.overallStatus !== "in_progress" ||
    pending.passedCount !== 2 ||
    breachBlock.overallStatus !== "blocked" ||
    breachBlock.blockerReason !== "consistency-breach" ||
    killBlock.overallStatus !== "blocked" ||
    killBlock.blockerReason !== "kill-switch"
  ) {
    throw new Error(
      `Unexpected RiskReadyUX: ready=${JSON.stringify(ready)} pending=${JSON.stringify(pending)} breach=${JSON.stringify(breachBlock)} kill=${JSON.stringify(killBlock)}`,
    );
  }
  return `ready=3/3 pending=2/3 breach=blocked kill=blocked`;
}

export async function runRiskGaugeUXCheck(): Promise<string> {
  const safe = evaluateRiskBreachGauge({
    currentEquity: 100_000,
    dailyFloor: 95_000,
    dailyHeadroom: 5_000,
    dailyLossLimit: 5_000,
    dailyLossPctUsed: 20,
    maxFloor: 90_000,
    maxHeadroom: 10_000,
    maxLossLimit: 10_000,
    maxLossPctUsed: 10,
    breached: null,
  });
  const crit = evaluateRiskBreachGauge({
    currentEquity: 96_000,
    dailyFloor: 95_000,
    dailyHeadroom: 1_000,
    dailyLossLimit: 5_000,
    dailyLossPctUsed: 80,
    maxFloor: 90_000,
    maxHeadroom: 6_000,
    maxLossLimit: 10_000,
    maxLossPctUsed: 40,
    breached: null,
  });
  const br = evaluateRiskBreachGauge({
    currentEquity: 94_500,
    dailyFloor: 95_000,
    dailyHeadroom: -500,
    dailyLossLimit: 5_000,
    dailyLossPctUsed: Number.NaN,
    maxFloor: 90_000,
    maxHeadroom: 4_500,
    maxLossLimit: 10_000,
    maxLossPctUsed: 55,
    breached: "daily-loss",
  });
  if (
    safe.tier !== "safe" ||
    safe.bindingConstraint !== "daily" ||
    Math.abs((safe.tightestDropPct ?? 0) - 5.0) > 1e-6 ||
    crit.tier !== "critical" ||
    crit.dailyTier !== "critical" ||
    crit.maxTier !== "safe" ||
    br.tier !== "breached" ||
    br.dailyBufferUsd !== 0 ||
    br.dailyPctUsed !== 100
  ) {
    throw new Error(`Unexpected RiskGaugeUX: safe=${JSON.stringify(safe)} crit=${JSON.stringify(crit)} br=${JSON.stringify(br)}`);
  }
  return `safe=5.00%(daily) crit=80%(daily) breach=clamped(100%,$0)`;
}

export async function runRiskBurnUXCheck(): Promise<string> {
  const mk = (day: number, netPnl: number, status = "closed") => ({
    status,
    netPnl,
    closedAt: `2026-12-${String(day).padStart(2, "0")}T12:00:00.000Z`,
  });
  const crit = computeRiskBurnRate({
    trades: [
      mk(1, -1000),
      mk(2, -1000),
      mk(3, -2000), // worst recent
      mk(4, 500), // win ignored
      mk(5, -5000, "open"), // open ignored
    ],
    dailyHeadroomUsd: 2600,
  });
  // avg = (1000 + 1000 + 2000)/3 = 1333.33 -> floor(2600/1333.33)=1 (critical), worst=2000 -> floor=1
  const none = computeRiskBurnRate({ trades: [mk(1, 300), mk(2, 0)], dailyHeadroomUsd: 5000 });
  const br = computeRiskBurnRate({ trades: [mk(1, -200)], dailyHeadroomUsd: 5000, breached: "daily-loss" });
  if (
    crit.sampleCount !== 3 ||
    crit.lossesLeftAvg !== 1 ||
    crit.lossesLeftWorst !== 1 ||
    crit.tier !== "critical" ||
    none.tier !== "no_losses" ||
    none.lossesLeftAvg !== null ||
    br.tier !== "breached" ||
    br.lossesLeftAvg !== 0
  ) {
    throw new Error(`Unexpected RiskBurnUX: crit=${JSON.stringify(crit)} none=${JSON.stringify(none)} br=${JSON.stringify(br)}`);
  }
  return `crit=1left(avg=$1333,worst=$2000) noLoss=ok breach=0left`;
}
