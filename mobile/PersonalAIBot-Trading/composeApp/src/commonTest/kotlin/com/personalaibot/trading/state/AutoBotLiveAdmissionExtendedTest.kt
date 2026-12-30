package com.personalaibot.trading.state

import com.personalaibot.trading.model.ClosedTradeRecord
import com.personalaibot.trading.model.PositionItem
import com.personalaibot.trading.model.WatchlistItem
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertTrue

/**
 * Extended live-telemetry admission parity tests extracted from `AutoBotLiveAdmissionTest.kt`
 * (Wave 114, Cycle 636) so both test files stay comfortably below 460 lines with zero test drop.
 */
class AutoBotLiveAdmissionExtendedTest {

    private fun baseState(
        nowMs: Long,
        syncMs: Long,
        prevClose: Double,
        lastOpen: Double,
    ) = liveAdmissionBaseState(nowMs, syncMs, prevClose, lastOpen)

    @Test
    fun liveWeekendGapAndFillLatencyProtectClosedMarketsAndSlowFills() {
        val fixedNow = 1_784_152_320_000L // Wed UTC
        val saturdayUtc = 1_784_376_000_000L // 2026-07-18T12:00:00Z (Sat UTC)

        val cryptoClear = AutoBotLiveAdmissionHelper.evaluate(
            cur = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_050.0),
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
            lastFillLatencyMs = 120.0,
        )
        assertNotNull(cryptoClear)
        assertTrue(cryptoClear.allowed)
        assertEquals("CRYPTO_24_7_CLEAR", cryptoClear.weekendGapBand)
        assertEquals("FILL_LATENCY_CLEAR", cryptoClear.fillLatencyBand)

        val goldSaturdayBlocked = AutoBotLiveAdmissionHelper.evaluate(
            cur = baseState(saturdayUtc, syncMs = saturdayUtc - 1_000L, prevClose = 2_500.0, lastOpen = 2_501.0).copy(
                activeSymbol = "XAUUSD",
                activeDisplaySymbol = "OANDA:XAUUSD",
                activePrice = 2_500.0,
                watchlist = listOf(
                    WatchlistItem(
                        symbol = "XAUUSD",
                        displayTitle = "OANDA:XAUUSD",
                        subtitle = "OANDA",
                        exchange = "OANDA",
                        feedMode = "tradingview",
                        assetClass = "metals",
                        price = 2_500.0,
                        changePct = 0.0,
                        decimals = 2,
                        bid = 2_499.8,
                        ask = 2_500.2,
                    ),
                ),
            ),
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 0.8,
            tpPct = 2.0,
            atrPct = 0.4,
            nowMs = saturdayUtc,
            lastFillLatencyMs = 100.0,
        )
        assertNotNull(goldSaturdayBlocked)
        assertFalse(goldSaturdayBlocked.allowed)
        assertEquals("WEEKEND_GAP", goldSaturdayBlocked.rejectedStage)
        assertEquals("WEEKEND_BLOCKED", goldSaturdayBlocked.weekendGapBand)

        val slowFillBlocked = AutoBotLiveAdmissionHelper.evaluate(
            cur = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_050.0),
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
            lastFillLatencyMs = 2_500.0,
        )
        assertNotNull(slowFillBlocked)
        assertFalse(slowFillBlocked.allowed)
        assertEquals("FILL_LATENCY", slowFillBlocked.rejectedStage)
        assertEquals("FILL_LATENCY_BLOCKED", slowFillBlocked.fillLatencyBand)
    }

    @Test
    fun liveFundingCarryAndSessionLiquidityTaperAndBlockAdverseCarry() {
        val fixedNow = 1_700_000_000_000L
        val clear = AutoBotLiveAdmissionHelper.evaluate(
            cur = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_050.0),
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
            fundingRateBpsPer8h = 2.0,
        )
        assertNotNull(clear)
        assertTrue(clear.allowed)
        assertEquals("CARRY_CLEAR", clear.fundingCarryBand)
        assertNotNull(clear.sessionLiquidityBand)

        val taper = AutoBotLiveAdmissionHelper.evaluate(
            cur = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_050.0),
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
            fundingRateBpsPer8h = 18.0,
        )
        assertNotNull(taper)
        assertTrue(taper.allowed)
        assertEquals("ADVERSE_CARRY_TAPER_HALF", taper.fundingCarryBand)
        assertTrue(taper.adjustedNotionalUsd < clear.adjustedNotionalUsd)

        val blocked = AutoBotLiveAdmissionHelper.evaluate(
            cur = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_050.0),
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
            fundingRateBpsPer8h = 35.0,
        )
        assertNotNull(blocked)
        assertFalse(blocked.allowed)
        assertEquals("FUNDING_CARRY", blocked.rejectedStage)
        assertEquals("EXTREME_CARRY_BLOCKED", blocked.fundingCarryBand)
    }

    @Test
    fun liveDepthImpactAndCarryCostBlockThinBookAndHighCarry() {
        val fixedNow = 1_700_000_000_000L
        val clear = AutoBotLiveAdmissionHelper.evaluate(
            cur = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_050.0),
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
            fundingRateBpsPer8h = 1.0,
            topOfBookDepthUsd = 500_000.0,
            expectedHoldHours = 24.0,
        )
        assertNotNull(clear)
        assertTrue(clear.allowed)
        assertEquals("CARRY_ACCEPTABLE", clear.carryBand)
        assertEquals("DEPTH_ACCEPTABLE", clear.depthImpactBand)

        val thinBookBlocked = AutoBotLiveAdmissionHelper.evaluate(
            cur = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_050.0),
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
            fundingRateBpsPer8h = 1.0,
            topOfBookDepthUsd = 5_000.0,
            expectedHoldHours = 24.0,
        )
        assertNotNull(thinBookBlocked)
        assertFalse(thinBookBlocked.allowed)
        assertEquals("DEPTH_IMPACT", thinBookBlocked.rejectedStage)

        val highCarryBlocked = AutoBotLiveAdmissionHelper.evaluate(
            cur = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_050.0),
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
            fundingRateBpsPer8h = 12.0,
            topOfBookDepthUsd = 500_000.0,
            expectedHoldHours = 96.0,
        )
        assertNotNull(highCarryBlocked)
        assertFalse(highCarryBlocked.allowed)
        assertEquals("CARRY_COST", highCarryBlocked.rejectedStage)
    }

    @Test
    fun liveDrawdownVelocityAndStreakTiltSanitizeNonFinitePnlsAndEnforceParity() {
        val fixedNow = 1_700_000_000_000L
        val base = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_050.0)
        val clear = AutoBotLiveAdmissionHelper.evaluate(
            cur = base,
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
        )
        assertNotNull(clear)
        assertTrue(clear.allowed)

        // Rapid intraday drawdown: equity 96,000 vs dailyStart 100,000 (headroom reduced by $4,000)
        val ddState = base.copy(
            equity = 96_000.0,
            riskHud = base.riskHud.copy(dailyHeadroom = maxOf(0.0, base.riskGuardrails.maxDailyLossUsd - 4_000.0)),
        )
        val rapidDd = AutoBotLiveAdmissionHelper.evaluate(
            cur = ddState,
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
        )
        assertNotNull(rapidDd)
        assertTrue(!rapidDd.allowed || rapidDd.multiplier < 0.999)

        // Losing streak with NaN & Infinity PnLs injected — non-finite entries must be stripped cleanly
        val noisyLosses = listOf(Double.NaN, Double.POSITIVE_INFINITY, -250.0, -220.0, -210.0, -200.0, -190.0)
            .mapIndexed { idx, pnl ->
                ClosedTradeRecord(
                    id = "t-$idx",
                    symbol = "BTCUSDT",
                    side = "long",
                    entryPrice = 50_000.0,
                    exitPrice = 49_500.0,
                    quantity = 0.1,
                    netPnlUsd = pnl,
                    returnPct = if (pnl.isFinite()) pnl / 1_000.0 else 0.0,
                    closeReason = "SL",
                    openedAtMs = fixedNow - (idx + 2) * 3_600_000L,
                    closedAtMs = fixedNow - (idx + 1) * 3_600_000L,
                )
            }
        val streakState = base.copy(journal = base.journal.copy(recentClosedTrades = noisyLosses))
        val streakRes = AutoBotLiveAdmissionHelper.evaluate(
            cur = streakState,
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
        )
        assertNotNull(streakRes)
        assertTrue(!streakRes.allowed || streakRes.lossStreakBand != clear.lossStreakBand || streakRes.multiplier < clear.multiplier)
    }

    @Test
    fun liveTimestampSkewHandlesNtpJitterSecondsUnitsAndFarFutureCorruptClock() {
        val fixedNow = 1_700_000_000_000L
        val ntpJitter = AutoBotLiveAdmissionHelper.evaluate(
            cur = baseState(fixedNow, syncMs = fixedNow + 2_000L, prevClose = 50_000.0, lastOpen = 50_050.0),
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
        )
        assertNotNull(ntpJitter)
        assertTrue(ntpJitter.allowed)
        assertNotNull(ntpJitter.quoteStalenessBand)

        val farFuture = AutoBotLiveAdmissionHelper.evaluate(
            cur = baseState(fixedNow, syncMs = fixedNow + 60_000L, prevClose = 50_000.0, lastOpen = 50_050.0),
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
        )
        assertNotNull(farFuture)
        assertTrue(farFuture.allowed)
        assertEquals(null, farFuture.quoteStalenessBand)
    }

    @Test
    fun liveVolumeParticipationAndOrderChurnGuardBlankSymbolsAndOverflow() {
        val fixedNow = 1_700_000_000_000L
        val base = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_050.0)
        val overflowBars = base.bars.dropLast(1) + base.bars.last().copy(volume = 1e308)
        val blankAndValidTrades = listOf(
            ClosedTradeRecord(
                id = "blank",
                symbol = "   ",
                side = "long",
                quantity = 0.1,
                entryPrice = 50_000.0,
                exitPrice = 50_100.0,
                netPnlUsd = 10.0,
                returnPct = 0.2,
                openedAtMs = fixedNow - 60_000L,
                closedAtMs = fixedNow - 30_000L,
            ),
            ClosedTradeRecord(
                id = "valid-fallback",
                symbol = " BTCUSDT ",
                side = "long",
                quantity = 0.1,
                entryPrice = 50_000.0,
                exitPrice = 50_100.0,
                netPnlUsd = 10.0,
                returnPct = 0.2,
                openedAtMs = fixedNow + 60_000L,
                closedAtMs = fixedNow - 60_000L,
            ),
        )
        val res = AutoBotLiveAdmissionHelper.evaluate(
            cur = base.copy(
                bars = overflowBars,
                journal = base.journal.copy(recentClosedTrades = blankAndValidTrades),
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
        assertNotNull(res.orderChurnBand)
    }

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
}
