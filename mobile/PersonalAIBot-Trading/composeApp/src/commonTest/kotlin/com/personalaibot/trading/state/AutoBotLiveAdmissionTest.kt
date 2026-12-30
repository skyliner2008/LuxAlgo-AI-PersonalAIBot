package com.personalaibot.trading.state

import com.personalaibot.trading.model.ClosedTradeRecord
import com.personalaibot.trading.model.JournalSnapshot
import com.personalaibot.trading.model.MarketBar
import com.personalaibot.trading.model.PositionItem
import com.personalaibot.trading.model.RiskHudSnapshot
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.model.WatchlistItem
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNotNull
import kotlin.test.assertNull
import kotlin.test.assertTrue

class AutoBotLiveAdmissionTest {

    private fun baseState(
        nowMs: Long,
        syncMs: Long,
        prevClose: Double,
        lastOpen: Double,
    ): TradingUiState = TradingUiState(
        activeSymbol = "BTCUSDT",
        activeDisplaySymbol = "BINANCE:BTCUSDT",
        activeTimeframe = "15m",
        activePrice = 50_000.0,
        equity = 100_000.0,
        lastWatchlistSyncMs = syncMs,
        riskHud = RiskHudSnapshot(dailyHeadroom = 5_000.0, maxHeadroom = 10_000.0),
        watchlist = listOf(
            WatchlistItem(
                symbol = "BTCUSDT",
                displayTitle = "BINANCE:BTCUSDT",
                subtitle = "Binance",
                exchange = "BINANCE",
                feedMode = "crypto",
                assetClass = "crypto",
                price = 50_000.0,
                changePct = 0.5,
                decimals = 2,
                bid = 49_995.0,
                ask = 50_005.0,
            ),
        ),
        bars = listOf(
            MarketBar(time = nowMs - 900_000L, open = prevClose - 50.0, high = prevClose + 20.0, low = prevClose - 80.0, close = prevClose, volume = 100.0),
            MarketBar(time = nowMs, open = lastOpen, high = lastOpen + 50.0, low = lastOpen - 50.0, close = 50_000.0, volume = 120.0),
        ),
    )

    @Test
    fun liveTelemetryAdmissionHandlesClearGapBlockAndStaleTaper() {
        val fixedNow = 1_784_152_320_000L // 2026-07-15T21:52:00Z

        val clear = AutoBotLiveAdmissionHelper.evaluate(
            cur = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_050.0),
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
        )
        assertNotNull(clear)
        assertTrue(clear.allowed)
        assertEquals("GAP_CLEAR", clear.gapShockBand)
        assertEquals("QUOTE_FRESH_CLEAR", clear.quoteStalenessBand)
        assertEquals("CLEAR_FRESH", clear.signalFreshnessBand)
        assertEquals("CLEAR_VOLUME_PARTICIPATION", clear.volumeParticipationBand)

        val lowVolBlocked = AutoBotLiveAdmissionHelper.evaluate(
            cur = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_050.0).copy(
                bars = listOf(
                    MarketBar(time = fixedNow - 900_000L, open = 49_950.0, high = 50_020.0, low = 49_920.0, close = 50_000.0, volume = 100.0),
                    MarketBar(time = fixedNow, open = 50_050.0, high = 50_100.0, low = 50_000.0, close = 50_000.0, volume = 2.0),
                ),
            ),
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
        )
        assertNotNull(lowVolBlocked)
        assertFalse(lowVolBlocked.allowed)
        assertEquals("VOLUME_PARTICIPATION", lowVolBlocked.rejectedStage)
        assertEquals("VOLUME_IMPACT_BLOCKED", lowVolBlocked.volumeParticipationBand)

        val agingSignal = AutoBotLiveAdmissionHelper.evaluate(
            cur = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_050.0).copy(
                bars = listOf(
                    MarketBar(time = fixedNow - 900_000L, open = 49_950.0, high = 50_020.0, low = 49_920.0, close = 50_000.0, volume = 100.0),
                    MarketBar(time = fixedNow - 180_000L, open = 50_050.0, high = 50_100.0, low = 50_000.0, close = 50_000.0, volume = 120.0),
                ),
            ),
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
        )
        assertNotNull(agingSignal)
        assertTrue(agingSignal.allowed)
        assertEquals("SIGNAL_AGING_TAPER_HALF", agingSignal.signalFreshnessBand)
        assertTrue(agingSignal.adjustedNotionalUsd < clear.adjustedNotionalUsd)

        val churnEntries = (1..6).map { idx ->
            ClosedTradeRecord(
                id = "c$idx",
                symbol = "BINANCE:BTCUSDT",
                side = "long",
                quantity = 0.01,
                entryPrice = 50_000.0,
                exitPrice = 50_100.0,
                netPnlUsd = 10.0,
                returnPct = 0.2,
                openedAtMs = fixedNow - (idx * 300_000L),
                closedAtMs = fixedNow - ((idx - 1) * 300_000L),
            )
        }
        val churnBlocked = AutoBotLiveAdmissionHelper.evaluate(
            cur = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_050.0).copy(
                journal = JournalSnapshot(recentClosedTrades = churnEntries),
            ),
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
        )
        assertNotNull(churnBlocked)
        assertFalse(churnBlocked.allowed)
        assertEquals("ORDER_CHURN", churnBlocked.rejectedStage)
        assertEquals("CHURN_RATE_BLOCKED", churnBlocked.orderChurnBand)

        val staleHoldBlocked = AutoBotLiveAdmissionHelper.evaluate(
            cur = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_050.0).copy(
                positions = listOf(
                    PositionItem(
                        id = "p1",
                        symbol = "BINANCE:BTCUSDT",
                        side = "long",
                        quantity = 0.1,
                        marketValue = 5_000.0,
                        openedAtMs = fixedNow - (100L * 3_600_000L),
                    ),
                ),
            ),
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
        )
        assertNotNull(staleHoldBlocked)
        assertFalse(staleHoldBlocked.allowed)
        assertEquals("POSITION_HOLD", staleHoldBlocked.rejectedStage)
        assertEquals("HOLD_EXPIRED_BLOCKED", staleHoldBlocked.positionHoldBand)

        assertEquals("CLEAR_CLUSTER_BALANCE", clear.sectorClusterBand)
        assertEquals("CLEAR_BETA_BALANCE", clear.directionalBetaBand)

        val clusterBlocked = AutoBotLiveAdmissionHelper.evaluate(
            cur = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_050.0).copy(
                positions = listOf(
                    PositionItem(id = "p-eth", symbol = "BINANCE:ETHUSDT", side = "long", quantity = 20.0, marketValue = 55_000.0),
                ),
            ),
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
        )
        assertNotNull(clusterBlocked)
        assertFalse(clusterBlocked.allowed)
        assertEquals("SECTOR_CLUSTER", clusterBlocked.rejectedStage)
        assertEquals("CLUSTER_CAP_BLOCKED", clusterBlocked.sectorClusterBand)

        val betaBlocked = AutoBotLiveAdmissionHelper.evaluate(
            cur = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_050.0).copy(
                positions = listOf(
                    PositionItem(id = "p-nvda", symbol = "NASDAQ:NVDA", side = "long", quantity = 100.0, marketValue = 175_000.0),
                ),
            ),
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
            marginLeverage = 4.0,
        )
        assertNotNull(betaBlocked)
        assertFalse(betaBlocked.allowed)
        assertEquals("DIRECTIONAL_BETA", betaBlocked.rejectedStage)
        assertEquals("BETA_SKEW_BLOCKED", betaBlocked.directionalBetaBand)

        val gapBlocked = AutoBotLiveAdmissionHelper.evaluate(
            cur = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 51_000.0),
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
        )
        assertNotNull(gapBlocked)
        assertFalse(gapBlocked.allowed)
        assertEquals("GAP_SHOCK", gapBlocked.rejectedStage)
        assertTrue(AutoBotLiveAdmissionHelper.formatBlockSummary(gapBlocked, isTh = false).contains("GAP_SHOCK"))

        val staleTaper = AutoBotLiveAdmissionHelper.evaluate(
            cur = baseState(fixedNow, syncMs = fixedNow - 4_000L, prevClose = 50_000.0, lastOpen = 50_050.0),
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
        )
        assertNotNull(staleTaper)
        assertTrue(staleTaper.allowed)
        assertEquals("STALE_QUOTE_TAPER_HALF", staleTaper.quoteStalenessBand)
        assertTrue(staleTaper.adjustedNotionalUsd < clear.adjustedNotionalUsd)
        assertTrue(AutoBotLiveAdmissionHelper.formatTaperSuffix(staleTaper).contains("admit="))

        val neutralSkip = AutoBotLiveAdmissionHelper.evaluate(
            cur = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_050.0),
            bias = "neutral",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
        )
        assertNull(neutralSkip)
    }

    @Test
    fun liveVolatilityTelemetryBlocksAtrShockAndSpreadVelocitySpike() {
        val fixedNow = 1_784_152_320_000L // 2026-07-15T21:52:00Z
        val baselineBars = listOf(
            MarketBar(time = fixedNow - 5 * 900_000L, open = 50_000.0, high = 50_100.0, low = 49_900.0, close = 50_000.0, volume = 100.0),
            MarketBar(time = fixedNow - 4 * 900_000L, open = 50_000.0, high = 50_110.0, low = 49_910.0, close = 50_010.0, volume = 100.0),
            MarketBar(time = fixedNow - 3 * 900_000L, open = 50_010.0, high = 50_100.0, low = 49_900.0, close = 49_990.0, volume = 100.0),
            MarketBar(time = fixedNow - 2 * 900_000L, open = 49_990.0, high = 50_090.0, low = 49_890.0, close = 50_000.0, volume = 100.0),
            MarketBar(time = fixedNow, open = 50_010.0, high = 50_060.0, low = 49_960.0, close = 50_000.0, volume = 120.0),
        )
        val normalSpreads = listOf(1.8, 2.0, 2.1, 1.9)

        val clear = AutoBotLiveAdmissionHelper.evaluate(
            cur = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_010.0).copy(bars = baselineBars),
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
            baselineSpreadsBps = normalSpreads,
        )
        assertNotNull(clear)
        assertTrue(clear.allowed)
        assertEquals("CLEAR_NORMAL_ATR", clear.atrShockBand)
        assertEquals("CLEAR", clear.spreadVelocityBand)

        val atrBlocked = AutoBotLiveAdmissionHelper.evaluate(
            cur = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_010.0).copy(bars = baselineBars),
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 1.6,
            nowMs = fixedNow,
            baselineSpreadsBps = normalSpreads,
        )
        assertNotNull(atrBlocked)
        assertFalse(atrBlocked.allowed)
        assertEquals("ATR_SHOCK", atrBlocked.rejectedStage)
        assertEquals("ATR_SHOCK_BLOCKED", atrBlocked.atrShockBand)

        val spreadBlocked = AutoBotLiveAdmissionHelper.evaluate(
            cur = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_010.0).copy(
                bars = baselineBars,
                watchlist = listOf(
                    WatchlistItem(
                        symbol = "BTCUSDT",
                        displayTitle = "BINANCE:BTCUSDT",
                        subtitle = "Binance",
                        exchange = "BINANCE",
                        feedMode = "crypto",
                        assetClass = "crypto",
                        price = 50_000.0,
                        changePct = 0.5,
                        decimals = 2,
                        bid = 49_970.0,
                        ask = 50_030.0,
                    ),
                ),
            ),
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
            baselineSpreadsBps = normalSpreads,
        )
        assertNotNull(spreadBlocked)
        assertFalse(spreadBlocked.allowed)
        assertEquals("SPREAD_VELOCITY", spreadBlocked.rejectedStage)
        assertEquals("VELOCITY_SPIKE_BLOCK", spreadBlocked.spreadVelocityBand)
    }

    @Test
    fun liveSlippageBudgetAndVolTargetTelemetryEnforceBudgetAndScale() {
        val fixedNow = 1_784_152_320_000L
        val state = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_050.0)

        val clear = AutoBotLiveAdmissionHelper.evaluate(
            cur = state,
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
            realizedAnnualVolPct = 12.0,
        )
        assertNotNull(clear)
        assertTrue(clear.allowed)
        assertEquals("CLEAR_FULL", clear.slippageBudgetBand)
        assertEquals("CLEAR_FULL", clear.volTargetBand)

        val slipBlocked = AutoBotLiveAdmissionHelper.evaluate(
            cur = state,
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 0.1, // 10 bps TP edge < 6 bps slip + 8 bps fees
            atrPct = 0.4,
            nowMs = fixedNow,
        )
        assertNotNull(slipBlocked)
        assertFalse(slipBlocked.allowed)
        assertEquals("SLIPPAGE_BUDGET", slipBlocked.rejectedStage)

        val volScaled = AutoBotLiveAdmissionHelper.evaluate(
            cur = state,
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
            realizedAnnualVolPct = 30.0,
        )
        assertNotNull(volScaled)
        assertTrue(volScaled.allowed)
        assertEquals("VOL_SCALED_DOWN", volScaled.volTargetBand)
        assertTrue(volScaled.adjustedNotionalUsd < clear.adjustedNotionalUsd)
    }

    @Test
    fun liveMarginBufferAndTailCvarEnforceUtilizationAndTailLoss() {
        val fixedNow = 1_784_152_320_000L
        val healthyTrades = listOf(-0.5, 0.8, 1.1, -0.4, 0.9).mapIndexed { i, ret ->
            ClosedTradeRecord(
                id = "h$i",
                symbol = "OANDA:XAUUSD",
                side = "long",
                quantity = 1.0,
                entryPrice = 2_500.0,
                exitPrice = 2_500.0 + ret * 25.0,
                netPnlUsd = ret * 1_000.0,
                returnPct = ret,
                openedAtMs = fixedNow - (i + 1) * 7_200_000L,
                closedAtMs = fixedNow - i * 7_200_000L - 3_600_000L,
            )
        }
        val clear = AutoBotLiveAdmissionHelper.evaluate(
            cur = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_050.0).copy(
                journal = JournalSnapshot(recentClosedTrades = healthyTrades),
            ),
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
        )
        assertNotNull(clear)
        assertTrue(clear.allowed)
        assertEquals("CLEAR_FULL", clear.marginBufferBand)
        assertEquals("CLEAR_TAIL_CVAR", clear.tailCvarBand)

        val marginBlocked = AutoBotLiveAdmissionHelper.evaluate(
            cur = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_050.0).copy(
                positions = listOf(
                    PositionItem(id = "m1", symbol = "FX:EURUSD", side = "long", quantity = 1.0, marketValue = 38_000.0),
                    PositionItem(id = "m2", symbol = "OANDA:XAUUSD", side = "long", quantity = 1.0, marketValue = 38_000.0),
                ),
            ),
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
        )
        assertNotNull(marginBlocked)
        assertFalse(marginBlocked.allowed)
        assertEquals("MARGIN_BUFFER", marginBlocked.rejectedStage)

        val tailTrades = listOf(-6.5, 0.5, 0.4, 0.3, 0.6).mapIndexed { i, ret ->
            ClosedTradeRecord(
                id = "t$i",
                symbol = "OANDA:XAUUSD",
                side = "long",
                quantity = 1.0,
                entryPrice = 2_500.0,
                exitPrice = 2_500.0 + ret * 25.0,
                netPnlUsd = ret * 1_000.0,
                returnPct = ret,
                openedAtMs = fixedNow - (i + 1) * 7_200_000L,
                closedAtMs = fixedNow - i * 7_200_000L - 3_600_000L,
            )
        }
        val cvarBlocked = AutoBotLiveAdmissionHelper.evaluate(
            cur = baseState(fixedNow, syncMs = fixedNow - 1_000L, prevClose = 50_000.0, lastOpen = 50_050.0).copy(
                journal = JournalSnapshot(recentClosedTrades = tailTrades),
            ),
            bias = "long",
            notionalUsd = 10_000.0,
            slPct = 1.0,
            tpPct = 2.5,
            atrPct = 0.4,
            nowMs = fixedNow,
        )
        assertNotNull(cvarBlocked)
        assertFalse(cvarBlocked.allowed)
        assertEquals("TAIL_CVAR", cvarBlocked.rejectedStage)
    }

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
                com.personalaibot.trading.model.ClosedTradeRecord(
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
            com.personalaibot.trading.model.ClosedTradeRecord(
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
            com.personalaibot.trading.model.ClosedTradeRecord(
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
}
