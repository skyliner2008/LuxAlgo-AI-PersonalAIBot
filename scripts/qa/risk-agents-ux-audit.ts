/**
 * Risk & Agents UX audit checks — part 1 (split Wave 77, Cycle 448):
 * 8 pure client-helper checks covering Token Efficiency, Pulse Calibration/Cadence,
 * Risk Asymmetry/ETA/Floor-Cushion, Tool Reliability, and Latency Quality.
 */
import { aggregateToolCallAudit } from "../../apps/terminal/web/src/toolCallAudit.js";
import { computeAgentTokenEfficiency, formatTokensCompact } from "../../apps/terminal/web/src/agentTokenEfficiency.js";
import { computePulseCalibration } from "../../apps/terminal/web/src/agentPulseCalibration.js";
import { computeRiskAsymmetryRatio, formatAsymmetryRatio } from "../../apps/terminal/web/src/riskAsymmetryRatio.js";
import { computeRiskTargetEta } from "../../apps/terminal/web/src/riskTargetEta.js";
import { evaluatePulseCadence, formatSecondsCompact } from "../../apps/terminal/web/src/agentPulseCadence.js";
import { evaluateToolReliability } from "../../apps/terminal/web/src/agentToolReliability.js";
import { computeRiskFloorCushion } from "../../apps/terminal/web/src/riskFloorCushion.js";
import { evaluateLatencyQuality } from "../../apps/terminal/web/src/agentLatencyQuality.js";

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
