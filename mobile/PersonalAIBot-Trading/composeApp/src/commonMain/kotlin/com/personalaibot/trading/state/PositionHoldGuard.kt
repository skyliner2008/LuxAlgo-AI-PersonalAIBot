package com.personalaibot.trading.state

import kotlin.math.min

data class OpenPositionHoldRecord(
    val symbol: String,
    val side: String,
    val openedAtMs: Double,
)

data class PositionHoldInput(
    val symbol: String,
    val side: String,
    val nowMs: Double,
    val openPositions: List<OpenPositionHoldRecord>,
    val taperAfterMs: Double = QuantPositionHoldGuard.DEFAULT_TAPER_AFTER_MS,
    val maxHoldMs: Double = QuantPositionHoldGuard.DEFAULT_MAX_HOLD_MS,
    val taperScale: Double = QuantPositionHoldGuard.DEFAULT_TAPER_SCALE,
    val baseRiskMultiplier: Double = 1.0,
    val isReduceOnly: Boolean = false,
    val isStopExit: Boolean = false,
)

data class PositionHoldResult(
    val allowed: Boolean,
    val band: String,
    val reason: String?,
    val oldestHoldMs: Double,
    val matchingOpenCount: Int,
    val scaleFactor: Double,
    val riskMultiplier: Double,
    val exemptedExit: Boolean,
)

/**
 * Max-Hold-Duration & Stale-Position Auto-Decay Guard.
 * Pure UTC epoch arithmetic (zero platform date/TZ APIs) — exact `<= 1e-6` parity
 * with Web `packages/llm-router/src/position-hold-guard.ts`.
 */
internal object QuantPositionHoldGuard {
    const val DEFAULT_TAPER_AFTER_MS = 48.0 * 3_600_000.0
    const val DEFAULT_MAX_HOLD_MS = 96.0 * 3_600_000.0
    const val DEFAULT_TAPER_SCALE = 0.5

    fun evaluatePositionHoldGuard(input: PositionHoldInput): PositionHoldResult {
        val safeBase = if (input.baseRiskMultiplier.isFinite() && input.baseRiskMultiplier >= 0.0) {
            input.baseRiskMultiplier
        } else 1.0
        val safeTaperScale = if (input.taperScale.isFinite() && input.taperScale > 0.0) {
            min(1.0, input.taperScale)
        } else DEFAULT_TAPER_SCALE

        if (input.isReduceOnly || input.isStopExit) {
            return PositionHoldResult(
                allowed = true,
                band = "EXIT_EXEMPT",
                reason = null,
                oldestHoldMs = 0.0,
                matchingOpenCount = 0,
                scaleFactor = 1.0,
                riskMultiplier = 1.0,
                exemptedExit = true,
            )
        }

        val normSymbol = input.symbol.trim().uppercase()
        val normSide = input.side.trim().lowercase()

        if (
            normSymbol.isEmpty() ||
            (normSide != "long" && normSide != "short") ||
            !input.nowMs.isFinite() ||
            !input.taperAfterMs.isFinite() ||
            !input.maxHoldMs.isFinite() ||
            input.nowMs < 0.0 ||
            input.taperAfterMs < 0.0 ||
            input.maxHoldMs <= 0.0 ||
            input.taperAfterMs > input.maxHoldMs
        ) {
            return PositionHoldResult(
                allowed = false,
                band = "INVALID_HOLD_INPUT",
                reason = "INVALID_HOLD_PARAMS",
                oldestHoldMs = 0.0,
                matchingOpenCount = 0,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        var oldestHoldMs = 0.0
        var matchingOpenCount = 0

        for (pos in input.openPositions) {
            if (!pos.openedAtMs.isFinite() || pos.openedAtMs < 0.0 || pos.openedAtMs > input.nowMs) {
                return PositionHoldResult(
                    allowed = false,
                    band = "INVALID_HOLD_INPUT",
                    reason = "INVALID_HOLD_PARAMS",
                    oldestHoldMs = 0.0,
                    matchingOpenCount = 0,
                    scaleFactor = 0.0,
                    riskMultiplier = 0.0,
                    exemptedExit = false,
                )
            }
            if (
                pos.symbol.trim().uppercase() == normSymbol &&
                pos.side.trim().lowercase() == normSide
            ) {
                matchingOpenCount += 1
                val ageMs = input.nowMs - pos.openedAtMs
                if (ageMs > oldestHoldMs) oldestHoldMs = ageMs
            }
        }

        if (matchingOpenCount > 0 && oldestHoldMs > input.maxHoldMs) {
            return PositionHoldResult(
                allowed = false,
                band = "HOLD_EXPIRED_BLOCKED",
                reason = "HOLD_DURATION_EXCEEDED",
                oldestHoldMs = oldestHoldMs,
                matchingOpenCount = matchingOpenCount,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        if (matchingOpenCount > 0 && oldestHoldMs > input.taperAfterMs) {
            return PositionHoldResult(
                allowed = true,
                band = "HOLD_AGING_TAPER_HALF",
                reason = "HOLD_AGING_TAPER",
                oldestHoldMs = oldestHoldMs,
                matchingOpenCount = matchingOpenCount,
                scaleFactor = safeTaperScale,
                riskMultiplier = safeBase * safeTaperScale,
                exemptedExit = false,
            )
        }

        return PositionHoldResult(
            allowed = true,
            band = "CLEAR_FRESH_HOLD",
            reason = null,
            oldestHoldMs = oldestHoldMs,
            matchingOpenCount = matchingOpenCount,
            scaleFactor = 1.0,
            riskMultiplier = safeBase,
            exemptedExit = false,
        )
    }
}
