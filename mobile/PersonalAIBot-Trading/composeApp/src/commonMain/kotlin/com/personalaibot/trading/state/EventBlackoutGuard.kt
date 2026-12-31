package com.personalaibot.trading.state

import kotlin.math.max

data class MacroEventWindowInput(
    val kind: String,
    val timestampMs: Long,
    val preBlockMin: Double? = null,
    val postBlockMin: Double? = null,
    val bufferMin: Double? = null,
)

data class EventBlackoutGuardInput(
    val nowMs: Long,
    val events: List<MacroEventWindowInput>,
    val baseRiskMultiplier: Double = 1.0,
    val taperMultiplier: Double = QuantEventBlackoutGuard.DEFAULT_TAPER_MULTIPLIER,
    val isReduceOnly: Boolean = false,
    val isStopExit: Boolean = false,
)

data class EventBlackoutGuardResult(
    val allowed: Boolean,
    val band: String,
    val reason: String?,
    val matchedEventKind: String?,
    val matchedEventTimestampMs: Long?,
    val inHardBlock: Boolean,
    val inBufferTaper: Boolean,
    val taperApplied: Boolean,
    val exemptedExit: Boolean,
    val remainingWindowMs: Long,
    val riskMultiplier: Double,
)

/**
 * Macro-Event Blackout Window Guard (`CPI` / `FOMC` / `NFP` / `OTHER`).
 * Enforces deterministic pre/post hard-freeze entry blocks (`0x`) plus outer
 * buffer taper zones (`0.5x`) when high-impact macro releases approach or print.
 * Always exempts `reduceOnly` and stop-loss (`isStopExit`) exits so open risk
 * can never be trapped inside a macro news freeze.
 * Exact `<= 1e-6` parity with Web `packages/llm-router/src/event-blackout-guard.ts`.
 */
internal object QuantEventBlackoutGuard {
    const val DEFAULT_TAPER_MULTIPLIER = 0.5
    private const val MS_PER_MIN = 60_000.0
    private val HIDDEN_CHARS_RE =
        Regex("[\\u0000-\\u001F\\u007F-\\u009F\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u206F\\uFEFF]")

    private fun normalizeKind(raw: String): String =
        when (val k = raw.replace(HIDDEN_CHARS_RE, "").trim().uppercase()) {
            "CPI", "FOMC", "NFP" -> k
            else -> "OTHER"
        }

    private fun defaultWindowMinutes(kind: String): Triple<Double, Double, Double> = when (kind) {
        "FOMC" -> Triple(30.0, 45.0, 30.0)
        "CPI", "NFP" -> Triple(15.0, 20.0, 30.0)
        else -> Triple(10.0, 10.0, 15.0)
    }

    fun evaluateEventBlackoutGuard(input: EventBlackoutGuardInput): EventBlackoutGuardResult {
        val safeNow = if (input.nowMs > 0L) input.nowMs.toDouble() else 0.0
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
        val isExit = input.isReduceOnly || input.isStopExit

        var blockKind: String? = null
        var blockTs: Long? = null
        var blockRemMs = 0L

        var taperKind: String? = null
        var taperTs: Long? = null
        var taperRemMs = 0L

        if (safeNow > 0.0) {
            for (evt in input.events) {
                if (evt.timestampMs <= 0L) continue
                val kind = normalizeKind(evt.kind)
                val (defPre, defPost, defBuf) = defaultWindowMinutes(kind)
                val preMin = evt.preBlockMin?.takeIf { it.isFinite() && it >= 0.0 } ?: defPre
                val postMin = evt.postBlockMin?.takeIf { it.isFinite() && it >= 0.0 } ?: defPost
                val bufMin = evt.bufferMin?.takeIf { it.isFinite() && it >= 0.0 } ?: defBuf

                val evtMs = evt.timestampMs.toDouble()
                val blockStart = evtMs - preMin * MS_PER_MIN
                val blockEnd = evtMs + postMin * MS_PER_MIN
                val taperStart = blockStart - bufMin * MS_PER_MIN
                val taperEnd = blockEnd + bufMin * MS_PER_MIN

                if (safeNow >= blockStart && safeNow <= blockEnd) {
                    val rem = max(0.0, blockEnd - safeNow).toLong()
                    if (blockKind == null || rem > blockRemMs) {
                        blockKind = kind
                        blockTs = evt.timestampMs
                        blockRemMs = rem
                    }
                } else if (bufMin > 0.0 && safeNow >= taperStart && safeNow <= taperEnd) {
                    val rem = max(0.0, taperEnd - safeNow).toLong()
                    if (taperKind == null || rem > taperRemMs) {
                        taperKind = kind
                        taperTs = evt.timestampMs
                        taperRemMs = rem
                    }
                }
            }
        }

        val inHardBlock = blockKind != null
        val inBufferTaper = !inHardBlock && taperKind != null

        return when {
            isExit -> EventBlackoutGuardResult(
                allowed = true,
                band = "EXIT_EXEMPT",
                reason = null,
                matchedEventKind = if (inHardBlock) blockKind else taperKind,
                matchedEventTimestampMs = if (inHardBlock) blockTs else taperTs,
                inHardBlock = inHardBlock,
                inBufferTaper = inBufferTaper,
                taperApplied = false,
                exemptedExit = true,
                remainingWindowMs = if (inHardBlock) blockRemMs else taperRemMs,
                riskMultiplier = 1.0,
            )
            inHardBlock -> EventBlackoutGuardResult(
                allowed = false,
                band = "HARD_BLOCK",
                reason = "MACRO_EVENT_HARD_BLOCK",
                matchedEventKind = blockKind,
                matchedEventTimestampMs = blockTs,
                inHardBlock = true,
                inBufferTaper = false,
                taperApplied = false,
                exemptedExit = false,
                remainingWindowMs = blockRemMs,
                riskMultiplier = 0.0,
            )
            inBufferTaper -> EventBlackoutGuardResult(
                allowed = true,
                band = "BUFFER_TAPER",
                reason = "MACRO_EVENT_BUFFER_TAPER",
                matchedEventKind = taperKind,
                matchedEventTimestampMs = taperTs,
                inHardBlock = false,
                inBufferTaper = true,
                taperApplied = true,
                exemptedExit = false,
                remainingWindowMs = taperRemMs,
                riskMultiplier = safeBase * safeTaperMult,
            )
            else -> EventBlackoutGuardResult(
                allowed = true,
                band = "CLEAR",
                reason = null,
                matchedEventKind = null,
                matchedEventTimestampMs = null,
                inHardBlock = false,
                inBufferTaper = false,
                taperApplied = false,
                exemptedExit = false,
                remainingWindowMs = 0L,
                riskMultiplier = safeBase,
            )
        }
    }
}
