package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class EventBlackoutGuardParityTest {

    @Test
    fun eventBlackoutGuardMatchesWebAcrossCpiFomcNfpAndExits() {
        val t0 = 1_766_000_000_000L
        val min = 60_000L
        val cpiEvt = MacroEventWindowInput("CPI", t0)
        val fomcEvt = MacroEventWindowInput("fomc", t0 + 15L * min)
        val nfpEvt = MacroEventWindowInput("NFP", t0)

        val cpiHard = QuantEventBlackoutGuard.evaluateEventBlackoutGuard(
            EventBlackoutGuardInput(nowMs = t0 - 15L * min, events = listOf(cpiEvt)),
        )
        assertFalse(cpiHard.allowed)
        assertEquals("HARD_BLOCK", cpiHard.band)
        assertEquals("MACRO_EVENT_HARD_BLOCK", cpiHard.reason)
        assertEquals("CPI", cpiHard.matchedEventKind)
        assertEquals(35L * min, cpiHard.remainingWindowMs)
        assertEquals(0.0, cpiHard.riskMultiplier)

        val cpiBufPre = QuantEventBlackoutGuard.evaluateEventBlackoutGuard(
            EventBlackoutGuardInput(nowMs = t0 - 30L * min, events = listOf(cpiEvt), baseRiskMultiplier = 0.8),
        )
        assertTrue(cpiBufPre.allowed && cpiBufPre.taperApplied)
        assertEquals("BUFFER_TAPER", cpiBufPre.band)
        assertTrue(abs(cpiBufPre.riskMultiplier - 0.4) <= 1e-6)
        assertEquals(80L * min, cpiBufPre.remainingWindowMs)

        val cpiBufPost = QuantEventBlackoutGuard.evaluateEventBlackoutGuard(
            EventBlackoutGuardInput(nowMs = t0 + 50L * min, events = listOf(cpiEvt)),
        )
        assertTrue(cpiBufPost.allowed && cpiBufPost.band == "BUFFER_TAPER" && cpiBufPost.remainingWindowMs == 0L)

        val cpiClear = QuantEventBlackoutGuard.evaluateEventBlackoutGuard(
            EventBlackoutGuardInput(nowMs = t0 + 51L * min, events = listOf(cpiEvt)),
        )
        assertTrue(cpiClear.allowed && cpiClear.band == "CLEAR" && cpiClear.riskMultiplier == 1.0)

        val overlap = QuantEventBlackoutGuard.evaluateEventBlackoutGuard(
            EventBlackoutGuardInput(nowMs = t0 - 10L * min, events = listOf(fomcEvt, cpiEvt)),
        )
        assertFalse(overlap.allowed)
        assertEquals("FOMC", overlap.matchedEventKind)
        assertEquals(70L * min, overlap.remainingWindowMs)

        val reduceEx = QuantEventBlackoutGuard.evaluateEventBlackoutGuard(
            EventBlackoutGuardInput(nowMs = t0, events = listOf(nfpEvt), baseRiskMultiplier = 0.0, isReduceOnly = true),
        )
        val stopEx = QuantEventBlackoutGuard.evaluateEventBlackoutGuard(
            EventBlackoutGuardInput(nowMs = t0, events = listOf(nfpEvt), isStopExit = true),
        )
        assertTrue(reduceEx.allowed && reduceEx.exemptedExit && reduceEx.inHardBlock)
        assertEquals("EXIT_EXEMPT", reduceEx.band)
        assertEquals(1.0, reduceEx.riskMultiplier)
        assertTrue(stopEx.allowed && stopEx.exemptedExit && stopEx.inHardBlock)
        assertEquals("EXIT_EXEMPT", stopEx.band)

        val customBuf0 = QuantEventBlackoutGuard.evaluateEventBlackoutGuard(
            EventBlackoutGuardInput(
                nowMs = t0 - 11L * min,
                events = listOf(MacroEventWindowInput("OTHER", t0, preBlockMin = 10.0, postBlockMin = 10.0, bufferMin = 0.0)),
            ),
        )
        assertTrue(customBuf0.allowed && customBuf0.band == "CLEAR")
    }
}
