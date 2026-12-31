package com.personalaibot.trading.state

import kotlin.math.floor

/**
 * Session-Liquidity & Off-Hours Rollover Guard.
 * Deterministic, stateless, zero extra dependencies — strict acyclic DAG.
 * Exact `<= 1e-6` parity with Web `packages/llm-router/src/session-liquidity-guard.ts`.
 */
object SessionLiquidityGuard {
    const val DEFAULT_TAPER_SCALE = 0.5
    const val ROLLOVER_START_MIN_UTC = 21 * 60 + 55 // 1315
    const val ROLLOVER_END_MIN_UTC = 22 * 60 + 15 // 1335
    const val LIQUID_START_MIN_UTC = 6 * 60 // 360
    private val HIDDEN_CHARS_RE = Regex("[\\u0000-\\u001F\\u007F\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u206F\\uFEFF]+")

    data class Input(
        val assetClass: String,
        val nowMs: Double,
        val taperScale: Double = DEFAULT_TAPER_SCALE,
        val baseRiskMultiplier: Double = 1.0,
        val isReduceOnly: Boolean = false,
        val isStopExit: Boolean = false,
    )

    data class Result(
        val allowed: Boolean,
        val band: String,
        val reason: String?,
        val minuteOfDayUtc: Int,
        val scaleFactor: Double,
        val riskMultiplier: Double,
        val exemptedExit: Boolean,
    )

    fun evaluate(input: Input): Result {
        val safeBase = if (input.baseRiskMultiplier.isFinite() && input.baseRiskMultiplier >= 0.0) {
            input.baseRiskMultiplier
        } else {
            1.0
        }
        val safeTaperScale = if (input.taperScale.isFinite() && input.taperScale > 0.0) {
            minOf(1.0, input.taperScale)
        } else {
            DEFAULT_TAPER_SCALE
        }

        if (input.isReduceOnly || input.isStopExit) {
            return Result(
                allowed = true,
                band = "EXIT_EXEMPT",
                reason = null,
                minuteOfDayUtc = -1,
                scaleFactor = 1.0,
                riskMultiplier = 1.0,
                exemptedExit = true,
            )
        }

        val asset = input.assetClass.replace(HIDDEN_CHARS_RE, "").trim().lowercase()
        if (asset.isEmpty() || !input.nowMs.isFinite() || input.nowMs <= 0.0 || input.nowMs > 8.64e15) {
            return Result(
                allowed = false,
                band = "INVALID_SESSION_LIQUIDITY_INPUT",
                reason = "INVALID_SESSION_LIQUIDITY_PARAMS",
                minuteOfDayUtc = -1,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        val totalMinutes = floor(input.nowMs / 60_000.0).toLong()
        val minuteOfDayUtc = (((totalMinutes % 1440L) + 1440L) % 1440L).toInt()

        if (asset == "crypto") {
            return Result(
                allowed = true,
                band = "CRYPTO_24_7_EXEMPT",
                reason = null,
                minuteOfDayUtc = minuteOfDayUtc,
                scaleFactor = 1.0,
                riskMultiplier = safeBase,
                exemptedExit = false,
            )
        }

        if (minuteOfDayUtc in ROLLOVER_START_MIN_UTC..ROLLOVER_END_MIN_UTC) {
            return Result(
                allowed = false,
                band = "ROLLOVER_LIQUIDITY_BLOCKED",
                reason = "ROLLOVER_LIQUIDITY_BLOCKED",
                minuteOfDayUtc = minuteOfDayUtc,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        if (minuteOfDayUtc > ROLLOVER_END_MIN_UTC || minuteOfDayUtc < LIQUID_START_MIN_UTC) {
            return Result(
                allowed = true,
                band = "THIN_SESSION_TAPER_HALF",
                reason = "THIN_SESSION_TAPER",
                minuteOfDayUtc = minuteOfDayUtc,
                scaleFactor = safeTaperScale,
                riskMultiplier = safeBase * safeTaperScale,
                exemptedExit = false,
            )
        }

        return Result(
            allowed = true,
            band = "LIQUID_SESSION_CLEAR",
            reason = null,
            minuteOfDayUtc = minuteOfDayUtc,
            scaleFactor = 1.0,
            riskMultiplier = safeBase,
            exemptedExit = false,
        )
    }
}
