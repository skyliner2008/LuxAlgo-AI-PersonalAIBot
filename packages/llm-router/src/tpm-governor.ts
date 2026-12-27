import type { MultimodalTurnInput, TpmGovernorStatus } from "./types.js";

interface TokenEvent {
  at: number;
  tokens: number;
  kind: "request" | "usage";
}

const WINDOW_MS = 60_000;

/**
 * Sliding-Window 65,000 TPM (Tokens Per Minute) Rate-Limit Budget Governor
 * designed specifically for Gemini Live API Free Tier (65K TPM · 5 RPM · 20 RPD).
 *
 * Key engineering strategies:
 *  1. Keeps 1 persistent Live session open (up to 24h in-memory) so high-frequency
 *     market pulses reuse the active session instead of consuming 5 RPM / 20 RPD session starts.
 *  2. Enforces a 60-second sliding token window with:
 *       - Soft ceiling (75% = 48,750 TPM): enables Compact Context Mode & adaptive pacing
 *       - Hard ceiling (90% = 58,500 TPM): defers/falls back safely to Local Quant without 429 errors
 *  3. Accounts accurately for multimodal inputs (text, images, 16 kHz audio, 1 FPS video frames)
 *     and reconciles against real server `usage` totals when returned by Gemini Live!
 */
export class TpmBudgetGovernor {
  private limitTpm: number;
  private readonly events: TokenEvent[] = [];
  private totalTokensLifetime = 0;
  private totalTurnsLifetime = 0;

  constructor(limitTpm = 65_000) {
    this.limitTpm = Math.max(5_000, Math.round(limitTpm));
  }

  setLimitTpm(limitTpm: number): void {
    this.limitTpm = Math.max(5_000, Math.round(limitTpm));
  }

  getLimitTpm(): number {
    return this.limitTpm;
  }

  private prune(now = Date.now()): void {
    const cutoff = now - WINDOW_MS;
    while (this.events.length > 0 && this.events[0]!.at <= cutoff) {
      this.events.shift();
    }
  }

  /** Conservative pre-flight token estimator for text + image + audio + video payloads. */
  estimateTurnTokens(input: {
    text?: string;
    systemInstruction?: string;
    toolCount?: number;
    multimodal?: MultimodalTurnInput;
    expectedOutputTokens?: number;
  }): number {
    const textChars = (input.text?.length ?? 0) + (input.multimodal?.text?.length ?? 0);
    // Thai & English mixed text averages ~3 chars/token conservatively
    let est = Math.ceil(textChars / 3);
    // System instruction & tool schema overhead on initial setup (amortized on persistent live turns)
    if (input.systemInstruction) {
      est += Math.ceil(input.systemInstruction.length / 4);
    }
    if (input.toolCount && input.toolCount > 0) {
      est += input.toolCount * 35;
    }
    // Images & video frames: ~258 tokens per 1 FPS frame / image tile
    const imgCount = (input.multimodal?.images?.length ?? 0) + (input.multimodal?.videoFrameBase64 ? 1 : 0);
    est += imgCount * 280;
    // Audio input: 16 kHz 16-bit mono PCM = 32,000 bytes/sec ≈ 32 tokens/sec
    if (input.multimodal?.audioBase64) {
      const approxBytes = Math.floor((input.multimodal.audioBase64.length * 3) / 4);
      const seconds = Math.max(1, Math.ceil(approxBytes / 32_000));
      est += seconds * 36;
    }
    // Expected reply headroom
    est += input.expectedOutputTokens ?? 420;
    return Math.max(120, est);
  }

  /** Check whether a turn of `estimatedTokens` fits inside the hard 90% TPM budget. */
  canSpend(estimatedTokens: number, now = Date.now()): {
    allowed: boolean;
    compactMode: boolean;
    waitMs: number;
    status: TpmGovernorStatus;
  } {
    this.prune(now);
    const used = this.getUsedTokens(now);
    const hardLimit = Math.floor(this.limitTpm * 0.9);
    const softLimit = Math.floor(this.limitTpm * 0.75);
    const allowed = used + estimatedTokens <= hardLimit;
    const waitMs = allowed ? 0 : this.computeWaitMs(used + estimatedTokens - hardLimit, now);
    return {
      allowed,
      compactMode: used + estimatedTokens >= softLimit,
      waitMs,
      status: this.getStatus(15, now),
    };
  }

  /** Record actual (or estimated) token consumption into the 60s sliding window. */
  record(tokens: number, kind: "request" | "usage" = "usage", now = Date.now()): TpmGovernorStatus {
    const clean = Math.max(0, Math.round(tokens));
    this.prune(now);
    if (clean > 0) {
      this.events.push({ at: now, tokens: clean, kind });
      this.totalTokensLifetime += clean;
    }
    if (kind === "request") {
      this.totalTurnsLifetime += 1;
    }
    return this.getStatus(15, now);
  }

  /** Reconcile an earlier conservative pre-flight reservation against real server-reported usage. */
  reconcile(estimatedTokens: number, actualTokens: number, now = Date.now()): TpmGovernorStatus {
    const safeEst = Number.isFinite(estimatedTokens) ? Math.max(0, estimatedTokens) : 0;
    const safeActual = Number.isFinite(actualTokens) ? Math.max(0, actualTokens) : 0;
    const delta = Math.round(safeActual - safeEst);
    this.prune(now);
    if (delta > 0) {
      this.events.push({ at: now, tokens: delta, kind: "usage" });
      this.totalTokensLifetime += delta;
    } else if (delta < 0 && this.events.length > 0) {
      // Drain credit backwards across active window events so overlapping turns never leak phantom tokens.
      // Preserve `kind: "request"` entries (even at 0 tokens) so requestsLastMin remains accurate.
      let remainingCredit = Math.abs(delta);
      let totalCredited = 0;
      for (let i = this.events.length - 1; i >= 0 && remainingCredit > 0; i--) {
        const ev = this.events[i]!;
        if (ev.tokens <= 0) continue;
        const credit = Math.min(ev.tokens, remainingCredit);
        ev.tokens -= credit;
        remainingCredit -= credit;
        totalCredited += credit;
      }
      this.totalTokensLifetime = Math.max(0, this.totalTokensLifetime - totalCredited);
    }
    return this.getStatus(15, now);
  }

  private getUsedTokens(now = Date.now()): number {
    this.prune(now);
    let sum = 0;
    for (const ev of this.events) sum += ev.tokens;
    return sum;
  }

  private computeWaitMs(neededToFree: number, now = Date.now()): number {
    if (neededToFree <= 0 || this.events.length === 0) return 0;
    let freed = 0;
    for (const ev of this.events) {
      freed += ev.tokens;
      if (freed >= neededToFree) {
        return Math.max(250, ev.at + WINDOW_MS - now);
      }
    }
    return WINDOW_MS;
  }

  getStatus(basePulseIntervalSec = 15, now = Date.now()): TpmGovernorStatus {
    this.prune(now);
    const usedTpm = this.getUsedTokens(now);
    const remainingTpm = Math.max(0, this.limitTpm - usedTpm);
    const utilizationPct = Number(Math.min(100, (usedTpm / this.limitTpm) * 100).toFixed(1));
    const softLimitTpm = Math.floor(this.limitTpm * 0.75);
    const hardLimitTpm = Math.floor(this.limitTpm * 0.9);
    const compactMode = usedTpm >= softLimitTpm;
    const throttled = usedTpm >= hardLimitTpm;
    const nextAvailableMs = throttled ? this.computeWaitMs(usedTpm - softLimitTpm, now) : 0;
    const requestsLastMin = this.events.filter((e) => e.kind === "request").length;

    // Adaptive cadence scaling so high-frequency pulses stay smoothly inside 65,000 TPM
    let recommendedPulseIntervalSec = Math.max(5, basePulseIntervalSec);
    if (throttled) {
      recommendedPulseIntervalSec = Math.max(basePulseIntervalSec * 3, Math.ceil(nextAvailableMs / 1000) + 2);
    } else if (compactMode) {
      recommendedPulseIntervalSec = Math.max(basePulseIntervalSec * 2, 25);
    } else if (utilizationPct >= 55) {
      recommendedPulseIntervalSec = Math.round(basePulseIntervalSec * 1.4);
    }

    return {
      limitTpm: this.limitTpm,
      usedTpm,
      remainingTpm,
      utilizationPct,
      softLimitTpm,
      hardLimitTpm,
      compactMode,
      throttled,
      nextAvailableMs,
      requestsLastMin,
      totalTokensLifetime: this.totalTokensLifetime,
      totalTurnsLifetime: this.totalTurnsLifetime,
      recommendedPulseIntervalSec,
    };
  }
}
