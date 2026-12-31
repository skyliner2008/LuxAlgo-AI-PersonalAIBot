package com.personalaibot.trading.state

import com.personalaibot.trading.model.PositionItem
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/**
 * Wave 120–126 live-admission edge-case tests extracted from
 * `AutoBotLiveAdmissionEdgeTest.kt` (Wave 126, Cycle 696) to keep both test
 * files cleanly below 360 lines with zero test drop.
 */
class AutoBotLiveAdmissionEdgeExtTest {

    private fun baseState(
        nowMs: Long,
        syncMs: Long,
        prevClose: Double,
        lastOpen: Double,
    ) = liveAdmissionBaseState(nowMs, syncMs, prevClose, lastOpen)

    @Test
    fun liveFillLatencyAndSessionLiquiditySanitizeNonFiniteAndNegativeZero() {
        val fixedNow = 1_700_000_000_000L
        val base = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_050.0)
            .copy(activeDisplaySymbol = "  BTCUSDT  ")
        val nanLat = AutoBotLiveAdmissionHelper.evaluate(
            cur = base,
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
            lastFillLatencyMs = Double.NaN,
        )
        assertNotNull(nanLat)
        assertTrue(nanLat.allowed)
        assertEquals(null, nanLat.fillLatencyBand)
        assertNotNull(nanLat.sessionLiquidityBand)

        val negZeroLat = AutoBotLiveAdmissionHelper.evaluate(
            cur = base,
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
            lastFillLatencyMs = -0.0,
        )
        assertNotNull(negZeroLat)
        assertTrue(negZeroLat.allowed)
        assertNotNull(negZeroLat.fillLatencyBand)

        val negLat = AutoBotLiveAdmissionHelper.evaluate(
            cur = base,
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
            lastFillLatencyMs = -25.0,
        )
        assertNotNull(negLat)
        assertEquals(null, negLat.fillLatencyBand)
    }

    @Test
    fun liveDrawdownVelocityAndLossStreakSkipZeroEquityAndNormalizeNegZeroPnls() {
        val fixedNow = 1_700_000_000_000L
        val base = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_050.0)
        val nanEq = AutoBotLiveAdmissionHelper.evaluate(
            cur = base.copy(
                equity = Double.NaN,
                journal = base.journal.copy(recentClosedTrades = emptyList()),
            ),
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
        )
        assertNotNull(nanEq)
        assertEquals(null, nanEq.drawdownVelocityBand)
        assertEquals(null, nanEq.lossStreakBand)

        val negZeroTrades = base.journal.recentClosedTrades.map { it.copy(netPnlUsd = -0.0) }
        val cleanStreak = AutoBotLiveAdmissionHelper.evaluate(
            cur = base.copy(
                journal = base.journal.copy(recentClosedTrades = negZeroTrades),
                riskHud = base.riskHud.copy(dailyHeadroom = Double.NaN),
            ),
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
        )
        assertNotNull(cleanStreak)
        assertTrue(cleanStreak.allowed)
        assertNotNull(cleanStreak.drawdownVelocityBand)
    }

    @Test
    fun liveVolumeParticipationAndOrderChurnSkipNonFiniteAndDustPositions() {
        val fixedNow = 1_700_000_000_000L
        val base = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_050.0)
        val nanVolBars = base.bars.dropLast(1) + base.bars.last().copy(volume = Double.NaN)
        val dustPos = listOf(
            PositionItem(symbol = "BTCUSDT", side = "long", quantity = Double.NaN, marketValue = 5_000.0, openedAtMs = fixedNow - 5_000L),
            PositionItem(symbol = "BTCUSDT", side = "long", quantity = 0.0, marketValue = 5_000.0, openedAtMs = fixedNow - 5_000L),
        )
        val res = AutoBotLiveAdmissionHelper.evaluate(
            cur = base.copy(
                bars = nanVolBars,
                positions = dustPos,
                journal = base.journal.copy(recentClosedTrades = emptyList()),
            ),
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
        )
        assertNotNull(res)
        assertTrue(res.allowed)
        assertEquals(null, res.volumeParticipationBand)
        assertEquals(null, res.orderChurnBand)
        assertEquals(null, res.positionHoldBand)
    }

    @Test
    fun liveSpreadCostAndSessionLiquidityGuardOverflowNegZeroAndRawNowMs() {
        val fixedNow = 1_700_000_000_000L
        val base = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_050.0)
        val overflowQuote = base.watchlist.map {
            it.copy(bid = 1e308, ask = 1.0001e308)
        }
        val res = AutoBotLiveAdmissionHelper.evaluate(
            cur = base.copy(watchlist = overflowQuote),
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
        )
        assertNotNull(res)
        assertTrue(res.allowed)
        assertNotNull(res.sessionLiquidityBand)

        val negNowRes = AutoBotLiveAdmissionHelper.evaluate(
            cur = base.copy(
                positions = listOf(
                    PositionItem(symbol = "BTCUSDT", side = "long", quantity = 0.0, marketValue = 50_000.0, openedAtMs = 1_000L),
                ),
            ),
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = -500L,
        )
        assertNotNull(negNowRes)
        assertFalse(negNowRes.allowed)
        assertEquals("INVALID_SESSION_LIQUIDITY_INPUT", negNowRes.sessionLiquidityBand)
    }

    @Test
    fun liveAtrShockSkipsCorruptAndInvertedBaselineBars() {
        val fixedNow = 1_700_000_000_000L
        val base = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_050.0)
        val corruptBars = base.bars.mapIndexed { idx, bar ->
            if (idx < base.bars.lastIndex) bar.copy(high = -10.0, low = -20.0) else bar
        }
        val res = AutoBotLiveAdmissionHelper.evaluate(
            cur = base.copy(bars = corruptBars),
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
            baselineSpreadsBps = listOf(Double.NaN, -1.0, 0.0, 1e-320),
        )
        assertNotNull(res)
        assertTrue(res.allowed)
        assertEquals(null, res.atrShockBand)
        assertEquals(null, res.spreadVelocityBand)
        assertNotNull(res.slippageBudgetBand)
    }

    @Test
    fun liveMarginBufferSkipsInfiniteStopLossAndNegZeroVolTarget() {
        val fixedNow = 1_700_000_000_000L
        val base = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_050.0)
        val res = AutoBotLiveAdmissionHelper.evaluate(
            cur = base,
            bias = "short",
            notionalUsd = 10_000.0,
            slPct = 1e308,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
            realizedAnnualVolPct = -0.0,
            marginLeverage = -2.0,
        )
        assertNotNull(res)
        assertEquals(null, res.marginBufferBand)
        assertEquals(null, res.volTargetBand)

        val zeroSl = AutoBotLiveAdmissionHelper.evaluate(
            cur = base.copy(activeTimeframe = " 1\u200B\u20605m "),
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 0.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
        )
        assertNotNull(zeroSl)
        assertEquals(null, zeroSl.marginBufferBand)
        assertEquals(0.0, zeroSl.adjustedRiskUsd)
        assertNotNull(zeroSl.slippageBudgetBand)

        val nanSl = AutoBotLiveAdmissionHelper.evaluate(
            cur = base,
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = Double.NaN,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
        )
        assertNotNull(nanSl)
        assertEquals(0.0, nanSl.adjustedRiskUsd)
        assertEquals(null, nanSl.marginBufferBand)
    }

    @Test
    fun liveClusterAndBetaStripZeroWidthAndNormalizeShortSide() {
        val fixedNow = 1_700_000_000_000L
        val base = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_050.0)
        val hiddenOnly = PositionItem(
            id = "p-zw-blank",
            symbol = "\u200B\uFEFF  ",
            side = "long",
            quantity = 10.0,
            marketValue = 90_000.0,
            openedAtMs = fixedNow - 60_000L,
        )
        val sanitized = AutoBotLiveAdmissionHelper.evaluate(
            cur = base.copy(positions = listOf(hiddenOnly)),
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
        )
        assertNotNull(sanitized)
        assertTrue(sanitized.allowed)
        assertEquals("CLEAR_CLUSTER_BALANCE", sanitized.sectorClusterBand)
        assertEquals("CLEAR_BETA_BALANCE", sanitized.directionalBetaBand)

        val zwCryptoShort = PositionItem(
            id = "p-zw-eth-short",
            symbol = "E\u200BTH\u202EUSDT",
            side = " \u200BSHORT ",
            quantity = 20.0,
            marketValue = 50_000.0,
            openedAtMs = fixedNow - 300_000L,
        )
        val betaPositions = AutoBotLiveTelemetryBuilder.buildBetaPositions(
            base.copy(positions = listOf(zwCryptoShort)),
        )
        assertEquals(1, betaPositions.size)
        assertEquals("short", betaPositions[0].side)
        assertEquals(1.6, betaPositions[0].beta)

        val holdRecords = AutoBotLiveTelemetryBuilder.buildOpenHoldRecords(
            base.copy(positions = listOf(zwCryptoShort)),
            safeNowMs = fixedNow,
        )
        assertEquals(1, holdRecords.size)
        assertEquals("ETHUSDT", holdRecords[0].symbol)
        assertEquals("short", holdRecords[0].side)
    }

    @Test
    fun liveCarryAndDepthImpactSkipSubnormalOverflowAndNormalizeNegZeroHold() {
        val fixedNow = 1_700_000_000_000L
        val base = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_050.0)
        val res = AutoBotLiveAdmissionHelper.evaluate(
            cur = base,
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
            fundingRateBpsPer8h = -0.0,
            expectedHoldHours = -0.0,
            topOfBookDepthUsd = 1e-320,
        )
        assertNotNull(res)
        assertTrue(res.allowed)
        assertEquals(null, res.depthImpactBand)
        assertNotNull(res.fundingCarryBand)
        assertNotNull(res.carryBand)
    }

    @Test
    fun liveWeekendGapAndBiasStripZeroWidthAndSkipFarFutureSignal() {
        val fixedNow = 1_700_000_000_000L
        val base = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_050.0)
        val hiddenNeutral = AutoBotLiveAdmissionHelper.evaluate(
            cur = base,
            bias = " \u200BNEUTRAL ",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
        )
        assertEquals(null, hiddenNeutral)

        val zwCrypto = base.copy(
            activeDisplaySymbol = "B\u200BTC\uFEFFUSDT",
            bars = base.bars.dropLast(1) + base.bars.last().copy(time = fixedNow + 60_000L),
        )
        val res = AutoBotLiveAdmissionHelper.evaluate(
            cur = zwCrypto,
            bias = " \u200BLONG ",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
        )
        assertNotNull(res)
        assertTrue(res.allowed)
        assertEquals("CRYPTO_24_7_CLEAR", res.weekendGapBand)
        assertEquals(null, res.signalFreshnessBand)
    }

    @Test
    fun liveVolumeParticipationSkipsSubnormalAndChurnCleansActiveSymbol() {
        val fixedNow = 1_700_000_000_000L
        val base = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_050.0)
        val subVolBars = base.bars.dropLast(1) + base.bars.last().copy(close = 1.0, volume = 1e-320)
        val res = AutoBotLiveAdmissionHelper.evaluate(
            cur = base.copy(
                activeDisplaySymbol = "B\u200BTC\uFEFFUSDT",
                bars = subVolBars,
            ),
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
        )
        assertNotNull(res)
        assertTrue(res.allowed)
        assertEquals(null, res.volumeParticipationBand)
    }

    @Test
    fun liveGapShockSkipsSubnormalAtrAndZeroNowMsSkipsLiveTimestamps() {
        val fixedNow = 1_700_000_000_000L
        val base = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_050.0)
        val subAtr = AutoBotLiveAdmissionHelper.evaluate(
            cur = base,
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 1e-320,
            nowMs = fixedNow,
        )
        assertNotNull(subAtr)
        assertEquals(null, subAtr.gapShockBand)

        val zeroNow = AutoBotLiveAdmissionHelper.evaluate(
            cur = base.copy(lastWatchlistSyncMs = 2L),
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = 0L,
        )
        assertNotNull(zeroNow)
        assertEquals(null, zeroNow.quoteStalenessBand)
        assertEquals(null, zeroNow.signalFreshnessBand)
    }

    @Test
    fun sumGrossNotionalUsdClampsDoubleOverflowToMaxValue() {
        val fixedNow = 1_700_000_000_000L
        val base = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_050.0)
        val sum = AutoBotLiveTelemetryBuilder.sumGrossNotionalUsd(
            base.copy(
                positions = listOf(
                    PositionItem(id = "p1", symbol = "AAPL", side = "long", quantity = 1.0, marketValue = 1e308),
                    PositionItem(id = "p2", symbol = "MSFT", side = "long", quantity = 1.0, marketValue = 1e308),
                ),
            ),
        )
        assertTrue(sum.isFinite())
        assertEquals(Double.MAX_VALUE, sum)

        val inferredShort = PositionItem(
            id = "p-neg-qty",
            symbol = "ETHUSDT",
            side = "",
            quantity = -2.0,
            marketValue = 6_000.0,
            openedAtMs = fixedNow - 60_000L,
        )
        val beta = AutoBotLiveTelemetryBuilder.buildBetaPositions(base.copy(positions = listOf(inferredShort)))
        assertEquals(1, beta.size)
        assertEquals("short", beta[0].side)

        assertEquals("BTCUSDT", AutoBotLiveTelemetryBuilder.cleanToken("B\u0000TC\u001F\u007FUSDT"))

        val overflowMargin = AutoBotLiveAdmissionHelper.evaluate(
            cur = base.copy(
                positions = listOf(
                    PositionItem(id = "p-huge", symbol = "AAPL", side = "long", quantity = 1.0, marketValue = 1e308),
                ),
            ),
            bias = "long",
            notionalUsd = 1e308,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
        )
        assertNotNull(overflowMargin)
        assertFalse(overflowMargin.allowed)
        assertNotNull(overflowMargin.marginBufferBand)
    }
}
