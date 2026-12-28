package com.personalaibot.trading.state

import kotlin.math.ceil
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min

data class TrailingStopRatchetInput(
    val side: String,
    val entryPrice: Double,
    val initialStopPrice: Double,
    val currentStopPrice: Double,
    val highWaterPrice: Double,
    val currentPrice: Double,
    val atrValue: Double,
    val breakevenTriggerR: Double = QuantTrailingStopRatchet.DEFAULT_BE_TRIGGER_R,
    val feeBufferBps: Double = QuantTrailingStopRatchet.DEFAULT_FEE_BUFFER_BPS,
    val trailAtrMultiplier: Double = QuantTrailingStopRatchet.DEFAULT_ATR_MULT,
    val stepAtrFraction: Double = QuantTrailingStopRatchet.DEFAULT_STEP_ATR_FRACTION,
    val tickSize: Double? = null,
)

data class TrailingStopRatchetResult(
    val action: String,
    val updated: Boolean,
    val breakevenLocked: Boolean,
    val nextStopPrice: Double,
    val nextHighWaterPrice: Double,
    val rMultiple: Double,
    val oneR: Double,
    val breakevenStopPrice: Double,
    val trailDistance: Double,
    val stepsMoved: Int,
)

/**
 * Deterministic Trailing-Stop Ratchet & Fee-Covered Breakeven-Lock Guard.
 * Combines `1R` breakeven + fee-buffer lock (`+8bp` default), ATR-stepped trailing,
 * conservative tick rounding, and strict monotonic non-widening / non-crossing invariants
 * for LONG and SHORT. Exact `<= 1e-6` parity with Web
 * `packages/engines/execution/src/trailing-ratchet.ts`.
 */
internal object QuantTrailingStopRatchet {
    const val DEFAULT_BE_TRIGGER_R = 1.0
    const val DEFAULT_FEE_BUFFER_BPS = 8.0
    const val DEFAULT_ATR_MULT = 1.5
    const val DEFAULT_STEP_ATR_FRACTION = 0.25

    private fun parseIsLong(side: String): Boolean? = when (side.trim().lowercase()) {
        "buy", "long" -> true
        "sell", "short" -> false
        else -> null
    }

    fun evaluateTrailingStopRatchet(input: TrailingStopRatchetInput): TrailingStopRatchetResult {
        val isLong = parseIsLong(input.side)
        fun invalid(): TrailingStopRatchetResult = TrailingStopRatchetResult(
            action = "INVALID_INPUT",
            updated = false,
            breakevenLocked = false,
            nextStopPrice = input.currentStopPrice,
            nextHighWaterPrice = input.highWaterPrice,
            rMultiple = 0.0,
            oneR = 0.0,
            breakevenStopPrice = input.entryPrice,
            trailDistance = 0.0,
            stepsMoved = 0,
        )

        if (
            isLong == null ||
            !input.entryPrice.isFinite() || input.entryPrice <= 0.0 ||
            !input.initialStopPrice.isFinite() || input.initialStopPrice <= 0.0 ||
            !input.currentStopPrice.isFinite() || input.currentStopPrice <= 0.0 ||
            !input.currentPrice.isFinite() || input.currentPrice <= 0.0 ||
            !input.atrValue.isFinite() || input.atrValue < 0.0
        ) {
            return invalid()
        }

        val oneR = if (isLong) input.entryPrice - input.initialStopPrice else input.initialStopPrice - input.entryPrice
        if (!oneR.isFinite() || oneR <= 0.0) {
            return invalid()
        }

        val safeTriggerR = if (input.breakevenTriggerR.isFinite() && input.breakevenTriggerR > 0.0) {
            input.breakevenTriggerR
        } else DEFAULT_BE_TRIGGER_R
        val safeFeeBps = if (input.feeBufferBps.isFinite() && input.feeBufferBps >= 0.0) {
            input.feeBufferBps
        } else DEFAULT_FEE_BUFFER_BPS
        val safeAtrMult = if (input.trailAtrMultiplier.isFinite() && input.trailAtrMultiplier > 0.0) {
            input.trailAtrMultiplier
        } else DEFAULT_ATR_MULT
        val safeStepFrac = if (input.stepAtrFraction.isFinite() && input.stepAtrFraction >= 0.0) {
            input.stepAtrFraction
        } else DEFAULT_STEP_ATR_FRACTION
        val safeTick = input.tickSize?.takeIf { it.isFinite() && it > 0.0 } ?: 0.0

        val baseHwm = if (input.highWaterPrice.isFinite() && input.highWaterPrice > 0.0) {
            input.highWaterPrice
        } else input.entryPrice
        val nextHwm = if (isLong) max(baseHwm, input.currentPrice) else min(baseHwm, input.currentPrice)
        val excursion = if (isLong) nextHwm - input.entryPrice else input.entryPrice - nextHwm
        val rMultiple = excursion / oneR

        val feeMult = safeFeeBps / 10_000.0
        val breakevenStopPrice = if (isLong) input.entryPrice * (1.0 + feeMult) else input.entryPrice * (1.0 - feeMult)
        val trailDistance = if (input.atrValue > 0.0) input.atrValue * safeAtrMult else 0.0
        val minStep = if (input.atrValue > 0.0) input.atrValue * safeStepFrac else 0.0

        val alreadyLockedBe = if (isLong) {
            input.currentStopPrice + 1e-9 >= breakevenStopPrice
        } else {
            input.currentStopPrice - 1e-9 <= breakevenStopPrice
        }

        fun hold(): TrailingStopRatchetResult = TrailingStopRatchetResult(
            action = "HOLD",
            updated = false,
            breakevenLocked = alreadyLockedBe,
            nextStopPrice = input.currentStopPrice,
            nextHighWaterPrice = nextHwm,
            rMultiple = rMultiple,
            oneR = oneR,
            breakevenStopPrice = breakevenStopPrice,
            trailDistance = trailDistance,
            stepsMoved = 0,
        )

        if (rMultiple + 1e-9 < safeTriggerR) {
            return hold()
        }

        var steppedTrail: Double? = null
        var trailSteps = 0
        if (trailDistance > 0.0) {
            val rawTrail = if (isLong) nextHwm - trailDistance else nextHwm + trailDistance
            if (minStep > 0.0) {
                val rawGain = if (isLong) rawTrail - input.currentStopPrice else input.currentStopPrice - rawTrail
                if (rawGain + 1e-9 >= minStep) {
                    trailSteps = floor(rawGain / minStep + 1e-9).toInt()
                    steppedTrail = if (isLong) {
                        input.currentStopPrice + trailSteps * minStep
                    } else {
                        input.currentStopPrice - trailSteps * minStep
                    }
                }
            } else {
                val improves = if (isLong) {
                    rawTrail > input.currentStopPrice + 1e-9
                } else {
                    rawTrail < input.currentStopPrice - 1e-9
                }
                if (improves) {
                    steppedTrail = rawTrail
                    trailSteps = 1
                }
            }
        }

        val beCandidate = if (alreadyLockedBe) null else breakevenStopPrice
        var candidate: Double? = null
        var action = "HOLD"
        var stepsMoved = 0

        val trailBeatsBe = steppedTrail != null && (
            beCandidate == null || (if (isLong) steppedTrail > beCandidate + 1e-9 else steppedTrail < beCandidate - 1e-9)
        )

        if (trailBeatsBe) {
            candidate = steppedTrail
            action = "ATR_TRAIL"
            stepsMoved = trailSteps
        } else if (beCandidate != null) {
            candidate = beCandidate
            action = "BREAKEVEN_LOCK"
            stepsMoved = 1
        }

        var finalCandidate = candidate ?: return hold()
        if (safeTick > 0.0) {
            finalCandidate = if (isLong) {
                floor(finalCandidate / safeTick + 1e-9) * safeTick
            } else {
                ceil(finalCandidate / safeTick - 1e-9) * safeTick
            }
        }

        // Hard invariant 1: never cross the live market price.
        if (if (isLong) finalCandidate + 1e-9 >= input.currentPrice else finalCandidate - 1e-9 <= input.currentPrice) {
            return hold()
        }

        // Hard invariant 2: strict monotonic non-widening vs currentStopPrice.
        if (if (isLong) finalCandidate <= input.currentStopPrice + 1e-9 else finalCandidate >= input.currentStopPrice - 1e-9) {
            return hold()
        }

        val breakevenLocked = if (isLong) {
            finalCandidate + 1e-9 >= breakevenStopPrice
        } else {
            finalCandidate - 1e-9 <= breakevenStopPrice
        }

        return TrailingStopRatchetResult(
            action = action,
            updated = true,
            breakevenLocked = breakevenLocked,
            nextStopPrice = finalCandidate,
            nextHighWaterPrice = nextHwm,
            rMultiple = rMultiple,
            oneR = oneR,
            breakevenStopPrice = breakevenStopPrice,
            trailDistance = trailDistance,
            stepsMoved = stepsMoved,
        )
    }
}
