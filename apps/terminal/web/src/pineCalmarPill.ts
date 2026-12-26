export type PineCalmarTier =
  | "strong"
  | "moderate"
  | "weak"
  | "negative"
  | "no_data";

export const CALMAR_STRONG_MIN = 2.0;
export const CALMAR_MODERATE_MIN = 1.0;

export interface PineCalmarInput {
  netProfit?: number | null;
  returnPct?: number | null;
  maxDrawdown?: number | null;
  maxDrawdownPct?: number | null;
  closedTrades?: number | null;
}

export interface PineCalmarResult {
  calmarRatio: number | null;
  calmarIsInfinite: boolean;
  recoveryFactor: number | null;
  recoveryIsInfinite: boolean;
  returnPct: number;
  maxDrawdownPct: number;
  tier: PineCalmarTier;
}

const EPS = 1e-6;

function safeFinite(v: number | null | undefined): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

/**
 * Pure TS drawdown-to-return Calmar ratio & recovery factor evaluator for
 * `TerminalTab`'s active PineTS strategy tearsheet:
 *  - `calmarRatio    = returnPct / maxDrawdownPct`
 *  - `recoveryFactor = netProfit / maxDrawdown`
 * Handles zero-drawdown profitable strategies cleanly via explicit `∞` flags.
 */
export function computePineCalmar(
  input: PineCalmarInput | null | undefined,
): PineCalmarResult {
  if (!input || Math.floor(safeFinite(input.closedTrades)) <= 0) {
    return {
      calmarRatio: null,
      calmarIsInfinite: false,
      recoveryFactor: null,
      recoveryIsInfinite: false,
      returnPct: 0,
      maxDrawdownPct: 0,
      tier: "no_data",
    };
  }

  const netProfit = safeFinite(input.netProfit);
  const returnPct = safeFinite(input.returnPct);
  const maxDdUsd = Math.max(0, Math.abs(safeFinite(input.maxDrawdown)));
  const maxDdPct = Math.max(0, Math.abs(safeFinite(input.maxDrawdownPct)));

  const calmarIsInfinite = maxDdPct <= EPS && returnPct > EPS;
  const calmarRatio = maxDdPct > EPS ? returnPct / maxDdPct : null;
  const recoveryIsInfinite = maxDdUsd <= EPS && netProfit > EPS;
  const recoveryFactor = maxDdUsd > EPS ? netProfit / maxDdUsd : null;

  let tier: PineCalmarTier;
  if (returnPct < -EPS || (calmarRatio !== null && calmarRatio < 0)) {
    tier = "negative";
  } else if (calmarIsInfinite || (calmarRatio !== null && calmarRatio >= CALMAR_STRONG_MIN)) {
    tier = "strong";
  } else if (calmarRatio !== null && calmarRatio >= CALMAR_MODERATE_MIN) {
    tier = "moderate";
  } else {
    tier = "weak";
  }

  return {
    calmarRatio,
    calmarIsInfinite,
    recoveryFactor,
    recoveryIsInfinite,
    returnPct,
    maxDrawdownPct: maxDdPct,
    tier,
  };
}

export function formatCalmarValue(ratio: number | null, isInfinite: boolean): string {
  if (isInfinite) return "∞";
  if (ratio === null || !Number.isFinite(ratio)) return "—";
  return `${ratio.toFixed(2)}x`;
}
