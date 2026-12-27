package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class SpreadAndGapGuardParityTest {

    private fun assertNear(expected: Double, actual: Double?, tol: Double = 1e-6, label: String = "") {
        assertTrue(actual != null && actual.isFinite(), "$label must be finite, got $actual")
        assertTrue(abs(expected - actual) <= tol, "$label expected=$expected actual=$actual")
    }

    @Test
    fun assetClassSpreadAndGapCapsMatchWebExactly() {
        assertEquals(25.0, QuantPaperEngine.resolveMaxSpreadBps("BTCUSDT"))
        assertEquals(15.0, QuantPaperEngine.resolveMaxSpreadBps("EURUSD"))
        assertEquals(15.0, QuantPaperEngine.resolveMaxSpreadBps("OANDA:XAUUSD"))
        assertEquals(20.0, QuantPaperEngine.resolveMaxSpreadBps("AAPL"))

        assertEquals(150.0, QuantPaperEngine.resolveMaxOpenGapBps("BTCUSDT"))
        assertEquals(40.0, QuantPaperEngine.resolveMaxOpenGapBps("EURUSD"))
        assertEquals(80.0, QuantPaperEngine.resolveMaxOpenGapBps("OANDA:XAUUSD"))
        assertEquals(120.0, QuantPaperEngine.resolveMaxOpenGapBps("AAPL"))
        assertEquals(15.0, QuantPaperEngine.DEFAULT_OPEN_GAP_WINDOW_MINUTES)

        assertNull(QuantPaperEngine.computeBidAskSpreadBps(50_100.0, 50_000.0))
        assertNear((150.0 / 49_975.0) * 10_000.0, QuantPaperEngine.computeBidAskSpreadBps(49_900.0, 50_050.0), label = "btcSpread")
        assertNear((3.5 / 220.0) * 10_000.0, QuantPaperEngine.computeOpenGapBps(220.0, 223.5), label = "aaplGap")
    }

    @Test
    fun excessiveSpreadAndCrossedQuotesAreRejectedDeterministically() {
        val btcWide = QuantPaperEngine.evaluateSpreadAndGapGuard("BTCUSDT", bid = 49_900.0, ask = 50_050.0)
        assertFalse(btcWide.allowed)
        assertEquals("EXCESSIVE_SPREAD_CAP", btcWide.reason)
        assertNear((150.0 / 49_975.0) * 10_000.0, btcWide.spreadBps, label = "btcWide")

        val btcExact = QuantPaperEngine.evaluateSpreadAndGapGuard("BTCUSDT", spreadBps = 25.0)
        assertTrue(btcExact.allowed)
        assertNull(btcExact.reason)

        val fxWide = QuantPaperEngine.evaluateSpreadAndGapGuard("EURUSD", bid = 1.08, ask = 1.0818)
        assertFalse(fxWide.allowed)
        assertEquals("EXCESSIVE_SPREAD_CAP", fxWide.reason)
        assertNear((0.0018 / 1.0809) * 10_000.0, fxWide.spreadBps, label = "fxWide")

        val xauWide = QuantPaperEngine.evaluateSpreadAndGapGuard("OANDA:XAUUSD", bid = 2_600.0, ask = 2_604.2)
        assertFalse(xauWide.allowed)
        assertEquals("EXCESSIVE_SPREAD_CAP", xauWide.reason)
        assertNear((4.2 / 2_602.1) * 10_000.0, xauWide.spreadBps, label = "xauWide")

        val crossed = QuantPaperEngine.evaluateSpreadAndGapGuard("BTCUSDT", bid = 50_100.0, ask = 50_000.0)
        assertFalse(crossed.allowed)
        assertEquals("INVALID_QUOTE_SPREAD", crossed.reason)

        val negSpread = QuantPaperEngine.evaluateSpreadAndGapGuard("BTCUSDT", spreadBps = -1.0)
        assertFalse(negSpread.allowed)
        assertEquals("INVALID_QUOTE_SPREAD", negSpread.reason)
    }

    @Test
    fun marketOpenGapWideningBlocksInsideWindowAndClearsAfterCooldownInSubmitOrder() {
        val portfolio = PaperPortfolioState()
        val blockedSpread = QuantPaperEngine.submitPaperOrder(
            portfolio = portfolio,
            killSwitchOn = false,
            displaySymbol = "EURUSD",
            action = "buy",
            price = 1.0809,
            notionalUsd = 5_000.0,
            tpPct = 2.0,
            slPct = 1.0,
            positionId = "sg-fx",
            bid = 1.08,
            ask = 1.0818,
        )
        assertFalse(blockedSpread.accepted)
        assertEquals("EXCESSIVE_SPREAD_CAP", blockedSpread.rejectCode)

        val blockedGap = QuantPaperEngine.submitPaperOrder(
            portfolio = portfolio,
            killSwitchOn = false,
            displaySymbol = "AAPL",
            action = "buy",
            price = 223.5,
            notionalUsd = 5_000.0,
            tpPct = 4.0,
            slPct = 2.0,
            positionId = "sg-aapl-1",
            bid = 223.4,
            ask = 223.6,
            prevClose = 220.0,
            openPrice = 223.5,
            minutesSinceOpen = 5.0,
        )
        assertFalse(blockedGap.accepted)
        assertEquals("MARKET_OPEN_GAP_WIDENING", blockedGap.rejectCode)

        val clearedAfterOpen = QuantPaperEngine.submitPaperOrder(
            portfolio = portfolio,
            killSwitchOn = false,
            displaySymbol = "AAPL",
            action = "buy",
            price = 223.5,
            notionalUsd = 5_000.0,
            tpPct = 4.0,
            slPct = 2.0,
            positionId = "sg-aapl-2",
            bid = 223.4,
            ask = 223.6,
            prevClose = 220.0,
            openPrice = 223.5,
            minutesSinceOpen = 20.0,
        )
        assertTrue(clearedAfterOpen.accepted)
        assertEquals(1, clearedAfterOpen.state.positions.size)
    }
}
