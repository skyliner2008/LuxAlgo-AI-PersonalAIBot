package com.personalaibot.trading.ui.screens

import androidx.compose.ui.graphics.Color
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.model.WatchlistItem
import com.personalaibot.trading.theme.VelaColors
import kotlin.math.round

enum class MarketSessionKind {
    CRYPTO_24_7,
    FOREX_OPEN,
    FOREX_CLOSED,
    US_OPEN,
    US_EXTENDED,
    US_CLOSED,
    SET_OPEN,
    SET_CLOSED,
}

/**
 * Pure KMP market session & live bid/ask spread helper (zero java.time dependency).
 */
object WatchlistSessionHelper {
    private const val MS_PER_DAY = 86_400_000L

    private fun floorDiv(a: Long, b: Long): Long = if (a >= 0L) a / b else ((a + 1L) / b) - 1L

    private data class UtcDateTime(
        val year: Int,
        val month: Int, // 1..12
        val day: Int,   // 1..31
        val dow: Int,   // 1=Mon..7=Sun
        val minOfDay: Int,
    )

    private fun toUtcDateTime(epochMs: Long): UtcDateTime {
        val days = floorDiv(epochMs, MS_PER_DAY)
        val msInDay = epochMs - days * MS_PER_DAY
        val minOfDay = (msInDay / 60_000L).toInt()
        val dow = (((days + 3L) % 7L + 7L) % 7L).toInt() + 1

        // Howard Hinnant civil-from-days algorithm
        val z = days + 719_468L
        val era = floorDiv(z, 146_097L)
        val doe = z - era * 146_097L
        val yoe = (doe - doe / 1_460L + doe / 36_524L - doe / 146_096L) / 365L
        var y = yoe + era * 400L
        val doy = doe - (365L * yoe + yoe / 4L - yoe / 100L)
        val mp = (5L * doy + 2L) / 153L
        val d = (doy - (153L * mp + 2L) / 5L + 1L).toInt()
        val m = (if (mp < 10L) mp + 3L else mp - 9L).toInt()
        if (m <= 2) y += 1L
        return UtcDateTime(y.toInt(), m, d, dow, minOfDay)
    }

    private fun isUsDstUtc(utc: UtcDateTime): Boolean {
        if (utc.month in 4..10) return true
        if (utc.month < 3 || utc.month > 11) return false
        val daysSinceSunday = utc.dow % 7 // Sun=0, Mon=1..Sat=6
        val prevSun = utc.day - daysSinceSunday
        return if (utc.month == 3) {
            if (prevSun < 8) false
            else if (utc.dow == 7 && utc.day in 8..14) utc.minOfDay >= 7 * 60
            else true
        } else {
            // November: ends 1st Sunday 06:00 UTC
            if (prevSun < 1) true
            else if (utc.dow == 7 && utc.day in 1..7) utc.minOfDay < 6 * 60
            else false
        }
    }

    private fun shiftMinutes(dow: Int, minOfDay: Int, deltaMin: Int): Pair<Int, Int> {
        var total = minOfDay + deltaMin
        var nextDow = dow
        while (total < 0) {
            total += 1440
            nextDow = if (nextDow == 1) 7 else nextDow - 1
        }
        while (total >= 1440) {
            total -= 1440
            nextDow = if (nextDow == 7) 1 else nextDow + 1
        }
        return nextDow to total
    }

    fun resolveSession(item: WatchlistItem, nowUtcMs: Long): MarketSessionKind {
        val sym = item.symbol.uppercase()
        val exch = item.exchange.uppercase()
        val cls = item.assetClass.lowercase()
        val feed = item.feedMode.lowercase()

        if (cls == "crypto" || feed == "crypto" || sym.endsWith("USDT") || exch == "BINANCE") {
            return MarketSessionKind.CRYPTO_24_7
        }

        val utc = toUtcDateTime(nowUtcMs)

        // SET Thailand (ICT = UTC+7, Mon-Fri 10:00-12:30 & 14:00-16:30)
        if (exch == "SET" || sym.startsWith("SET:") || feed == "thailand") {
            val (bkkDow, bkkMin) = shiftMinutes(utc.dow, utc.minOfDay, 7 * 60)
            val isWeekday = bkkDow in 1..5
            val morning = bkkMin in (10 * 60) until (12 * 60 + 30)
            val afternoon = bkkMin in (14 * 60) until (16 * 60 + 30)
            return if (isWeekday && (morning || afternoon)) MarketSessionKind.SET_OPEN else MarketSessionKind.SET_CLOSED
        }

        // US Equities (Eastern Time, Mon-Fri 09:30-16:00 regular, 04:00-09:30 & 16:00-20:00 extended)
        if (exch in setOf("NASDAQ", "NYSE", "AMEX", "ARCA") || feed == "america") {
            val offsetMin = if (isUsDstUtc(utc)) -4 * 60 else -5 * 60
            val (etDow, etMin) = shiftMinutes(utc.dow, utc.minOfDay, offsetMin)
            if (etDow !in 1..5) return MarketSessionKind.US_CLOSED
            return when {
                etMin in (9 * 60 + 30) until (16 * 60) -> MarketSessionKind.US_OPEN
                etMin in (4 * 60) until (9 * 60 + 30) || etMin in (16 * 60) until (20 * 60) -> MarketSessionKind.US_EXTENDED
                else -> MarketSessionKind.US_CLOSED
            }
        }

        // Forex & Precious Metals (24/5: Sun 22:00 UTC -> Fri 22:00 UTC)
        val isOpenFx = when (utc.dow) {
            6 -> false
            7 -> utc.minOfDay >= 22 * 60
            5 -> utc.minOfDay < 22 * 60
            else -> true
        }
        return if (isOpenFx) MarketSessionKind.FOREX_OPEN else MarketSessionKind.FOREX_CLOSED
    }

    fun formatSpread(bid: Double?, ask: Double?, spreadLabel: String): String? {
        if (bid == null || ask == null) return null
        if (!bid.isFinite() || !ask.isFinite() || bid <= 0.0 || ask < bid) return null
        val spread = ask - bid
        if (spread <= 0.0) return null
        val mid = (bid + ask) / 2.0
        val bps = (spread / mid) * 10_000.0
        if (!bps.isFinite()) return null
        val formatted = if (bps < 0.1) "<0.1" else {
            val tenths = round(bps * 10.0).toLong()
            "${tenths / 10}.${tenths % 10}"
        }
        return "$spreadLabel ${formatted}bp"
    }

    fun formatUtcClock(epochMs: Long): String {
        if (epochMs <= 0L) return ""
        val days = floorDiv(epochMs, MS_PER_DAY)
        val secInDay = ((epochMs - days * MS_PER_DAY) / 1000L).toInt().coerceIn(0, 86_399)
        val hh = (secInDay / 3600).toString().padStart(2, '0')
        val mm = ((secInDay % 3600) / 60).toString().padStart(2, '0')
        val ss = (secInDay % 60).toString().padStart(2, '0')
        return "$hh:$mm:$ss UTC"
    }
}

internal fun sessionLabel(kind: MarketSessionKind, strings: Strings): String = when (kind) {
    MarketSessionKind.CRYPTO_24_7 -> strings.wlSessionCrypto
    MarketSessionKind.FOREX_OPEN -> strings.wlSessionFxOpen
    MarketSessionKind.FOREX_CLOSED -> strings.wlSessionFxClosed
    MarketSessionKind.US_OPEN -> strings.wlSessionUsOpen
    MarketSessionKind.US_EXTENDED -> strings.wlSessionUsExt
    MarketSessionKind.US_CLOSED -> strings.wlSessionUsClosed
    MarketSessionKind.SET_OPEN -> strings.wlSessionSetOpen
    MarketSessionKind.SET_CLOSED -> strings.wlSessionSetClosed
}

internal fun sessionColor(kind: MarketSessionKind): Color = when (kind) {
    MarketSessionKind.CRYPTO_24_7 -> VelaColors.AccentCyan
    MarketSessionKind.FOREX_OPEN, MarketSessionKind.US_OPEN, MarketSessionKind.SET_OPEN -> VelaColors.BullBright
    MarketSessionKind.US_EXTENDED -> Color(0xFFF59E0B)
    MarketSessionKind.FOREX_CLOSED, MarketSessionKind.US_CLOSED, MarketSessionKind.SET_CLOSED -> VelaColors.TextMuted
}
