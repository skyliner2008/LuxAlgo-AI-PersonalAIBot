import type { PineDrawingLabel, PineStrategyTrade, Timeframe } from "@luxalgo-ai/shared";
import type { TradeExecution } from "@luxalgo/vela/plugin";

function timeframeSeconds(tf: Timeframe): number {
  switch (tf) {
    case "1m":
      return 60;
    case "5m":
      return 300;
    case "15m":
      return 900;
    case "1h":
      return 3600;
    case "4h":
      return 14_400;
    case "1d":
      return 86_400;
  }
}

export function condenseTradeLabel(
  raw: string | undefined,
  kind: "entry" | "exit",
  side: "buy" | "sell",
): string {
  const clean = (raw ?? "").trim();
  if (kind === "exit") {
    if (/\btp\b|take\s*profit|target/i.test(clean)) return "TP";
    if (/\bsl\b|stop\s*loss|\bstop\b/i.test(clean)) return "SL";
    return "X";
  }
  if (
    !clean ||
    /^(long|short|buy|sell|enter\s*long|enter\s*short|long\s*entry|short\s*entry)$/i.test(clean)
  ) {
    return side === "buy" ? "L" : "S";
  }
  return clean.length <= 6 ? clean.toUpperCase() : side === "buy" ? "L" : "S";
}

/**
 * Prevents overlapping Pine strategy entry/exit markers on dense lower-timeframe charts.
 * Walks newest-first so the most recent live signals are always preserved, enforces
 * timeframe-scaled minimum bar spacing, caps total markers, and returns ascending order.
 */
export function declutterPineTrades(rawTrades: PineStrategyTrade[], timeframe: Timeframe): TradeExecution[] {
  const candidates: TradeExecution[] = [];
  for (const t of rawTrades) {
    if (Number.isFinite(t.entryTime) && t.entryTime > 0 && Number.isFinite(t.entryPrice) && t.entryPrice > 0) {
      const side: "buy" | "sell" = t.size >= 0 ? "buy" : "sell";
      candidates.push({
        time: t.entryTime,
        price: t.entryPrice,
        side,
        kind: "entry",
        label: condenseTradeLabel(t.entryId, "entry", side),
        qty: Math.abs(t.size),
        tradeId: String(t.id),
      });
    }
    if (
      t.exitTime !== undefined &&
      t.exitPrice !== undefined &&
      Number.isFinite(t.exitTime) &&
      t.exitTime > 0 &&
      Number.isFinite(t.exitPrice) &&
      t.exitPrice > 0
    ) {
      const side: "buy" | "sell" = t.size >= 0 ? "sell" : "buy";
      candidates.push({
        time: t.exitTime,
        price: t.exitPrice,
        side,
        kind: "exit",
        label: condenseTradeLabel(t.exitId, "exit", side),
        qty: Math.abs(t.size),
        tradeId: String(t.id),
      });
    }
  }
  if (candidates.length === 0) return [];

  const sampleTime = candidates[candidates.length - 1]!.time;
  const barUnit = sampleTime > 1e12 ? timeframeSeconds(timeframe) * 1000 : timeframeSeconds(timeframe);
  const minSameSideBars = timeframe === "1m" ? 4 : timeframe === "5m" ? 2 : 1;
  const minAnyBars = timeframe === "1m" ? 2 : timeframe === "5m" ? 1 : 0;
  const maxMarkers = timeframe === "1m" ? 16 : timeframe === "5m" ? 24 : 32;

  const minSameGap = minSameSideBars * barUnit;
  const minAnyGap = minAnyBars * barUnit;

  // Prefer newest signals first; keep deterministic tie-breaking with entries before exits on identical bar
  const newestFirst = [...candidates].sort((a, b) => {
    if (b.time !== a.time) return b.time - a.time;
    if (a.kind === b.kind) return 0;
    return a.kind === "entry" ? -1 : 1;
  });

  const kept: TradeExecution[] = [];
  for (const cand of newestFirst) {
    if (kept.length >= maxMarkers) break;
    const tooCloseAny = minAnyGap > 0 && kept.some((k) => Math.abs(k.time - cand.time) < minAnyGap);
    if (tooCloseAny) continue;
    const tooCloseSame = kept.some(
      (k) => k.kind === cand.kind && k.side === cand.side && Math.abs(k.time - cand.time) < minSameGap,
    );
    if (tooCloseSame) continue;
    kept.push(cand);
  }

  return kept.sort((a, b) => a.time - b.time);
}

/**
 * Deduplicates overlapping Pine drawing labels anchored on identical bar/price slots
 * and caps the total label count on dense lower timeframes (newest labels preserved).
 */
export function declutterPineLabels(rawLabels: PineDrawingLabel[], timeframe: Timeframe): PineDrawingLabel[] {
  if (rawLabels.length === 0) return [];
  const maxLabels = timeframe === "1m" ? 24 : 40;
  const seenSlots = new Set<string>();
  const kept: PineDrawingLabel[] = [];

  for (let i = rawLabels.length - 1; i >= 0; i--) {
    const lb = rawLabels[i]!;
    const yKey = Number.isFinite(lb.y) ? lb.y.toFixed(4) : "na";
    const slotKey = `${lb.xloc}|${lb.x}|${lb.yloc}|${yKey}|${(lb.text ?? "").trim()}`;
    if (seenSlots.has(slotKey)) continue;
    seenSlots.add(slotKey);
    kept.push(lb);
    if (kept.length >= maxLabels) break;
  }

  return kept.reverse();
}
