package com.personalaibot.trading.state

import kotlin.math.min

data class WeekendGapInput(
    val nowMs: Long,
    val symbol: String = "",
    val assetClass: String? = null,
    val taperScale: Double = QuantWeekendGapGuard.DEFAULT_TAPER_SCALE,
    val baseRiskMultiplier: Double = 1.0,
    val isReduceOnly: Boolean = false,
    val isStopExit: Boolean = false,
)

data class WeekendGapResult(
    val allowed: Boolean,
    val band: String,
    val reason: String?,
    val assetClass: String,
    val utcDayOfWeek: Int,
    val minuteOfDayUtc: Double,
    val scaleFactor: Double,
    val riskMultiplier: Double,
    val reopensAtMs: Long?,
    val minutesUntilTransition: Double,
    val exemptedExit: Boolean,
)

/**
 * Weekend-Gap & Pre-Close Illiquidity Guard.
 * Pure UTC epoch arithmetic (zero platform date/TZ APIs) — exact `<= 1e-6` parity
 * with Web `packages/llm-router/src/weekend-gap-guard.ts`.
 */
internal object QuantWeekendGapGuard {
    const val MS_PER_MIN = 60_000L
    const val MS_PER_DAY = 86_400_000L
    const val FRIDAY_TAPER_START_MIN = 19 * 60 + 30 // 1170 (19:30 UTC)
    const val FRIDAY_BLOCK_START_MIN = 20 * 60 + 30 // 1230 (20:30 UTC)
    const val SUNDAY_REOPEN_MIN = 22 * 60 + 15 // 1335 (22:15 UTC)
    const val DEFAULT_TAPER_SCALE = 0.5

    private val CRYPTO_PREFIXES = listOf(
        "BTC",
        "ETH",
        "SOL",
        "BNB",
        "XRP",
        "DOGE",
        "ADA",
        "AVAX",
        "LINK",
        "DOT",
        "MATIC",
        "LTC",
        "SUI",
        "TON",
    )

    private val FX_CODES = setOf("EUR", "USD", "GBP", "JPY", "CHF", "AUD", "CAD", "NZD")

    fun resolveAssetClass(symbol: String = "", explicit: String? = null): String {
        if (explicit == "crypto" || explicit == "fx" || explicit == "metals" || explicit == "equity") {
            return explicit
        }
        val raw = symbol.trim().uppercase()
        val colonIdx = raw.lastIndexOf(':')
        val sub = if (colonIdx >= 0) raw.substring(colonIdx + 1) else raw
        val bare = buildString {
            for (ch in sub) {
                if (ch in 'A'..'Z' || ch in '0'..'9') append(ch)
            }
        }
        if (bare.isEmpty()) return "equity"
        if (
            bare.endsWith("USDT") ||
            bare.endsWith("USDC") ||
            bare.endsWith("BUSD") ||
            bare.contains("PERP") ||
            CRYPTO_PREFIXES.any { p -> bare == p || (bare.startsWith(p) && bare.endsWith("USD")) }
        ) {
            return "crypto"
        }
        if (
            bare.startsWith("XAU") ||
            bare.startsWith("XAG") ||
            bare.startsWith("XPT") ||
            bare.startsWith("XPD") ||
            bare == "GOLD" ||
            bare == "SILVER"
        ) {
            return "metals"
        }
        if (bare.length == 6 && bare.substring(0, 3) in FX_CODES && bare.substring(3, 6) in FX_CODES) {
            return "fx"
        }
        return "equity"
    }

    fun evaluateWeekendGapGuard(input: WeekendGapInput): WeekendGapResult {
        val safeBase = if (input.baseRiskMultiplier.isFinite() && input.baseRiskMultiplier >= 0.0) {
            input.baseRiskMultiplier
        } else 1.0
        val safeTaperScale = if (input.taperScale.isFinite() && input.taperScale > 0.0) {
            min(1.0, input.taperScale)
        } else DEFAULT_TAPER_SCALE
        val assetClass = resolveAssetClass(input.symbol, input.assetClass)

        if (input.isReduceOnly || input.isStopExit) {
            return WeekendGapResult(
                allowed = true,
                band = "EXIT_EXEMPT",
                reason = null,
                assetClass = assetClass,
                utcDayOfWeek = -1,
                minuteOfDayUtc = -1.0,
                scaleFactor = 1.0,
                riskMultiplier = 1.0,
                reopensAtMs = null,
                minutesUntilTransition = 0.0,
                exemptedExit = true,
            )
        }

        if (input.nowMs < 0L || input.nowMs > 8_640_000_000_000_000L) {
            return WeekendGapResult(
                allowed = false,
                band = "INVALID_WEEKEND_INPUT",
                reason = "INVALID_WEEKEND_TIMESTAMP",
                assetClass = assetClass,
                utcDayOfWeek = -1,
                minuteOfDayUtc = -1.0,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                reopensAtMs = null,
                minutesUntilTransition = 0.0,
                exemptedExit = false,
            )
        }

        val dayIndex = input.nowMs / MS_PER_DAY
        val utcDayOfWeek = (((dayIndex + 4L) % 7L) + 7L).toInt() % 7 // 0=Sun .. 5=Fri, 6=Sat
        val msInDay = input.nowMs - dayIndex * MS_PER_DAY
        val minuteOfDayUtc = msInDay.toDouble() / MS_PER_MIN.toDouble()

        if (assetClass == "crypto") {
            return WeekendGapResult(
                allowed = true,
                band = "CRYPTO_24_7_CLEAR",
                reason = null,
                assetClass = assetClass,
                utcDayOfWeek = utcDayOfWeek,
                minuteOfDayUtc = minuteOfDayUtc,
                scaleFactor = 1.0,
                riskMultiplier = safeBase,
                reopensAtMs = null,
                minutesUntilTransition = 0.0,
                exemptedExit = false,
            )
        }

        // Friday pre-close taper: 19:30 <= UTC < 20:30
        if (
            utcDayOfWeek == 5 &&
            minuteOfDayUtc >= FRIDAY_TAPER_START_MIN.toDouble() &&
            minuteOfDayUtc < FRIDAY_BLOCK_START_MIN.toDouble()
        ) {
            return WeekendGapResult(
                allowed = true,
                band = "PRE_CLOSE_TAPER_HALF",
                reason = "WEEKEND_PRE_CLOSE_TAPER",
                assetClass = assetClass,
                utcDayOfWeek = utcDayOfWeek,
                minuteOfDayUtc = minuteOfDayUtc,
                scaleFactor = safeTaperScale,
                riskMultiplier = safeBase * safeTaperScale,
                reopensAtMs = null,
                minutesUntilTransition = FRIDAY_BLOCK_START_MIN.toDouble() - minuteOfDayUtc,
                exemptedExit = false,
            )
        }

        // Hard weekend entry block: Fri >= 20:30 UTC, all Sat, Sun < 22:15 UTC
        val inFridayClosed = utcDayOfWeek == 5 && minuteOfDayUtc >= FRIDAY_BLOCK_START_MIN.toDouble()
        val inSaturdayClosed = utcDayOfWeek == 6
        val inSundayClosed = utcDayOfWeek == 0 && minuteOfDayUtc < SUNDAY_REOPEN_MIN.toDouble()
        if (inFridayClosed || inSaturdayClosed || inSundayClosed) {
            val sunDayOffset = when (utcDayOfWeek) {
                5 -> 2L
                6 -> 1L
                else -> 0L
            }
            val reopensAtMs = (dayIndex + sunDayOffset) * MS_PER_DAY + SUNDAY_REOPEN_MIN.toLong() * MS_PER_MIN
            return WeekendGapResult(
                allowed = false,
                band = "WEEKEND_BLOCKED",
                reason = "WEEKEND_MARKET_CLOSED",
                assetClass = assetClass,
                utcDayOfWeek = utcDayOfWeek,
                minuteOfDayUtc = minuteOfDayUtc,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                reopensAtMs = reopensAtMs,
                minutesUntilTransition = (reopensAtMs - input.nowMs).toDouble() / MS_PER_MIN.toDouble(),
                exemptedExit = false,
            )
        }

        return WeekendGapResult(
            allowed = true,
            band = "CLEAR_FULL",
            reason = null,
            assetClass = assetClass,
            utcDayOfWeek = utcDayOfWeek,
            minuteOfDayUtc = minuteOfDayUtc,
            scaleFactor = 1.0,
            riskMultiplier = safeBase,
            reopensAtMs = null,
            minutesUntilTransition = 0.0,
            exemptedExit = false,
        )
    }
}
