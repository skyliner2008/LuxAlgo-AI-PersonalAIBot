package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class CarryCostModelParityTest {

    @Test
    fun fundingAndTripleWednesdaySwapMatchWebTo1e6() {
        // 2026-12-22T23:59:00Z = 1_797_983_940_000L; 2026-12-23T16:00:00Z = 1_798_041_600_000L
        val fFrom = 1_797_983_940_000L
        val fTo = 1_798_041_600_000L
        // 2026-12-22 (Tue) 21:59Z / 22:00Z
        val tueFrom = 1_797_976_740_000L
        val tueTo = 1_797_976_800_000L
        // 2026-12-23 (Wed) 21:59Z / 22:00Z
        val wedFrom = 1_798_063_140_000L
        val wedTo = 1_798_063_200_000L

        assertEquals("crypto", QuantPaperEngine.resolveCarryAssetClass("BTCUSDT"))
        assertEquals("metals", QuantPaperEngine.resolveCarryAssetClass("OANDA:XAUUSD"))
        assertEquals("fx", QuantPaperEngine.resolveCarryAssetClass("EURUSD"))
        assertEquals("equity", QuantPaperEngine.resolveCarryAssetClass("AAPL"))

        assertEquals(3L, QuantPaperEngine.countCryptoFundingEvents(fFrom, fTo))
        val btcLong = QuantPaperEngine.computeCarryCostUsd("BTCUSDT", "buy", 100_000.0, fFrom, fTo)
        val btcShort = QuantPaperEngine.computeCarryCostUsd("BTCUSDT", "sell", 100_000.0, fFrom, fTo)
        assertTrue(abs(btcLong.signedCashDeltaUsd - -30.0) <= 1e-6)
        assertTrue(abs(btcShort.signedCashDeltaUsd - 30.0) <= 1e-6)

        val fxTue = QuantPaperEngine.computeCarryCostUsd("EURUSD", "buy", 100_000.0, tueFrom, tueTo)
        val fxWed = QuantPaperEngine.computeCarryCostUsd("EURUSD", "buy", 100_000.0, wedFrom, wedTo)
        val xauWed = QuantPaperEngine.computeCarryCostUsd("OANDA:XAUUSD", "buy", 100_000.0, wedFrom, wedTo)
        val aapl = QuantPaperEngine.computeCarryCostUsd("AAPL", "buy", 100_000.0, fFrom, wedTo)
        assertEquals(1L, fxTue.carryUnits)
        assertTrue(abs(fxTue.carryCostUsd - 6.0) <= 1e-6)
        assertEquals(3L, fxWed.carryUnits)
        assertTrue(abs(fxWed.carryCostUsd - 18.0) <= 1e-6)
        assertEquals(3L, xauWed.carryUnits)
        assertTrue(abs(xauWed.carryCostUsd - 24.0) <= 1e-6)
        assertTrue(abs(aapl.carryCostUsd) <= 1e-6)
        assertEquals(9L, QuantPaperEngine.countOvernightRolloverUnits(tueFrom, tueFrom + 7L * QuantPaperEngine.MS_PER_UTC_DAY))
    }

    @Test
    fun applyCarryCostsReconcilesEquityAndIsIdempotent() {
        val fFrom = 1_797_983_940_000L
        val fTo = 1_798_041_600_000L
        val submit = QuantPaperEngine.submitPaperOrder(
            portfolio = PaperPortfolioState(),
            killSwitchOn = false,
            displaySymbol = "BTCUSDT",
            action = "buy",
            price = 50_000.0,
            notionalUsd = 10_000.0,
            tpPct = 5.0,
            slPct = 2.0,
            positionId = "carry-1",
            openedAtMs = fFrom,
        )
        assertTrue(submit.accepted)
        val applied = QuantPaperEngine.applyCarryCosts(submit.state, nowMs = fTo, lastCarryAtMs = fFrom)
        assertTrue(abs(applied.totalCashDeltaUsd - -3.0) <= 1e-6)
        assertTrue(abs(applied.state.equity - (applied.state.cash + applied.state.unrealizedPnl)) <= 1e-6)

        val idem = QuantPaperEngine.applyCarryCosts(applied.state, nowMs = fTo, lastCarryAtMs = applied.nextCarryAtMs)
        assertTrue(abs(idem.totalCashDeltaUsd) <= 1e-6)
        assertTrue(abs(idem.state.equity - applied.state.equity) <= 1e-6)
    }
}
