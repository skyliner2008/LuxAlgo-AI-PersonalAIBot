package com.personalaibot.trading.state

import com.personalaibot.trading.model.PositionItem
import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class MarginLiquidationGuardParityTest {

    @Test
    fun leverageCapsAndMarginMathMatchWebTo1e6() {
        assertTrue(abs(QuantPaperEngine.resolveMaxLeverage("BTCUSDT") - 3.0) <= 1e-6)
        assertTrue(abs(QuantPaperEngine.resolveMaxLeverage("OANDA:XAUUSD") - 5.0) <= 1e-6)
        assertTrue(abs(QuantPaperEngine.resolveMaxLeverage("EURUSD") - 10.0) <= 1e-6)
        assertTrue(abs(QuantPaperEngine.resolveMaxLeverage("AAPL") - 2.0) <= 1e-6)

        val openBook = listOf(
            MarginPositionInput("BTCUSDT", 30_000.0),
            MarginPositionInput("OANDA:XAUUSD", 25_000.0),
        )
        val ok = QuantPaperEngine.evaluateMarginLiquidationGuard(
            equity = 25_000.0,
            symbol = "EURUSD",
            proposedNotionalUsd = 50_000.0,
            positions = openBook,
        )
        assertTrue(ok.allowed)
        assertNull(ok.reason)
        assertTrue(abs(ok.usedInitialMarginUsd - 15_000.0) <= 1e-6)
        assertTrue(abs(ok.requiredInitialMarginUsd - 5_000.0) <= 1e-6)
        assertTrue(abs(ok.projectedInitialMarginUsd - 20_000.0) <= 1e-6)
        assertTrue(abs(ok.projectedMaintenanceMarginUsd - 10_000.0) <= 1e-6)
        assertTrue(abs(ok.freeMarginUsd - 10_000.0) <= 1e-6)
        assertTrue(abs(ok.projectedFreeMarginUsd - 5_000.0) <= 1e-6)
        assertTrue(abs(ok.liquidationBufferUsd - 15_000.0) <= 1e-6)
        assertTrue(abs(ok.liquidationBufferPct - 60.0) <= 1e-6)
        assertTrue(abs((ok.projectedMarginLevelPct ?: 0.0) - 125.0) <= 1e-6)

        val noFree = QuantPaperEngine.evaluateMarginLiquidationGuard(
            equity = 18_000.0,
            symbol = "AAPL",
            proposedNotionalUsd = 10_000.0,
            positions = openBook,
        )
        assertFalse(noFree.allowed)
        assertEquals("INSUFFICIENT_FREE_MARGIN", noFree.reason)
        assertTrue(abs(noFree.projectedFreeMarginUsd - -2_000.0) <= 1e-6)

        val marginCall = QuantPaperEngine.evaluateMarginLiquidationGuard(
            equity = 7_500.0,
            symbol = "EURUSD",
            proposedNotionalUsd = 1_000.0,
            positions = openBook,
        )
        assertFalse(marginCall.allowed)
        assertEquals("MARGIN_CALL_ACTIVE", marginCall.reason)

        val levCap = QuantPaperEngine.evaluateMarginLiquidationGuard(
            equity = 50_000.0,
            symbol = "BTCUSDT",
            proposedNotionalUsd = 10_000.0,
            positions = emptyList(),
            requestedLeverage = 5.0,
        )
        assertFalse(levCap.allowed)
        assertEquals("LEVERAGE_CAP_EXCEEDED", levCap.reason)

        val exactFit = QuantPaperEngine.evaluateMarginLiquidationGuard(
            equity = 20_000.0,
            symbol = "AAPL",
            proposedNotionalUsd = 40_000.0,
            positions = emptyList(),
        )
        assertTrue(exactFit.allowed)
        assertTrue(abs(exactFit.projectedFreeMarginUsd) <= 1e-6)
        assertTrue(abs(exactFit.liquidationBufferPct - 50.0) <= 1e-6)
    }

    @Test
    fun submitPaperOrderEnforcesMarginGuardWhenOptedIn() {
        val levReject = QuantPaperEngine.submitPaperOrder(
            portfolio = PaperPortfolioState(),
            killSwitchOn = false,
            displaySymbol = "BTCUSDT",
            action = "buy",
            price = 50_000.0,
            notionalUsd = 5_000.0,
            tpPct = 3.0,
            slPct = 1.5,
            positionId = "m-lev",
            enforceMarginGuard = true,
            requestedLeverage = 4.0,
        )
        assertFalse(levReject.accepted)
        assertEquals("LEVERAGE_CAP_EXCEEDED", levReject.rejectCode)

        val tightPortfolio = PaperPortfolioState(
            cash = 18_000.0,
            equity = 18_000.0,
            highWaterMark = 18_000.0,
            dailyStartEquity = 18_000.0,
            positions = listOf(
                PositionItem(
                    id = "m-open-1",
                    symbol = "AAPL",
                    side = "long",
                    quantity = 160.0,
                    marketValue = 30_000.0,
                    averageEntryPrice = 187.5,
                    currentPrice = 187.5,
                    unrealizedPnl = 0.0,
                    unrealizedPnlPct = 0.0,
                ),
            ),
        )
        val noMargin = QuantPaperEngine.submitPaperOrder(
            portfolio = tightPortfolio,
            killSwitchOn = false,
            displaySymbol = "AAPL",
            action = "buy",
            price = 190.0,
            notionalUsd = 10_000.0,
            tpPct = 3.0,
            slPct = 1.5,
            positionId = "m-free",
            enforceMarginGuard = true,
        )
        assertFalse(noMargin.accepted)
        assertEquals("INSUFFICIENT_FREE_MARGIN", noMargin.rejectCode)

        val callPortfolio = tightPortfolio.copy(cash = 7_500.0, equity = 7_500.0, highWaterMark = 7_500.0, dailyStartEquity = 7_500.0)
        val callReject = QuantPaperEngine.submitPaperOrder(
            portfolio = callPortfolio,
            killSwitchOn = false,
            displaySymbol = "EURUSD",
            action = "buy",
            price = 1.1,
            notionalUsd = 1_000.0,
            tpPct = 2.0,
            slPct = 1.0,
            positionId = "m-call",
            enforceMarginGuard = true,
        )
        assertFalse(callReject.accepted)
        assertEquals("MARGIN_CALL_ACTIVE", callReject.rejectCode)
    }
}
