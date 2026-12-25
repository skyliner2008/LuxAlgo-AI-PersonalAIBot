package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertNull
import kotlin.test.assertTrue

class OrderChecklistHelperTest {

    @Test
    fun reportsReadyWhenSessionOpenSpreadTightVolNormalAndRrValid() {
        val summary = OrderChecklistHelper.evaluate(
            session = MarketSessionKind.CRYPTO_24_7,
            bid = 50_000.0,
            ask = 50_010.0, // 2 bps <= 10 bps
            assetClass = "crypto",
            volRegime = VolatilityRegime.NORMAL,
            rrQuality = RrQuality.STRONG,
            rrRatio = 2.0,
        )
        assertTrue(summary.ready)
        assertEquals(4, summary.passCount)
        assertEquals(0, summary.warnCount)
    }

    @Test
    fun flagsClosedSessionWideSpreadSpikeVolAndPoorRr() {
        val summary = OrderChecklistHelper.evaluate(
            session = MarketSessionKind.FOREX_CLOSED,
            bid = 1.0700,
            ask = 1.0710, // ~9.3 bps > 3 bps FX threshold
            assetClass = "forex",
            volRegime = VolatilityRegime.SPIKE,
            rrQuality = RrQuality.POOR,
            rrRatio = 0.8,
        )
        assertFalse(summary.ready)
        assertEquals(0, summary.passCount)
        assertEquals(4, summary.warnCount)
        assertTrue(summary.items.all { it.status == CheckStatus.WARN })
    }

    @Test
    fun handlesMissingSpreadUnknownVolAndProvidesAllFiveLanguageLabels() {
        assertNull(OrderChecklistHelper.computeSpreadBps(null, 1.0))
        assertNull(OrderChecklistHelper.computeSpreadBps(10.0, 9.0))
        assertNull(OrderChecklistHelper.computeSpreadBps(Double.NaN, 1.0))

        val summary = OrderChecklistHelper.evaluate(
            session = MarketSessionKind.US_EXTENDED,
            bid = null,
            ask = null,
            assetClass = "equity",
            volRegime = VolatilityRegime.UNKNOWN,
            rrQuality = RrQuality.BALANCED,
            rrRatio = 1.5,
        )
        assertFalse(summary.ready)
        assertEquals(1, summary.passCount)
        assertEquals(1, summary.warnCount)
        assertEquals(CheckStatus.UNKNOWN, summary.items[1].status)
        assertEquals(CheckStatus.UNKNOWN, summary.items[2].status)

        for (lang in AppLang.entries) {
            assertTrue(OrderChecklistHelper.headerLabel(summary, lang).contains("1/4"))
            for (item in summary.items) {
                assertTrue(OrderChecklistHelper.pillLabel(item, lang).isNotBlank())
            }
        }
    }
}
