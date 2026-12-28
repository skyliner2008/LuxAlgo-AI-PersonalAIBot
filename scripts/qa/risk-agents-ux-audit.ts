/**
 * Risk & Agents Studio UX audit checks extracted from `scripts/loop-engineering-qa.ts`
 * (Wave 70, Cycle 409): 19 pure client-helper checks covering Prop-Firm Risk asymmetry/ETA/
 * cushion/Kelly/ruin-tail/slope/frontier/PF-floor and Agents Studio token-efficiency/pulse/
 * tool-reliability/latency/funnel/consensus/triggers/symbol-focus/outcome helpers.
 */
import { aggregateToolCallAudit } from "../../apps/terminal/web/src/toolCallAudit.js";
import {
  computeAgentTokenEfficiency,
  formatTokensCompact,
} from "../../apps/terminal/web/src/agentTokenEfficiency.js";
import { computePulseCalibration } from "../../apps/terminal/web/src/agentPulseCalibration.js";
import {
  computeRiskAsymmetryRatio,
  formatAsymmetryRatio,
} from "../../apps/terminal/web/src/riskAsymmetryRatio.js";
import { computeRiskTargetEta } from "../../apps/terminal/web/src/riskTargetEta.js";
import { evaluatePulseCadence, formatSecondsCompact } from "../../apps/terminal/web/src/agentPulseCadence.js";
import { evaluateToolReliability } from "../../apps/terminal/web/src/agentToolReliability.js";
import { computeRiskFloorCushion } from "../../apps/terminal/web/src/riskFloorCushion.js";
import { evaluateLatencyQuality } from "../../apps/terminal/web/src/agentLatencyQuality.js";
import { computeConversionFunnel } from "../../apps/terminal/web/src/agentConversionFunnel.js";
import { computeRiskKellySizing } from "../../apps/terminal/web/src/riskKellySizing.js";
import { auditAgentConsensus } from "../../apps/terminal/web/src/agentConsensusAudit.js";
import { computeRiskSensitivitySlope } from "../../apps/terminal/web/src/riskSensitivitySlope.js";
import { computeRiskOptimalFrontier } from "../../apps/terminal/web/src/riskOptimalFrontier.js";
import { computeRiskPfFloor } from "../../apps/terminal/web/src/riskProfitFactorFloor.js";
import { computeAgentTriggerYield } from "../../apps/terminal/web/src/agentTriggerYield.js";
import { computeAgentSymbolFocus } from "../../apps/terminal/web/src/agentSymbolFocus.js";
import { computeAgentOutcomeAudit } from "../../apps/terminal/web/src/agentOutcomeAudit.js";
import { buildRuinTailMatrix } from "../../apps/terminal/web/src/riskRuinTailMatrix.js";

export async function runTokenEffUXCheck(): Promise<string> {
  const mkRun = (id: string, finalAction: string, providerUsed: string, tokensUsed?: number) => ({
    id,
    startedAt: "2026-12-26T10:00:00.000Z",
    symbol: "BTCUSDT",
    trigger: "auto",
    providerUsed,
    modelUsed: providerUsed === "local-quant" ? "quant-v1" : "gemini-live-1",
    finalAction,
    stages: [],
    ...(tokensUsed !== undefined ? { tokensUsed } : {}),
  });
  // 1. Run-level measured tokens + local 0-tok fallback
  const runEff = computeAgentTokenEfficiency(
    [
      mkRun("r1", "executed", "gemini-live", 3000),
      mkRun("r2", "hold", "gemini-live", 1000),
      mkRun("r3", "blocked", "local-quant"),
    ],
    [],
    { limitTpm: 65000, usedTpm: 39000 },
  );
  // 2. Pulse fallback + compact tier (75%+)
  const pulseEff = computeAgentTokenEfficiency(
    [mkRun("p1", "executed", "gemini-live")],
    [
      { tokensUsed: 2500, bias: "long", triggeredAgentAction: "executed" },
      { tokensUsed: 1500, bias: "neutral" },
    ],
    { limitTpm: 65000, usedTpm: 50000 },
  );
  // 3. Lifetime fallback + throttled tier (90%+) + zero/NaN guards
  const lifeEff = computeAgentTokenEfficiency(
    [],
    [],
    { limitTpm: 65000, usedTpm: 60000, totalTokensLifetime: 12000, totalTurnsLifetime: 4 },
  );
  const emptyEff = computeAgentTokenEfficiency([], [], { limitTpm: Number.NaN, usedTpm: -5 });
  if (
    runEff.tokenSource !== "runs" ||
    runEff.avgTokensPerRun !== 2000 ||
    runEff.tokensPerExecutedSignal !== 4000 ||
    runEff.localZeroTokenRuns !== 1 ||
    runEff.tier !== "watch" ||
    runEff.estTurnsBeforeCompact !== 4 ||
    runEff.estCapacityPerMin !== 29 ||
    pulseEff.tokenSource !== "pulse" ||
    pulseEff.avgTokensPerRun !== 2000 ||
    pulseEff.tokensPerExecutedSignal !== 4000 ||
    pulseEff.actionablePulsePct !== 50 ||
    pulseEff.tier !== "compact" ||
    lifeEff.tokenSource !== "lifetime" ||
    lifeEff.avgTokensPerRun !== 3000 ||
    lifeEff.tokensPerExecutedSignal !== null ||
    lifeEff.tier !== "throttled" ||
    emptyEff.limitTpm !== 65000 ||
    emptyEff.usedTpm !== 0 ||
    emptyEff.tier !== "healthy" ||
    formatTokensCompact(4000) !== "4.0K" ||
    formatTokensCompact(null) !== "—"
  ) {
    throw new Error(`Unexpected TokenEffUX: run=${JSON.stringify(runEff)} pulse=${JSON.stringify(pulseEff)} life=${JSON.stringify(lifeEff)} empty=${JSON.stringify(emptyEff)}`);
  }
  return `run=2.0K/turn(4.0K/exec,cap=29/m,watch) pulse=compact life=throttled local=1`;
}

export async function runPulseCalUXCheck(): Promise<string> {
  const mkRun = (id: string, symbol: string, startedAt: string, bias: string) => ({
    id,
    symbol,
    startedAt,
    trigger: "auto",
    providerUsed: "gemini-live",
    modelUsed: "gemini-live-1",
    finalAction: "hold",
    stages: [{ role: "analyst", title: "Analyst", status: "ok", summary: "", thoughts: [], toolCalls: [], data: { bias } }],
  });
  const aligned = computePulseCalibration(
    [
      { symbol: "BINANCE:BTCUSDT", bias: "long", confidence: 80 },
      { symbol: "EURUSD", bias: "neutral", confidence: 55 },
    ],
    [
      mkRun("r1", "BTCUSDT", "2026-12-26T10:00:00.000Z", "short"), // older run -> superseded
      mkRun("r2", "BTCUSDT", "2026-12-26T12:00:00.000Z", "long"), // latest -> matches!
      mkRun("r3", "FX:EURUSD", "2026-12-26T11:00:00.000Z", "neutral"),
    ],
  );
  const flipped = computePulseCalibration(
    [{ symbol: "BTCUSDT", bias: "long", confidence: 85 }],
    [mkRun("r4", "BTCUSDT", "2026-12-26T12:00:00.000Z", "short")],
  );
  const empty = computePulseCalibration([], []);
  if (
    aligned.pairedCount !== 2 ||
    aligned.alignedCount !== 2 ||
    aligned.hardFlipCount !== 0 ||
    aligned.alignmentPct !== 100 ||
    aligned.highConvAlignedPct !== 100 ||
    aligned.tier !== "aligned" ||
    flipped.hardFlipCount !== 1 ||
    flipped.disagreedCount !== 1 ||
    flipped.tier !== "divergent" ||
    empty.tier !== "insufficient"
  ) {
    throw new Error(`Unexpected PulseCalUX: aligned=${JSON.stringify(aligned)} flipped=${JSON.stringify(flipped)} empty=${JSON.stringify(empty)}`);
  }
  return `aligned=100%(2/2,hiConv=100%) flip=1(divergent) empty=insufficient`;
}

export async function runRiskAsymUXCheck(): Promise<string> {
  const fav = computeRiskAsymmetryRatio({
    remainingTargetUsd: 2000,
    dailyHeadroomUsd: 2500,
    maxHeadroomUsd: 8000,
  });
  const bal = computeRiskAsymmetryRatio({
    remainingTargetUsd: 5000,
    dailyHeadroomUsd: 3000,
    maxHeadroomUsd: 8000,
  });
  const tight = computeRiskAsymmetryRatio({
    remainingTargetUsd: 8000,
    dailyHeadroomUsd: 2500,
    maxHeadroomUsd: 10000,
  });
  const met = computeRiskAsymmetryRatio({
    remainingTargetUsd: 0,
    dailyHeadroomUsd: 2500,
    maxHeadroomUsd: 8000,
  });
  const locked = computeRiskAsymmetryRatio({
    remainingTargetUsd: 4000,
    dailyHeadroomUsd: 0,
    maxHeadroomUsd: 5000,
    breached: "daily-loss",
  });
  if (
    fav.tier !== "favorable" ||
    fav.bindingBasis !== "daily" ||
    formatAsymmetryRatio(fav.requiredRR) !== "0.80:1" ||
    bal.tier !== "balanced" ||
    tight.tier !== "tight" ||
    formatAsymmetryRatio(tight.requiredRR) !== "3.20:1" ||
    met.tier !== "passed" ||
    locked.tier !== "breached" ||
    formatAsymmetryRatio(locked.dailyRequiredRR) !== "—"
  ) {
    throw new Error(
      `Unexpected RiskAsymUX: fav=${JSON.stringify(fav)} bal=${JSON.stringify(bal)} tight=${JSON.stringify(tight)} met=${JSON.stringify(met)} locked=${JSON.stringify(locked)}`,
    );
  }
  return `fav=0.80:1 bal=1.67:1 tight=3.20:1 met=passed locked=breached`;
}

export async function runRiskEtaUXCheck(): Promise<string> {
  const capped = computeRiskTargetEta({
    remainingTargetUsd: 6000,
    extraConsistencyProfitUsd: 0,
    targetProfitUsd: 10000, // 30% cap -> $3000/day
    consistencySharePct: 30,
    dailyStats: [{ netPnl: 5000 }, { netPnl: -500 }], // avg green = $5000 -> capped at $3000/d => 2d
  });
  const consistBound = computeRiskTargetEta({
    remainingTargetUsd: 1000,
    extraConsistencyProfitUsd: 4000,
    targetProfitUsd: 10000,
    consistencySharePct: 30,
    dailyStats: [{ netPnl: 1000 }], // need $4000 / $1000 = 4d (steady)
  });
  const ready = computeRiskTargetEta({
    remainingTargetUsd: 0,
    extraConsistencyProfitUsd: 0,
    targetProfitUsd: 10000,
    dailyStats: [{ netPnl: 500 }],
  });
  const noEdge = computeRiskTargetEta({
    remainingTargetUsd: 3000,
    extraConsistencyProfitUsd: 0,
    targetProfitUsd: 10000,
    dailyStats: [{ netPnl: -200 }],
  });
  if (
    !capped.isCappedByConsistency ||
    capped.estimatedDays !== 2 ||
    capped.tier !== "fast" ||
    consistBound.bindingDriver !== "consistency" ||
    consistBound.estimatedDays !== 4 ||
    consistBound.tier !== "steady" ||
    ready.tier !== "ready" ||
    ready.estimatedDays !== 0 ||
    noEdge.tier !== "no_edge" ||
    noEdge.estimatedDays !== null
  ) {
    throw new Error(
      `Unexpected RiskEtaUX: capped=${JSON.stringify(capped)} cb=${JSON.stringify(consistBound)} ready=${JSON.stringify(ready)} noEdge=${JSON.stringify(noEdge)}`,
    );
  }
  return `capped=2d(fast) consistBound=4d(steady) ready=0d noEdge=ok`;
}

export async function runPulseCadenceUXCheck(): Promise<string> {
  const now = Date.parse("2026-12-26T12:00:00.000Z");
  const healthy = evaluatePulseCadence(
    [
      { at: "2026-12-26T11:59:30.000Z" },
      { at: "2026-12-26T11:59:45.000Z" },
      { at: "2026-12-26T11:59:55.000Z" }, // age 5s, avg gap 12.5s vs target 15s
    ],
    15,
    true,
    now,
  );
  const slow = evaluatePulseCadence(
    [
      { at: "2026-12-26T11:58:50.000Z" },
      { at: "2026-12-26T11:59:25.000Z" }, // age 35s (>= 2x15=30s) -> slow
    ],
    15,
    true,
    now,
  );
  const stalled = evaluatePulseCadence(
    [{ at: "2026-12-26T11:58:00.000Z" }], // age 120s (>= 4x15=60s) -> stalled
    15,
    true,
    now,
  );
  const paused = evaluatePulseCadence(
    [{ at: "2026-12-26T11:50:00.000Z" }],
    15,
    false,
    now,
  );
  if (
    healthy.tier !== "healthy" ||
    healthy.latestAgeSec !== 5 ||
    formatSecondsCompact(healthy.latestAgeSec) !== "5s" ||
    slow.tier !== "slow" ||
    stalled.tier !== "stalled" ||
    formatSecondsCompact(stalled.latestAgeSec) !== "2.0m" ||
    paused.tier !== "paused"
  ) {
    throw new Error(
      `Unexpected PulseCadenceUX: healthy=${JSON.stringify(healthy)} slow=${JSON.stringify(slow)} stalled=${JSON.stringify(stalled)} paused=${JSON.stringify(paused)}`,
    );
  }
  return `healthy=5s(12.5s-gap) slow=35s stalled=2.0m paused=ok`;
}

export async function runToolRelUXCheck(): Promise<string> {
  const runsDegraded = [
    {
      stages: [
        {
          toolCalls: [
            { name: "market_get_bars", ok: false, durationMs: 250 },
            { name: "market_get_bars", ok: true, durationMs: 120 }, // recovered retry!
            { name: "whale_summary", ok: true, durationMs: 80 },
            { name: "edge_query", ok: true, durationMs: 60 },
            { name: "fed_comms", ok: true, durationMs: 40 },
            { name: "news_search", ok: true, durationMs: 45 },
            { name: "tv_scan", ok: true, durationMs: 55 },
            { name: "risk_check", ok: true, durationMs: 30 },
            { name: "journal_get", ok: true, durationMs: 25 },
            { name: "pos_list", ok: true, durationMs: 20 },
          ],
        },
      ],
    },
  ]; // 1/10 fail = 10% -> degraded, worst=market_get_bars(1/2), retries=1(rec=1)
  const rel = evaluateToolReliability(aggregateToolCallAudit(runsDegraded), runsDegraded);
  const critRuns = [
    {
      stages: [
        {
          toolCalls: [
            { name: "broker_fill", ok: false },
            { name: "broker_fill", ok: false }, // unrecovered retry
            { name: "quote", ok: true },
          ],
        },
      ],
    },
  ]; // 2/3 fail = 66.7% -> critical
  const crit = evaluateToolReliability(aggregateToolCallAudit(critRuns), critRuns);
  const empty = evaluateToolReliability(aggregateToolCallAudit([]));
  if (
    rel.tier !== "degraded" ||
    rel.worstTool?.name !== "market_get_bars" ||
    rel.retryCount !== 1 ||
    rel.recoveredRetries !== 1 ||
    crit.tier !== "critical" ||
    crit.retryCount !== 1 ||
    crit.recoveredRetries !== 0 ||
    empty.tier !== "empty"
  ) {
    throw new Error(`Unexpected ToolRelUX: rel=${JSON.stringify(rel)} crit=${JSON.stringify(crit)} empty=${JSON.stringify(empty)}`);
  }
  return `degraded=90%(retry=1/1rec,worst=market_get_bars) critical=33.3%(0rec) empty=ok`;
}

export async function runFloorCushUXCheck(): Promise<string> {
  const safe = computeRiskFloorCushion({
    equityUsd: 103_000,
    floorUsd: 97_000,
    startingEquityUsd: 100_000,
    riskPerTradePct: 1.0, // 1R = $1,000, cushion = $6,000 = 6.0R -> SAFE
  });
  const watch = computeRiskFloorCushion({
    equityUsd: 99_500,
    floorUsd: 96_000,
    startingEquityUsd: 100_000,
    riskPerTradePct: 1.0, // cushion = $3,500 = 3.5R -> WATCH
  });
  const danger = computeRiskFloorCushion({
    equityUsd: 97_500,
    floorUsd: 96_000,
    startingEquityUsd: 100_000,
    riskPerTradePct: 1.0, // cushion = $1,500 = 1.5R -> DANGER
  });
  const breached = computeRiskFloorCushion({
    equityUsd: 95_000,
    floorUsd: 96_000,
    startingEquityUsd: 100_000,
    riskPerTradePct: 1.0,
  });
  if (
    safe.tier !== "safe" ||
    Math.abs((safe.cushionR ?? 0) - 6.0) > 1e-6 ||
    safe.profitBufferUsd !== 3000 ||
    watch.tier !== "watch" ||
    danger.tier !== "danger" ||
    breached.tier !== "breached"
  ) {
    throw new Error(
      `Unexpected FloorCushUX: safe=${JSON.stringify(safe)} watch=${JSON.stringify(watch)} danger=${JSON.stringify(danger)} breached=${JSON.stringify(breached)}`,
    );
  }
  return `safe=6.0R(buf$3K) watch=3.5R danger=1.5R breached=ok`;
}

export async function runLatQualUXCheck(): Promise<string> {
  const fast = evaluateLatencyQuality([
    {
      startedAt: "2026-12-26T10:00:00.000Z",
      finishedAt: "2026-12-26T10:00:05.000Z",
      finalAction: "executed",
      stages: [{ role: "analyst", status: "ok", data: { confidence: 80 } }],
    },
    {
      startedAt: "2026-12-26T10:01:00.000Z",
      finishedAt: "2026-12-26T10:01:07.000Z",
      finalAction: "proposed",
      stages: [{ role: "analyst", status: "ok", data: { confidence: 0.7 } }], // fraction 0..1 normalized
    },
  ]);
  const thorough = evaluateLatencyQuality([
    {
      startedAt: "2026-12-26T10:00:00.000Z",
      finishedAt: "2026-12-26T10:00:18.000Z",
      finalAction: "executed",
      stages: [{ role: "analyst", status: "ok", data: { confidence: 75 } }],
    },
  ]);
  const slowHesitant = evaluateLatencyQuality([
    {
      startedAt: "2026-12-26T10:00:00.000Z",
      finishedAt: "2026-12-26T10:00:22.000Z",
      finalAction: "hold",
      stages: [{ role: "analyst", status: "ok", data: { confidence: 35 } }],
    },
  ]);
  const empty = evaluateLatencyQuality([]);
  if (
    fast.tier !== "fast_decisive" ||
    fast.actionableRatePct !== 100 ||
    Math.abs((fast.avgConfidencePct ?? 0) - 75) > 1e-6 ||
    thorough.tier !== "thorough" ||
    slowHesitant.tier !== "slow_hesitant" ||
    empty.tier !== "empty"
  ) {
    throw new Error(
      `Unexpected LatQualUX: fast=${JSON.stringify(fast)} thorough=${JSON.stringify(thorough)} slow=${JSON.stringify(slowHesitant)} empty=${JSON.stringify(empty)}`,
    );
  }
  return `fastDecisive=6.0s(75%,100%act) thorough=18.0s slowHesitant=22.0s(35%) empty=ok`;
}

export async function runConvFunnelUXCheck(): Promise<string> {
  const f = computeConversionFunnel([
    { finalAction: "executed", stages: [{ role: "analyst", data: { bias: "long" } }] },
    { finalAction: "proposed", stages: [{ role: "analyst", data: { bias: "short" } }] },
    { finalAction: "blocked", stages: [{ role: "analyst", data: { bias: "long" } }, { role: "risk-officer", status: "blocked" }] },
    { finalAction: "blocked", stages: [{ role: "analyst", data: { bias: "short" } }, { role: "risk-officer", status: "blocked" }] },
    { finalAction: "hold", stages: [{ role: "analyst", data: { bias: "neutral" } }] },
  ]); // 5 -> 4 -> 2 -> 1, drops: signal=1, guardrail=2 (primary!), exec=1
  const empty = computeConversionFunnel([]);
  if (
    f.totalRuns !== 5 ||
    f.actionableCount !== 4 ||
    f.guardrailPassedCount !== 2 ||
    f.executedCount !== 1 ||
    Math.abs(f.signalRatePct - 80) > 1e-6 ||
    Math.abs(f.passRatePct - 50) > 1e-6 ||
    Math.abs(f.overallExecPct - 20) > 1e-6 ||
    f.primaryDropStage !== "guardrail" ||
    empty.primaryDropStage !== "none"
  ) {
    throw new Error(`Unexpected ConvFunnelUX: f=${JSON.stringify(f)} empty=${JSON.stringify(empty)}`);
  }
  return `5->4(80%)->2(50%)->1(20%) drop=guardrail empty=ok`;
}

export async function runKellySizeUXCheck(): Promise<string> {
  const cons = computeRiskKellySizing({ winRate: 0.55, avgWinLossRatio: 1.8, currentRiskPct: 1.0, closedTrades: 40 });
  const opt = computeRiskKellySizing({ winRate: 0.45, avgWinLossRatio: 1.5, currentRiskPct: 2.5, closedTrades: 20 });
  const aggr = computeRiskKellySizing({ winRate: 0.45, avgWinLossRatio: 1.5, currentRiskPct: 5.0, closedTrades: 10 });
  const neg = computeRiskKellySizing({ winRate: 0.35, avgWinLossRatio: 1.5, currentRiskPct: 1.0 });
  const miss = computeRiskKellySizing({ winRate: null, avgWinLossRatio: 1.5, currentRiskPct: 1.0 });
  if (
    cons.tier !== "conservative" ||
    cons.quarterKellyPct === null ||
    Math.abs(cons.quarterKellyPct - 7.5) > 1e-6 ||
    cons.halfKellyPct === null ||
    Math.abs(cons.halfKellyPct - 15.0) > 1e-6 ||
    cons.isLowSample !== false ||
    opt.tier !== "optimal" ||
    aggr.tier !== "aggressive" ||
    aggr.isLowSample !== true ||
    neg.tier !== "negative_edge" ||
    neg.quarterKellyPct !== 0 ||
    miss.tier !== "insufficient" ||
    miss.quarterKellyPct !== null
  ) {
    throw new Error(
      `Unexpected KellySizeUX: cons=${JSON.stringify(cons)} opt=${JSON.stringify(opt)} aggr=${JSON.stringify(aggr)} neg=${JSON.stringify(neg)} miss=${JSON.stringify(miss)}`,
    );
  }
  return `cons=1/4K:7.5% opt=2.5% aggr=5.0%(lowN) neg=ok miss=ok`;
}

export async function runConsSyncUXCheck(): Promise<string> {
  const highSync = auditAgentConsensus([
    { finalAction: "executed", stages: [{ role: "researcher", data: { bias: "bull" } }, { role: "analyst", data: { bias: "long" } }, { role: "risk-officer", status: "ok" }] },
    { finalAction: "executed", stages: [{ role: "researcher", data: { bias: "bear" } }, { role: "analyst", data: { bias: "short" } }] },
    { finalAction: "hold", stages: [{ role: "researcher", data: { bias: "neutral" } }, { role: "analyst", data: { bias: "neutral" } }] },
    { finalAction: "executed", stages: [{ role: "researcher", data: { bias: "long" } }, { role: "analyst", data: { bias: "long" } }] },
    { finalAction: "blocked", stages: [{ role: "researcher", data: { bias: "long" } }, { role: "analyst", data: { bias: "long" } }, { role: "risk-officer", status: "blocked" }] },
  ]); // 4/5 = 80% sync -> high_sync
  const highDissent = auditAgentConsensus([
    { finalAction: "executed", stages: [{ role: "researcher", data: { bias: "bear" } }, { role: "analyst", data: { bias: "long" } }] }, // pair conflict
    { finalAction: "blocked", stages: [{ role: "analyst", data: { bias: "short" } }, { role: "risk-officer", status: "blocked" }] }, // risk override
    { finalAction: "hold", stages: [{ role: "analyst", data: { bias: "long" } }, { role: "executor", status: "skipped" }] }, // exec override
  ]); // 0/3 = 0% -> high_dissent
  const mixed = auditAgentConsensus([
    { finalAction: "executed", stages: [{ role: "researcher", data: { bias: "long" } }, { role: "analyst", data: { bias: "long" } }] },
    { finalAction: "blocked", stages: [{ role: "analyst", data: { bias: "long" } }, { role: "risk-officer", status: "blocked" }] },
  ]); // 1/2 = 50% -> mixed
  const empty = auditAgentConsensus([]);
  if (
    highSync.tier !== "high_sync" ||
    Math.abs(highSync.syncRatePct - 80) > 1e-6 ||
    highSync.riskOverrideCount !== 1 ||
    highDissent.tier !== "high_dissent" ||
    highDissent.pairConflictCount !== 1 ||
    highDissent.riskOverrideCount !== 1 ||
    highDissent.execOverrideCount !== 1 ||
    mixed.tier !== "mixed" ||
    empty.tier !== "empty"
  ) {
    throw new Error(
      `Unexpected ConsSyncUX: hi=${JSON.stringify(highSync)} dis=${JSON.stringify(highDissent)} mix=${JSON.stringify(mixed)} empty=${JSON.stringify(empty)}`,
    );
  }
  return `hi=80%(4/5) dis=0%(R/A=1,risk=1,exec=1) mix=50% empty=ok`;
}

export async function runRuinTailUXCheck(): Promise<string> {
  const pos = buildRuinTailMatrix({ winRate: 0.55, avgWinR: 1.8, avgLossR: 1.0 });
  const neg = buildRuinTailMatrix({ winRate: 0.30, avgWinR: 1.2, avgLossR: 1.0 });
  const bad = buildRuinTailMatrix({ winRate: -0.1, avgWinR: 1.5 });
  const row5 = pos.rows[0];
  const row10 = pos.rows[2];
  if (
    !pos.valid ||
    pos.totalCells !== 9 ||
    pos.rows.length !== 3 ||
    !row5 ||
    !row10 ||
    // Ruin rises with risk-per-trade and falls with wider drawdown budget.
    row5.cells[2]!.riskOfRuinPct <= row5.cells[0]!.riskOfRuinPct ||
    row10.cells[1]!.riskOfRuinPct >= row5.cells[1]!.riskOfRuinPct ||
    pos.bestSafeCell === null ||
    neg.safeCellCount !== 0 ||
    neg.bestSafeCell !== null ||
    bad.valid !== false
  ) {
    throw new Error(
      `Unexpected RuinTailUX: posSafe=${pos.safeCellCount} best=${JSON.stringify(pos.bestSafeCell)} negSafe=${neg.safeCellCount} bad=${bad.valid}`,
    );
  }
  return `cells=9 safe=${pos.safeCellCount}/9 best=${pos.bestSafeCell.ddPct}%x${pos.bestSafeCell.riskPct}% negSafe=0 invalid=ok`;
}

export async function runTokEffUXCheck(): Promise<string> {
  const res = computeAgentTokenEfficiency(
    [
      { id: "r1", startedAt: "2026-12-27T00:00:00Z", symbol: "BTCUSDT", trigger: "manual", providerUsed: "gemini", modelUsed: "flash", finalAction: "proposed", stages: [], tokensUsed: 1200 },
      { id: "r2", startedAt: "2026-12-27T00:01:00Z", symbol: "BTCUSDT", trigger: "manual", providerUsed: "gemini", modelUsed: "flash", finalAction: "blocked", stages: [], tokensUsed: 800 },
      { id: "r3", startedAt: "2026-12-27T00:02:00Z", symbol: "BTCUSDT", trigger: "manual", providerUsed: "local", modelUsed: "quant", finalAction: "hold", stages: [], tokensUsed: 0 },
    ],
    [],
    { limitTpm: 65_000, usedTpm: 2_000 },
  );
  const pulse = computeAgentTokenEfficiency(
    [],
    [
      { tokensUsed: 600, bias: "long" },
      { tokensUsed: 400, bias: "neutral" },
    ],
    { limitTpm: 65_000, usedTpm: 1_000 },
  );
  if (
    res.tokenSource !== "runs" ||
    res.executedCount !== 0 ||
    res.tokensPerExecutedSignal !== null ||
    res.actionableRunCount !== 2 ||
    res.tokensPerActionableDecision === null ||
    Math.abs(res.tokensPerActionableDecision - 1000) > 1e-6 ||
    pulse.tokenSource !== "pulse" ||
    pulse.actionablePulseCount !== 1 ||
    pulse.tokensPerActionableDecision !== 1000
  ) {
    throw new Error(`Unexpected TokEffUX: res=${JSON.stringify(res)} pulse=${JSON.stringify(pulse)}`);
  }
  return `runs=2act/1.0K-tok(exec=0) pulse=1act/1.0K-tok headroom=${res.headroomPct.toFixed(0)}%`;
}

export async function runRiskSlopeUXCheck(): Promise<string> {
  const steep = computeRiskSensitivitySlope({
    winRate: 0.48,
    avgWinR: 1.5,
    riskPerTradePct: 1.5,
    maxDrawdownPct: 8,
  });
  const flat = computeRiskSensitivitySlope({
    winRate: 0.65,
    avgWinR: 2.0,
    riskPerTradePct: 0.5,
    maxDrawdownPct: 10,
  });
  const neg = computeRiskSensitivitySlope({
    winRate: 0.35,
    avgWinR: 1.0,
    riskPerTradePct: 1.0,
    maxDrawdownPct: 8,
  });
  const invalid = computeRiskSensitivitySlope({
    winRate: Number.NaN,
    avgWinR: 1.5,
    riskPerTradePct: 1.0,
    maxDrawdownPct: 8,
  });
  if (
    !steep.valid ||
    steep.upDeltaRuinPp <= 0 ||
    steep.downSaveRuinPp < 0 ||
    (steep.tier !== "steep" && steep.tier !== "moderate") ||
    !flat.valid ||
    flat.tier !== "flat" ||
    neg.tier !== "negative_ev" ||
    invalid.valid ||
    invalid.tier !== "invalid"
  ) {
    throw new Error(
      `Unexpected RiskSlopeUX: steep=${JSON.stringify(steep)} flat=${JSON.stringify(flat)} neg=${JSON.stringify(neg)} inv=${JSON.stringify(invalid)}`,
    );
  }
  return `steep=${steep.tier}(+${steep.upDeltaRuinPp.toFixed(1)}pp) flat=${flat.upDeltaRuinPp.toFixed(2)}pp negEv=ok inv=ok`;
}

export async function runRiskFrontierUXCheck(): Promise<string> {
  const within = computeRiskOptimalFrontier({
    winRate: 0.55,
    avgWinR: 1.8,
    riskPerTradePct: 0.5,
    maxDrawdownPct: 10,
  });
  const over = computeRiskOptimalFrontier({
    winRate: 0.50,
    avgWinR: 1.5,
    riskPerTradePct: 2.0,
    maxDrawdownPct: 8,
  });
  const noSafe = computeRiskOptimalFrontier({
    winRate: 0.42,
    avgWinR: 1.5,
    riskPerTradePct: 1.0,
    maxDrawdownPct: 4,
  });
  const neg = computeRiskOptimalFrontier({
    winRate: 0.35,
    avgWinR: 1.0,
    riskPerTradePct: 1.0,
    maxDrawdownPct: 8,
  });
  const invalid = computeRiskOptimalFrontier({
    winRate: Number.NaN,
    avgWinR: 1.5,
    riskPerTradePct: 1.0,
    maxDrawdownPct: 8,
  });
  if (
    !within.valid ||
    within.points.length !== 5 ||
    within.status !== "within_cap" ||
    within.maxSafeRiskPct === null ||
    within.bestRatioRiskPct === null ||
    !over.valid ||
    over.status !== "over_cap" ||
    !noSafe.valid ||
    noSafe.status !== "no_safe" ||
    noSafe.maxSafeRiskPct !== null ||
    neg.status !== "negative_ev" ||
    invalid.valid ||
    invalid.status !== "invalid"
  ) {
    throw new Error(
      `Unexpected RiskFrontierUX: within=${JSON.stringify(within)} over=${JSON.stringify(over)} noSafe=${JSON.stringify(noSafe)} neg=${JSON.stringify(neg)} inv=${JSON.stringify(invalid)}`,
    );
  }
  return `maxSafe=${within.maxSafeRiskPct.toFixed(2)}% best=${within.bestRatioRiskPct.toFixed(2)}%(${within.bestRatioValue.toFixed(2)}x) over=${over.status} noSafe=${noSafe.status} neg=ok inv=ok`;
}

export async function runRiskPfFloorUXCheck(): Promise<string> {
  const robust = computeRiskPfFloor({ winRate: 0.55, avgWinR: 1.8, avgLossR: 1 });
  const thin = computeRiskPfFloor({ winRate: 0.42, avgWinR: 1.5, avgLossR: 1 }); // BE=40%, +2pp
  const below = computeRiskPfFloor({ winRate: 0.35, avgWinR: 1.5, avgLossR: 1 });
  const perfect = computeRiskPfFloor({ winRate: 1, avgWinR: 1.5, avgLossR: 1 });
  const invalid = computeRiskPfFloor({ winRate: Number.NaN, avgWinR: 1.5, avgLossR: 1 });
  if (
    !robust.valid ||
    robust.tier !== "robust" ||
    Math.abs(robust.breakEvenWrPct - (1 / 2.8) * 100) > 1e-6 ||
    robust.impliedPf === null ||
    Math.abs(robust.impliedPf - (0.55 * 1.8) / 0.45) > 1e-6 ||
    thin.tier !== "thin" ||
    below.tier !== "below_be" ||
    !perfect.pfInfinite ||
    invalid.valid ||
    invalid.tier !== "invalid"
  ) {
    throw new Error(
      `Unexpected RiskPfFloorUX: r=${JSON.stringify(robust)} t=${JSON.stringify(thin)} b=${JSON.stringify(below)} p=${JSON.stringify(perfect)} inv=${JSON.stringify(invalid)}`,
    );
  }
  return `robust=BE:${robust.breakEvenWrPct.toFixed(1)}%(+${robust.wrMarginPp.toFixed(1)}pp,PF=${robust.impliedPf.toFixed(2)}) thin=ok below=ok inf=ok inv=ok`;
}

export async function runTrigYieldUXCheck(): Promise<string> {
  const res = computeAgentTriggerYield([
    { id: "r1", startedAt: "2026-12-27T00:00:00Z", symbol: "BTCUSDT", trigger: "manual", providerUsed: "gemini", modelUsed: "flash", finalAction: "hold", stages: [] },
    { id: "r2", startedAt: "2026-12-27T00:01:00Z", symbol: "BTCUSDT", trigger: "auto_loop", providerUsed: "gemini", modelUsed: "flash", finalAction: "executed", stages: [] },
    { id: "r3", startedAt: "2026-12-27T00:02:00Z", symbol: "ETHUSDT", trigger: "pulse_live", providerUsed: "gemini", modelUsed: "flash", finalAction: "proposed", stages: [] },
    { id: "r4", startedAt: "2026-12-27T00:03:00Z", symbol: "SOLUSDT", trigger: "webhook_pine", providerUsed: "gemini", modelUsed: "flash", finalAction: "blocked", stages: [] },
    { id: "r5", startedAt: "2026-12-27T00:04:00Z", symbol: "XAUUSD", trigger: "cron_15m", providerUsed: "gemini", modelUsed: "flash", finalAction: "hold", stages: [] },
  ]);
  const empty = computeAgentTriggerYield([]);
  if (
    res.totalRuns !== 5 ||
    res.manualRuns !== 1 ||
    res.autoRuns !== 4 ||
    Math.abs(res.autoSharePct - 80) > 1e-6 ||
    res.tier !== "auto_led" ||
    res.actionableTotal !== 3 ||
    res.executedTotal !== 1 ||
    res.bestYieldBucketId !== "pulse" ||
    empty.tier !== "empty"
  ) {
    throw new Error(`Unexpected TrigYieldUX: res=${JSON.stringify(res)} empty=${JSON.stringify(empty)}`);
  }
  return `auto=80%(4/5) act=3 exec=1 best=pulse(100%) empty=ok`;
}

export async function runSymFocusUXCheck(): Promise<string> {
  const conc = computeAgentSymbolFocus([
    { id: "s1", startedAt: "2026-12-27T00:00:00Z", symbol: "BINANCE:BTCUSDT", trigger: "manual", providerUsed: "gemini", modelUsed: "flash", finalAction: "hold", stages: [] },
    { id: "s2", startedAt: "2026-12-27T00:01:00Z", symbol: "btcusdt", trigger: "auto", providerUsed: "gemini", modelUsed: "flash", finalAction: "hold", stages: [] },
    { id: "s3", startedAt: "2026-12-27T00:02:00Z", symbol: "BTCUSDT", trigger: "auto", providerUsed: "gemini", modelUsed: "flash", finalAction: "executed", stages: [] },
    { id: "s4", startedAt: "2026-12-27T00:03:00Z", symbol: "ETHUSDT", trigger: "pulse", providerUsed: "gemini", modelUsed: "flash", finalAction: "proposed", stages: [] },
    { id: "s5", startedAt: "2026-12-27T00:04:00Z", symbol: "GLOBAL", trigger: "manual", providerUsed: "gemini", modelUsed: "flash", finalAction: "hold", stages: [] },
  ]);
  const unmapped = computeAgentSymbolFocus([
    { id: "u1", startedAt: "2026-12-27T00:05:00Z", symbol: "", trigger: "manual", providerUsed: "gemini", modelUsed: "flash", finalAction: "hold", stages: [] },
  ]);
  const empty = computeAgentSymbolFocus([]);
  if (
    conc.tier !== "concentrated" ||
    conc.topSymbol !== "BTCUSDT" ||
    Math.abs(conc.topSharePct - 60) > 1e-6 ||
    conc.distinctSymbols !== 2 ||
    conc.unmappedRuns !== 1 ||
    conc.bestYieldSymbol !== "ETHUSDT" ||
    Math.abs(conc.bestYieldPct - 100) > 1e-6 ||
    unmapped.tier !== "unmapped" ||
    empty.tier !== "empty"
  ) {
    throw new Error(
      `Unexpected SymFocusUX: conc=${JSON.stringify(conc)} unmapped=${JSON.stringify(unmapped)} empty=${JSON.stringify(empty)}`,
    );
  }
  return `conc=BTCUSDT(60%,2sym,1glob) best=ETHUSDT(100%) unmapped=ok empty=ok`;
}

export async function runOutcomeAuditUXCheck(): Promise<string> {
  const dead = computeAgentOutcomeAudit([
    { id: "d1", startedAt: "2026-12-27T00:00:00Z", symbol: "BTCUSDT", trigger: "auto", providerUsed: "g", modelUsed: "f", finalAction: "hold", stages: [] },
    { id: "d2", startedAt: "2026-12-27T00:01:00Z", symbol: "BTCUSDT", trigger: "auto", providerUsed: "g", modelUsed: "f", finalAction: "hold", stages: [] },
    { id: "d3", startedAt: "2026-12-27T00:02:00Z", symbol: "BTCUSDT", trigger: "auto", providerUsed: "g", modelUsed: "f", finalAction: "hold", stages: [] },
    { id: "d4", startedAt: "2026-12-27T00:03:00Z", symbol: "BTCUSDT", trigger: "auto", providerUsed: "g", modelUsed: "f", finalAction: "executed", stages: [] },
  ]);
  const err = computeAgentOutcomeAudit([
    { id: "e1", startedAt: "2026-12-27T00:00:00Z", symbol: "BTCUSDT", trigger: "auto", providerUsed: "g", modelUsed: "f", finalAction: "error", stages: [] },
    { id: "e2", startedAt: "2026-12-27T00:01:00Z", symbol: "BTCUSDT", trigger: "auto", providerUsed: "g", modelUsed: "f", finalAction: "executed", stages: [] },
    { id: "e3", startedAt: "2026-12-27T00:02:00Z", symbol: "BTCUSDT", trigger: "auto", providerUsed: "g", modelUsed: "f", finalAction: "proposed", stages: [] },
    { id: "e4", startedAt: "2026-12-27T00:03:00Z", symbol: "BTCUSDT", trigger: "auto", providerUsed: "g", modelUsed: "f", finalAction: "hold", stages: [] },
  ]);
  const empty = computeAgentOutcomeAudit([]);
  if (
    dead.tier !== "dead_loop" ||
    Math.abs(dead.holdSharePct - 75) > 1e-6 ||
    err.tier !== "error_spike" ||
    Math.abs(err.errorSharePct - 25) > 1e-6 ||
    Math.abs(err.activeSharePct - 50) > 1e-6 ||
    empty.tier !== "empty"
  ) {
    throw new Error(`Unexpected OutcomeAuditUX: dead=${JSON.stringify(dead)} err=${JSON.stringify(err)} e=${JSON.stringify(empty)}`);
  }
  return `deadLoop=75%hold errSpike=25%err active=50% empty=ok`;
}
