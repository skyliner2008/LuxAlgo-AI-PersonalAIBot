package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

class DepthImpactGuardParityTest {

    @Test
    fun depthImpactGuardMatchesWebParityVectors() {
        val t1Ok = QuantDepthImpactGuard.evaluateDepthImpactGuard(
            DepthImpactGuardInput(tier = "TIER_1", orderNotionalUsd = 10_000.0, topOfBookDepthUsd = 100_000.0),
        )
        assertTrue(t1Ok.allowed)
        assertEquals("DEPTH_ACCEPTABLE", t1Ok.band)
        assertTrue(abs(t1Ok.estimatedImpactBps - (1.0 + 8.0 * kotlin.math.sqrt(0.1))) <= 1e-6)
        assertEquals(1.0, t1Ok.riskMultiplier)

        val t2Taper = QuantDepthImpactGuard.evaluateDepthImpactGuard(
            DepthImpactGuardInput(tier = "tier_2", orderNotionalUsd = 20_000.0, topOfBookDepthUsd = 100_000.0),
        )
        assertTrue(t2Taper.allowed && t2Taper.taperApplied)
        assertEquals("DEPTH_IMPACT_TAPER", t2Taper.band)
        assertEquals("IMPACT_BPS_TAPER", t2Taper.reason)
        assertTrue(abs(t2Taper.finalNotionalUsd - 10_000.0) <= 1e-6)
        assertTrue(abs(t2Taper.riskMultiplier - 0.5) <= 1e-6)

        val t3Block = QuantDepthImpactGuard.evaluateDepthImpactGuard(
            DepthImpactGuardInput(tier = "TIER_3", orderNotionalUsd = 20_000.0, topOfBookDepthUsd = 100_000.0),
        )
        assertFalse(t3Block.allowed)
        assertEquals("DEPTH_IMPACT_BLOCK", t3Block.band)
        assertEquals("TOP_OF_BOOK_SHARE_EXCEEDED", t3Block.reason)
        assertEquals(0.0, t3Block.finalNotionalUsd)

        val t3Cap = QuantDepthImpactGuard.evaluateDepthImpactGuard(
            DepthImpactGuardInput(
                tier = "TIER_3",
                orderNotionalUsd = 20_000.0,
                topOfBookDepthUsd = 100_000.0,
                autoCapToMaxDepth = true,
            ),
        )
        assertTrue(t3Cap.allowed && t3Cap.clampedToDepthCap)
        assertEquals("DEPTH_CAPPED", t3Cap.band)
        assertEquals("DEPTH_IMPACT_CAPPED", t3Cap.reason)
        assertTrue(abs(t3Cap.finalNotionalUsd - 15_000.0) <= 1e-6)
        assertTrue(abs(t3Cap.riskMultiplier - 0.75) <= 1e-6)

        val bpsBlock = QuantDepthImpactGuard.evaluateDepthImpactGuard(
            DepthImpactGuardInput(
                tier = "TIER_3",
                orderNotionalUsd = 10_000.0,
                topOfBookDepthUsd = 100_000.0,
                blockImpactBps = 15.0,
            ),
        )
        assertFalse(bpsBlock.allowed)
        assertEquals("DEPTH_IMPACT_BLOCK", bpsBlock.band)
        assertEquals("IMPACT_BPS_EXCEEDED", bpsBlock.reason)

        val emptyBook = QuantDepthImpactGuard.evaluateDepthImpactGuard(
            DepthImpactGuardInput(tier = "TIER_1", orderNotionalUsd = 5_000.0, topOfBookDepthUsd = 0.0),
        )
        assertFalse(emptyBook.allowed)
        assertEquals("NO_LIQUIDITY_BLOCK", emptyBook.band)
        assertEquals("EMPTY_ORDERBOOK_DEPTH", emptyBook.reason)

        val passive = QuantDepthImpactGuard.evaluateDepthImpactGuard(
            DepthImpactGuardInput(
                tier = "TIER_3",
                orderNotionalUsd = 50_000.0,
                topOfBookDepthUsd = 0.0,
                orderType = "limit",
            ),
        )
        assertTrue(passive.allowed)
        assertEquals("PASSIVE_LIMIT", passive.band)
        assertEquals(0.0, passive.estimatedImpactBps)

        val reduceEx = QuantDepthImpactGuard.evaluateDepthImpactGuard(
            DepthImpactGuardInput(
                tier = "TIER_3",
                orderNotionalUsd = 50_000.0,
                topOfBookDepthUsd = 100_000.0,
                isReduceOnly = true,
            ),
        )
        assertTrue(reduceEx.allowed && reduceEx.exemptedReduceOnly)
        assertEquals("REDUCE_ONLY_EXEMPT", reduceEx.band)
        assertEquals(50_000.0, reduceEx.finalNotionalUsd)
        assertEquals(1.0, reduceEx.riskMultiplier)
    }
}
