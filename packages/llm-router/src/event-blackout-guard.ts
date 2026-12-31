/**
 * Macro-Event Blackout Window Guard (`CPI` / `FOMC` / `NFP` / `OTHER`).
 * Enforces deterministic pre/post hard-freeze entry blocks (`0x`) plus outer
 * buffer taper zones (`0.5x`) when high-impact macro releases approach or print.
 * Always exempts `reduceOnly` and stop-loss (`isStopExit`) exits so open risk
 * can never be trapped inside a macro news freeze.
 * Exact `<= 1e-6` parity with Mobile `state/EventBlackoutGuard.kt`.
 */

export const EVENT_BLACKOUT_DEFAULT_TAPER_MULTIPLIER = 0.5;
const MS_PER_MIN = 60_000;
const EVENT_HIDDEN_CHARS_RE =
  /[\u0000-\u001F\u007F-\u009F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;

export type MacroEventKind = "CPI" | "FOMC" | "NFP" | "OTHER";
export type EventBlackoutBand = "EXIT_EXEMPT" | "HARD_BLOCK" | "BUFFER_TAPER" | "CLEAR";
export type EventBlackoutReason = "MACRO_EVENT_HARD_BLOCK" | "MACRO_EVENT_BUFFER_TAPER";

export interface MacroEventWindowInput {
  kind: MacroEventKind | string;
  timestampMs: number;
  preBlockMin?: number;
  postBlockMin?: number;
  bufferMin?: number;
}

export interface EventBlackoutGuardInput {
  nowMs: number;
  events: readonly MacroEventWindowInput[];
  baseRiskMultiplier?: number;
  taperMultiplier?: number;
  isReduceOnly?: boolean;
  isStopExit?: boolean;
}

export interface EventBlackoutGuardResult {
  allowed: boolean;
  band: EventBlackoutBand;
  reason: EventBlackoutReason | null;
  matchedEventKind: MacroEventKind | null;
  matchedEventTimestampMs: number | null;
  inHardBlock: boolean;
  inBufferTaper: boolean;
  taperApplied: boolean;
  exemptedExit: boolean;
  remainingWindowMs: number;
  riskMultiplier: number;
}

function normalizeKind(raw: string): MacroEventKind {
  if (typeof raw !== "string") return "OTHER";
  const k = raw.replace(EVENT_HIDDEN_CHARS_RE, "").trim().toUpperCase();
  if (k === "CPI" || k === "FOMC" || k === "NFP") return k;
  return "OTHER";
}

function defaultWindowMinutes(kind: MacroEventKind): { pre: number; post: number; buffer: number } {
  switch (kind) {
    case "FOMC":
      return { pre: 30, post: 45, buffer: 30 };
    case "CPI":
    case "NFP":
      return { pre: 15, post: 20, buffer: 30 };
    default:
      return { pre: 10, post: 10, buffer: 15 };
  }
}

export function evaluateEventBlackoutGuard(input: EventBlackoutGuardInput): EventBlackoutGuardResult {
  const safeNow = Number.isFinite(input.nowMs) && input.nowMs > 0 ? input.nowMs : 0;
  const safeBase =
    input.baseRiskMultiplier !== undefined &&
    Number.isFinite(input.baseRiskMultiplier) &&
    input.baseRiskMultiplier >= 0
      ? input.baseRiskMultiplier
      : 1;
  const safeTaperMult =
    input.taperMultiplier !== undefined &&
    Number.isFinite(input.taperMultiplier) &&
    input.taperMultiplier > 0 &&
    input.taperMultiplier <= 1
      ? input.taperMultiplier
      : EVENT_BLACKOUT_DEFAULT_TAPER_MULTIPLIER;
  const isExit = input.isReduceOnly === true || input.isStopExit === true;

  let blockKind: MacroEventKind | null = null;
  let blockTs: number | null = null;
  let blockRemMs = 0;

  let taperKind: MacroEventKind | null = null;
  let taperTs: number | null = null;
  let taperRemMs = 0;

  if (safeNow > 0 && Array.isArray(input.events)) {
    for (const evt of input.events) {
      if (!Number.isFinite(evt.timestampMs) || evt.timestampMs <= 0) continue;
      const kind = normalizeKind(evt.kind);
      const defs = defaultWindowMinutes(kind);
      const preMin =
        evt.preBlockMin !== undefined && Number.isFinite(evt.preBlockMin) && evt.preBlockMin >= 0
          ? evt.preBlockMin
          : defs.pre;
      const postMin =
        evt.postBlockMin !== undefined && Number.isFinite(evt.postBlockMin) && evt.postBlockMin >= 0
          ? evt.postBlockMin
          : defs.post;
      const bufMin =
        evt.bufferMin !== undefined && Number.isFinite(evt.bufferMin) && evt.bufferMin >= 0
          ? evt.bufferMin
          : defs.buffer;

      const blockStart = evt.timestampMs - preMin * MS_PER_MIN;
      const blockEnd = evt.timestampMs + postMin * MS_PER_MIN;
      const taperStart = blockStart - bufMin * MS_PER_MIN;
      const taperEnd = blockEnd + bufMin * MS_PER_MIN;

      if (safeNow >= blockStart && safeNow <= blockEnd) {
        const rem = Math.max(0, blockEnd - safeNow);
        if (blockKind === null || rem > blockRemMs) {
          blockKind = kind;
          blockTs = evt.timestampMs;
          blockRemMs = rem;
        }
      } else if (bufMin > 0 && safeNow >= taperStart && safeNow <= taperEnd) {
        const rem = Math.max(0, taperEnd - safeNow);
        if (taperKind === null || rem > taperRemMs) {
          taperKind = kind;
          taperTs = evt.timestampMs;
          taperRemMs = rem;
        }
      }
    }
  }

  const inHardBlock = blockKind !== null;
  const inBufferTaper = !inHardBlock && taperKind !== null;

  if (isExit) {
    return {
      allowed: true,
      band: "EXIT_EXEMPT",
      reason: null,
      matchedEventKind: inHardBlock ? blockKind : taperKind,
      matchedEventTimestampMs: inHardBlock ? blockTs : taperTs,
      inHardBlock,
      inBufferTaper,
      taperApplied: false,
      exemptedExit: true,
      remainingWindowMs: inHardBlock ? blockRemMs : taperRemMs,
      riskMultiplier: 1,
    };
  }
  if (inHardBlock) {
    return {
      allowed: false,
      band: "HARD_BLOCK",
      reason: "MACRO_EVENT_HARD_BLOCK",
      matchedEventKind: blockKind,
      matchedEventTimestampMs: blockTs,
      inHardBlock: true,
      inBufferTaper: false,
      taperApplied: false,
      exemptedExit: false,
      remainingWindowMs: blockRemMs,
      riskMultiplier: 0,
    };
  }
  if (inBufferTaper) {
    return {
      allowed: true,
      band: "BUFFER_TAPER",
      reason: "MACRO_EVENT_BUFFER_TAPER",
      matchedEventKind: taperKind,
      matchedEventTimestampMs: taperTs,
      inHardBlock: false,
      inBufferTaper: true,
      taperApplied: true,
      exemptedExit: false,
      remainingWindowMs: taperRemMs,
      riskMultiplier: safeBase * safeTaperMult,
    };
  }
  return {
    allowed: true,
    band: "CLEAR",
    reason: null,
    matchedEventKind: null,
    matchedEventTimestampMs: null,
    inHardBlock: false,
    inBufferTaper: false,
    taperApplied: false,
    exemptedExit: false,
    remainingWindowMs: 0,
    riskMultiplier: safeBase,
  };
}
