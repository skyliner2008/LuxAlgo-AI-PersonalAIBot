import type { AgentRunLike } from "./agentTrace.js";

export type TriggerBucketId = "manual" | "schedule" | "pulse" | "webhook" | "other";
export type TriggerMixTier = "auto_led" | "manual_led" | "balanced" | "empty";

export interface TriggerYieldBucket {
  id: TriggerBucketId;
  runs: number;
  actionable: number;
  executed: number;
  actionableYieldPct: number;
  execRatePct: number;
}

export interface AgentTriggerYieldSummary {
  totalRuns: number;
  manualRuns: number;
  autoRuns: number;
  autoSharePct: number;
  actionableTotal: number;
  executedTotal: number;
  buckets: TriggerYieldBucket[];
  bestYieldBucketId: TriggerBucketId | null;
  tier: TriggerMixTier;
}

export function classifyAgentTrigger(raw: string | null | undefined): TriggerBucketId {
  const s = typeof raw === "string" ? raw.trim().toLowerCase() : "";
  if (!s) return "other";
  if (s.includes("manual") || s.includes("user") || s.includes("chat") || s.includes("ui")) {
    return "manual";
  }
  if (s.includes("pulse") || s.includes("live") || s.includes("stream") || s.includes("tick")) {
    return "pulse";
  }
  if (s.includes("webhook") || s.includes("alert") || s.includes("pine") || s.includes("signal") || s.includes("tv")) {
    return "webhook";
  }
  if (s.includes("auto") || s.includes("sched") || s.includes("cron") || s.includes("timer") || s.includes("loop") || s.includes("interval")) {
    return "schedule";
  }
  return "other";
}

function isExecutedAction(action: string | null | undefined): boolean {
  return (action ?? "").trim().toLowerCase() === "executed";
}

function isActionableAction(action: string | null | undefined): boolean {
  const a = (action ?? "").trim().toLowerCase();
  return a === "executed" || a === "proposed" || a === "blocked";
}

/**
 * Pure TS trigger-source yield & manual-vs-auto ratio audit for `AgentsTab`.
 * Compares run volume, actionable yield (`executed/proposed/blocked`), and
 * execution rate across `manual`, `schedule`, `pulse`, `webhook`, and `other`.
 */
export function computeAgentTriggerYield(
  runs: readonly AgentRunLike[] | null | undefined,
): AgentTriggerYieldSummary {
  const safeRuns = Array.isArray(runs) ? runs.filter((r) => !!r) : [];
  if (safeRuns.length === 0) {
    return {
      totalRuns: 0,
      manualRuns: 0,
      autoRuns: 0,
      autoSharePct: 0,
      actionableTotal: 0,
      executedTotal: 0,
      buckets: [],
      bestYieldBucketId: null,
      tier: "empty",
    };
  }

  const order: TriggerBucketId[] = ["manual", "schedule", "pulse", "webhook", "other"];
  const acc = new Map<TriggerBucketId, { runs: number; actionable: number; executed: number }>(
    order.map((id) => [id, { runs: 0, actionable: 0, executed: 0 }]),
  );

  let actionableTotal = 0;
  let executedTotal = 0;

  for (const run of safeRuns) {
    const id = classifyAgentTrigger(run.trigger);
    const slot = acc.get(id)!;
    slot.runs += 1;
    if (isActionableAction(run.finalAction)) {
      slot.actionable += 1;
      actionableTotal += 1;
    }
    if (isExecutedAction(run.finalAction)) {
      slot.executed += 1;
      executedTotal += 1;
    }
  }

  const buckets: TriggerYieldBucket[] = order
    .map((id) => {
      const slot = acc.get(id)!;
      if (slot.runs === 0) return null;
      return {
        id,
        runs: slot.runs,
        actionable: slot.actionable,
        executed: slot.executed,
        actionableYieldPct: (slot.actionable / slot.runs) * 100,
        execRatePct: (slot.executed / slot.runs) * 100,
      };
    })
    .filter((b): b is TriggerYieldBucket => b !== null);

  const manualRuns = acc.get("manual")!.runs;
  const totalRuns = safeRuns.length;
  const autoRuns = totalRuns - manualRuns;
  const autoSharePct = (autoRuns / totalRuns) * 100;

  const bestBucket = buckets
    .filter((b) => b.actionable > 0)
    .sort((a, b) => {
      if (Math.abs(b.actionableYieldPct - a.actionableYieldPct) > 1e-6) {
        return b.actionableYieldPct - a.actionableYieldPct;
      }
      if (b.executed !== a.executed) return b.executed - a.executed;
      return b.runs - a.runs;
    })[0];

  const tier: TriggerMixTier =
    autoSharePct >= 60 ? "auto_led" : autoSharePct <= 40 ? "manual_led" : "balanced";

  return {
    totalRuns,
    manualRuns,
    autoRuns,
    autoSharePct,
    actionableTotal,
    executedTotal,
    buckets,
    bestYieldBucketId: bestBucket?.id ?? null,
    tier,
  };
}
