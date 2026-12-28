/**
 * Risk & Agents UX audit checks — part 2 (extracted from `risk-agents-ux-audit.ts`,
 * Wave 77, Cycle 448): 11 pure client-helper checks covering Conversion Funnel, Kelly Sizing,
 * Consensus Sync, Ruin Tail, Token Eff, Risk Slope/Frontier/PF-Floor, Trigger Yield, Symbol Focus, Outcome Audit.
 */
import { computeAgentTokenEfficiency } from "../../apps/terminal/web/src/agentTokenEfficiency.js";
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
