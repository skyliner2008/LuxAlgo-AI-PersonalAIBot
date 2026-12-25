import { pricePrecision } from "./mtfAnalysis.js";

export const TAKER_FEE_RATE = 0.0004;

export const RISK_SIZE_PRESETS = [0.5, 1, 2] as const;

export interface RiskSizedNotionalResult {
  notionalUsd: number;
  rawNotionalUsd: number;
  riskBudgetUsd: number;
  cappedByGuardrail: boolean;
  cappedByEquity: boolean;
  valid: boolean;
}

export function computeNotionalFromRiskPct(
  equity: number,
  riskPct: number,
  slPct: number,
  cap?: number,
): RiskSizedNotionalResult {
  if (
    !Number.isFinite(equity) ||
    equity <= 0 ||
    !Number.isFinite(riskPct) ||
    riskPct <= 0 ||
    !Number.isFinite(slPct) ||
    slPct <= 0
  ) {
    return {
      notionalUsd: 0,
      rawNotionalUsd: 0,
      riskBudgetUsd: 0,
      cappedByGuardrail: false,
      cappedByEquity: false,
      valid: false,
    };
  }
  const riskBudgetUsd = equity * (riskPct / 100);
  const rawNotionalUsd = riskBudgetUsd / (slPct / 100);
  let capped = rawNotionalUsd;
  let cappedByGuardrail = false;
  let cappedByEquity = false;

  if (cap !== undefined && Number.isFinite(cap) && cap > 0 && capped > cap) {
    capped = cap;
    cappedByGuardrail = true;
  }
  if (capped > equity) {
    capped = equity;
    cappedByEquity = true;
  }
  const notionalUsd = Math.floor(capped);
  if (!Number.isFinite(notionalUsd) || notionalUsd <= 0) {
    return {
      notionalUsd: 0,
      rawNotionalUsd,
      riskBudgetUsd,
      cappedByGuardrail,
      cappedByEquity,
      valid: false,
    };
  }
  return {
    notionalUsd,
    rawNotionalUsd,
    riskBudgetUsd,
    cappedByGuardrail,
    cappedByEquity,
    valid: true,
  };
}

export type TicketRrTier = "strong" | "balanced" | "poor" | "invalid";

export interface OrderTicketPreview {
  effectiveNotional: number;
  tpPrice: number | null;
  slPrice: number | null;
  rewardUsd: number;
  riskUsd: number;
  estRoundTripFeeUsd: number;
  netRewardUsd: number;
  netRiskUsd: number;
  rrRatio: number | null;
  rrTier: TicketRrTier;
  exceedsHeadroom: boolean;
  exceedsNotionalCap: boolean;
  priceDecimals: number;
}

function parsePositive(raw: string): number {
  const cleaned = raw.trim().replace(/,/g, "");
  if (!cleaned) return 0;
  const num = Number(cleaned);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

export function computeOrderTicketPreview(input: {
  side: "buy" | "sell";
  entryPrice: number;
  notional: string;
  quantity: string;
  useBracket: boolean;
  tpPct: string;
  slPct: string;
  dailyHeadroom: number;
  notionalCap?: number;
}): OrderTicketPreview {
  const entry = Number.isFinite(input.entryPrice) && input.entryPrice > 0 ? input.entryPrice : 0;
  const qty = parsePositive(input.quantity);
  const notionalRaw = parsePositive(input.notional);
  const effectiveNotional = qty > 0 && entry > 0 ? qty * entry : notionalRaw;
  const estRoundTripFeeUsd = effectiveNotional * TAKER_FEE_RATE * 2;
  const dec = pricePrecision(entry > 0 ? entry : 100);

  const tpP = input.useBracket ? parsePositive(input.tpPct) : 0;
  const slP = input.useBracket ? parsePositive(input.slPct) : 0;

  const tpPrice =
    entry > 0 && tpP > 0
      ? Number((input.side === "buy" ? entry * (1 + tpP / 100) : entry * (1 - tpP / 100)).toFixed(dec))
      : null;
  const slPrice =
    entry > 0 && slP > 0
      ? Number((input.side === "buy" ? entry * (1 - slP / 100) : entry * (1 + slP / 100)).toFixed(dec))
      : null;

  const rewardUsd = effectiveNotional * (tpP / 100);
  const riskUsd = effectiveNotional * (slP / 100);
  const netRewardUsd = tpP > 0 ? rewardUsd - estRoundTripFeeUsd : 0;
  const netRiskUsd = slP > 0 ? riskUsd + estRoundTripFeeUsd : 0;
  const rrRatio = slP > 0 && tpP > 0 ? tpP / slP : null;
  const rrTier: TicketRrTier =
    rrRatio === null || !Number.isFinite(rrRatio) || rrRatio <= 0
      ? "invalid"
      : rrRatio >= 2.0 - 1e-6
        ? "strong"
        : rrRatio >= 1.2 - 1e-6
          ? "balanced"
          : "poor";

  const exceedsHeadroom =
    Number.isFinite(input.dailyHeadroom) && input.dailyHeadroom >= 0 && netRiskUsd > input.dailyHeadroom;
  const exceedsNotionalCap =
    input.notionalCap !== undefined &&
    Number.isFinite(input.notionalCap) &&
    input.notionalCap > 0 &&
    effectiveNotional > input.notionalCap;

  return {
    effectiveNotional,
    tpPrice,
    slPrice,
    rewardUsd,
    riskUsd,
    estRoundTripFeeUsd,
    netRewardUsd,
    netRiskUsd,
    rrRatio,
    rrTier,
    exceedsHeadroom,
    exceedsNotionalCap,
    priceDecimals: dec,
  };
}
