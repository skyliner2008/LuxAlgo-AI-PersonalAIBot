import type { AgentRunLike } from "./agentTrace.js";

export type PulseBias = "long" | "short" | "neutral";
export type PulseCalibrationTier = "aligned" | "mixed" | "divergent" | "insufficient";

export interface LiveInsightCalibrationInput {
  symbol?: string | null;
  bias?: string | null;
  confidence?: number | null;
  at?: string | null;
}

export interface PulseCalibrationSummary {
  pulseCount: number;
  pairedCount: number;
  alignedCount: number;
  disagreedCount: number;
  hardFlipCount: number;
  alignmentPct: number | null;
  highConvCount: number;
  highConvAlignedCount: number;
  highConvAlignedPct: number | null;
  avgPulseConfidencePct: number | null;
  tier: PulseCalibrationTier;
}

const HIGH_CONV_THRESHOLD = 70;

function bareSym(raw: string | null | undefined): string {
  if (typeof raw !== "string") return "";
  const clean = raw.trim().toUpperCase();
  const idx = clean.lastIndexOf(":");
  return idx >= 0 ? clean.slice(idx + 1).trim() : clean;
}

function normBias(raw: unknown): PulseBias | null {
  if (typeof raw !== "string") return null;
  const b = raw.trim().toLowerCase();
  if (b === "long" || b === "bull" || b === "bullish" || b === "buy") return "long";
  if (b === "short" || b === "bear" || b === "bearish" || b === "sell") return "short";
  if (b === "neutral" || b === "flat" || b === "hold") return "neutral";
  return null;
}

function normConf(raw: unknown): number | null {
  if (typeof raw !== "number" || !Number.isFinite(raw)) return null;
  const pct = raw > 0 && raw <= 1 ? raw * 100 : raw;
  return Math.max(0, Math.min(100, pct));
}

function extractRunAnalystBias(run: AgentRunLike): PulseBias | null {
  for (const st of run.stages ?? []) {
    if (st.role !== "analyst") continue;
    const data =
      st.data && typeof st.data === "object" && !Array.isArray(st.data)
        ? (st.data as Record<string, unknown>)
        : null;
    if (!data) continue;
    const b = normBias(data.bias);
    if (b) return b;
  }
  return null;
}

/**
 * Pure TS calibration audit comparing recent Live Pulse insights against the latest
 * 4-Agent Analyst bias for each matching symbol. Flags opposite-direction flips (`long <-> short`).
 */
export function computePulseCalibration(
  insights: readonly LiveInsightCalibrationInput[],
  runs: readonly AgentRunLike[],
): PulseCalibrationSummary {
  // Index latest run analyst bias per bare symbol (sorted by startedAt descending)
  const latestRunBySym = new Map<string, { ms: number; bias: PulseBias }>();
  for (const run of runs) {
    const sym = bareSym(run.symbol);
    if (!sym) continue;
    const bias = extractRunAnalystBias(run);
    if (!bias) continue;
    const parsedMs = Date.parse(run.startedAt);
    const ms = Number.isFinite(parsedMs) ? parsedMs : 0;
    const prev = latestRunBySym.get(sym);
    if (!prev || ms >= prev.ms) {
      latestRunBySym.set(sym, { ms, bias });
    }
  }

  let pulseCount = 0;
  let pairedCount = 0;
  let alignedCount = 0;
  let disagreedCount = 0;
  let hardFlipCount = 0;
  let highConvCount = 0;
  let highConvAlignedCount = 0;
  let confSum = 0;
  let confCount = 0;

  for (const ins of insights) {
    if (!ins) continue;
    const pulseBias = normBias(ins.bias);
    if (!pulseBias) continue;
    pulseCount += 1;

    const conf = normConf(ins.confidence);
    if (conf !== null) {
      confSum += conf;
      confCount += 1;
    }

    const sym = bareSym(ins.symbol);
    const runMatch = sym ? latestRunBySym.get(sym) : undefined;
    if (!runMatch) continue;

    pairedCount += 1;
    const isAligned = pulseBias === runMatch.bias;
    const isHighConv = conf !== null && conf >= HIGH_CONV_THRESHOLD;
    if (isHighConv) {
      highConvCount += 1;
      if (isAligned) highConvAlignedCount += 1;
    }

    if (isAligned) {
      alignedCount += 1;
    } else {
      disagreedCount += 1;
      if (
        (pulseBias === "long" && runMatch.bias === "short") ||
        (pulseBias === "short" && runMatch.bias === "long")
      ) {
        hardFlipCount += 1;
      }
    }
  }

  const alignmentPct = pairedCount > 0 ? (alignedCount / pairedCount) * 100 : null;
  const highConvAlignedPct =
    highConvCount > 0 ? (highConvAlignedCount / highConvCount) * 100 : null;
  const avgPulseConfidencePct = confCount > 0 ? confSum / confCount : null;

  const tier: PulseCalibrationTier =
    pairedCount === 0
      ? "insufficient"
      : hardFlipCount > 0 || (alignmentPct !== null && alignmentPct < 50)
        ? "divergent"
        : alignmentPct !== null && alignmentPct >= 75
          ? "aligned"
          : "mixed";

  return {
    pulseCount,
    pairedCount,
    alignedCount,
    disagreedCount,
    hardFlipCount,
    alignmentPct,
    highConvCount,
    highConvAlignedCount,
    highConvAlignedPct,
    avgPulseConfidencePct,
    tier,
  };
}
