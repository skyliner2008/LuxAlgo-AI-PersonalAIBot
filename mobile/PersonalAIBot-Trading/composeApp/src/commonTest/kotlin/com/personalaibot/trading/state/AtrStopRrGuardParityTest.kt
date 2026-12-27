package com.personalaibot.trading.state

import kotlin.math.abs
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class AtrStopRrGuardParityTest {

    private fun assertNear(expected: Double, actual: Double, eps: Double = 1e-6) {
        assertTrue(abs(expected - actual) <= eps, "Expected $expected, got $actual (eps=$eps)")
    }

    @Test
    fun enforcesStopFloorCapAtrExpansionAndNetMinRrParity() {
        // 1. Crypto tight stop (0.20% < 0.25% floor) rejected when autoClampStop=false
        val tightCrypto = QuantPaperEngine.evaluateAtrStopAndMinRrGuard(
            symbol = "BINANCE:BTCUSDT", side = "long",
            entryPrice = 50_000.0, stopLossPrice = 49_900.0, takeProfitPrice = 51_000.0,
        )
        assertFalse(tightCrypto.allowed)
        assertEquals("STOP_BELOW_FLOOR", tightCrypto.reason)
        assertNear(0.25, tightCrypto.minStopPct)
        assertNear(0.20, tightCrypto.rawStopPct)

        // 2. Crypto auto-clamp raises stop to 0.25% floor & computes exact net R:R
        val clampedCrypto = QuantPaperEngine.evaluateAtrStopAndMinRrGuard(
            symbol = "BTCUSDT", side = "buy",
            entryPrice = 50_000.0, stopLossPrice = 49_900.0, takeProfitPrice = 51_000.0,
            autoClampStop = true,
        )
        assertTrue(clampedCrypto.allowed)
        assertNull(clampedCrypto.reason)
        assertTrue(clampedCrypto.clamped)
        assertNear(0.25, clampedCrypto.effectiveStopPct)
        assertNear(49_875.0, clampedCrypto.effectiveStopPrice)
        assertNear(0.14, clampedCrypto.roundTripCostPct)
        assertNear(1.86 / 0.39, clampedCrypto.netRr)

        // 3. FX tight stop (0.05% < 0.10% floor) rejected
        val tightFx = QuantPaperEngine.evaluateAtrStopAndMinRrGuard(
            symbol = "EURUSD", side = "short",
            entryPrice = 1.10, stopLossPrice = 1.10055, takeProfitPrice = 1.0978,
        )
        assertFalse(tightFx.allowed)
        assertEquals("STOP_BELOW_FLOOR", tightFx.reason)
        assertNear(0.10, tightFx.minStopPct)

        // 4. Gross R:R = 2.0 degrades to net R:R = 1.0 after 10bp FX cost -> rejected!
        val feeEatenFx = QuantPaperEngine.evaluateAtrStopAndMinRrGuard(
            symbol = "FX:EURUSD", side = "short",
            entryPrice = 1.10, stopLossPrice = 1.1022, takeProfitPrice = 1.0956,
        )
        assertFalse(feeEatenFx.allowed)
        assertEquals("RR_BELOW_MIN_NET", feeEatenFx.reason)
        assertNear(2.0, feeEatenFx.grossRr)
        assertNear(0.10, feeEatenFx.roundTripCostPct)
        assertNear(1.0, feeEatenFx.netRr)

        // 5. Stop above 5.0% cap rejected strictly and clamped when opted in
        val wideReject = QuantPaperEngine.evaluateAtrStopAndMinRrGuard(
            symbol = "BTCUSDT", side = "long",
            entryPrice = 50_000.0, stopLossPrice = 47_000.0, takeProfitPrice = 60_000.0,
        )
        assertFalse(wideReject.allowed)
        assertEquals("STOP_ABOVE_CAP", wideReject.reason)

        val wideClamp = QuantPaperEngine.evaluateAtrStopAndMinRrGuard(
            symbol = "BTCUSDT", side = "long",
            entryPrice = 50_000.0, stopLossPrice = 47_000.0, takeProfitPrice = 60_000.0,
            autoClampStop = true,
        )
        assertTrue(wideClamp.allowed)
        assertTrue(wideClamp.clamped)
        assertNear(5.0, wideClamp.effectiveStopPct)
        assertNear(47_500.0, wideClamp.effectiveStopPrice)
        assertNear(19.86 / 5.14, wideClamp.netRr)

        // 6. ATR expansion widens 1.0% SL -> 1.5% (1.5 * ATR=500)
        val atrWide = QuantPaperEngine.evaluateAtrStopAndMinRrGuard(
            symbol = "BTCUSDT", side = "long",
            entryPrice = 50_000.0, stopLossPrice = 49_500.0, takeProfitPrice = 52_000.0,
            atrValue = 500.0, atrMultiplier = 1.5, autoClampStop = true,
        )
        assertTrue(atrWide.allowed)
        assertTrue(atrWide.clamped)
        assertNear(1.5, atrWide.effectiveStopPct)
        assertNear(49_250.0, atrWide.effectiveStopPrice)
        assertNear(3.86 / 1.64, atrWide.netRr)

        // 7. Invalid geometry rejected cleanly
        val badGeom = QuantPaperEngine.evaluateAtrStopAndMinRrGuard(
            symbol = "BTCUSDT", side = "long",
            entryPrice = 50_000.0, stopLossPrice = 50_100.0, takeProfitPrice = 52_000.0,
        )
        assertFalse(badGeom.allowed)
        assertEquals("INVALID_ORDER_GEOMETRY", badGeom.reason)
    }

    @Test
    fun halfKellyAdaptiveRiskCapMatchesWeb() {
        val lowSample = QuantPaperEngine.computeHalfKellyRiskCap(0.55, 2.0, 1.0, sampleSize = 19)
        assertEquals("FALLBACK_LOW_SAMPLE", lowSample.mode)
        assertTrue(lowSample.usedFallback)
        assertNear(0.75, lowSample.effectiveRiskPct)

        val negExp = QuantPaperEngine.computeHalfKellyRiskCap(0.35, 1.5, 1.0, sampleSize = 30)
        assertEquals("FALLBACK_NEGATIVE_EXPECTANCY", negExp.mode)
        assertTrue(negExp.usedFallback)
        assertNear(0.75, negExp.effectiveRiskPct)
        assertNear(0.0, negExp.halfKellyPct)

        val mid = QuantPaperEngine.computeHalfKellyRiskCap(0.42, 1.5, 1.0, sampleSize = 40)
        assertEquals("HALF_KELLY", mid.mode)
        assertFalse(mid.usedFallback)
        assertFalse(mid.clampedToFloor)
        assertFalse(mid.clampedToCeiling)
        assertNear(1.6666666667, mid.effectiveRiskPct)

        val floorHit = QuantPaperEngine.computeHalfKellyRiskCap(0.502, 1.0, 1.0, sampleSize = 25)
        assertEquals("HALF_KELLY", floorHit.mode)
        assertTrue(floorHit.clampedToFloor)
        assertNear(0.25, floorHit.effectiveRiskPct)

        val ceilHit = QuantPaperEngine.computeHalfKellyRiskCap(0.60, 2.0, 1.0, sampleSize = 50)
        assertEquals("HALF_KELLY", ceilHit.mode)
        assertTrue(ceilHit.clampedToCeiling)
        assertNear(2.0, ceilHit.effectiveRiskPct)

        val invalid = QuantPaperEngine.computeHalfKellyRiskCap(Double.NaN, 1.5, 1.0, sampleSize = 30)
        assertEquals("FALLBACK_INVALID_STATS", invalid.mode)
        assertNear(0.75, invalid.effectiveRiskPct)
    }

    @Test
    fun multiCurrencyPipValueAndSizingMatchesWeb() {
        val eur = QuantPaperEngine.computeMultiCurrencyPipSizing("FX:EURUSD", 100_000.0, 1.0, 1.1000, 1.0950)
        assertTrue(eur.valid)
        assertEquals("USD", eur.quoteCurrency)
        assertNear(10.0, eur.pipValuePerLotUsd)
        assertNear(50.0, eur.stopDistancePips)
        assertNear(2.0, eur.recommendedLots)
        assertNear(1_000.0, eur.verifiedRiskUsd)

        val jpy = QuantPaperEngine.computeMultiCurrencyPipSizing("USDJPY", 100_000.0, 1.0, 150.0, 149.25)
        assertTrue(jpy.valid)
        assertEquals("JPY", jpy.quoteCurrency)
        assertNear(1_000.0 / 150.0, jpy.pipValuePerLotUsd)
        assertNear(75.0, jpy.stopDistancePips)
        assertNear(2.0, jpy.recommendedLots)
        assertNear(1_000.0, jpy.verifiedRiskUsd)

        val xau = QuantPaperEngine.computeMultiCurrencyPipSizing("OANDA:XAUUSD", 100_000.0, 1.0, 2_600.0, 2_580.0)
        assertTrue(xau.valid)
        assertNear(10.0, xau.pipValuePerLotUsd)
        assertNear(200.0, xau.stopDistancePips)
        assertNear(0.5, xau.recommendedLots)
        assertNear(1_000.0, xau.verifiedRiskUsd)

        val btc = QuantPaperEngine.computeMultiCurrencyPipSizing("BINANCE:BTCUSDT", 100_000.0, 1.0, 50_000.0, 49_000.0)
        assertTrue(btc.valid)
        assertNear(1.0, btc.pipValuePerLotUsd)
        assertNear(1.0, btc.recommendedUnits)
        assertNear(50_000.0, btc.positionNotionalUsd)

        val ptt = QuantPaperEngine.computeMultiCurrencyPipSizing("SET:PTT", 100_000.0, 1.0, 35.0, 33.25)
        assertTrue(ptt.valid)
        assertEquals("THB", ptt.quoteCurrency)
        assertNear(25.0 / 35.0, ptt.pipValuePerLotUsd)
        assertNear(7.0, ptt.stopDistancePips)
        assertNear(200.0, ptt.recommendedLots)
        assertNear(1_000.0, ptt.verifiedRiskUsd)

        val missingFx = QuantPaperEngine.computeMultiCurrencyPipSizing("EURGBP", 100_000.0, 1.0, 0.85, 0.84)
        assertFalse(missingFx.valid)
        assertEquals("MISSING_QUOTE_TO_USD_RATE", missingFx.reason)
    }
}
