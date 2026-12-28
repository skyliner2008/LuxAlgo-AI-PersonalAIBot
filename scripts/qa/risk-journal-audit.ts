/**
 * Risk & Journal audit checks extracted from `scripts/loop-engineering-qa.ts`
 * (Wave 69, Cycle 404):
 *  - `Risk`: Risk State & Pre-Trade Check, Prop-Firm Monte Carlo Simulation (200 paths)
 *  - `Journal`: Journal Overview & Edge Score v2
 *  - `JournalE2E`: CSV Export -> Import Round-Trip & Dedup, Edge Score v2 Stability
 */
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { JournalEngineService } from "../../packages/engines/journal/src/index.js";
import { KernelEventBus } from "../../packages/shared/src/index.js";

type GetJsonFn = <T = Record<string, unknown>>(path: string, timeoutMs?: number) => Promise<T>;
type PostJsonFn = <T = Record<string, unknown>>(path: string, body: unknown) => Promise<T>;
type RequestApp = { request: (path: string, init?: RequestInit) => Response | Promise<Response> };

export async function runRiskStateCheck(getJson: GetJsonFn): Promise<string> {
  const st = await getJson<{ ok?: boolean; hud?: { dailyHeadroom?: number; maxHeadroom?: number } }>("/api/risk/state");
  if (!st.hud) throw new Error("Missing risk.hud");
  return `dailyHeadroom=$${st.hud.dailyHeadroom} maxHeadroom=$${st.hud.maxHeadroom}`;
}

export async function runRiskMonteCarloAudit(postJson: PostJsonFn): Promise<string> {
  const mc = await postJson<{
    ok?: boolean;
    result?: {
      perAttempt?: { passProbability?: number };
      funded?: {
        blownProbability?: number;
        horizonTradingDays?: number;
        payoutProbability?: number;
        avgPayoutEvents?: number;
      };
      ev?: { evTotal?: number };
    };
  }>("/api/risk/simulate", {
    paths: 200,
    winRate: 0.55,
    avgWinR: 1.8,
    avgLossR: 1.0,
  });
  if (!mc.ok || !mc.result) throw new Error("Monte Carlo returned ok=false");
  const passProb = mc.result.perAttempt?.passProbability;
  const blownProb = mc.result.funded?.blownProbability;
  const payoutProb = mc.result.funded?.payoutProbability;
  const avgPayouts = mc.result.funded?.avgPayoutEvents;
  const horizonDays = mc.result.funded?.horizonTradingDays;
  const evTotal = mc.result.ev?.evTotal;
  if (typeof passProb !== "number" || !Number.isFinite(passProb) || passProb < 0 || passProb > 1) {
    throw new Error(`Expected finite perAttempt.passProbability in [0,1], got ${String(passProb)}`);
  }
  if (typeof blownProb !== "number" || !Number.isFinite(blownProb) || blownProb < 0 || blownProb > 1) {
    throw new Error(`Expected finite funded.blownProbability in [0,1], got ${String(blownProb)}`);
  }
  if (
    typeof horizonDays !== "number" ||
    horizonDays <= 0 ||
    typeof payoutProb !== "number" ||
    !Number.isFinite(payoutProb) ||
    payoutProb < 0 ||
    payoutProb > 1 ||
    typeof avgPayouts !== "number" ||
    !Number.isFinite(avgPayouts)
  ) {
    throw new Error(`Invalid funded stats: ${JSON.stringify(mc.result.funded)}`);
  }
  return `passProb=${(passProb * 100).toFixed(1)}% blownProb=${(blownProb * 100).toFixed(1)}% payoutProb=${(payoutProb * 100).toFixed(1)}% avgPayouts=${avgPayouts.toFixed(1)}x horizon=${horizonDays}d ev=$${Math.round(evTotal ?? 0)}`;
}

export async function runJournalOverviewCheck(getJson: GetJsonFn): Promise<string> {
  const d = await getJson<{ ok?: boolean; metrics?: { totalTrades?: number }; edgeScore?: { score?: number | null } }>("/api/journal/overview");
  return `trades=${d.metrics?.totalTrades ?? 0} edgeScore=${d.edgeScore?.score ?? "unlocking"}`;
}

export async function runJournalCsvRoundTripAudit(tempRoot: string, qaApp: RequestApp): Promise<string> {
  const bus = new KernelEventBus();
  const srcDir = mkdtempSync(join(tempRoot, "jrn-src-"));
  const dstDir = mkdtempSync(join(tempRoot, "jrn-dst-"));
  const src = new JournalEngineService({ dataDir: srcDir, bus, initialBalance: 100_000 });
  const dst = new JournalEngineService({ dataDir: dstDir, bus, initialBalance: 100_000 });
  try {
    // Seed multi-asset fills incl. 2 identical partial fills at the exact same millisecond,
    // exchange-prefixed OANDA:XAUUSD, and 5dp EURUSD short trade
    src.recordFill({ id: "rt-1", accountId: "paper-sim", symbol: "BTCUSDT", side: "buy", quantity: 0.0125, price: 50_000.5, fee: 0.25, executedAt: "2026-12-20T10:15:30.123Z", assetClass: "crypto" });
    src.recordFill({ id: "rt-2", accountId: "paper-sim", symbol: "BTCUSDT", side: "buy", quantity: 0.0125, price: 50_000.5, fee: 0.25, executedAt: "2026-12-20T10:15:30.123Z", assetClass: "crypto" });
    src.recordFill({ id: "rt-3", accountId: "paper-sim", symbol: "BTCUSDT", side: "sell", quantity: 0.025, price: 51_000.5, fee: 0.5, executedAt: "2026-12-20T11:20:45.456Z", assetClass: "crypto" });
    src.recordFill({ id: "rt-4", accountId: "paper-sim", symbol: "OANDA:XAUUSD", side: "buy", quantity: 1, price: 2_650.25, fee: 1.5, executedAt: "2026-12-21T08:00:00.000Z", assetClass: "cfd" });
    src.recordFill({ id: "rt-5", accountId: "paper-sim", symbol: "OANDA:XAUUSD", side: "sell", quantity: 1, price: 2_670.25, fee: 1.5, executedAt: "2026-12-21T09:00:00.500Z", assetClass: "cfd" });
    src.recordFill({ id: "rt-6", accountId: "paper-sim", symbol: "EURUSD", side: "sell", quantity: 10_000, price: 1.07255, fee: 0.7, executedAt: "2026-12-22T14:05:10.789Z", assetClass: "forex" });
    src.recordFill({ id: "rt-7", accountId: "paper-sim", symbol: "EURUSD", side: "buy", quantity: 10_000, price: 1.07055, fee: 0.7, executedAt: "2026-12-22T16:10:20.001Z", assetClass: "forex" });

    // Verify HTTP GET /journal/export.csv endpoint contract on qaApp
    const httpCsvRes = await qaApp.request("/journal/export.csv");
    const ct = httpCsvRes.headers.get("content-type") ?? "";
    const cd = httpCsvRes.headers.get("content-disposition") ?? "";
    const httpCsvText = await httpCsvRes.text();
    if (httpCsvRes.status !== 200 || !ct.includes("text/csv") || !cd.includes("attachment") || !httpCsvText.startsWith("Date,Time,Symbol,Quantity,Price,Side,Commission")) {
      throw new Error(`Unexpected /journal/export.csv response: status=${httpCsvRes.status} ct=${ct} cd=${cd} head=${httpCsvText.slice(0, 80)}`);
    }

    const exportedCsv = src.exportCsv();
    const emptyRep = dst.importStatement("   \n  ", "qa-rt");
    if (emptyRep.insertedCount !== 0 || emptyRep.errors.length === 0) {
      throw new Error(`Expected empty CSV rejection, got ${JSON.stringify(emptyRep)}`);
    }

    const first = dst.importStatement(exportedCsv, "qa-rt");
    if (first.formatId !== "tradervue" || first.parsedCount !== 7 || first.insertedCount !== 7 || first.duplicateCount !== 0) {
      throw new Error(`First CSV import mismatch: ${JSON.stringify(first)}`);
    }

    // Re-importing the exact same CSV MUST insert 0 rows and skip all 7 duplicates
    const second = dst.importStatement(exportedCsv, "qa-rt");
    if (second.insertedCount !== 0 || second.duplicateCount !== 7) {
      throw new Error(`Re-import created duplicates! ${JSON.stringify(second)}`);
    }

    const srcOv = src.getOverview();
    const dstOv = dst.getOverview();
    const hasXau = dstOv.trades.some((t) => t.symbol === "OANDA:XAUUSD");
    const msMatch = dstOv.trades.some((t) => t.openedAt === "2026-12-20T10:15:30.123Z");
    if (
      dstOv.executionCount !== srcOv.executionCount ||
      dstOv.metrics.closedTrades !== srcOv.metrics.closedTrades ||
      Math.abs(dstOv.metrics.netPnl - srcOv.metrics.netPnl) > 1e-6 ||
      Math.abs(dstOv.metrics.fees - srcOv.metrics.fees) > 1e-6 ||
      !hasXau ||
      !msMatch
    ) {
      throw new Error(
        `Round-trip parity mismatch: src=(exec=${srcOv.executionCount},closed=${srcOv.metrics.closedTrades},net=${srcOv.metrics.netPnl},fees=${srcOv.metrics.fees}) dst=(exec=${dstOv.executionCount},closed=${dstOv.metrics.closedTrades},net=${dstOv.metrics.netPnl},fees=${dstOv.metrics.fees},xau=${hasXau},ms=${msMatch})`,
      );
    }
    return `fmt=${first.formatId} fills=7/7 reimportDupes=${second.duplicateCount} netPnl=$${dstOv.metrics.netPnl.toFixed(2)} xauPrefix=ok msPrecision=ok`;
  } finally {
    src.close();
    dst.close();
  }
}

export async function runJournalEdgeScoreStabilityAudit(tempRoot: string): Promise<string> {
  const bus = new KernelEventBus();
  const assertFiniteEdge = (label: string, ov: ReturnType<JournalEngineService["getOverview"]>) => {
    const comps = Object.values(ov.edgeScore.components);
    if (comps.some((v) => !Number.isFinite(v) || v < 0 || v > 100)) {
      throw new Error(`[${label}] Non-finite/out-of-range Edge components: ${JSON.stringify(ov.edgeScore.components)}`);
    }
    if (ov.edgeScore.score !== null && (!Number.isFinite(ov.edgeScore.score) || ov.edgeScore.score < 0 || ov.edgeScore.score > 100)) {
      throw new Error(`[${label}] Invalid Edge score: ${ov.edgeScore.score}`);
    }
    if (!Number.isFinite(ov.metrics.netPnl) || !Number.isFinite(ov.metrics.maxDrawdown)) {
      throw new Error(`[${label}] Non-finite metrics: ${JSON.stringify(ov.metrics)}`);
    }
  };

  const seedScenario = (tag: string, deltas: number[]) => {
    const dir = mkdtempSync(join(tempRoot, `jrn-${tag}-`));
    const jrn = new JournalEngineService({ dataDir: dir, bus, initialBalance: 100_000 });
    try {
      deltas.forEach((d, idx) => {
        const day = String(10 + idx).padStart(2, "0");
        jrn.recordFill({ id: `${tag}-o-${idx}`, accountId: "sim", symbol: "SPY", side: "buy", quantity: 10, price: 100, fee: 0, executedAt: `2026-12-${day}T10:00:00.000Z`, assetClass: "equity" });
        jrn.recordFill({ id: `${tag}-c-${idx}`, accountId: "sim", symbol: "SPY", side: "sell", quantity: 10, price: 100 + d, fee: 0, executedAt: `2026-12-${day}T11:00:00.000Z`, assetClass: "equity" });
      });
      return jrn.getOverview();
    } finally {
      jrn.close();
    }
  };

  const zero = seedScenario("zero", []);
  assertFiniteEdge("zero", zero);
  if (zero.edgeScore.score !== null || zero.metrics.winRate !== null || zero.metrics.profitFactor !== null || zero.metrics.profitFactorIsInfinite) {
    throw new Error(`Unexpected 0-trade state: ${JSON.stringify({ m: zero.metrics, e: zero.edgeScore })}`);
  }

  const wins = seedScenario("wins", [5, 5, 5, 5, 5]);
  assertFiniteEdge("wins", wins);
  if (wins.metrics.winRate !== 1 || !wins.metrics.profitFactorIsInfinite || wins.metrics.profitFactor !== null || wins.edgeScore.score === null) {
    throw new Error(`Unexpected 100%-win state: ${JSON.stringify({ m: wins.metrics, e: wins.edgeScore })}`);
  }

  const losses = seedScenario("losses", [-5, -5, -5, -5, -5]);
  assertFiniteEdge("losses", losses);
  if (losses.metrics.winRate !== 0 || losses.metrics.profitFactor !== 0 || losses.metrics.profitFactorIsInfinite || losses.edgeScore.score === null) {
    throw new Error(`Unexpected 100%-loss state: ${JSON.stringify({ m: losses.metrics, e: losses.edgeScore })}`);
  }

  const even = seedScenario("even", [0, 0, 0, 0, 0]);
  assertFiniteEdge("even", even);
  if (even.metrics.winRate !== 0 || even.metrics.netPnl !== 0 || even.metrics.profitFactor !== null || even.metrics.profitFactorIsInfinite || even.edgeScore.score === null) {
    throw new Error(`Unexpected breakeven state: ${JSON.stringify({ m: even.metrics, e: even.edgeScore })}`);
  }

  return `zero=null wins=${wins.edgeScore.score}(infPF) losses=${losses.edgeScore.score}(pf=0) even=${even.edgeScore.score}(ddNeutral=50)`;
}
