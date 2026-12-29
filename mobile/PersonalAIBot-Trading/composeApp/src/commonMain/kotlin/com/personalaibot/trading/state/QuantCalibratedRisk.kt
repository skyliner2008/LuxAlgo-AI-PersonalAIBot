package com.personalaibot.trading.state

/**
 * Composite Admission Calibration Helper combining Walk-Forward IS/OOS overfit-decay,
 * rolling-N-trade ECMA regime filter, and 4-agent signal confidence calibration.
 * Extracted from `PreTradeAdmissionPipeline.kt` (Wave 97, Cycle 551) — exact `<= 1e-6` parity.
 */
object QuantCalibratedRisk {
    fun computeCalibratedRiskMultiplier(input: CalibratedRiskInput): CalibratedRiskResult {
        val safeBase = if (input.baseRiskMultiplier.isFinite() && input.baseRiskMultiplier >= 0.0) {
            input.baseRiskMultiplier
        } else {
            1.0
        }

        val walkForward = QuantWalkForwardGuard.evaluateWalkForwardOverfitDecay(
            inSampleRMultiples = input.inSampleRMultiples,
            outOfSampleRMultiples = input.outOfSampleRMultiples,
            baseRiskMultiplier = safeBase,
            minIsSamples = input.minIsSamples,
            minOosSamples = input.minOosSamples,
            minDecayRatio = input.minDecayRatio,
            taperMultiplier = input.wfTaperMultiplier,
            blockOnNegativeOos = input.blockOnNegativeOos,
        )

        val ecma = QuantWalkForwardGuard.evaluateEquityCurveMaFilter(
            equityCurve = input.equityCurve,
            windowTrades = input.ecmaWindowTrades,
            baseRiskMultiplier = walkForward.riskMultiplier,
            taperMultiplier = input.ecmaTaperMultiplier,
            priorBelowMa = input.priorBelowMa,
            isReduceOnly = input.isReduceOnly,
        )

        val confidence = QuantConfidenceCalibration.evaluateSignalConfidenceCalibration(
            proposedSide = input.proposedSide,
            rawConfidence = input.rawConfidence,
            votes = input.votes,
            regimeAlignment = input.regimeAlignment,
            mtfAlignment = input.mtfAlignment,
            minEntryConfidence = input.minEntryConfidence,
            taperUpperConfidence = input.taperUpperConfidence,
            taperMultiplier = input.confidenceTaperMultiplier,
            isReduceOnly = input.isReduceOnly,
        )

        // Reduce-only exits must never be blocked or zeroed out by entry-only calibration/decay guards.
        if (input.isReduceOnly) {
            return CalibratedRiskResult(
                allowed = true,
                effectiveRiskMultiplier = 1.0,
                baseRiskMultiplier = safeBase,
                taperApplied = false,
                exemptedReduceOnly = true,
                blockingStage = null,
                blockingReason = null,
                activeReasons = emptyList(),
                walkForward = walkForward,
                ecma = ecma,
                confidence = confidence,
            )
        }

        val blockingStage: String?
        val blockingReason: String?
        when {
            !walkForward.allowNewEntries -> {
                blockingStage = "WALK_FORWARD"
                blockingReason = walkForward.reason
            }
            !confidence.allowAutoEntry -> {
                blockingStage = "CONFIDENCE_CALIBRATION"
                blockingReason = confidence.reason
            }
            safeBase <= 0.0 -> {
                blockingStage = "BASE_RISK"
                blockingReason = "ZERO_BASE_RISK_MULTIPLIER"
            }
            else -> {
                blockingStage = null
                blockingReason = null
            }
        }

        val effectiveRiskMultiplier = if (blockingStage != null) 0.0 else ecma.riskMultiplier * confidence.riskMultiplier
        val activeReasons = buildList {
            walkForward.reason?.let(::add)
            ecma.reason?.let(::add)
            confidence.reason?.let(::add)
            if (blockingStage == "BASE_RISK" && blockingReason != null) add(blockingReason)
        }

        return CalibratedRiskResult(
            allowed = blockingStage == null && effectiveRiskMultiplier > 0.0,
            effectiveRiskMultiplier = effectiveRiskMultiplier,
            baseRiskMultiplier = safeBase,
            taperApplied = blockingStage == null && (walkForward.taperApplied || ecma.taperApplied || confidence.taperApplied),
            exemptedReduceOnly = false,
            blockingStage = blockingStage,
            blockingReason = blockingReason,
            activeReasons = activeReasons,
            walkForward = walkForward,
            ecma = ecma,
            confidence = confidence,
        )
    }
}

data class CalibratedRiskInput(
    val proposedSide: String,
    val rawConfidence: Double,
    val votes: List<AgentVoteInput>,
    val inSampleRMultiples: List<Double>,
    val outOfSampleRMultiples: List<Double>,
    val equityCurve: List<Double>,
    val baseRiskMultiplier: Double = 1.0,
    val regimeAlignment: String? = null,
    val mtfAlignment: String? = null,
    val priorBelowMa: Boolean = false,
    val ecmaWindowTrades: Int = QuantWalkForwardGuard.DEFAULT_ECMA_WINDOW_TRADES,
    val ecmaTaperMultiplier: Double = QuantWalkForwardGuard.DEFAULT_ECMA_TAPER_MULTIPLIER,
    val minIsSamples: Int = QuantWalkForwardGuard.DEFAULT_MIN_IS_SAMPLES,
    val minOosSamples: Int = QuantWalkForwardGuard.DEFAULT_MIN_OOS_SAMPLES,
    val minDecayRatio: Double = QuantWalkForwardGuard.DEFAULT_MIN_DECAY_RATIO,
    val wfTaperMultiplier: Double = QuantWalkForwardGuard.DEFAULT_TAPER_MULTIPLIER,
    val blockOnNegativeOos: Boolean = true,
    val minEntryConfidence: Double = QuantConfidenceCalibration.DEFAULT_MIN_ENTRY_CONFIDENCE,
    val taperUpperConfidence: Double = QuantConfidenceCalibration.DEFAULT_TAPER_UPPER_CONFIDENCE,
    val confidenceTaperMultiplier: Double = QuantConfidenceCalibration.DEFAULT_TAPER_MULTIPLIER,
    val isReduceOnly: Boolean = false,
)

data class CalibratedRiskResult(
    val allowed: Boolean,
    val effectiveRiskMultiplier: Double,
    val baseRiskMultiplier: Double,
    val taperApplied: Boolean,
    val exemptedReduceOnly: Boolean,
    val blockingStage: String?,
    val blockingReason: String?,
    val activeReasons: List<String>,
    val walkForward: WalkForwardDecayResult,
    val ecma: EquityCurveMaResult,
    val confidence: ConfidenceCalibrationResult,
)
