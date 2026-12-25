package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.indicators.IndicatorMath
import com.personalaibot.trading.model.MarketBar
import com.personalaibot.trading.model.SignalOpportunityItem
import com.personalaibot.trading.model.TradeProposalItem
import com.personalaibot.trading.model.WatchlistItem
import com.personalaibot.trading.state.QuantPaperEngine
import kotlin.math.abs

/**
 * Pure KMP multi-symbol Watchlist opportunity scanner powered by [QuantPaperEngine.computeConfluence].
 * Zero Android/iOS/network dependencies so ranking, pinning priority, and proposal math are unit-tested.
 */
object WatchlistScannerHelper {
    const val MAX_SCAN_SYMBOLS = 8

    fun selectTargets(
        watchlist: List<WatchlistItem>,
        maxCount: Int = MAX_SCAN_SYMBOLS,
    ): List<WatchlistItem> =
        WatchlistOrderHelper.sortPinnedFirst(watchlist).take(maxCount.coerceAtLeast(1))

    fun scoreItem(
        item: WatchlistItem,
        bars: List<MarketBar>,
        timeframe: String,
        equity: Double,
        tvRating: String = item.rating ?: "NEUTRAL",
        tvRsi: Double? = null,
    ): SignalOpportunityItem? {
        if (bars.size < 20) return null
        val activePrice = bars.lastOrNull()?.close?.takeIf { it.isFinite() && it > 0.0 }
            ?: item.price.takeIf { it.isFinite() && it > 0.0 }
            ?: return null

        val closes = bars.map { it.close }
        val ema20 = IndicatorMath.ema(closes, 20)
        val ema50 = IndicatorMath.ema(closes, 50)
        val conf = QuantPaperEngine.computeConfluence(
            bars = bars,
            activePrice = activePrice,
            ema20Series = ema20,
            ema50Series = ema50,
            tvRating = tvRating,
            tvRsi = tvRsi,
            equity = equity,
        )
        return SignalOpportunityItem(
            symbol = item.symbol,
            displaySymbol = item.displayTitle,
            assetClass = item.assetClass,
            timeframe = timeframe,
            price = activePrice,
            decimals = item.decimals,
            bias = conf.bias,
            score = conf.score,
            confidence = conf.confidence,
            rsi = conf.rsi,
            atrPct = conf.atrPct,
            tpPct = conf.tpPct,
            slPct = conf.slPct,
            notionalUsd = conf.notionalUsd,
            pinned = item.pinned,
            tvRating = tvRating.uppercase(),
            breakdown = conf.breakdown,
        )
    }

    fun rankOpportunities(items: List<SignalOpportunityItem>): List<SignalOpportunityItem> =
        items.sortedWith(
            compareBy<SignalOpportunityItem>(
                { if (it.bias == "neutral") 1 else 0 },
                { -abs(it.score) },
                { -it.confidence },
                { if (it.pinned) 0 else 1 },
                { it.displaySymbol },
            ),
        )

    fun buildProposalFromOpportunity(
        op: SignalOpportunityItem,
        nowMs: Long,
    ): TradeProposalItem? {
        if (op.bias != "long" && op.bias != "short") return null
        if (!op.price.isFinite() || op.price <= 0.0) return null
        val isLong = op.bias == "long"
        val side = if (isLong) "buy" else "sell"
        val tpPrice = if (isLong) op.price * (1.0 + op.tpPct / 100.0) else op.price * (1.0 - op.tpPct / 100.0)
        val slPrice = if (isLong) op.price * (1.0 - op.slPct / 100.0) else op.price * (1.0 + op.slPct / 100.0)
        return TradeProposalItem(
            id = "scan-${op.displaySymbol}-$nowMs",
            symbol = op.symbol,
            displaySymbol = op.displaySymbol,
            timeframe = op.timeframe,
            side = side,
            confidence = op.confidence,
            entryPrice = op.price,
            takeProfitPrice = tpPrice,
            stopLossPrice = slPrice,
            tpPct = op.tpPct,
            slPct = op.slPct,
            notionalUsd = op.notionalUsd,
            reason = op.breakdown,
            createdAt = "scanner",
        )
    }
}
