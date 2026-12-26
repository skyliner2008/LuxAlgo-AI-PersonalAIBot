package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.WatchlistItem

data class MenuSessionPulse(
    val total: Int,
    val openCount: Int,
    val extendedCount: Int,
    val closedCount: Int,
    val cryptoCount: Int,
) {
    val hasOpen: Boolean
        get() = openCount > 0

    val allClosed: Boolean
        get() = total > 0 && openCount == 0 && extendedCount == 0
}

/**
 * Pure KMP watchlist market-hours pulse counter reusing [WatchlistSessionHelper].
 * Zero new fields added to `Strings` (JVM 255-slot guard).
 */
object MenuSessionPulseHelper {

    fun summarize(watchlist: List<WatchlistItem>, nowUtcMs: Long): MenuSessionPulse {
        if (watchlist.isEmpty()) {
            return MenuSessionPulse(total = 0, openCount = 0, extendedCount = 0, closedCount = 0, cryptoCount = 0)
        }
        val safeNow = if (nowUtcMs > 0L) nowUtcMs else 0L
        var openCount = 0
        var extendedCount = 0
        var closedCount = 0
        var cryptoCount = 0

        for (item in watchlist) {
            when (WatchlistSessionHelper.resolveSession(item, safeNow)) {
                MarketSessionKind.CRYPTO_24_7 -> {
                    openCount += 1
                    cryptoCount += 1
                }
                MarketSessionKind.FOREX_OPEN,
                MarketSessionKind.US_OPEN,
                MarketSessionKind.SET_OPEN,
                -> openCount += 1
                MarketSessionKind.US_EXTENDED -> extendedCount += 1
                MarketSessionKind.FOREX_CLOSED,
                MarketSessionKind.US_CLOSED,
                MarketSessionKind.SET_CLOSED,
                -> closedCount += 1
            }
        }
        return MenuSessionPulse(
            total = watchlist.size,
            openCount = openCount,
            extendedCount = extendedCount,
            closedCount = closedCount,
            cryptoCount = cryptoCount,
        )
    }

    fun headerLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ตลาดตอนนี้"
        AppLang.EN -> "Markets"
        AppLang.ZH -> "市场状态"
        AppLang.VI -> "Thị trường"
        AppLang.ID -> "Pasar"
    }

    fun openPillLabel(count: Int, lang: AppLang): String {
        val n = count.coerceAtLeast(0)
        return when (lang) {
            AppLang.TH -> "เปิด $n"
            AppLang.EN -> "$n Open"
            AppLang.ZH -> "开盘 $n"
            AppLang.VI -> "Mở $n"
            AppLang.ID -> "Buka $n"
        }
    }

    fun extendedPillLabel(count: Int, lang: AppLang): String {
        val n = count.coerceAtLeast(0)
        return when (lang) {
            AppLang.TH -> "นอกเวลา $n"
            AppLang.EN -> "$n Ext"
            AppLang.ZH -> "盘前/后 $n"
            AppLang.VI -> "Ngoài $n"
            AppLang.ID -> "Ekst $n"
        }
    }

    fun closedPillLabel(count: Int, lang: AppLang): String {
        val n = count.coerceAtLeast(0)
        return when (lang) {
            AppLang.TH -> "ปิด $n"
            AppLang.EN -> "$n Closed"
            AppLang.ZH -> "休市 $n"
            AppLang.VI -> "Đóng $n"
            AppLang.ID -> "Tutup $n"
        }
    }
}
