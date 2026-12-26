package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang

enum class LiquidityWindowKind {
    LDN_NY_OVERLAP,
    LONDON_SESSION,
    NY_SESSION,
    ASIA_RANGE,
    WEEKEND_THIN,
}

data class WatchlistLiquidityWindow(
    val kind: LiquidityWindowKind,
    val utcHour: Int,
    val isoDayOfWeek: Int, // 1=Mon..7=Sun
    val isPeakLiquidity: Boolean,
    val isThinLiquidity: Boolean,
)

/**
 * Pure KMP UTC global-liquidity window detector for `WatchlistScreen`.
 * Identifies London/NY peak overlap (`13–16 UTC`), London (`08–12 UTC`),
 * NY (`17–21 UTC`), Asia range (`00–07 UTC`), and FX/Crypto weekend thinning
 * (`Fri 22:00 UTC -> Sun 21:59 UTC`). Zero new fields added to `Strings`.
 */
object WatchlistLiquidityWindowHelper {
    private const val MS_PER_DAY = 86_400_000L

    private fun floorDiv(a: Long, b: Long): Long =
        if (a >= 0L) a / b else ((a + 1L) / b) - 1L

    fun evaluate(epochUtcMs: Long): WatchlistLiquidityWindow? {
        if (epochUtcMs <= 0L) return null
        val hour = AutoBotSessionHelper.utcHourOf(epochUtcMs) ?: return null
        val days = floorDiv(epochUtcMs, MS_PER_DAY)
        val dow = (((days + 3L) % 7L + 7L) % 7L).toInt() + 1 // 1=Mon..7=Sun

        val isWeekendThin = dow == 6 || (dow == 7 && hour < 22) || (dow == 5 && hour >= 22)
        val kind = when {
            isWeekendThin -> LiquidityWindowKind.WEEKEND_THIN
            hour in 13..16 -> LiquidityWindowKind.LDN_NY_OVERLAP
            hour in 8..12 -> LiquidityWindowKind.LONDON_SESSION
            hour in 17..21 -> LiquidityWindowKind.NY_SESSION
            else -> LiquidityWindowKind.ASIA_RANGE
        }

        return WatchlistLiquidityWindow(
            kind = kind,
            utcHour = hour,
            isoDayOfWeek = dow,
            isPeakLiquidity = kind == LiquidityWindowKind.LDN_NY_OVERLAP,
            isThinLiquidity = kind == LiquidityWindowKind.WEEKEND_THIN,
        )
    }

    fun pillText(kind: LiquidityWindowKind, lang: AppLang): String = when (kind) {
        LiquidityWindowKind.LDN_NY_OVERLAP -> when (lang) {
            AppLang.TH -> "LDN×NY พีค"
            AppLang.EN -> "LDN×NY PEAK"
            AppLang.ZH -> "欧美重叠高峰"
            AppLang.VI -> "ĐỈNH LDN×NY"
            AppLang.ID -> "PUNCAK LDN×NY"
        }
        LiquidityWindowKind.LONDON_SESSION -> when (lang) {
            AppLang.TH -> "ลอนดอน"
            AppLang.EN -> "LDN OPEN"
            AppLang.ZH -> "欧盘时段"
            AppLang.VI -> "PHIÊN ÂU"
            AppLang.ID -> "SESI LDN"
        }
        LiquidityWindowKind.NY_SESSION -> when (lang) {
            AppLang.TH -> "นิวยอร์ก"
            AppLang.EN -> "NY OPEN"
            AppLang.ZH -> "美盘时段"
            AppLang.VI -> "PHIÊN MỸ"
            AppLang.ID -> "SESI NY"
        }
        LiquidityWindowKind.ASIA_RANGE -> when (lang) {
            AppLang.TH -> "กรอบเอเชีย"
            AppLang.EN -> "ASIA RNG"
            AppLang.ZH -> "亚盘震荡"
            AppLang.VI -> "BIÊN Á"
            AppLang.ID -> "RENTANG ASIA"
        }
        LiquidityWindowKind.WEEKEND_THIN -> when (lang) {
            AppLang.TH -> "เสาร์อาทิตย์บาง"
            AppLang.EN -> "WKND THIN"
            AppLang.ZH -> "周末清淡"
            AppLang.VI -> "CUỐI TUẦN MỎNG"
            AppLang.ID -> "AKHIR PEKAN"
        }
    }
}
