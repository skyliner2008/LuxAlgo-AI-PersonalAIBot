package com.personalaibot.trading.state

/**
 * Order-Book Depth & Bid/Ask Imbalance Guard.
 * Deterministic, stateless, zero extra dependencies — strict acyclic DAG.
 * Exact `<= 1e-6` parity with Web `packages/llm-router/src/orderbook-imbalance-guard.ts`.
 */
object OrderBookImbalanceGuard {
    const val DEFAULT_TAPER_RATIO = 0.70
    const val DEFAULT_BLOCK_RATIO = 0.88
    const val DEFAULT_TAPER_SCALE = 0.5
    private val HIDDEN_CHARS_RE = Regex("[\\u0000-\\u001F\\u007F\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u206F\\uFEFF]")

    data class Input(
        val side: String,
        val bidDepthUsd: Double,
        val askDepthUsd: Double,
        val taperRatio: Double = DEFAULT_TAPER_RATIO,
        val blockRatio: Double = DEFAULT_BLOCK_RATIO,
        val taperScale: Double = DEFAULT_TAPER_SCALE,
        val baseRiskMultiplier: Double = 1.0,
        val isReduceOnly: Boolean = false,
        val isStopExit: Boolean = false,
    )

    data class Result(
        val allowed: Boolean,
        val band: String,
        val reason: String?,
        val opposingShare: Double,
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
                opposingShare = 0.0,
                scaleFactor = 1.0,
                riskMultiplier = 1.0,
                exemptedExit = true,
            )
        }

        val normalizedSide = input.side.replace(HIDDEN_CHARS_RE, "").trim().lowercase()
        val totalDepth = input.bidDepthUsd + input.askDepthUsd
        if (
            (normalizedSide != "long" && normalizedSide != "short") ||
            !input.bidDepthUsd.isFinite() ||
            !input.askDepthUsd.isFinite() ||
            input.bidDepthUsd < 0.0 ||
            input.askDepthUsd < 0.0 ||
            !totalDepth.isFinite() ||
            totalDepth <= 0.0 ||
            !input.taperRatio.isFinite() ||
            !input.blockRatio.isFinite() ||
            input.taperRatio <= 0.0 ||
            input.taperRatio >= 1.0 ||
            input.blockRatio <= input.taperRatio ||
            input.blockRatio > 1.0
        ) {
            return Result(
                allowed = false,
                band = "INVALID_BOOK_IMBALANCE_INPUT",
                reason = "INVALID_BOOK_IMBALANCE_PARAMS",
                opposingShare = Double.NaN,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        val opposingShare = if (normalizedSide == "long") {
            input.askDepthUsd / totalDepth
        } else {
            input.bidDepthUsd / totalDepth
        }

        if (opposingShare > input.blockRatio) {
            return Result(
                allowed = false,
                band = "BOOK_IMBALANCE_BLOCKED",
                reason = "BOOK_IMBALANCE_BLOCKED",
                opposingShare = opposingShare,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        if (opposingShare > input.taperRatio) {
            return Result(
                allowed = true,
                band = "BOOK_IMBALANCE_TAPER_HALF",
                reason = "BOOK_IMBALANCE_TAPER",
                opposingShare = opposingShare,
                scaleFactor = safeTaperScale,
                riskMultiplier = safeBase * safeTaperScale,
                exemptedExit = false,
            )
        }

        return Result(
            allowed = true,
            band = "BOOK_BALANCED_CLEAR",
            reason = null,
            opposingShare = opposingShare,
            scaleFactor = 1.0,
            riskMultiplier = safeBase,
            exemptedExit = false,
        )
    }
}
