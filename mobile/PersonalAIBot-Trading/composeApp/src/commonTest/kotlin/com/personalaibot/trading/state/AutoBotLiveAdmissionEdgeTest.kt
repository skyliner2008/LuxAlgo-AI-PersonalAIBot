package com.personalaibot.trading.state

import com.personalaibot.trading.model.PositionItem
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/**
 * Wave 113-118 live-admission edge-case tests extracted from
 * `AutoBotLiveAdmissionExtendedTest.kt` (Wave 118, Cycle 656) — zero test drop.
 */
class AutoBotLiveAdmissionEdgeTest {

    private fun baseState(
        nowMs: Long,
        syncMs: Long,
        prevClose: Double,
        lastOpen: Double,
    ) = liveAdmissionBaseState(nowMs, syncMs, prevClose, lastOpen)

    @Test
    fun liveSectorClusterAndDirectionalBetaGuardBlankSymbolAndNaN() {
        val fixedNow = 1_700_000_000_000L
        val base = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_050.0)
        val nanNotional = AutoBotLiveAdmissionHelper.evaluate(
            cur = base,
            bias = "long",
            notionalUsd = Double.NaN,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
        )
        assertEquals(null, nanNotional)

        val blankPos = PositionItem(
            id = "p-blank",
            symbol = "   ",
            side = "long",
            quantity = 10.0,
            marketValue = 90_000.0,
            openedAtMs = fixedNow - 60_000L,
        )
        val sanitized = AutoBotLiveAdmissionHelper.evaluate(
            cur = base.copy(positions = listOf(blankPos)),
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

        val crowdedCrypto = listOf(
            PositionItem(
                id = "p-eth-crowd",
                symbol = "BINANCE:ETHUSDT",
                side = " LONG ",
                quantity = 20.0,
                marketValue = 50_000.0,
                openedAtMs = fixedNow - 300_000L,
            ),
        )
        val clusterTaper = AutoBotLiveAdmissionHelper.evaluate(
            cur = base.copy(
                positions = crowdedCrypto,
            ),
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
        )
        assertNotNull(clusterTaper)
        assertEquals("CLUSTER_CAP_TAPER_HALF", clusterTaper.sectorClusterBand)
        assertEquals("CLEAR_BETA_BALANCE", clusterTaper.directionalBetaBand)
        assertFalse(clusterTaper.allowed)
        assertEquals("CORRELATION_EXPOSURE", clusterTaper.rejectedStage)
    }

    @Test
    fun liveAtrShockAndSpreadVelocitySanitizeNonFiniteBaselinesAndOverflow() {
        val fixedNow = 1_700_000_000_000L
        val base = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_050.0)
        val dirtySpreads = listOf(Double.NaN, 0.0, -1.0, Double.POSITIVE_INFINITY)
        val overflowBars = base.bars.map { it.copy(high = Double.POSITIVE_INFINITY, low = Double.NEGATIVE_INFINITY) }
        val res = AutoBotLiveAdmissionHelper.evaluate(
            cur = base.copy(bars = overflowBars),
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = Double.POSITIVE_INFINITY,
            nowMs = fixedNow,
            baselineSpreadsBps = dirtySpreads,
        )
        assertNotNull(res)
        assertTrue(res.allowed)
        assertEquals(null, res.atrShockBand)
        assertEquals(null, res.spreadVelocityBand)
    }

    @Test
    fun liveSlippageBudgetAndVolTargetSanitizeOverflowAndNonFiniteInputs() {
        val fixedNow = 1_700_000_000_000L
        val base = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_050.0)
        val res = AutoBotLiveAdmissionHelper.evaluate(
            cur = base,
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 1e307, // tpPct * 100.0 overflows to Infinity
            atrPct = 0.4,
            nowMs = fixedNow,
            realizedAnnualVolPct = Double.POSITIVE_INFINITY,
        )
        assertNotNull(res)
        assertEquals(null, res.slippageBudgetBand)
        assertEquals(null, res.volTargetBand)
    }

    @Test
    fun liveMarginBufferAndTailCvarSanitizeOverflowAndNonFiniteInputs() {
        val fixedNow = 1_700_000_000_000L
        val base = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_050.0)
        val overflowPositions = listOf(
            PositionItem(
                symbol = "FX:EURUSD",
                side = "LONG",
                quantity = 1.0,
                marketValue = 1e308,
                openedAtMs = fixedNow - 300_000L,
            ),
        )
        val overflowMargin = AutoBotLiveAdmissionHelper.evaluate(
            cur = base.copy(positions = overflowPositions),
            bias = "long",
            notionalUsd = 1e308,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
            marginLeverage = 1.0,
        )
        assertNotNull(overflowMargin)
        assertEquals(null, overflowMargin.marginBufferBand)

        val badLiq = AutoBotLiveAdmissionHelper.evaluate(
            cur = base.copy(activePrice = 1.5e308), // 1.5e308 * 1.5 overflows to Infinity
            bias = "short",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
            marginLeverage = 5.0,
        )
        assertNotNull(badLiq)
        assertEquals(null, badLiq.marginBufferBand)

        val nonFiniteReturns = base.journal.recentClosedTrades.map {
            it.copy(returnPct = Double.POSITIVE_INFINITY)
        }
        val filteredCvar = AutoBotLiveAdmissionHelper.evaluate(
            cur = base.copy(journal = base.journal.copy(recentClosedTrades = nonFiniteReturns)),
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
        )
        assertNotNull(filteredCvar)
        assertEquals(null, filteredCvar.tailCvarBand)
    }

    @Test
    fun liveFundingCarryAndCarryCostSanitizeNonFiniteAndNegativeHoldHours() {
        val fixedNow = 1_700_000_000_000L
        val base = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_050.0)
        val nanFunding = AutoBotLiveAdmissionHelper.evaluate(
            cur = base,
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
            fundingRateBpsPer8h = Double.NaN,
            expectedHoldHours = -12.0,
        )
        assertNotNull(nanFunding)
        assertEquals(null, nanFunding.fundingCarryBand)
        assertEquals(null, nanFunding.carryBand)

        val negHold = AutoBotLiveAdmissionHelper.evaluate(
            cur = base,
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
            fundingRateBpsPer8h = -0.0,
            expectedHoldHours = -5.0,
        )
        assertNotNull(negHold)
        assertTrue(negHold.allowed)
        assertTrue(negHold.fundingCarryBand != null)
        assertTrue(negHold.carryBand != null)
    }

    @Test
    fun liveDepthImpactAndWeekendGapSanitizeNonFiniteInputs() {
        val fixedNow = 1_700_000_000_000L
        val base = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_050.0)
        val nanDepth = AutoBotLiveAdmissionHelper.evaluate(
            cur = base,
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
            topOfBookDepthUsd = Double.NaN,
        )
        assertNotNull(nanDepth)
        assertTrue(nanDepth.allowed)
        assertEquals(null, nanDepth.depthImpactBand)
        assertEquals("CRYPTO_24_7_CLEAR", nanDepth.weekendGapBand)

        val zeroDepth = AutoBotLiveAdmissionHelper.evaluate(
            cur = base,
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
            topOfBookDepthUsd = 0.0,
        )
        assertNotNull(zeroDepth)
        assertEquals(null, zeroDepth.depthImpactBand)
    }

    @Test
    fun liveGapShockAndQuoteStalenessSanitizeNonFiniteAndNegativeInputs() {
        val fixedNow = 1_700_000_000_000L
        val dirtyBase = baseState(fixedNow, syncMs = -5_000L, prevClose = Double.NaN, lastOpen = -100.0)
        val res = AutoBotLiveAdmissionHelper.evaluate(
            cur = dirtyBase,
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
        )
        assertNotNull(res)
        assertTrue(res.allowed)
        assertEquals(null, res.gapShockBand)
        assertEquals(null, res.quoteStalenessBand)

        val ntpBase = baseState(fixedNow, syncMs = fixedNow + 2_000L, prevClose = 50_000.0, lastOpen = 50_050.0)
        val ntpRes = AutoBotLiveAdmissionHelper.evaluate(
            cur = ntpBase,
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
        )
        assertNotNull(ntpRes)
        assertTrue(ntpRes.allowed)
        assertEquals("QUOTE_FRESH_CLEAR", ntpRes.quoteStalenessBand)
        assertTrue(ntpRes.gapShockBand != null)
    }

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
            cur = base.copy(journal = base.journal.copy(recentClosedTrades = negZeroTrades)),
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
            baselineSpreadsBps = listOf(Double.NaN, -1.0, 0.0),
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
}
