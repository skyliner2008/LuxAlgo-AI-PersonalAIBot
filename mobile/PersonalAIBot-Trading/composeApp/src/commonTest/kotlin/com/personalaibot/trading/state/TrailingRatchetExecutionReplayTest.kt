package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class TrailingRatchetExecutionReplayTest {

    @Test
    fun ratchetMarkToMarketReplayMatchesWebOcoSync() {
        val initial = PaperPortfolioState(cash = 100_000.0, equity = 100_000.0, highWaterMark = 100_000.0, dailyStartEquity = 100_000.0)
        val submit = QuantPaperEngine.submitPaperOrder(
            portfolio = initial,
            killSwitchOn = false,
            displaySymbol = "BTCUSDT",
            action = "buy",
            price = 100.0,
            notionalUsd = 100.0,
            tpPct = 15.0,
            slPct = 2.0,
            positionId = "r70-pos",
        )
        assertTrue(submit.accepted)
        val initStops = mapOf("r70-pos" to 98.0)
        val atrMap = mapOf("BTCUSDT" to 1.6)

        // Step 1: 101.8 (0.9R) -> HOLD, HWM updated to 101.8
        val m1 = QuantPaperEngine.markToMarket(
            portfolio = submit.state,
            priceBySymbolUpper = mapOf("BTCUSDT" to 101.8),
            trailingAtrBySymbolUpper = atrMap,
            enableTrailingRatchet = true,
            ratchetInitialStopById = initStops,
        )
        assertEquals("HOLD", m1.ratchetActionsById["r70-pos"])
        assertTrue(abs((m1.state.positions.single().stopLoss ?: 0.0) - 98.0) <= 1e-6)
        assertTrue(abs((m1.updatedRatchetHighWaterById["r70-pos"] ?: 0.0) - 101.8) <= 1e-6)
        assertTrue(m1.triggeredCloses.isEmpty())

        // Step 2: 102.0 (1.0R) -> BREAKEVEN_LOCK (+8bp = 100.08)
        val m2 = QuantPaperEngine.markToMarket(
            portfolio = m1.state,
            priceBySymbolUpper = mapOf("BTCUSDT" to 102.0),
            trailingAtrBySymbolUpper = atrMap,
            enableTrailingRatchet = true,
            ratchetInitialStopById = initStops,
            ratchetHighWaterById = m1.updatedRatchetHighWaterById,
        )
        assertEquals("BREAKEVEN_LOCK", m2.ratchetActionsById["r70-pos"])
        assertTrue(abs((m2.state.positions.single().stopLoss ?: 0.0) - 100.08) <= 1e-6)
        assertTrue(abs((m2.updatedRatchetHighWaterById["r70-pos"] ?: 0.0) - 102.0) <= 1e-6)
        assertTrue(m2.triggeredCloses.isEmpty())

        // Step 3: 103.4 (1.7R) -> ATR_TRAIL 2 steps (100.88)
        val m3 = QuantPaperEngine.markToMarket(
            portfolio = m2.state,
            priceBySymbolUpper = mapOf("BTCUSDT" to 103.4),
            trailingAtrBySymbolUpper = atrMap,
            enableTrailingRatchet = true,
            ratchetInitialStopById = initStops,
            ratchetHighWaterById = m2.updatedRatchetHighWaterById,
        )
        assertEquals("ATR_TRAIL", m3.ratchetActionsById["r70-pos"])
        assertTrue(abs((m3.state.positions.single().stopLoss ?: 0.0) - 100.88) <= 1e-6)
        assertTrue(abs((m3.updatedRatchetHighWaterById["r70-pos"] ?: 0.0) - 103.4) <= 1e-6)
        assertTrue(m3.triggeredCloses.isEmpty())

        // Step 4: Pullback to 101.5 -> HOLD (strictly non-widening), HWM stays 103.4
        val m4 = QuantPaperEngine.markToMarket(
            portfolio = m3.state,
            priceBySymbolUpper = mapOf("BTCUSDT" to 101.5),
            trailingAtrBySymbolUpper = atrMap,
            enableTrailingRatchet = true,
            ratchetInitialStopById = initStops,
            ratchetHighWaterById = m3.updatedRatchetHighWaterById,
        )
        assertEquals("HOLD", m4.ratchetActionsById["r70-pos"])
        assertTrue(abs((m4.state.positions.single().stopLoss ?: 0.0) - 100.88) <= 1e-6)
        assertTrue(abs((m4.updatedRatchetHighWaterById["r70-pos"] ?: 0.0) - 103.4) <= 1e-6)
        assertTrue(m4.triggeredCloses.isEmpty())

        // Step 5: Pullback hits ratcheted stop at 100.80 -> BE STOP HIT, gross +0.80 reconciled
        val m5 = QuantPaperEngine.markToMarket(
            portfolio = m4.state,
            priceBySymbolUpper = mapOf("BTCUSDT" to 100.80),
            trailingAtrBySymbolUpper = atrMap,
            enableTrailingRatchet = true,
            ratchetInitialStopById = initStops,
            ratchetHighWaterById = m4.updatedRatchetHighWaterById,
        )
        assertEquals(listOf("r70-pos" to "BE STOP HIT"), m5.triggeredCloses)
        val closed = QuantPaperEngine.closePaperPosition(m5.state, "r70-pos", "BE STOP HIT")
        assertTrue(closed.closed)
        assertTrue(closed.state.positions.isEmpty())
        val expectedNet = 0.80 - (100.0 * QuantPaperEngine.TAKER_FEE_RATE) - (100.80 * QuantPaperEngine.TAKER_FEE_RATE)
        assertTrue(abs(closed.realizedNetPnlUsd - expectedNet) <= 1e-6)
        assertTrue(abs(closed.state.journal.netPnl - expectedNet) <= 1e-6)
        assertTrue(abs((closed.state.equity - 100_000.0) - expectedNet) <= 1e-6)
    }
}
