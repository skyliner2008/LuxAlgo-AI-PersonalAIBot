/**
 * Per-provider circuit breaker for live market feeds (`BINANCE`, `TRADINGVIEW_BARS`, `TRADINGVIEW_SCAN`, `YAHOO`).
 * Exact parity with Mobile `MarketProviderCircuitBreaker.kt`:
 * trips after `failureThreshold` consecutive failures (default 3) and opens for `cooldownMs` (default 45s),
 * allowing callers to skip degraded endpoints immediately and fall back to stale cache or failover feeds.
 */

export const PROVIDER_BINANCE = "BINANCE";
export const PROVIDER_YAHOO = "YAHOO";
export const PROVIDER_TRADINGVIEW_BARS = "TRADINGVIEW_BARS";
export const PROVIDER_TRADINGVIEW_SCAN = "TRADINGVIEW_SCAN";
export const DEFAULT_FEED_FAILURE_THRESHOLD = 3;
export const DEFAULT_FEED_COOLDOWN_MS = 45_000;

export interface ProviderHealthEntry {
  open: boolean;
  consecutiveFailures: number;
  remainingCooldownMs: number;
}

const CB_HIDDEN_CHARS_RE = /[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]+/g;

export class MarketProviderCircuitBreaker {
  private readonly failureThreshold: number;
  private readonly cooldownMs: number;
  private readonly failureCounts = new Map<string, number>();
  private readonly openUntilMs = new Map<string, number>();

  constructor(
    failureThreshold = DEFAULT_FEED_FAILURE_THRESHOLD,
    cooldownMs = DEFAULT_FEED_COOLDOWN_MS,
  ) {
    this.failureThreshold =
      Number.isFinite(failureThreshold) && failureThreshold >= 1
        ? Math.floor(failureThreshold)
        : DEFAULT_FEED_FAILURE_THRESHOLD;
    this.cooldownMs =
      Number.isFinite(cooldownMs) && cooldownMs >= 1
        ? Math.floor(cooldownMs)
        : DEFAULT_FEED_COOLDOWN_MS;
  }

  private normalize(provider: string): string {
    return (typeof provider === "string" ? provider : "")
      .replace(CB_HIDDEN_CHARS_RE, "")
      .trim()
      .toUpperCase();
  }

  recordSuccess(provider: string): void {
    const key = this.normalize(provider);
    if (!key) return;
    this.failureCounts.delete(key);
    this.openUntilMs.delete(key);
  }

  /** Records a failure and returns true if this failure tripped the breaker into OPEN state. */
  recordFailure(provider: string, nowMs = Date.now()): boolean {
    const key = this.normalize(provider);
    if (!key) return false;
    const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
    const count = (this.failureCounts.get(key) ?? 0) + 1;
    this.failureCounts.set(key, count);
    if (count >= this.failureThreshold) {
      this.openUntilMs.set(key, safeNow + this.cooldownMs);
      return true;
    }
    return false;
  }

  remainingCooldownMs(provider: string, nowMs = Date.now()): number {
    const key = this.normalize(provider);
    if (!key) return 0;
    const until = this.openUntilMs.get(key);
    if (until === undefined) return 0;
    const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
    const rem = until - safeNow;
    if (rem <= 0) {
      this.openUntilMs.delete(key);
      this.failureCounts.delete(key);
      return 0;
    }
    return rem;
  }

  isOpen(provider: string, nowMs = Date.now()): boolean {
    return this.remainingCooldownMs(provider, nowMs) > 0;
  }

  consecutiveFailures(provider: string): number {
    const key = this.normalize(provider);
    if (!key) return 0;
    return this.failureCounts.get(key) ?? 0;
  }

  getSnapshot(nowMs = Date.now()): Record<string, ProviderHealthEntry> {
    const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
    const providers = new Set([
      PROVIDER_BINANCE,
      PROVIDER_TRADINGVIEW_BARS,
      PROVIDER_TRADINGVIEW_SCAN,
      PROVIDER_YAHOO,
      ...this.failureCounts.keys(),
      ...this.openUntilMs.keys(),
    ]);
    const out: Record<string, ProviderHealthEntry> = {};
    for (const p of providers) {
      const rem = this.remainingCooldownMs(p, safeNow);
      out[p] = {
        open: rem > 0,
        consecutiveFailures: this.failureCounts.get(p) ?? 0,
        remainingCooldownMs: rem,
      };
    }
    return out;
  }

  reset(): void {
    this.failureCounts.clear();
    this.openUntilMs.clear();
  }
}
