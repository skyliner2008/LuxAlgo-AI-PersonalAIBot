import type { GuardrailsView } from "./types";

export const NOTIONAL_PRESETS = [5_000, 10_000, 25_000, 50_000] as const;

export const GUARDRAIL_BOUNDS = {
  maxOrdersPerDay: { min: 1, max: 1_000, integer: true },
  maxDailyLoss: { min: 100, max: 1_000_000, integer: false },
  maxPosNotional: { min: 500, max: 2_000_000, integer: false },
  dedupeWindowSec: { min: 0, max: 600, integer: true },
  cooldownSec: { min: 0, max: 3_600, integer: true },
} as const;

export type GuardrailFieldKey = keyof typeof GUARDRAIL_BOUNDS;

export type GuardrailErrorCode =
  | "ordersRange"
  | "dailyLossRange"
  | "notionalRange"
  | "dedupeRange"
  | "cooldownRange"
  | "intOnly";

export type GuardrailWarningCode = "highDailyLoss";

export interface GuardrailDraft {
  maxOrdersPerDay: string;
  maxDailyLoss: string;
  maxPosNotional: string;
  dedupeWindowSec: string;
  cooldownSec: string;
}

export interface GuardrailParsed {
  maxOrdersPerDay: number;
  maxDailyLoss: number;
  maxPositionNotional: number;
  dedupeWindowSec: number;
  cooldownSec: number;
}

export interface GuardrailValidationResult {
  valid: boolean;
  parsed: GuardrailParsed | null;
  errors: Partial<Record<GuardrailFieldKey, GuardrailErrorCode>>;
  warnings: GuardrailWarningCode[];
}

export function draftFromGuardrails(g: GuardrailsView): GuardrailDraft {
  return {
    maxOrdersPerDay: String(g.maxOrdersPerDay ?? 100),
    maxDailyLoss: String(g.maxDailyLoss ?? 5_000),
    maxPosNotional: String(g.maxPositionSize?.notional ?? 50_000),
    dedupeWindowSec: String(g.dedupeWindowSec ?? 5),
    cooldownSec: String(g.cooldownSec ?? 0),
  };
}

export function formatPresetLabel(notional: number): string {
  return notional >= 1_000 ? `$${notional / 1_000}K` : `$${notional}`;
}

function parseStrictNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const val = Number(trimmed);
  return Number.isFinite(val) ? val : null;
}

export function parseGuardrailDraft(
  draft: GuardrailDraft,
  startingEquity = 100_000,
): GuardrailValidationResult {
  const errors: Partial<Record<GuardrailFieldKey, GuardrailErrorCode>> = {};

  const checkField = (
    key: GuardrailFieldKey,
    rangeCode: GuardrailErrorCode,
  ): number | null => {
    const bound = GUARDRAIL_BOUNDS[key];
    const num = parseStrictNumber(draft[key]);
    if (num === null || num < bound.min || num > bound.max) {
      errors[key] = rangeCode;
      return null;
    }
    if (bound.integer && !Number.isInteger(num)) {
      errors[key] = "intOnly";
      return null;
    }
    return num;
  };

  const maxOrdersPerDay = checkField("maxOrdersPerDay", "ordersRange");
  const maxDailyLoss = checkField("maxDailyLoss", "dailyLossRange");
  const maxPositionNotional = checkField("maxPosNotional", "notionalRange");
  const dedupeWindowSec = checkField("dedupeWindowSec", "dedupeRange");
  const cooldownSec = checkField("cooldownSec", "cooldownRange");

  const warnings: GuardrailWarningCode[] = [];
  if (
    maxDailyLoss !== null &&
    Number.isFinite(startingEquity) &&
    startingEquity > 0 &&
    maxDailyLoss > startingEquity * 0.5
  ) {
    warnings.push("highDailyLoss");
  }

  const valid =
    Object.keys(errors).length === 0 &&
    maxOrdersPerDay !== null &&
    maxDailyLoss !== null &&
    maxPositionNotional !== null &&
    dedupeWindowSec !== null &&
    cooldownSec !== null;

  return {
    valid,
    parsed: valid
      ? {
          maxOrdersPerDay,
          maxDailyLoss,
          maxPositionNotional,
          dedupeWindowSec,
          cooldownSec,
        }
      : null,
    errors,
    warnings,
  };
}

function sameDraftValue(a: string, b: string): boolean {
  const na = parseStrictNumber(a);
  const nb = parseStrictNumber(b);
  if (na !== null && nb !== null) {
    return Math.abs(na - nb) < 1e-9;
  }
  return a.trim() === b.trim();
}

export function isGuardrailDraftDirty(
  draft: GuardrailDraft,
  baseline: GuardrailDraft,
): boolean {
  return (
    !sameDraftValue(draft.maxOrdersPerDay, baseline.maxOrdersPerDay) ||
    !sameDraftValue(draft.maxDailyLoss, baseline.maxDailyLoss) ||
    !sameDraftValue(draft.maxPosNotional, baseline.maxPosNotional) ||
    !sameDraftValue(draft.dedupeWindowSec, baseline.dedupeWindowSec) ||
    !sameDraftValue(draft.cooldownSec, baseline.cooldownSec)
  );
}
