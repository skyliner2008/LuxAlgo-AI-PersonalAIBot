package com.personalaibot.trading.state

import kotlin.math.max

data class RegimeFlipEvent(
    val timestampMs: Long,
    val direction: String,
)

data class RegimeFlipGuardInput(
    val events: List<RegimeFlipEvent>,
    val nowMs: Long,
    val lookbackWindowMs: Long = QuantRegimeFlipGuard.DEFAULT_LOOKBACK_MS,
    val cooldownMs: Long = QuantRegimeFlipGuard.DEFAULT_COOLDOWN_MS,
    val taperFlipThreshold: Int = QuantRegimeFlipGuard.DEFAULT_TAPER_THRESHOLD,
    val blockFlipThreshold: Int = QuantRegimeFlipGuard.DEFAULT_BLOCK_THRESHOLD,
    val baseRiskMultiplier: Double = 1.0,
    val taperMultiplier: Double = QuantRegimeFlipGuard.DEFAULT_TAPER_MULTIPLIER,
    val isReduceOnly: Boolean = false,
    val isStopExit: Boolean = false,
)

data class RegimeFlipGuardResult(
    val allowed: Boolean,
    val band: String,
    val reason: String?,
    val flipCount: Int,
    val samplesInWindow: Int,
    val lastDirection: String?,
    val lastFlipAtMs: Long,
    val cooldownRemainingMs: Long,
    val inCooldownBlock: Boolean,
    val inWhipsawTaper: Boolean,
    val taperApplied: Boolean,
    val exemptedExit: Boolean,
    val riskMultiplier: Double,
)

/**
 * Intraday Regime-Flip Whipsaw Cooldown Guard.
 * Detects rapid HTF/LTF directional reversals (`bull <-> bear`, skipping neutral/chop):
 *  - `>= 3` directional flips within `lookbackWindowMs` -> `WHIPSAW_TAPER` (`0.5x`)
 *  - `>= 5` directional flips with active `cooldownMs` -> `WHIPSAW_COOLDOWN_BLOCK` (`0x`)
 *  - Once `cooldownMs` expires inside lookback -> cautious `WHIPSAW_TAPER` (`0.5x`)
 *  - `isReduceOnly` / `isStopExit` exits are always exempt (`1.0x`, `EXIT_EXEMPT`).
 * Exact `<= 1e-6` parity with Web `packages/llm-router/src/regime-flip-guard.ts`.
 */
internal object QuantRegimeFlipGuard {
    const val DEFAULT_TAPER_THRESHOLD = 3
    const val DEFAULT_BLOCK_THRESHOLD = 5
    const val DEFAULT_TAPER_MULTIPLIER = 0.5
    const val DEFAULT_LOOKBACK_MS = 3_600_000L
    const val DEFAULT_COOLDOWN_MS = 1_800_000L

    private val HIDDEN_CHARS_RE = Regex("[\\u0000-\\u001F\\u007F\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u206F\\uFEFF]+")

    private fun normalizeDirection(raw: String): String? = when (HIDDEN_CHARS_RE.replace(raw, "").trim().lowercase()) {
        "bull", "bullish", "long", "up", "trend_up" -> "bull"
        "bear", "bearish", "short", "down", "trend_down" -> "bear"
        else -> null
    }

    private data class IndexedDir(val ts: Long, val dir: String, val idx: Int)

    fun evaluateRegimeFlipGuard(input: RegimeFlipGuardInput): RegimeFlipGuardResult {
        val safeNow = if (input.nowMs > 0L) input.nowMs else 0L
        val safeLookbackMs = if (input.lookbackWindowMs > 0L) input.lookbackWindowMs else DEFAULT_LOOKBACK_MS
        val safeCooldownMs = if (input.cooldownMs >= 0L) input.cooldownMs else DEFAULT_COOLDOWN_MS
        val safeTaperThreshold = max(1, input.taperFlipThreshold)
        val safeBlockThreshold = max(safeTaperThreshold, max(1, input.blockFlipThreshold))
        val safeBase = if (input.baseRiskMultiplier.isFinite() && input.baseRiskMultiplier >= 0.0) {
            input.baseRiskMultiplier
        } else 1.0
        val safeTaperMult = if (input.taperMultiplier.isFinite() && input.taperMultiplier > 0.0 && input.taperMultiplier <= 1.0) {
            input.taperMultiplier
        } else DEFAULT_TAPER_MULTIPLIER
        val isExit = input.isReduceOnly || input.isStopExit

        val windowStart = if (safeNow > 0L) safeNow - safeLookbackMs else 0L
        val filtered = mutableListOf<IndexedDir>()
        if (safeNow > 0L) {
            input.events.forEachIndexed { i, ev ->
                if (ev.timestampMs in windowStart..safeNow && ev.timestampMs > 0L) {
                    val dir = normalizeDirection(ev.direction)
                    if (dir != null) filtered.add(IndexedDir(ev.timestampMs, dir, i))
                }
            }
        }
        filtered.sortWith(compareBy<IndexedDir>({ it.ts }, { it.idx }))

        var flipCount = 0
        var lastDirection: String? = null
        var lastFlipAtMs = 0L
        for (item in filtered) {
            if (lastDirection != null && item.dir != lastDirection) {
                flipCount += 1
                lastFlipAtMs = item.ts
            }
            lastDirection = item.dir
        }

        val meetsBlock = flipCount >= safeBlockThreshold
        val cooldownRemainingMs = if (meetsBlock && lastFlipAtMs > 0L) {
            max(0L, lastFlipAtMs + safeCooldownMs - safeNow)
        } else 0L
        val inCooldownBlock = meetsBlock && cooldownRemainingMs > 0L
        val inWhipsawTaper = !inCooldownBlock && flipCount >= safeTaperThreshold

        return when {
            isExit -> RegimeFlipGuardResult(
                allowed = true,
                band = "EXIT_EXEMPT",
                reason = null,
                flipCount = flipCount,
                samplesInWindow = filtered.size,
                lastDirection = lastDirection,
                lastFlipAtMs = lastFlipAtMs,
                cooldownRemainingMs = cooldownRemainingMs,
                inCooldownBlock = inCooldownBlock,
                inWhipsawTaper = inWhipsawTaper,
                taperApplied = false,
                exemptedExit = true,
                riskMultiplier = 1.0,
            )
            inCooldownBlock -> RegimeFlipGuardResult(
                allowed = false,
                band = "WHIPSAW_COOLDOWN_BLOCK",
                reason = "REGIME_FLIP_COOLDOWN_BLOCK",
                flipCount = flipCount,
                samplesInWindow = filtered.size,
                lastDirection = lastDirection,
                lastFlipAtMs = lastFlipAtMs,
                cooldownRemainingMs = cooldownRemainingMs,
                inCooldownBlock = true,
                inWhipsawTaper = false,
                taperApplied = false,
                exemptedExit = false,
                riskMultiplier = 0.0,
            )
            inWhipsawTaper -> RegimeFlipGuardResult(
                allowed = true,
                band = "WHIPSAW_TAPER",
                reason = "REGIME_FLIP_WHIPSAW_TAPER",
                flipCount = flipCount,
                samplesInWindow = filtered.size,
                lastDirection = lastDirection,
                lastFlipAtMs = lastFlipAtMs,
                cooldownRemainingMs = 0L,
                inCooldownBlock = false,
                inWhipsawTaper = true,
                taperApplied = true,
                exemptedExit = false,
                riskMultiplier = safeBase * safeTaperMult,
            )
            else -> RegimeFlipGuardResult(
                allowed = true,
                band = "CLEAR",
                reason = null,
                flipCount = flipCount,
                samplesInWindow = filtered.size,
                lastDirection = lastDirection,
                lastFlipAtMs = lastFlipAtMs,
                cooldownRemainingMs = 0L,
                inCooldownBlock = false,
                inWhipsawTaper = false,
                taperApplied = false,
                exemptedExit = false,
                riskMultiplier = safeBase,
            )
        }
    }
}
