package com.personalaibot.trading.quant

import com.personalaibot.trading.model.MarketBar
import com.personalaibot.trading.model.WatchlistItem
import com.personalaibot.trading.network.NewsAndMacroProvider
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

class MarketLabEnginesTest {

    private fun sampleTrendBars(count: Int = 80, start: Double = 3500.0, step: Double = 2.5): List<MarketBar> {
        val baseTs = 1_798_000_000L
        return List(count) { i ->
            val o = start + i * step
            val c = o + step * 0.8
            val h = c + 4.0
            val l = o - 2.0
            MarketBar(time = baseTs + i * 900L, open = o, high = h, low = l, close = c, volume = 1000.0 + i * 25.0)
        }
    }

    @Test
    fun timeMachineDeterministic10kReplayAndHistoricalAudit() {
        val bars = sampleTrendBars(90)
        val last = bars.last().close
        val r1 = TradeTimeMachineEngine.run(
            symbol = "XAUUSD",
            timeframe = "15m",
            side = "LONG",
            entry = last,
            stopLoss = last - 15.0,
            takeProfit = last + 30.0,
            bars = bars,
            paths = 2_000,
            horizonBars = 24,
            seed = 19,
        )
        val r2 = TradeTimeMachineEngine.run(
            symbol = "XAUUSD",
            timeframe = "15m",
            side = "LONG",
            entry = last,
            stopLoss = last - 15.0,
            takeProfit = last + 30.0,
            bars = bars,
            paths = 2_000,
            horizonBars = 24,
            seed = 19,
        )
        assertEquals(r1.targetFirstPct, r2.targetFirstPct)
        assertEquals(r1.avgR, r2.avgR)
        assertEquals(2.0, r1.rewardRisk)
        assertTrue(r1.targetFirstPct > r1.stopFirstPct, "Uptrend bars should favor LONG TP first")
        assertTrue(r1.historicalSetups > 0)
        assertEquals(TimeMachineVerdict.FAVORABLE_EDGE, r1.verdict)
    }

    @Test
    fun setupScannerAndRegimeDetectsUptrendBreakout() {
        val base = sampleTrendBars(59)
        val prev = base.last()
        val breakoutBar = MarketBar(
            time = prev.time + 900L,
            open = prev.close,
            high = prev.high + 10.0,
            low = prev.close - 1.0,
            close = prev.high + 8.0,
            volume = prev.volume * 1.8,
        )
        val bars = base + breakoutBar
        val regime = SetupScannerAndRegimeEngine.computeRegime(bars)
        assertEquals(MobileRegimeId.TRENDING_UP, regime.regime)
        assertEquals("BULL", regime.trendBias)
        assertTrue(regime.efficiencyRatio10 >= 0.8)

        val setups = SetupScannerAndRegimeEngine.scanSetups("XAUUSD", "15m", bars)
        assertTrue(setups.any { it.pattern == "BREAKOUT_20_HIGH" && it.entryStatus == "TRIGGERED" })
    }

    @Test
    fun sectorRotationMapRanksStrongestGroupFirst() {
        val wl = listOf(
            WatchlistItem("OANDA:XAUUSD", "XAUUSD", "Gold", "OANDA", "tv", "cfd", 3580.0, 2.4, 2),
            WatchlistItem("BINANCE:BTCUSDT", "BTCUSDT", "BTC", "BINANCE", "crypto", "crypto", 50000.0, -1.8, 2),
            WatchlistItem("NASDAQ:NVDA", "NVDA", "Nvidia", "NASDAQ", "tv", "equity", 140.0, 0.9, 2),
        )
        val sectors = SetupScannerAndRegimeEngine.buildSectorRotation(wl)
        assertEquals(3, sectors.size)
        assertEquals("Precious Metals", sectors.first().sector)
        assertTrue(sectors.first().relativeStrength > 0.0)
    }

    @Test
    fun newsAndForexFactoryParsersExtractEventsAndTags() {
        val ffJson = """[{"title":"Non-Farm Employment Change","country":"USD","date":"2027-01-01T20:30:00+07:00","impact":"High","forecast":"180K","previous":"165K"}]"""
        val events = NewsAndMacroProvider.parseForexFactoryJson(ffJson)
        assertEquals(1, events.size)
        assertEquals("USD", events.first().country)
        assertEquals("High", events.first().impact)
        assertEquals("180K", events.first().forecast)

        val rss = """<rss><channel><item><title><![CDATA[Fed Chair Powell Signals Rate Cut as Gold Hits Record High]]></title><link>https://example.com/1</link><pubDate>Fri, 01 Jan 2027 12:00:00 GMT</pubDate></item></channel></rss>"""
        val items = NewsAndMacroProvider.parseRss(rss, "FXStreet")
        assertEquals(1, items.size)
        assertTrue(items.first().tags.contains("FOMC/Fed"))
        assertTrue(items.first().tags.contains("Gold/FX"))
    }
}
