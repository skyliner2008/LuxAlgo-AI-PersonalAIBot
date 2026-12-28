/**
 * 4-Agent live guardrail audit & isolated `AgentsE2E` suite extracted from
 * `scripts/loop-engineering-qa.ts` (Cycle 400):
 *  - `Agents`: Live Guardrail Schema & Zero-Dust Journal Audit
 *  - `AgentsE2E`: Risk-Sizing ($5K cap), Duplicate-Stacking, Round-Trip Zero-Dust,
 *    and OCO Bracket Leg Modify / Single-Leg Cancel
 */

type CheckFn = (category: string, name: string, fn: () => Promise<string>) => Promise<void>;
type GetJsonFn = <T = Record<string, unknown>>(path: string, timeoutMs?: number) => Promise<T>;
type AppJsonFn = <T>(path: string, init?: RequestInit) => Promise<T>;
type RequestApp = { request: (path: string, init?: RequestInit) => Response | Promise<Response> };

type RunCycleResp = {
  ok: boolean;
  run: {
    finalAction: string;
    stages: Array<{
      role: string;
      status: string;
      summary: string;
      data?: {
        riskApproved?: boolean;
        proposedQty?: number;
        proposedNotionalUsd?: number;
        maxPosNotional?: number | null;
        estimatedStopLossUsd?: number;
        reasons?: string[];
      };
    }>;
  };
};

export async function runLiveGuardrailZeroDustAudit(getJson: GetJsonFn): Promise<string> {
  const snap = await getJson<{
    ok?: boolean;
    guardrails?: { maxPositionSize?: { notional?: number; quantity?: number }; unlimitedPositionSize?: boolean };
    positions?: Array<{ symbol: string; quantity: number; marketValue?: number }>;
  }>("/api/execution/snapshot");
  if (!snap.guardrails || (!snap.guardrails.unlimitedPositionSize && !snap.guardrails.maxPositionSize)) {
    throw new Error("Missing top-level snapshot.guardrails.maxPositionSize contract");
  }
  const ov = await getJson<{
    ok?: boolean;
    metrics?: { openTrades?: number; closedTrades?: number };
    trades?: Array<{ symbol: string; quantity: number; status?: string }>;
  }>("/api/journal/overview");
  const dustTrades = (ov.trades ?? []).filter((t) => Math.abs(t.quantity) <= 1e-6);
  if (dustTrades.length > 0) {
    throw new Error(`Found ${dustTrades.length} dust trade(s) <= 1e-6 in live Journal`);
  }
  const cap = snap.guardrails.maxPositionSize?.notional;
  const oversizedPositions =
    cap && !snap.guardrails.unlimitedPositionSize
      ? (snap.positions ?? []).filter((p) => Math.abs(p.marketValue ?? 0) > cap)
      : [];
  return `maxNotionalCap=$${cap ?? "unlimited"} positions=${snap.positions?.length ?? 0} oversizedLegacy=${oversizedPositions.length} zeroDustJournal=true (closed=${ov.metrics?.closedTrades ?? 0})`;
}

export async function runAgentsE2eAuditSuite(check: CheckFn, qaApp: RequestApp, appJson: AppJsonFn): Promise<void> {
  let openedQty = 0;

  await check("AgentsE2E", "POST /api/agents/run-cycle Risk-Sizing Compliance ($5K Cap)", async () => {
    const resp = await appJson<RunCycleResp>("/agents/run-cycle", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ symbol: "BTCUSDT", trigger: "qa-e2e-sizing" }),
    });
    const riskStage = resp.run.stages.find((s) => s.role === "risk-officer");
    const qty = riskStage?.data?.proposedQty ?? 0;
    const notional = riskStage?.data?.proposedNotionalUsd ?? 0;
    const maxCap = riskStage?.data?.maxPosNotional;
    const estRisk = riskStage?.data?.estimatedStopLossUsd ?? 0;
    if (resp.run.finalAction !== "executed") {
      throw new Error(`Expected executed under $5K cap, got ${resp.run.finalAction}: ${riskStage?.summary}`);
    }
    if (maxCap !== 5_000) {
      throw new Error(`Risk Officer did not read top-level guardrails.maxPositionSize.notional=5000 (got ${String(maxCap)})`);
    }
    if (qty <= 0 || notional > 5_000) {
      throw new Error(`Proposed notional $${notional} (qty=${qty}) breached $5,000 cap`);
    }
    if (estRisk > 750.05) {
      throw new Error(`Estimated stop risk $${estRisk} exceeded 0.75% budget ($750)`);
    }
    const snap = await appJson<{ positions: Array<{ symbol: string; quantity: number; marketValue: number }> }>("/execution/snapshot");
    const btc = snap.positions.find((p) => p.symbol === "BTCUSDT");
    if (!btc || Math.abs(btc.quantity - qty) > 1e-6 || Math.abs(btc.marketValue) > 5_000) {
      throw new Error(`Executed position mismatch: ${JSON.stringify(btc)} vs proposed qty=${qty}`);
    }
    openedQty = btc.quantity;
    return `executed qty=${qty} notional=$${notional} (cap=$${maxCap}, risk=$${estRisk.toFixed(2)})`;
  });

  await check("AgentsE2E", "POST /api/agents/run-cycle Duplicate-Position Stacking Guard", async () => {
    if (openedQty <= 0) throw new Error("Skipped because opening trade did not execute");
    const resp = await appJson<RunCycleResp>("/agents/run-cycle", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ symbol: "BTCUSDT", trigger: "qa-e2e-dedupe-pos" }),
    });
    const riskStage = resp.run.stages.find((s) => s.role === "risk-officer");
    const reasons = (riskStage?.data?.reasons ?? []).join(" | ");
    if (resp.run.finalAction !== "blocked" || riskStage?.status !== "blocked") {
      throw new Error(`Expected blocked on duplicate LONG, got ${resp.run.finalAction} (${riskStage?.summary})`);
    }
    if (!/duplicate position stacking/i.test(reasons)) {
      throw new Error(`Block reason did not cite duplicate position stacking: ${reasons}`);
    }
    const snap = await appJson<{ positions: Array<{ symbol: string; quantity: number }> }>("/execution/snapshot");
    const btc = snap.positions.find((p) => p.symbol === "BTCUSDT");
    if (!btc || Math.abs(btc.quantity - openedQty) > 1e-6) {
      throw new Error(`Position quantity changed after blocked run: ${btc?.quantity} vs ${openedQty}`);
    }
    return `blocked 2nd LONG deterministically; position held steady at ${btc.quantity} BTC`;
  });

  await check("AgentsE2E", "Open+Close Round-Trip Zero-Dust Journal & Tiny-Cap Block", async () => {
    if (openedQty <= 0) throw new Error("Skipped because opening trade did not execute");
    const closeResp = await appJson<{ ok: boolean }>("/execution/order", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "close", symbol: "BTCUSDT", price: 50_500 }),
    });
    if (!closeResp.ok) throw new Error("Close order returned ok=false");

    const snap = await appJson<{
      positions: Array<{ symbol: string; quantity: number }>;
      openOrders: Array<{ id: string; clientOrderId?: string }>;
    }>("/execution/snapshot");
    if (snap.positions.length !== 0) {
      throw new Error(`Expected 0 open positions after close, found ${JSON.stringify(snap.positions)}`);
    }

    const ov = await appJson<{
      metrics: { closedTrades: number; openTrades: number; wins: number; netPnl: number };
      trades: Array<{ symbol: string; quantity: number; status?: string; netPnl?: number }>;
    }>("/journal/overview");
    const dust = ov.trades.filter((t) => Math.abs(t.quantity) <= 1e-6);
    if (dust.length > 0 || ov.metrics.openTrades !== 0 || ov.metrics.closedTrades !== 1 || ov.metrics.wins !== 1) {
      throw new Error(`Unexpected Journal state after round-trip: ${JSON.stringify(ov.metrics)} dust=${dust.length}`);
    }

    // Tiny $4 notional cap leaves < 0.0001 BTC ($5 min lot at 4dp), so Risk Officer must block cleanly instead of forcing an oversized order
    await appJson("/execution/guardrails", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ maxPositionNotional: 4, unlimitedPositionSize: false }),
    });
    const tinyResp = await appJson<RunCycleResp>("/agents/run-cycle", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ symbol: "BTCUSDT", trigger: "qa-e2e-tiny-cap" }),
    });
    const tinyRisk = tinyResp.run.stages.find((s) => s.role === "risk-officer");
    if (tinyResp.run.finalAction !== "blocked" || (tinyRisk?.data?.proposedQty ?? -1) !== 0) {
      throw new Error(`Expected blocked (qty=0) under $4 cap, got ${tinyResp.run.finalAction} (stage=${JSON.stringify(tinyRisk?.data)} summary=${tinyRisk?.summary})`);
    }

    return `closed=1 open=0 wins=1 netPnl=$${ov.metrics.netPnl.toFixed(2)} dust=0 openBracketLegsLeft=${snap.openOrders.length} tinyCapBlocked=true`;
  });

  await check("AgentsE2E", "OCO Bracket Leg Modify & Single-Leg Cancel (PATCH/DELETE /api/execution/orders/:id)", async () => {
    await appJson("/execution/guardrails", {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ maxPositionNotional: 10_000, unlimitedPositionSize: false }),
    });
    const openResp = await appJson<{ ok: boolean }>("/execution/order", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        action: "buy",
        symbol: "BTCUSDT",
        notional: 5_000,
        takeProfit: 55_000,
        stopLoss: 47_500,
        price: 50_000,
      }),
    });
    if (!openResp.ok) throw new Error("Failed to open BTCUSDT with OCO bracket");

    const s1 = await appJson<{
      openOrders: Array<{ id: string; clientOrderId?: string; limitPrice?: number; stopPrice?: number }>;
    }>("/execution/snapshot");
    const tpLeg = s1.openOrders.find((o) => o.clientOrderId?.endsWith(":tp"));
    const slLeg = s1.openOrders.find((o) => o.clientOrderId?.endsWith(":sl"));
    if (!tpLeg || !slLeg) throw new Error(`Expected both TP and SL bracket legs, got ${JSON.stringify(s1.openOrders)}`);

    const modResp = await appJson<{ ok: boolean; order: { limitPrice?: number } }>(`/execution/orders/${encodeURIComponent(tpLeg.id)}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ limitPrice: 56_500 }),
    });
    if (!modResp.ok || modResp.order.limitPrice !== 56_500) {
      throw new Error(`Expected modified TP limitPrice=56500, got ${JSON.stringify(modResp)}`);
    }

    const badRes = await qaApp.request(`/execution/orders/${encodeURIComponent(tpLeg.id)}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ limitPrice: -100 }),
    });
    if (badRes.status !== 400) throw new Error(`Expected HTTP 400 on negative limitPrice, got ${badRes.status}`);

    await appJson(`/execution/orders/${encodeURIComponent(tpLeg.id)}`, { method: "DELETE" });
    const s2 = await appJson<{
      openOrders: Array<{ id: string; clientOrderId?: string }>;
    }>("/execution/snapshot");
    if (s2.openOrders.length !== 1 || s2.openOrders[0]!.id !== slLeg.id) {
      throw new Error(`Expected only SL leg to remain open after canceling TP, got ${JSON.stringify(s2.openOrders)}`);
    }

    await appJson("/execution/order", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ action: "close", symbol: "BTCUSDT", price: 50_000 }),
    });
    const s3 = await appJson<{ openOrders: unknown[]; positions: unknown[] }>("/execution/snapshot");
    if (s3.positions.length !== 0 || s3.openOrders.length !== 0) {
      throw new Error(`Expected clean close with 0 positions & 0 legs, got pos=${s3.positions.length} legs=${s3.openOrders.length}`);
    }
    return "tpModified=56500 badPatch=HTTP400 slKeptAfterTpCancel=true closedClean=true";
  });
}
