package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class OrderSpreadCostHelperTest {

    @Test
    fun computesLiveRoundTripSpreadFeeAndTpDrag() {
        // mid = 100.0, spread = 0.02 -> 2.0 bp; taker fee = 4bp/side -> 8.0 bp RT; total = 10.0 bp (0.10%)
        val est = OrderSpreadCostHelper.estimate(
            notionalUsd = 10_000.0,
            bid = 99.99,
            ask = 100.01,
            tpPct = 0.50,
        )
        assertNotNull(est)
        assertTrue(est.hasLiveSpread)
        assertEquals(2.0, est.spreadBps!!, 1e-6)
        assertEquals(8.0, est.feeBps, 1e-6)
        assertEquals(10.0, est.totalCostBps, 1e-6)
        assertTrue(abs(est.spreadCostUsd - 2.0) < 1e-6)
        assertTrue(abs(est.roundTripFeeUsd - 8.0) < 1e-6)
        assertTrue(abs(est.totalCostUsd - 10.0) < 1e-6)
        assertTrue(abs(est.breakEvenMovePct - 0.10) < 1e-6)
        assertTrue(abs(est.costToTpPct!! - 20.0) < 1e-6)
        assertEquals(SpreadCostTier.MODERATE, est.tier)

        val low = OrderSpreadCostHelper.estimate(notionalUsd = 5_000.0, bid = 99.99, ask = 100.01, tpPct = 2.0)
        assertNotNull(low)
        assertEquals(SpreadCostTier.LOW, low.tier)

        val high = OrderSpreadCostHelper.estimate(notionalUsd = 10_000.0, bid = 99.90, ask = 100.10, tpPct = 1.0)
        assertNotNull(high)
        assertEquals(SpreadCostTier.HIGH, high.tier)
    }

    @Test
    fun fallsBackToFeeOnlyWithoutValidBidAskAndGuardsBadInputs() {
        assertNull(OrderSpreadCostHelper.estimate(0.0, 100.0, 100.1))
        assertNull(OrderSpreadCostHelper.estimate(-500.0, 100.0, 100.1))
        assertNull(OrderSpreadCostHelper.estimate(Double.NaN, 100.0, 100.1))

        val feeOnly = OrderSpreadCostHelper.estimate(
            notionalUsd = 5_000.0,
            bid = null,
            ask = null,
            feeRate = -0.5, // invalid -> defaults to 4bp/side
        )
        assertNotNull(feeOnly)
        assertFalse(feeOnly.hasLiveSpread)
        assertNull(feeOnly.spreadBps)
        assertEquals(0.0, feeOnly.spreadCostUsd, 1e-9)
        assertEquals(4.0, feeOnly.roundTripFeeUsd, 1e-6)
        assertEquals(4.0, feeOnly.totalCostUsd, 1e-6)
        assertEquals(0.08, feeOnly.breakEvenMovePct, 1e-6)
        assertEquals(SpreadCostTier.LOW, feeOnly.tier)

        val inverted = OrderSpreadCostHelper.estimate(notionalUsd = 1_000.0, bid = 105.0, ask = 100.0)
        assertNotNull(inverted)
        assertFalse(inverted.hasLiveSpread)
    }

    @Test
    fun providesDistinctFiveLanguageLabelsAndPaddedFormatting() {
        assertEquals("0.05", OrderSpreadCostHelper.formatFixed(0.05, 2))
        val est = OrderSpreadCostHelper.estimate(
            notionalUsd = 10_000.0,
            bid = 99.99,
            ask = 100.01,
            tpPct = 1.0,
        )!!
        assertEquals(5, AppLang.entries.map { OrderSpreadCostHelper.headerLabel(est, it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { OrderSpreadCostHelper.tierBadge(est, it) }.toSet().size)
        assertEquals(5, AppLang.entries.map { OrderSpreadCostHelper.detailLabel(est, it) }.toSet().size)

        val feeOnly = OrderSpreadCostHelper.estimate(notionalUsd = 1_000.0, bid = null, ask = null)!!
        assertEquals(5, AppLang.entries.map { OrderSpreadCostHelper.detailLabel(feeOnly, it) }.toSet().size)
    }
}
