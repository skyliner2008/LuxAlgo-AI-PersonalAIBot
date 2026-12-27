package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class VolatilityLiquidityGuardParityTest {

    @Test
    fun volatilityTaperAndBarParticipationCapMatchWeb() {
        // BTCUSDT baseline ATR = 1.8%; exact 2.0x stays NORMAL (1.0x)
        val boundaryNormal = QuantPaperEngine.evaluateVolatilityLiquidityGuard(
            symbol = "BTCUSDT",
            proposedNotionalUsd = 10_000.0,
            atrPct = 3.6,
            rollingBarNotionalUsd = 500_000.0,
        )
        assertTrue(boundaryNormal.allowed)
        assertEquals("NORMAL", boundaryNormal.volatilityRegime)
        assertTrue(abs(boundaryNormal.volatilityMultiplier - 1.0) <= 1e-6)
        assertTrue(abs(boundaryNormal.finalNotionalUsd - 10_000.0) <= 1e-6)
        assertTrue(abs((boundaryNormal.barParticipationPct ?: -1.0) - 2.0) <= 1e-6)

        // > 2.0x (2.5x) tapers to 0.70x
        val elevated = QuantPaperEngine.evaluateVolatilityLiquidityGuard(
            symbol = "BTCUSDT",
            proposedNotionalUsd = 10_000.0,
            atrPct = 4.5,
            rollingBarNotionalUsd = 500_000.0,
        )
        assertTrue(elevated.allowed)
        assertEquals("ELEVATED_VOLATILITY", elevated.volatilityRegime)
        assertTrue(abs(elevated.volatilityMultiplier - 0.70) <= 1e-6)
        assertTrue(abs(elevated.finalNotionalUsd - 7_000.0) <= 1e-6)

        // > 3.0x (3.5x) tapers to 0.45x
        val extreme = QuantPaperEngine.evaluateVolatilityLiquidityGuard(
            symbol = "BTCUSDT",
            proposedNotionalUsd = 10_000.0,
            atrPct = 6.3,
            rollingBarNotionalUsd = 500_000.0,
        )
        assertTrue(extreme.allowed)
        assertEquals("EXTREME_VOLATILITY", extreme.volatilityRegime)
        assertTrue(abs(extreme.volatilityMultiplier - 0.45) <= 1e-6)
        assertTrue(abs(extreme.finalNotionalUsd - 4_500.0) <= 1e-6)

        // > 5% rolling bar notional blocked when autoClampNotional = false
        val blockedCap = QuantPaperEngine.evaluateVolatilityLiquidityGuard(
            symbol = "BTCUSDT",
            proposedNotionalUsd = 20_000.0,
            atrPct = 1.8,
            rollingBarNotionalUsd = 200_000.0,
        )
        assertFalse(blockedCap.allowed)
        assertEquals("BAR_PARTICIPATION_CAP_EXCEEDED", blockedCap.reason)
        assertTrue(abs((blockedCap.barParticipationPct ?: -1.0) - 10.0) <= 1e-6)
        assertTrue(abs((blockedCap.maxAllowedNotionalUsd ?: -1.0) - 10_000.0) <= 1e-6)

        // autoClampNotional = true clamps to 5% cap ($10,000)
        val clamped = QuantPaperEngine.evaluateVolatilityLiquidityGuard(
            symbol = "BTCUSDT",
            proposedNotionalUsd = 20_000.0,
            atrPct = 1.8,
            rollingBarNotionalUsd = 200_000.0,
            autoClampNotional = true,
        )
        assertTrue(clamped.allowed)
        assertNull(clamped.reason)
        assertTrue(clamped.clampedToLiquidityCap)
        assertTrue(abs(clamped.finalNotionalUsd - 10_000.0) <= 1e-6)

        // reduceOnly exit stays exempted even under extreme vol + oversized bar share
        val reduceExit = QuantPaperEngine.evaluateVolatilityLiquidityGuard(
            symbol = "BTCUSDT",
            proposedNotionalUsd = 20_000.0,
            atrPct = 6.3,
            rollingBarNotionalUsd = 200_000.0,
            isReduceOnly = true,
        )
        assertTrue(reduceExit.allowed)
        assertTrue(reduceExit.exemptedReduceOnly)
        assertTrue(abs(reduceExit.finalNotionalUsd - 20_000.0) <= 1e-6)
    }
}
