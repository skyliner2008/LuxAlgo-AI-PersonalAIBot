package com.personalaibot.trading.state

import kotlin.math.floor
import kotlin.math.max

data class RolloverAuctionGuardInput(
    val assetClass: String,
    val nowMs: Long,
    val baseRiskMultiplier: Double = 1.0,
    val taperMultiplier: Double = QuantRolloverAuctionGuard.DEFAULT_TAPER_MULTIPLIER,
    val fxBufferMin: Double = QuantRolloverAuctionGuard.FX_ROLLOVER_DEFAULT_BUFFER_MIN,
    val equityPostBufferMin: Double = QuantRolloverAuctionGuard.EQUITY_OPEN_DEFAULT_POST_BUFFER_MIN,
    val isReduceOnly: Boolean = false,
    val isStopExit: Boolean = false,
)

data class RolloverAuctionGuardResult(
    val assetClass: String,
    val allowed: Boolean,
    val band: String,
    val reason: String?,
    val inHardBlock: Boolean,
    val inBufferTaper: Boolean,
    val isUsEasternDst: Boolean,
    val taperApplied: Boolean,
    val exemptedExit: Boolean,
    val remainingWindowMs: Long,
    val riskMultiplier: Double,
)

/**
 * Session-Open Auction & Daily FX Rollover Illiquidity Guard.
 * Protects entries against:
 *  1. Daily FX / Metals rollover spread-blowout (`21:55–22:15 UTC` hard block `0x`,
 *     ±5m outer buffer taper `0.5x`: `21:50–21:55` & `22:15–22:20 UTC`).
 *  2. US Equity opening-auction whipsaws (`09:30–09:35 ET` hard block `0x`,
 *     post-open buffer taper `0.5x`: `09:35–09:40 ET`, Mon–Fri, pure DST math).
 * Crypto is exempt 24/7; `isReduceOnly` and `isStopExit` exits are always exempt (`1.0x`).
 * Exact `<= 1e-6` parity with Web `packages/llm-router/src/rollover-guard.ts`.
 */
internal object QuantRolloverAuctionGuard {
    const val DEFAULT_TAPER_MULTIPLIER = 0.5
    const val FX_ROLLOVER_START_MIN_UTC = 21 * 60 + 55L
    const val FX_ROLLOVER_END_MIN_UTC = 22 * 60 + 15L
    const val FX_ROLLOVER_DEFAULT_BUFFER_MIN = 5.0
    const val EQUITY_OPEN_START_MIN_ET = 9 * 60 + 30L
    const val EQUITY_OPEN_END_MIN_ET = 9 * 60 + 35L
    const val EQUITY_OPEN_DEFAULT_POST_BUFFER_MIN = 5.0

    private const val MS_PER_MIN = 60_000L
    private const val MS_PER_HOUR = 3_600_000L
    private const val MS_PER_DAY = 86_400_000L

    private val HIDDEN_CHARS_RE = Regex("[\\u0000-\\u001F\\u007F\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u206F\\uFEFF]+")

    private fun normalizeAssetClass(raw: String): String = when (val c = HIDDEN_CHARS_RE.replace(raw, "").trim().lowercase()) {
        "fx", "metals", "equity", "crypto" -> c
        else -> "equity"
    }

    private fun floorDivLong(a: Long, b: Long): Long = floor(a.toDouble() / b.toDouble()).toLong()

    private fun daysFromCivil(year: Long, month: Long, day: Long): Long {
        val y = if (month <= 2L) year - 1L else year
        val era = floorDivLong(y, 400L)
        val yoe = y - era * 400L
        val mPrime = month + if (month > 2L) -3L else 9L
        val doy = floorDivLong(153L * mPrime + 2L, 5L) + day - 1L
        val doe = yoe * 365L + floorDivLong(yoe, 4L) - floorDivLong(yoe, 100L) + doy
        return era * 146097L + doe - 719468L
    }

    private fun yearFromDays(epochDay: Long): Long {
        val z = epochDay + 719468L
        val era = floorDivLong(z, 146097L)
        val doe = z - era * 146097L
        val yoe = floorDivLong(doe - floorDivLong(doe, 1460L) + floorDivLong(doe, 36524L) - floorDivLong(doe, 146096L), 365L)
        val y = yoe + era * 400L
        val doy = doe - (365L * yoe + floorDivLong(yoe, 4L) - floorDivLong(yoe, 100L))
        val mp = floorDivLong(5L * doy + 2L, 153L)
        val m = mp + if (mp < 10L) 3L else -9L
        return y + if (m <= 2L) 1L else 0L
    }

    private fun dayOfWeekFromEpochDay(epochDay: Long): Long = ((epochDay % 7L) + 11L) % 7L

    private fun nthSundayEpochDay(year: Long, month: Long, n: Long): Long {
        val firstDay = daysFromCivil(year, month, 1L)
        val firstDow = dayOfWeekFromEpochDay(firstDay)
        val toFirstSun = (7L - firstDow) % 7L
        return firstDay + toFirstSun + (n - 1L) * 7L
    }

    fun isUsEasternDstUtc(timestampMs: Long): Boolean {
        if (timestampMs <= 0L) return false
        val utcDay = floorDivLong(timestampMs, MS_PER_DAY)
        val year = yearFromDays(utcDay)
        val dstStartMs = nthSundayEpochDay(year, 3L, 2L) * MS_PER_DAY + 7L * MS_PER_HOUR
        val dstEndMs = nthSundayEpochDay(year, 11L, 1L) * MS_PER_DAY + 6L * MS_PER_HOUR
        return timestampMs in dstStartMs until dstEndMs
    }

    fun evaluateRolloverAuctionGuard(input: RolloverAuctionGuardInput): RolloverAuctionGuardResult {
        val assetClass = normalizeAssetClass(input.assetClass)
        val safeNow = if (input.nowMs > 0L) input.nowMs else 0L
        val safeBase = if (input.baseRiskMultiplier.isFinite() && input.baseRiskMultiplier >= 0.0) {
            input.baseRiskMultiplier
        } else {
            1.0
        }
        val safeTaperMult = if (input.taperMultiplier.isFinite() && input.taperMultiplier > 0.0 && input.taperMultiplier <= 1.0) {
            input.taperMultiplier
        } else {
            DEFAULT_TAPER_MULTIPLIER
        }
        val fxBufMin = if (input.fxBufferMin.isFinite() && input.fxBufferMin >= 0.0) input.fxBufferMin else FX_ROLLOVER_DEFAULT_BUFFER_MIN
        val eqPostBufMin = if (input.equityPostBufferMin.isFinite() && input.equityPostBufferMin >= 0.0) {
            input.equityPostBufferMin
        } else {
            EQUITY_OPEN_DEFAULT_POST_BUFFER_MIN
        }
        val isExit = input.isReduceOnly || input.isStopExit
        val isDst = if (safeNow > 0L) isUsEasternDstUtc(safeNow) else false

        var inHardBlock = false
        var inBufferTaper = false
        var remainingWindowMs = 0L
        var blockReason: String? = null
        var taperReason: String? = null

        if (safeNow > 0L && assetClass != "crypto") {
            if (assetClass == "fx" || assetClass == "metals") {
                val utcMsOfDay = ((safeNow % MS_PER_DAY) + MS_PER_DAY) % MS_PER_DAY
                val startMs = FX_ROLLOVER_START_MIN_UTC * MS_PER_MIN
                val endMs = FX_ROLLOVER_END_MIN_UTC * MS_PER_MIN
                val bufMs = (fxBufMin * MS_PER_MIN.toDouble()).toLong()
                val preStartMs = startMs - bufMs
                val postEndMs = endMs + bufMs
                if (utcMsOfDay in startMs..endMs) {
                    inHardBlock = true
                    blockReason = "FX_ROLLOVER_ILLIQUIDITY_BLOCK"
                    remainingWindowMs = max(0L, endMs - utcMsOfDay)
                } else if (fxBufMin > 0.0 && utcMsOfDay in preStartMs..postEndMs) {
                    inBufferTaper = true
                    taperReason = "FX_ROLLOVER_BUFFER_TAPER"
                    remainingWindowMs = if (utcMsOfDay < startMs) max(0L, startMs - utcMsOfDay) else max(0L, postEndMs - utcMsOfDay)
                }
            } else if (assetClass == "equity") {
                val etMs = safeNow - (if (isDst) 4L else 5L) * MS_PER_HOUR
                val etDay = floorDivLong(etMs, MS_PER_DAY)
                val etDow = dayOfWeekFromEpochDay(etDay)
                if (etDow in 1L..5L) {
                    val etMsOfDay = ((etMs % MS_PER_DAY) + MS_PER_DAY) % MS_PER_DAY
                    val startMs = EQUITY_OPEN_START_MIN_ET * MS_PER_MIN
                    val endMs = EQUITY_OPEN_END_MIN_ET * MS_PER_MIN
                    val postEndMs = endMs + (eqPostBufMin * MS_PER_MIN.toDouble()).toLong()
                    if (etMsOfDay in startMs..endMs) {
                        inHardBlock = true
                        blockReason = "EQUITY_OPEN_AUCTION_BLOCK"
                        remainingWindowMs = max(0L, endMs - etMsOfDay)
                    } else if (eqPostBufMin > 0.0 && etMsOfDay in (endMs + 1L)..postEndMs) {
                        inBufferTaper = true
                        taperReason = "EQUITY_OPEN_AUCTION_TAPER"
                        remainingWindowMs = max(0L, postEndMs - etMsOfDay)
                    }
                }
            }
        }

        return when {
            isExit -> RolloverAuctionGuardResult(
                assetClass, true, "EXIT_EXEMPT", null, inHardBlock, inBufferTaper,
                isDst, false, true, remainingWindowMs, 1.0,
            )
            inHardBlock -> RolloverAuctionGuardResult(
                assetClass, false, "HARD_BLOCK", blockReason, true, false,
                isDst, false, false, remainingWindowMs, 0.0,
            )
            inBufferTaper -> RolloverAuctionGuardResult(
                assetClass, true, "BUFFER_TAPER", taperReason, false, true,
                isDst, true, false, remainingWindowMs, safeBase * safeTaperMult,
            )
            else -> RolloverAuctionGuardResult(
                assetClass, true, "CLEAR", null, false, false,
                isDst, false, false, 0L, safeBase,
            )
        }
    }
}
