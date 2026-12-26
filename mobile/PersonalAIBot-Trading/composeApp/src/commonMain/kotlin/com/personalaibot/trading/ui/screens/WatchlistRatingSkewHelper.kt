package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.WatchlistItem

enum class WatchlistRatingSkewState {
    BULLISH,
    BEARISH,
    MIXED,
    EMPTY,
}

data class WatchlistRatingSkewSummary(
    val state: WatchlistRatingSkewState,
    val ratedTotal: Int,
    val skippedCount: Int,
    val strongBuyCount: Int,
    val buyCount: Int,
    val neutralCount: Int,
    val sellCount: Int,
    val strongSellCount: Int,
    val bullCount: Int,
    val bearCount: Int,
    val strongCount: Int,
    val netSkewPct: Double,
)

/**
 * Pure KMP TradingView rating-consensus skew & strong-signal counter pill for
 * `WatchlistScreen`'s compact header strip. Mirrors Web's `intelMarketPulse`
 * normalization (`STRONG_BUY`..`STRONG_SELL`) with zero new fields added to `Strings`.
 */
object WatchlistRatingSkewHelper {
    const val SKEW_THRESHOLD_PCT: Double = 20.0
    private val WHITESPACE_REGEX = Regex("\\s+")

    fun summarize(items: List<WatchlistItem>): WatchlistRatingSkewSummary {
        var strongBuy = 0
        var buy = 0
        var neutral = 0
        var sell = 0
        var strongSell = 0
        var skipped = 0

        for (item in items) {
            val raw = item.rating?.trim()?.uppercase()?.replace(WHITESPACE_REGEX, "_") ?: ""
            when (raw) {
                "STRONG_BUY" -> strongBuy++
                "BUY" -> buy++
                "NEUTRAL" -> neutral++
                "SELL" -> sell++
                "STRONG_SELL" -> strongSell++
                else -> skipped++
            }
        }

        val bull = strongBuy + buy
        val bear = strongSell + sell
        val total = bull + neutral + bear
        if (total == 0) {
            return WatchlistRatingSkewSummary(
                state = WatchlistRatingSkewState.EMPTY,
                ratedTotal = 0,
                skippedCount = skipped,
                strongBuyCount = 0,
                buyCount = 0,
                neutralCount = 0,
                sellCount = 0,
                strongSellCount = 0,
                bullCount = 0,
                bearCount = 0,
                strongCount = 0,
                netSkewPct = 0.0,
            )
        }

        val bullPct = (bull.toDouble() / total.toDouble()) * 100.0
        val bearPct = (bear.toDouble() / total.toDouble()) * 100.0
        val netSkewPct = bullPct - bearPct
        val state = when {
            netSkewPct >= SKEW_THRESHOLD_PCT -> WatchlistRatingSkewState.BULLISH
            netSkewPct <= -SKEW_THRESHOLD_PCT -> WatchlistRatingSkewState.BEARISH
            else -> WatchlistRatingSkewState.MIXED
        }

        return WatchlistRatingSkewSummary(
            state = state,
            ratedTotal = total,
            skippedCount = skipped,
            strongBuyCount = strongBuy,
            buyCount = buy,
            neutralCount = neutral,
            sellCount = sell,
            strongSellCount = strongSell,
            bullCount = bull,
            bearCount = bear,
            strongCount = strongBuy + strongSell,
            netSkewPct = netSkewPct,
        )
    }

    fun pillText(summary: WatchlistRatingSkewSummary, lang: AppLang): String {
        val strongPart = if (summary.strongCount > 0) " ★${summary.strongCount}" else ""
        val ratio = "▲${summary.bullCount}/▼${summary.bearCount}$strongPart"
        return when (summary.state) {
            WatchlistRatingSkewState.BULLISH -> when (lang) {
                AppLang.TH -> "ขาขึ้น $ratio"
                AppLang.EN -> "BULL $ratio"
                AppLang.ZH -> "偏多 $ratio"
                AppLang.VI -> "TĂNG $ratio"
                AppLang.ID -> "NAIK $ratio"
            }
            WatchlistRatingSkewState.BEARISH -> when (lang) {
                AppLang.TH -> "ขาลง $ratio"
                AppLang.EN -> "BEAR $ratio"
                AppLang.ZH -> "偏空 $ratio"
                AppLang.VI -> "GIẢM $ratio"
                AppLang.ID -> "TURUN $ratio"
            }
            WatchlistRatingSkewState.MIXED -> when (lang) {
                AppLang.TH -> "กลาง $ratio"
                AppLang.EN -> "MIX $ratio"
                AppLang.ZH -> "中性 $ratio"
                AppLang.VI -> "TRUNG $ratio"
                AppLang.ID -> "NETRAL $ratio"
            }
            WatchlistRatingSkewState.EMPTY -> when (lang) {
                AppLang.TH -> "ไม่มี Rating"
                AppLang.EN -> "No Rating"
                AppLang.ZH -> "无评级"
                AppLang.VI -> "Chưa có ĐG"
                AppLang.ID -> "Tanpa Nilai"
            }
        }
    }
}
