import type { AgentRunLike } from "./agentTrace.js";

export type GuardrailTrendDirection = "easing" | "steady" | "tightening" | "insufficient";

export interface TopGuardrailRule {
  rule: string;
  count: number;
  sharePct: number;
}

export interface GuardrailTrendSummary {
  totalRuns: number;
  blockedRuns: number;
  overallBlockRatePct: number;
  earlierCount: number;
  earlierBlockRatePct: number | null;
  recentCount: number;
  recentBlockRatePct: number | null;
  deltaPts: number | null;
  direction: GuardrailTrendDirection;
  topRules: TopGuardrailRule[];
}

const EPS = 1e-9;

function asRec(v: unknown): Record<string, unknown> | null {
  return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
}

function parseMs(iso: string | undefined): number | null {
  if (typeof iso !== "string" || iso.trim().length === 0) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

function shortenRule(raw: string): string {
  const cleaned = raw.trim().replace(/\s+/g, " ");
  const colonIdx = cleaned.indexOf(":");
  const head = colonIdx > 0 && colonIdx <= 36 ? cleaned.slice(0, colonIdx) : cleaned;
  return head.slice(0, 36);
}

function extractBlockingRule(run: AgentRunLike): string {
  for (const st of run.stages ?? []) {
    if (st?.role !== "execution") continue;
    const data = asRec(st.data);
    const sr = asRec(data?.signalRecord);
    if (typeof sr?.guardrailFailed === "string" && sr.guardrailFailed.trim().length > 0) {
      return shortenRule(sr.guardrailFailed);
    }
    if (typeof sr?.rejectReason === "string" && sr.rejectReason.trim().length > 0) {
      return shortenRule(sr.rejectReason);
    }
  }
  for (const st of run.stages ?? []) {
    if (st?.role !== "risk-officer") continue;
    const data = asRec(st.data);
    if (Array.isArray(data?.reasons)) {
      const first = data.reasons.find((r) => typeof r === "string" && r.trim().length > 0);
      if (typeof first === "string") return shortenRule(first);
    }
  }
  return "unspecified";
}

/**
 * Compares recent-half vs earlier-half guardrail block rates across 4-Agent run history
 * (`easing` | `steady` | `tightening` | `insufficient`) and ranks top blocking rules
 * from Stage 3 `execution.signalRecord.guardrailFailed` or Stage 2 `risk-officer.reasons`.
 */
export function computeGuardrailTrend(
  runs: readonly AgentRunLike[],
  maxTopRules = 4,
): GuardrailTrendSummary {
  const ordered = runs
    .map((run, index) => ({ run, ms: parseMs(run.startedAt), index }))
    .sort((a, b) => {
      if (a.ms !== null && b.ms !== null && a.ms !== b.ms) return a.ms - b.ms;
      if (a.ms !== null && b.ms === null) return -1;
      if (a.ms === null && b.ms !== null) return 1;
      return a.index - b.index;
    })
    .map((item) => item.run);

  const totalRuns = ordered.length;
  const isBlocked = (r: AgentRunLike) => (r.finalAction ?? "").trim().toLowerCase() === "blocked";
  const ruleCounts = new Map<string, number>();
  let blockedRuns = 0;

  for (const run of ordered) {
    if (!isBlocked(run)) continue;
    blockedRuns += 1;
    const rule = extractBlockingRule(run);
    ruleCounts.set(rule, (ruleCounts.get(rule) ?? 0) + 1);
  }

  const overallBlockRatePct = totalRuns > 0 ? (blockedRuns / totalRuns) * 100 : 0;
  const limit = Number.isFinite(maxTopRules) && maxTopRules > 0 ? Math.floor(maxTopRules) : 4;
  const topRules: TopGuardrailRule[] = Array.from(ruleCounts.entries())
    .map(([rule, count]) => ({
      rule,
      count,
      sharePct: blockedRuns > 0 ? (count / blockedRuns) * 100 : 0,
    }))
    .sort((a, b) => (b.count !== a.count ? b.count - a.count : a.rule.localeCompare(b.rule)))
    .slice(0, limit);

  if (totalRuns < 4) {
    return {
      totalRuns,
      blockedRuns,
      overallBlockRatePct,
      earlierCount: 0,
      earlierBlockRatePct: null,
      recentCount: 0,
      recentBlockRatePct: null,
      deltaPts: null,
      direction: "insufficient",
      topRules,
    };
  }

  const mid = Math.floor(totalRuns / 2);
  const earlier = ordered.slice(0, mid);
  const recent = ordered.slice(mid);
  const earlierBlocked = earlier.filter(isBlocked).length;
  const recentBlocked = recent.filter(isBlocked).length;
  const earlierBlockRatePct = earlier.length > 0 ? (earlierBlocked / earlier.length) * 100 : 0;
  const recentBlockRatePct = recent.length > 0 ? (recentBlocked / recent.length) * 100 : 0;
  const deltaPts = recentBlockRatePct - earlierBlockRatePct;

  const direction: GuardrailTrendDirection =
    deltaPts >= 10 - EPS ? "tightening" : deltaPts <= -10 + EPS ? "easing" : "steady";

  return {
    totalRuns,
    blockedRuns,
    overallBlockRatePct,
    earlierCount: earlier.length,
    earlierBlockRatePct,
    recentCount: recent.length,
    recentBlockRatePct,
    deltaPts,
    direction,
    topRules,
  };
}
