import type { AgentRunLike } from "./agentTrace.js";

export interface GuardrailReasonCount {
  reason: string;
  count: number;
}

export interface AgentConfidenceSummary {
  totalRuns: number;
  executedCount: number;
  proposedCount: number;
  blockedCount: number;
  holdCount: number;
  otherCount: number;
  avgConfidencePct: number | null;
  maxConfidencePct: number | null;
  highConvictionCount: number; // confidence >= 70
  biasCounts: {
    long: number;
    short: number;
    neutral: number;
  };
  topBlockReasons: GuardrailReasonCount[];
  approvalRatePct: number | null;
}

function asRec(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function normalizeConfidence(raw: unknown): number | null {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return null;
  // Support either 0..100 (live server payload) or 0..1 fraction gracefully
  const pct = raw > 0 && raw <= 1 ? raw * 100 : raw;
  return Math.max(0, Math.min(100, pct));
}

function compactReason(raw: string): string {
  const s = raw.trim().replace(/\s+/g, " ");
  if (s.length <= 52) return s;
  return `${s.slice(0, 49)}...`;
}

export function summarizeAgentConfidence(runs: readonly AgentRunLike[]): AgentConfidenceSummary {
  let executedCount = 0;
  let proposedCount = 0;
  let blockedCount = 0;
  let holdCount = 0;
  let otherCount = 0;
  let confSum = 0;
  let confCount = 0;
  let maxConf: number | null = null;
  let highConvictionCount = 0;
  let biasLong = 0;
  let biasShort = 0;
  let biasNeutral = 0;
  const reasonMap = new Map<string, number>();

  for (const run of runs) {
    const action = (run.finalAction ?? "").trim().toLowerCase();
    if (action === "executed") executedCount++;
    else if (action === "proposed") proposedCount++;
    else if (action === "blocked") blockedCount++;
    else if (action === "hold") holdCount++;
    else otherCount++;

    const stages = Array.isArray(run.stages) ? run.stages : [];
    for (const st of stages) {
      const data = asRec(st.data);
      if (!data) continue;
      if (st.role === "analyst") {
        const conf = normalizeConfidence(data.confidence);
        if (conf !== null) {
          confSum += conf;
          confCount++;
          if (maxConf === null || conf > maxConf) maxConf = conf;
          if (conf >= 70) highConvictionCount++;
        }
        const bias = typeof data.bias === "string" ? data.bias.trim().toLowerCase() : "";
        if (bias === "long" || bias === "bull" || bias === "bullish" || bias === "buy") biasLong++;
        else if (bias === "short" || bias === "bear" || bias === "bearish" || bias === "sell") biasShort++;
        else if (bias === "neutral" || bias === "flat" || bias === "hold") biasNeutral++;
      } else if (st.role === "risk-officer" && st.status === "blocked") {
        if (Array.isArray(data.reasons)) {
          const first = data.reasons.find((x): x is string => typeof x === "string" && x.trim().length > 0);
          if (first && !first.toLowerCase().startsWith("passed ")) {
            const key = compactReason(first);
            reasonMap.set(key, (reasonMap.get(key) ?? 0) + 1);
          }
        }
      } else if (st.role === "execution" && st.status === "blocked") {
        const raw =
          (typeof data.rejectReason === "string" && data.rejectReason.trim()) ||
          (typeof data.rule === "string" && data.rule.trim()) ||
          (typeof data.error === "string" && data.error.trim()) ||
          "";
        if (raw) {
          const key = compactReason(raw);
          reasonMap.set(key, (reasonMap.get(key) ?? 0) + 1);
        }
      }
    }
  }

  const topBlockReasons = Array.from(reasonMap.entries())
    .map(([reason, count]) => ({ reason, count }))
    .sort((a, b) => b.count - a.count || a.reason.localeCompare(b.reason))
    .slice(0, 3);

  const actionable = executedCount + proposedCount;
  const approvalRatePct = runs.length > 0 ? (actionable / runs.length) * 100 : null;

  return {
    totalRuns: runs.length,
    executedCount,
    proposedCount,
    blockedCount,
    holdCount,
    otherCount,
    avgConfidencePct: confCount > 0 ? confSum / confCount : null,
    maxConfidencePct: maxConf,
    highConvictionCount,
    biasCounts: {
      long: biasLong,
      short: biasShort,
      neutral: biasNeutral,
    },
    topBlockReasons,
    approvalRatePct,
  };
}
