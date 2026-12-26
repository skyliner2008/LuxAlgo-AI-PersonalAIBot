export type ExecCapTier = "safe" | "near_cap" | "over_cap" | "unlimited";

export interface ExecCapBarInput {
  openNotionalUsd: number;
  maxPositionNotional?: number | null;
  unlimitedPositionSize?: boolean;
  killSwitchOn?: boolean;
}

export interface ExecCapBarResult {
  capped: boolean;
  capUsd: number | null;
  openNotionalUsd: number;
  utilizationPct: number | null;
  barPct: number;
  remainingUsd: number | null;
  overageUsd: number;
  tier: ExecCapTier;
  killSwitchOn: boolean;
}

const EPS = 1e-6;

/**
 * Pure TS live risk-cap headroom evaluator comparing current open notional exposure
 * against the configured `maxPositionSize.notional` guardrail cap.
 */
export function computeExecCapBar(input: ExecCapBarInput): ExecCapBarResult {
  const openNotionalUsd =
    Number.isFinite(input.openNotionalUsd) && input.openNotionalUsd > 0 ? input.openNotionalUsd : 0;
  const killSwitchOn = input.killSwitchOn === true;
  const cap =
    !input.unlimitedPositionSize &&
    typeof input.maxPositionNotional === "number" &&
    Number.isFinite(input.maxPositionNotional) &&
    input.maxPositionNotional > 0
      ? input.maxPositionNotional
      : null;

  if (cap === null) {
    return {
      capped: false,
      capUsd: null,
      openNotionalUsd,
      utilizationPct: null,
      barPct: 0,
      remainingUsd: null,
      overageUsd: 0,
      tier: "unlimited",
      killSwitchOn,
    };
  }

  const utilizationPct = (openNotionalUsd / cap) * 100;
  const barPct = Math.min(100, Math.max(0, utilizationPct));
  const remainingUsd = Math.max(0, cap - openNotionalUsd);
  const overageUsd = Math.max(0, openNotionalUsd - cap);
  const tier: ExecCapTier =
    openNotionalUsd >= cap - EPS ? "over_cap" : utilizationPct >= 75 - EPS ? "near_cap" : "safe";

  return {
    capped: true,
    capUsd: cap,
    openNotionalUsd,
    utilizationPct,
    barPct,
    remainingUsd,
    overageUsd,
    tier,
    killSwitchOn,
  };
}

export function canAcceptOrderWithinCap(bar: ExecCapBarResult, orderNotionalUsd: number): boolean {
  if (bar.killSwitchOn) return false;
  if (!Number.isFinite(orderNotionalUsd) || orderNotionalUsd <= 0) return false;
  if (!bar.capped || bar.remainingUsd === null) return true;
  return orderNotionalUsd <= bar.remainingUsd + EPS;
}
