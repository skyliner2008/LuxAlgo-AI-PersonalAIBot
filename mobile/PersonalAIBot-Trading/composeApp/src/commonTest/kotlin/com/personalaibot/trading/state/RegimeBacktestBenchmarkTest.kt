package com.personalaibot.trading.state

import com.personalaibot.trading.indicators.IndicatorMath
import com.personalaibot.trading.model.MarketBar
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertTrue

/**
 * Deterministic Multi-Regime OHLCV Replay Benchmark for `QuantPaperEngine`:
 * Replays Trending Bull, Trending Bear, Choppy Range, and Volatility Spike regimes
 * end-to-end (computeConfluence -> submitPaperOrder -> markToMarket -> closePaperPosition)
 * comparing legacy unfiltered baseline vs ADX(14)+ER(20) regime/chop filter.
 */
class RegimeBacktestBenchmarkTest {

    private data class RegimeResult(
        val trades: Int,
        val wins: Int,
        val netPnlUsd: Double,
        val maxDrawdownUsd: Double,
        val profitFactor: Double?,
    )

    private fun buildBullBars(count: Int = 120): List<MarketBar> {
        val out = mutableListOf<MarketBar>()
        var px = 100.0
        val t0 = 1_704_067_200_000L
        for (i in 0 until count) {
            val open = px
            val step = if (i % 6 == 0) -0.35 else 0.72
            val close = (open + step).coerceAtLeast(1.0)
            out += MarketBar(t0 + i * 900_000L, open, max(open, close) + 0.35, min(open, close) - 0.30, close, 1000.0)
            px = close
        }
        return out
    }

    private fun buildBearBars(count: Int = 120): List<MarketBar> {
        val out = mutableListOf<MarketBar>()
        var px = 220.0
        val t0 = 1_704_067_200_000L
        for (i in 0 until count) {
            val open = px
            val step = if (i % 6 == 0) 0.35 else -0.72
            val close = (open + step).coerceAtLeast(10.0)
            out += MarketBar(t0 + i * 900_000L, open, max(open, close) + 0.30, min(open, close) - 0.35, close, 1000.0)
            px = close
        }
        return out
    }

    private fun buildChopBars(count: Int = 120): List<MarketBar> {
        val out = mutableListOf<MarketBar>()
        var prev = 100.0
        val t0 = 1_704_067_200_000L
        for (i in 0 until count) {
            // Wide mean-reverting range (~±3.6%) repeatedly triggering EMA/MACD whipsaws & SL stop-outs
            val close = 100.0 + sin(i * 0.45) * 3.6 + sin(i * 1.65) * 0.85
            val open = prev
            out += MarketBar(t0 + i * 900_000L, open, max(open, close) + 0.65, min(open, close) - 0.65, close, 950.0)
            prev = close
        }
        return out
    }

    private fun buildVolatilitySpikeBars(count: Int = 120): List<MarketBar> {
        val out = mutableListOf<MarketBar>()
        var prev = 100.0
        val t0 = 1_704_067_200_000L
        for (i in 0 until count) {
            val swing = if (i % 2 == 0) 3.8 else -3.8
            val close = (100.0 + swing).coerceAtLeast(20.0)
            val open = prev
            out += MarketBar(t0 + i * 900_000L, open, max(open, close) + 1.8, min(open, close) - 1.8, close, 2400.0)
            prev = close
        }
        return out
    }

    private fun replay(
        symbol: String,
        bars: List<MarketBar>,
        tvRating: String,
        tvRsi: Double?,
        enableRegimeFilter: Boolean,
    ): RegimeResult {
        var portfolio = PaperPortfolioState()
        for (i in 50 until bars.size) {
            val slice = bars.subList(0, i + 1)
            val px = slice.last().close
            val mtm = QuantPaperEngine.markToMarket(portfolio, mapOf(symbol to px))
            portfolio = mtm.state
            for ((posId, reason) in mtm.triggeredCloses) {
                portfolio = QuantPaperEngine.closePaperPosition(portfolio, posId, reason, slice.last().time).state
            }
            if (portfolio.positions.isEmpty() && i < bars.size - 1) {
                val closes = slice.map { it.close }
                val conf = QuantPaperEngine.computeConfluence(
                    bars = slice,
                    activePrice = px,
                    ema20Series = IndicatorMath.ema(closes, 20),
                    ema50Series = IndicatorMath.ema(closes, 50),
                    tvRating = tvRating,
                    tvRsi = tvRsi,
                    equity = portfolio.equity,
                    enableRegimeFilter = enableRegimeFilter,
                )
                if (conf.bias != "neutral") {
                    val action = if (conf.bias == "long") "buy" else "sell"
                    val open = QuantPaperEngine.submitPaperOrder(
                        portfolio = portfolio,
                        killSwitchOn = false,
                        displaySymbol = symbol,
                        action = action,
                        price = px,
                        notionalUsd = conf.notionalUsd,
                        tpPct = conf.tpPct,
                        slPct = conf.slPct,
                        positionId = "$symbol-$i",
                        openedAtMs = slice.last().time,
                    )
                    if (open.accepted) portfolio = open.state
                }
            }
        }
        for (pos in portfolio.positions) {
            portfolio = QuantPaperEngine.closePaperPosition(portfolio, pos.id, "EOD", bars.last().time).state
        }
        return RegimeResult(
            trades = portfolio.journal.closedTrades,
            wins = portfolio.journal.wins,
            netPnlUsd = portfolio.journal.netPnl,
            maxDrawdownUsd = portfolio.journal.maxDrawdownUsd,
            profitFactor = portfolio.journal.profitFactor,
        )
    }

    @Test
    fun regimeFilterCutsChopAndSpikeWhipsawsWhilePreservingTrendCapture() {
        val bull = buildBullBars()
        val bear = buildBearBars()
        val chop = buildChopBars()
        val spike = buildVolatilitySpikeBars()

        val bullBase = replay("BULL", bull, "STRONG_BUY", 62.0, enableRegimeFilter = false)
        val bullFilt = replay("BULL", bull, "STRONG_BUY", 62.0, enableRegimeFilter = true)

        val bearBase = replay("BEAR", bear, "STRONG_SELL", 38.0, enableRegimeFilter = false)
        val bearFilt = replay("BEAR", bear, "STRONG_SELL", 38.0, enableRegimeFilter = true)

        val chopBase = replay("CHOP", chop, "NEUTRAL", null, enableRegimeFilter = false)
        val chopFilt = replay("CHOP", chop, "NEUTRAL", null, enableRegimeFilter = true)

        val spikeBase = replay("SPIKE", spike, "BUY", null, enableRegimeFilter = false)
        val spikeFilt = replay("SPIKE", spike, "BUY", null, enableRegimeFilter = true)

        println(
            "[REGIME BENCH] BULL base=$bullBase filt=$bullFilt | " +
                "BEAR base=$bearBase filt=$bearFilt | " +
                "CHOP base=$chopBase filt=$chopFilt | " +
                "SPIKE base=$spikeBase filt=$spikeFilt",
        )

        // Trending bull & bear capture must remain fully intact
        assertTrue(bullFilt.trades > 0 && bullFilt.netPnlUsd > 0.0, "Bull trend must stay profitable: $bullFilt")
        assertTrue(abs(bullFilt.netPnlUsd - bullBase.netPnlUsd) < 1e-6, "Bull trend must not be dampened")
        assertTrue(bearFilt.trades > 0 && bearFilt.netPnlUsd > 0.0, "Bear trend must stay profitable: $bearFilt")
        assertTrue(abs(bearFilt.netPnlUsd - bearBase.netPnlUsd) < 1e-6, "Bear trend must not be dampened")

        // Chop & volatility spike whipsaws must drop strictly and improve or match equity/DD
        assertTrue(
            chopFilt.trades < chopBase.trades,
            "Choppy range filter must reduce whipsaw trades: base=${chopBase.trades} filt=${chopFilt.trades}",
        )
        assertTrue(
            spikeFilt.trades < spikeBase.trades,
            "Volatility spike filter must reduce whipsaw trades: base=${spikeBase.trades} filt=${spikeFilt.trades}",
        )
        val baseTotalDd = max(chopBase.maxDrawdownUsd, spikeBase.maxDrawdownUsd)
        val filtTotalDd = max(chopFilt.maxDrawdownUsd, spikeFilt.maxDrawdownUsd)
        assertTrue(
            filtTotalDd <= baseTotalDd,
            "Chop/spike max DD must not increase: base=$baseTotalDd filt=$filtTotalDd",
        )
    }

    @Test
    fun efficiencyRatioDistinguishesTrendFromNoise() {
        val bullCloses = buildBullBars(40).map { it.close }
        val chopCloses = buildChopBars(40).map { it.close }
        val erBull = QuantPaperEngine.efficiencyRatio(bullCloses, 20)
        val erChop = QuantPaperEngine.efficiencyRatio(chopCloses, 20)
        assertTrue(erBull != null && erBull > 0.65, "Bull ER(20) should be high, got $erBull")
        assertTrue(erChop != null && erChop < 0.25, "Chop ER(20) should be low, got $erChop")
        assertEquals(0.0, QuantPaperEngine.efficiencyRatio(List(25) { 100.0 }, 20))
    }
}
