/**
 * Live-telemetry pre-trade admission bridge extracted from `orchestrator-risk.ts`
 * (Wave 102, Cycle 576) — strict acyclic DAG, zero API/behavior drift, 39 stages frozen.
 */
import { evaluatePreTradeAdmission, type PreTradeAdmissionResult } from "./order-admission.js";
import type { LiveRiskMarketContext } from "./orchestrator-cycle.js";
import type { ExecSnapshotPayload, JournalOverviewPayload } from "./orchestrator-risk.js";

export interface LiveAdmissionEvaluation {
  admission: PreTradeAdmissionResult | null;
  effectiveProposedQty: number;
  effectiveNotionalUsd: number;
  effectiveStopLossUsd: number;
}

export function evaluateStage2LiveAdmission(params: {
  symbol: string;
  bias: "long" | "short" | "neutral";
  currentPrice: number;
  stopLoss: number;
  takeProfit: number;
  proposedQty: number;
  proposedNotionalUsd: number;
  estimatedStopLossUsd: number;
  stopDist: number;
  qtyScale: number;
  equity: number;
  dailyStartEquity: number;
  atrValue: number;
  assetSlippageBps: number;
  nowMs: number;
  marketContext?: LiveRiskMarketContext;
  execSnap: ExecSnapshotPayload | null;
  journalData: JournalOverviewPayload | null;
  closedRecentPnls: number[];
}): LiveAdmissionEvaluation {
  const {
    symbol,
    bias,
    currentPrice,
    stopLoss,
    takeProfit,
    proposedQty,
    proposedNotionalUsd,
    estimatedStopLossUsd,
    stopDist,
    qtyScale,
    equity,
    dailyStartEquity,
    atrValue,
    assetSlippageBps,
    nowMs,
    marketContext: mc,
    execSnap,
    journalData: j,
    closedRecentPnls,
  } = params;

  const stripHiddenChars = (raw: string): string =>
    raw.replace(/[\u0000-\u001F\u007F\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g, "").trim();
  const normBias = typeof bias === "string" ? stripHiddenChars(bias).toLowerCase() : "";
  if (
    (normBias !== "long" && normBias !== "short") ||
    !Number.isFinite(proposedQty) ||
    proposedQty <= 0 ||
    !Number.isFinite(proposedNotionalUsd) ||
    proposedNotionalUsd <= 0
  ) {
    return {
      admission: null,
      effectiveProposedQty: proposedQty,
      effectiveNotionalUsd: proposedNotionalUsd,
      effectiveStopLossUsd: estimatedStopLossUsd,
    };
  }

  const cleanSymbol = stripHiddenChars(symbol);
  const upperSym = cleanSymbol.toUpperCase();
  const assetClass =
    upperSym.endsWith("USDT") || upperSym.includes("BTC") || upperSym.includes("ETH")
      ? "crypto"
      : upperSym.includes("XAU") || upperSym.includes("XAG")
        ? "metals"
        : upperSym.includes("EUR") || upperSym.includes("GBP") || upperSym.includes("JPY") || upperSym.startsWith("FX:")
          ? "fx"
          : "equity";

  const hasBidAsk =
    typeof mc?.bid === "number" && Number.isFinite(mc.bid) && mc.bid > 0 &&
    typeof mc?.ask === "number" && Number.isFinite(mc.ask) && mc.ask >= mc.bid;
  const safeMid = hasBidAsk ? mc!.bid! / 2 + mc!.ask! / 2 : 0;
  const rawMidSpreadBps =
    hasBidAsk && Number.isFinite(safeMid) && safeMid > 0
      ? ((mc!.ask! - mc!.bid!) / safeMid) * 10_000
      : null;
  const derivedSpreadBps =
    typeof mc?.spreadBps === "number" && Number.isFinite(mc.spreadBps) && mc.spreadBps >= 0
      ? mc.spreadBps === 0
        ? 0
        : mc.spreadBps
      : rawMidSpreadBps !== null && Number.isFinite(rawMidSpreadBps) && rawMidSpreadBps >= 0
        ? rawMidSpreadBps === 0
          ? 0
          : rawMidSpreadBps
        : null;
  const safeAtrValue = Number.isFinite(atrValue) && atrValue > 0 ? atrValue : 0;
  const safeNowMs = Number.isFinite(nowMs) && nowMs > 0 ? Math.floor(nowMs) : Date.now();
  const safeOpenPrice =
    typeof mc?.openPrice === "number" && Number.isFinite(mc.openPrice) && mc.openPrice > 0 ? mc.openPrice : null;
  const safePrevClose =
    typeof mc?.prevClose === "number" && Number.isFinite(mc.prevClose) && mc.prevClose > 0 ? mc.prevClose : null;
  const MAX_NTP_SKEW_MS = 5_000;
  const normalizeLiveTsMs = (raw: number | undefined | null): number | null => {
    if (typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) return null;
    const ms = Math.floor(raw >= 1 && raw <= 999_999_999_999 ? raw * 1_000 : raw);
    if (!Number.isFinite(ms) || ms <= 0) return null;
    if (ms <= safeNowMs) return ms;
    return ms - safeNowMs <= MAX_NTP_SKEW_MS ? safeNowMs : null;
  };
  const safeQuoteMs = normalizeLiveTsMs(mc?.quoteTimestampMs);
  const safeSignalMs = normalizeLiveTsMs(mc?.signalTimestampMs);
  const quoteTs = safeQuoteMs ?? safeNowMs;

  const parseTsMs = (raw: string | number | undefined): number | null => {
    if (typeof raw === "number") {
      if (!Number.isFinite(raw) || raw <= 0) return null;
      const floored = Math.floor(raw);
      return floored > 0 && floored <= safeNowMs ? floored : null;
    }
    if (typeof raw === "string") {
      const cleaned = stripHiddenChars(raw);
      if (!cleaned) return null;
      const parsed = Date.parse(cleaned);
      return Number.isFinite(parsed) && parsed > 0 && parsed <= safeNowMs ? Math.floor(parsed) : null;
    }
    return null;
  };

  const churnEntries: Array<{ symbol: string; timestampMs: number }> = [];
  for (const t of Array.isArray(j?.recentTrades) ? j.recentTrades : []) {
    if (!t || typeof t !== "object") continue;
    const ts = parseTsMs(t.openedAt) ?? parseTsMs(t.closedAt);
    const sym = typeof t.symbol === "string" ? stripHiddenChars(t.symbol) : "";
    if (ts !== null && sym) {
      churnEntries.push({ symbol: sym, timestampMs: ts });
    }
  }
  const openHoldRecords: Array<{ symbol: string; side: "long" | "short"; openedAtMs: number }> = [];
  for (const p of Array.isArray(execSnap?.positions) ? execSnap.positions : []) {
    if (!p || typeof p !== "object") continue;
    if (typeof p.quantity !== "number" || !Number.isFinite(p.quantity) || Math.abs(p.quantity) <= 1e-6) continue;
    const openedMs = parseTsMs(p.openedAt);
    const sym = typeof p.symbol === "string" ? stripHiddenChars(p.symbol) : "";
    if (openedMs !== null && sym) {
      const pSide = p.quantity >= 0 ? ("long" as const) : ("short" as const);
      openHoldRecords.push({ symbol: sym, side: pSide, openedAtMs: openedMs });
      churnEntries.push({ symbol: sym, timestampMs: openedMs });
    }
  }

  const classifyCluster = (rawSym: string): string => {
    const u = stripHiddenChars(rawSym).toUpperCase();
    if (!u) return "US_EQUITY";
    if (u.endsWith("USDT") || u.includes("BTC") || u.includes("ETH") || u.includes("SOL")) return "CRYPTO_MAJOR";
    if (u.includes("XAU") || u.includes("XAG") || u.includes("GOLD") || u.includes("SILVER")) return "METALS";
    if (u.includes("EUR") || u.includes("GBP") || u.includes("JPY") || u.includes("AUD") || u.includes("CAD") || u.includes("CHF") || u.includes("NZD") || u.startsWith("FX:")) return "FX_G10";
    return "US_EQUITY";
  };
  const resolveBeta = (cluster: string): number => {
    const beta =
      cluster === "CRYPTO_MAJOR" ? 1.6 : cluster === "METALS" ? 0.6 : cluster === "FX_G10" ? 0.4 : 1.0;
    return Number.isFinite(beta) && beta > 0 ? beta : 1.0;
  };

  const activeCluster = classifyCluster(cleanSymbol);
  const candidateBeta = resolveBeta(activeCluster);
  const sectorPositions: Array<{ cluster: string; notionalUsd: number }> = [];
  const betaPositions: Array<{ notionalUsd: number; side: "long" | "short"; beta: number }> = [];
  for (const p of Array.isArray(execSnap?.positions) ? execSnap.positions : []) {
    if (!p || typeof p !== "object") continue;
    if (typeof p.quantity !== "number" || !Number.isFinite(p.quantity) || Math.abs(p.quantity) <= 1e-6) continue;
    const sym = typeof p.symbol === "string" ? stripHiddenChars(p.symbol) : "";
    if (!sym) continue;
    const fallbackPx =
      typeof p.currentPrice === "number" && Number.isFinite(p.currentPrice) && p.currentPrice > 0
        ? p.currentPrice
        : typeof p.averageEntryPrice === "number" && Number.isFinite(p.averageEntryPrice) && p.averageEntryPrice > 0
          ? p.averageEntryPrice
          : 0;
    const rawNotional =
      typeof p.marketValue === "number" && Number.isFinite(p.marketValue) && Math.abs(p.marketValue) > 0
        ? Math.abs(p.marketValue)
        : Math.abs(p.quantity * fallbackPx);
    if (!Number.isFinite(rawNotional) || rawNotional <= 0) continue;
    const pCluster = classifyCluster(sym);
    sectorPositions.push({ cluster: pCluster, notionalUsd: rawNotional });
    betaPositions.push({ notionalUsd: rawNotional, side: p.quantity >= 0 ? "long" : "short", beta: resolveBeta(pCluster) });
  }

  const cleanBaselineAtrs = Array.isArray(mc?.baselineAtrs)
    ? mc.baselineAtrs.filter(
        (v): v is number =>
          typeof v === "number" && Number.isFinite(v) && v > 0 && (safeAtrValue <= 0 || Number.isFinite(safeAtrValue / v)),
      )
    : [];
  const cleanBaselineSpreads = Array.isArray(mc?.baselineSpreadsBps)
    ? mc.baselineSpreadsBps.filter(
        (v): v is number =>
          typeof v === "number" &&
          Number.isFinite(v) &&
          v > 0 &&
          (derivedSpreadBps === null || !Number.isFinite(derivedSpreadBps) || Number.isFinite(derivedSpreadBps / v)),
      )
    : [];

  const rawTpEdgeBps =
    Number.isFinite(currentPrice) && currentPrice > 0 && Number.isFinite(takeProfit) && takeProfit > 0
      ? (Math.abs(takeProfit - currentPrice) / currentPrice) * 10_000
      : 0;
  const expectedTpEdgeBps = Number.isFinite(rawTpEdgeBps) && rawTpEdgeBps > 0 ? rawTpEdgeBps : 0;
  const safeAssetSlippageBps =
    Number.isFinite(assetSlippageBps) && assetSlippageBps > 0 ? assetSlippageBps : 0;
  const rawHalfSpreadBps =
    derivedSpreadBps !== null && Number.isFinite(derivedSpreadBps) && derivedSpreadBps > 0
      ? derivedSpreadBps / 2
      : 0;
  const estSideSlippageBps = Math.max(safeAssetSlippageBps, Number.isFinite(rawHalfSpreadBps) ? rawHalfSpreadBps : 0);
  const cleanRealizedVolPct =
    typeof mc?.realizedAnnualVolPct === "number" && Number.isFinite(mc.realizedAnnualVolPct) && mc.realizedAnnualVolPct > 0
      ? mc.realizedAnnualVolPct
      : null;
  const rawGrossNotionalUsd = sectorPositions.reduce((acc, p) => {
    const next = acc + p.notionalUsd;
    return Number.isFinite(next) ? next : Number.MAX_VALUE;
  }, 0);
  const existingGrossNotionalUsd = Number.isFinite(rawGrossNotionalUsd) && rawGrossNotionalUsd >= 0 ? rawGrossNotionalUsd : 0;
  const rawPostOrderMarginUsedUsd = existingGrossNotionalUsd + proposedNotionalUsd;
  const postOrderMarginUsedUsd = Number.isFinite(rawPostOrderMarginUsedUsd)
    ? rawPostOrderMarginUsedUsd
    : Number.MAX_VALUE;
  const derivedLiqPrice =
    normBias === "long" ? currentPrice * 0.5 : currentPrice * 1.5;
  const safeEquity = Number.isFinite(equity) && equity > 0 ? equity : 0;
  const safeDailyStartEquity =
    Number.isFinite(dailyStartEquity) && dailyStartEquity > 0 ? dailyStartEquity : safeEquity;
  const cleanClosedPnls = Array.isArray(closedRecentPnls)
    ? closedRecentPnls.filter((v) => Number.isFinite(v)).map((v) => (v === 0 ? 0 : v))
    : [];
  const closedReturnsPct =
    safeEquity > 0
      ? cleanClosedPnls
          .map((pnl) => (pnl / safeEquity) * 100)
          .filter((r) => Number.isFinite(r))
          .map((r) => (r === 0 ? 0 : r))
      : [];

  const utcDayStart = Math.floor(safeNowMs / 86_400_000) * 86_400_000;
  const elapsedHours = Math.max(0.25, (safeNowMs - utcDayStart) / 3_600_000);

  const safeFundingRate =
    typeof mc?.fundingRateBpsPer8h === "number" && Number.isFinite(mc.fundingRateBpsPer8h)
      ? mc.fundingRateBpsPer8h === 0
        ? 0
        : mc.fundingRateBpsPer8h
      : null;
  const safeExpectedHoldHours =
    typeof mc?.expectedHoldHours === "number" && Number.isFinite(mc.expectedHoldHours) && mc.expectedHoldHours >= 0
      ? mc.expectedHoldHours === 0
        ? 0
        : Math.min(mc.expectedHoldHours, 24 * 365)
      : 24;

  const safeHalfSpreadBps =
    Number.isFinite(estSideSlippageBps) && estSideSlippageBps > 0 ? estSideSlippageBps : 0;
  const depthTier =
    activeCluster === "CRYPTO_MAJOR" || activeCluster === "FX_G10" ? "TIER_1" : "TIER_2";

  const cleanTimeframe = typeof mc?.timeframe === "string" ? stripHiddenChars(mc.timeframe) || "15m" : "15m";
  const admission = evaluatePreTradeAdmission({
    symbol: cleanSymbol,
    side: normBias,
    timeframe: cleanTimeframe,
    entryPrice: currentPrice,
    stopLossPrice: stopLoss,
    takeProfitPrice: takeProfit,
    proposedNotionalUsd,
    equity: safeEquity,
    dailyStartEquity: safeDailyStartEquity,
    intradayHighWaterMark: Math.max(safeEquity, safeDailyStartEquity),
    dailyLossLimitUsd: 5_000,
    baseRiskPerTradePct: 0.75,
    sessionStartMs: utcDayStart,
    nowMs: safeNowMs,
    quoteTimestampMs: quoteTs,
    bid: hasBidAsk ? mc!.bid! : null,
    ask: hasBidAsk ? mc!.ask! : null,
    spreadBps: derivedSpreadBps,
    openPrice: safeOpenPrice,
    prevClose: safePrevClose,
    atrValue: safeAtrValue,
    roundTripSlippageBps: safeAssetSlippageBps,
    sessionLiquidity: { assetClass },
    drawdownVelocity:
      safeEquity > 0 && Number.isFinite(elapsedHours) && elapsedHours > 0
        ? {
            peakEquity: Math.max(safeEquity, safeDailyStartEquity),
            currentEquity: safeEquity,
            elapsedHours,
          }
        : null,
    lossStreak: cleanClosedPnls.length > 0 ? { closedTradePnls: cleanClosedPnls } : null,
    orderChurn: churnEntries.length > 0 ? { recentEntries: churnEntries } : null,
    positionHold: openHoldRecords.length > 0 ? { openPositions: openHoldRecords } : null,
    sectorCluster: { activeCluster, existingPositions: sectorPositions },
    directionalBeta: {
      existingPositions: betaPositions,
      candidateNotionalUsd: proposedNotionalUsd,
      candidateSide: normBias,
      candidateBeta,
    },
    gapShock:
      safeOpenPrice !== null &&
      safePrevClose !== null &&
      safeAtrValue > 0 &&
      Number.isFinite((safeOpenPrice - safePrevClose) / safeAtrValue)
        ? { openPrice: safeOpenPrice, prevClose: safePrevClose, atr: safeAtrValue }
        : null,
    quoteStaleness: safeQuoteMs !== null ? { quoteMs: safeQuoteMs } : null,
    signalFreshness: safeSignalMs !== null ? { signalTimestampMs: safeSignalMs } : null,
    volumeParticipation:
      typeof mc?.rollingBarDollarVolumeUsd === "number" &&
      Number.isFinite(mc.rollingBarDollarVolumeUsd) &&
      mc.rollingBarDollarVolumeUsd > 0 &&
      Number.isFinite(proposedNotionalUsd / mc.rollingBarDollarVolumeUsd)
        ? { rollingBarDollarVolumeUsd: mc.rollingBarDollarVolumeUsd }
        : null,
    atrShock:
      safeAtrValue > 0 && cleanBaselineAtrs.length > 0
        ? { currentAtr: safeAtrValue, baselineAtrs: cleanBaselineAtrs }
        : null,
    spreadVelocity:
      derivedSpreadBps !== null && Number.isFinite(derivedSpreadBps) && derivedSpreadBps > 0 && cleanBaselineSpreads.length > 0
        ? { liveSpreadBps: derivedSpreadBps, baselineSpreadsBps: cleanBaselineSpreads }
        : null,
    slippageBudget:
      expectedTpEdgeBps > 0
        ? {
            entrySlippageBps: safeHalfSpreadBps,
            exitSlippageBps: safeHalfSpreadBps,
            expectedTpEdgeBps,
            roundTripFeeBps: 8,
          }
        : null,
    volTarget:
      cleanRealizedVolPct !== null
        ? { realizedAnnualVolPct: cleanRealizedVolPct }
        : null,
    marginBuffer:
      safeEquity > 0 &&
      Number.isFinite(currentPrice) &&
      currentPrice > 0 &&
      Number.isFinite(stopLoss) &&
      stopLoss > 0 &&
      Number.isFinite(stopDist) &&
      stopDist > 0 &&
      Number.isFinite(postOrderMarginUsedUsd) &&
      postOrderMarginUsedUsd >= 0 &&
      Number.isFinite(derivedLiqPrice) &&
      derivedLiqPrice > 0
        ? {
            postOrderMarginUsedUsd,
            liquidationPrice: derivedLiqPrice,
          }
        : null,
    tailCvar: closedReturnsPct.length > 0 ? { returnsPct: closedReturnsPct } : null,
    weekendGap: { assetClass },
    fillLatency:
      typeof mc?.fillLatencyMs === "number" && Number.isFinite(mc.fillLatencyMs) && mc.fillLatencyMs >= 0
        ? { fillLatencyMs: mc.fillLatencyMs === 0 ? 0 : mc.fillLatencyMs, realizedSlippageBps: safeHalfSpreadBps }
        : null,
    fundingCarry:
      safeFundingRate !== null
        ? { signedRateBpsPer8h: safeFundingRate }
        : null,
    carryCost:
      safeFundingRate !== null && expectedTpEdgeBps > 0
        ? {
            assetClass,
            side: normBias,
            expectedHoldHours: safeExpectedHoldHours,
            expectedTpBps: expectedTpEdgeBps,
            fundingRateBpsPer8h: safeFundingRate,
          }
        : null,
    depthImpact:
      typeof mc?.topOfBookDepthUsd === "number" &&
      Number.isFinite(mc.topOfBookDepthUsd) &&
      mc.topOfBookDepthUsd > 0 &&
      Number.isFinite(proposedNotionalUsd) &&
      proposedNotionalUsd > 0 &&
      Number.isFinite(proposedNotionalUsd / mc.topOfBookDepthUsd)
        ? {
            tier: depthTier,
            orderNotionalUsd: proposedNotionalUsd,
            topOfBookDepthUsd: mc.topOfBookDepthUsd,
            orderType: "market",
            halfSpreadBps: safeHalfSpreadBps,
          }
        : null,
    profitTargetPct: null,
  });

  let effectiveProposedQty = proposedQty;
  let effectiveNotionalUsd = proposedNotionalUsd;
  let effectiveStopLossUsd = estimatedStopLossUsd;
  if (admission.allowed && admission.effectiveRiskMultiplier > 0 && admission.effectiveRiskMultiplier < 0.999) {
    const safeQtyScale = Number.isFinite(qtyScale) && qtyScale > 0 ? qtyScale : 1;
    const scaled = Math.floor(proposedQty * admission.effectiveRiskMultiplier * safeQtyScale + 1e-12) / safeQtyScale;
    if (Number.isFinite(scaled) && scaled > 0) {
      effectiveProposedQty = scaled;
      effectiveNotionalUsd = Number((effectiveProposedQty * currentPrice).toFixed(2));
      effectiveStopLossUsd = Number((effectiveProposedQty * stopDist).toFixed(2));
    }
  }

  return { admission, effectiveProposedQty, effectiveNotionalUsd, effectiveStopLossUsd };
}
