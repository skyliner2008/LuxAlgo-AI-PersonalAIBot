/**
 * 360° Market Intelligence & Edge-Stats audit checks extracted from
 * `scripts/loop-engineering-qa.ts` (Wave 69, Cycle 404):
 *  - `Intel360`: Unified /api/intel/summary (Edge + Whale + Trackers + TV)
 *  - `EdgeStats`: Run Preset Query (gap-fill on SPY)
 *  - `IntelE2E`: Partial-Failure Resilience & /intel/edge Validation
 */
import type { LuxAlgoKernel } from "../../apps/terminal/server/kernel.js";

type GetJsonFn = <T = Record<string, unknown>>(path: string, timeoutMs?: number) => Promise<T>;
type PostJsonFn = <T = Record<string, unknown>>(path: string, body: unknown) => Promise<T>;
type RequestApp = { request: (path: string, init?: RequestInit) => Response | Promise<Response> };

export async function runIntelSummaryAudit(getJson: GetJsonFn): Promise<string> {
  const d = await getJson<{
    ok?: boolean;
    edgeStats?: { snapshot?: { edges?: unknown[] }; presets?: unknown[] };
    whale?: { resolvedUnderlying?: string; topEvents?: unknown[]; gex?: { totalGex?: number } };
    trackers?: { congress?: unknown[]; insiders?: unknown[]; fed?: unknown[] };
    tradingviewTa?: { close?: number } | null;
  }>("/api/intel/summary?symbol=AAPL");
  if (!d.ok) throw new Error("intel/summary ok=false");
  return `edges=${d.edgeStats?.snapshot?.edges?.length ?? 0} presets=${d.edgeStats?.presets?.length ?? 0} whales=${d.whale?.topEvents?.length ?? 0} trackers=${(d.trackers?.congress?.length ?? 0) + (d.trackers?.insiders?.length ?? 0)}`;
}

export async function runEdgeStatsPresetAudit(postJson: PostJsonFn): Promise<string> {
  const d = await postJson<{
    ok?: boolean;
    result?: { n?: number; successes?: number; estimate?: number; ci95?: [number, number] };
  }>("/api/intel/edge/preset", {
    presetId: "gap-fill",
    symbol: "SPY",
  });
  if (!d.ok || !d.result) throw new Error("edge preset failed");
  const { n, successes, estimate } = d.result;
  if (typeof n !== "number" || n <= 0) throw new Error(`Expected n > 0, got ${String(n)}`);
  if (typeof estimate !== "number" || !Number.isFinite(estimate) || estimate < 0 || estimate > 1) {
    throw new Error(`Expected finite estimate in [0,1], got ${String(estimate)}`);
  }
  return `n=${n} successes=${successes ?? "?"} estimate=${(estimate * 100).toFixed(1)}%`;
}

export async function runIntelPartialOutageAudit(tempKernel: LuxAlgoKernel, qaApp: RequestApp): Promise<string> {
  const origTrackers = tempKernel.trackers.getSummaryForSymbol.bind(tempKernel.trackers);
  const origWhale = tempKernel.whale.getSummaryForSymbol.bind(tempKernel.whale);
  tempKernel.trackers.getSummaryForSymbol = async () => {
    throw new Error("simulated tracker outage");
  };
  tempKernel.whale.getSummaryForSymbol = () => {
    throw new Error("simulated whale outage");
  };
  try {
    const res = await qaApp.request("/intel/summary?symbol=OANDA:XAUUSD");
    if (res.status !== 200) {
      throw new Error(`Expected graceful HTTP 200 on partial intel failure, got ${res.status}`);
    }
    const body = (await res.json()) as {
      ok?: boolean;
      fetchedAt?: string;
      health?: { trackers?: { ok?: boolean }; whale?: { ok?: boolean }; edgeStats?: { ok?: boolean } };
      whale?: { topEvents?: unknown[] };
      trackers?: { congress?: unknown[]; insiders?: unknown[]; contracts?: unknown[]; fed?: unknown[] };
    };
    if (
      !body.ok ||
      !body.fetchedAt ||
      Number.isNaN(Date.parse(body.fetchedAt)) ||
      body.health?.trackers?.ok !== false ||
      body.health?.whale?.ok !== false ||
      !Array.isArray(body.whale?.topEvents) ||
      !Array.isArray(body.trackers?.congress) ||
      !Array.isArray(body.trackers?.fed)
    ) {
      throw new Error(`Unexpected degraded /intel/summary schema: ${JSON.stringify(body)}`);
    }
  } finally {
    tempKernel.trackers.getSummaryForSymbol = origTrackers;
    tempKernel.whale.getSummaryForSymbol = origWhale;
  }

  const badDsl = await qaApp.request("/intel/edge/query", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ symbol: "SPY", dsl: "   " }),
  });
  const badPreset = await qaApp.request("/intel/edge/preset", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ symbol: "SPY", presetId: "" }),
  });
  if (badDsl.status !== 400 || badPreset.status !== 400) {
    throw new Error(`Expected HTTP 400 on empty DSL/presetId, got dsl=${badDsl.status} preset=${badPreset.status}`);
  }
  return "partialOutage=HTTP200 healthFlags=ok safeArrays=ok emptyDsl=HTTP400 emptyPreset=HTTP400";
}
