package com.personalaibot.trading.state

import com.personalaibot.trading.indicators.IndicatorMath
import com.personalaibot.trading.model.MarketBar
import kotlin.math.max
import kotlin.math.min
import kotlin.math.sin
import kotlin.test.Test
import kotlin.test.assertEquals
import kotlin.test.assertFalse
import kotlin.test.assertTrue

/**
 * Cycle 291: Walk-Forward 3-fold Out-of-Sample Strategy Validation &
 * Synchronized Daily-Loss + Consecutive-Loss Circuit-Breaker Parity (TS == Kotlin).
 */
class WalkForwardValidationTest {

    @Test
    fun circuitBreakerAndConsecutiveLossStreakMatchWebGoldenVectors() {
        assertEquals(3, QuantPaperEngine.countConsecutiveLosses(listOf(-10.0, -25.0, -5.0, 100.0, -50.0)))
        assertEquals(1, QuantPaperEngine.countConsecutiveLosses(listOf(-10.0, 0.0, -5.0)))

        val t0 = 1_704_067_200_000L
        val daily = QuantPaperEngine.evaluateCircuitBreaker(
            equity = 94_900.0,
            dailyStartEquity = 100_000.0,
            dailyLossLimitUsd = 5_000.0,
            consecutiveLosses = 4,
            lastLossAtMs = t0,
            nowMs = t0 + 60_000L,
        )
        assertTrue(daily.blocked)
        assertEquals("DAILY_LOSS_LIMIT", daily.reason)
        assertEquals(0L, daily.cooldownRemainingMs)

        val cooling = QuantPaperEngine.evaluateCircuitBreaker(
            equity = 99_000.0,
            dailyStartEquity = 100_000.0,
            dailyLossLimitUsd = 5_000.0,
            consecutiveLosses = 3,
            lastLossAtMs = t0,
            nowMs = t0 + 10L * 60_000L,
        )
        assertTrue(cooling.blocked)
        assertEquals("CONSECUTIVE_LOSS_COOLDOWN", cooling.reason)
        assertEquals(20L * 60_000L, cooling.cooldownRemainingMs)

        val resumed = QuantPaperEngine.evaluateCircuitBreaker(
            equity = 99_000.0,
            dailyStartEquity = 100_000.0,
            dailyLossLimitUsd = 5_000.0,
            consecutiveLosses = 3,
            lastLossAtMs = t0,
            nowMs = t0 + 30L * 60_000L,
        )
        assertFalse(resumed.blocked)
        assertEquals(0L, resumed.cooldownRemainingMs)
    }

    @Test
    fun submitPaperOrderEnforcesConsecutiveLossCooldownWhenEnabled() {
        var state = PaperPortfolioState()
        val t0 = 1_704_067_200_000L
        for (i in 1..3) {
            val open = QuantPaperEngine.submitPaperOrder(
                portfolio = state,
                killSwitchOn = false,
                displaySymbol = "CB",
                action = "buy",
                price = 100.0,
                notionalUsd = 5_000.0,
                tpPct = 5.0,
                slPct = 2.0,
                positionId = "cb-$i",
                openedAtMs = t0 + i * 60_000L,
                enforceConsecutiveLossBreaker = true,
            )
            assertTrue(open.accepted, "Trade $i should be accepted before 3 losses")
            val mtm = QuantPaperEngine.markToMarket(open.state, mapOf("CB" to 98.0))
            state = QuantPaperEngine.closePaperPosition(mtm.state, "cb-$i", "SL HIT", closedAtMs = t0 + i * 60_000L).state
        }

        val blocked = QuantPaperEngine.submitPaperOrder(
            portfolio = state,
            killSwitchOn = false,
            displaySymbol = "CB",
            action = "buy",
            price = 100.0,
            notionalUsd = 5_000.0,
            tpPct = 5.0,
            slPct = 2.0,
            positionId = "cb-4",
            openedAtMs = t0 + 10L * 60_000L,
            enforceConsecutiveLossBreaker = true,
        )
        assertFalse(blocked.accepted)
        assertEquals("CONSECUTIVE_LOSS_COOLDOWN", blocked.rejectCode)

        val allowedAfterCooldown = QuantPaperEngine.submitPaperOrder(
            portfolio = state,
            killSwitchOn = false,
            displaySymbol = "CB",
            action = "buy",
            price = 100.0,
            notionalUsd = 5_000.0,
            tpPct = 5.0,
            slPct = 2.0,
            positionId = "cb-5",
            openedAtMs = t0 + 35L * 60_000L,
            enforceConsecutiveLossBreaker = true,
        )
        assertTrue(allowedAfterCooldown.accepted, "Order must resume after 30m cooldown expiry")
    }

    @Test
    fun rollingWalkForwardOosAcrossTrendChopReversalAndGapRegimesStaysRobust() {
        val bars = mutableListOf<MarketBar>()
        val ratings = mutableListOf<String>()
        var px = 100.0
        val t0 = 1_704_067_200_000L
        fun push(delta: Double, wick: Double, rating: String) {
            val open = px
            val close = (open + delta).coerceAtLeast(15.0)
            bars += MarketBar(t0 + bars.size * 900_000L, open, max(open, close) + wick, min(open, close) - wick, close, 1000.0)
            ratings += rating
            px = close
        }
        // Trend -> Chop -> Reversal -> Gap (360 bars)
        for (i in 0 until 90) push(if (i % 6 == 0) -0.3 else 0.65, 0.35, "STRONG_BUY")
        for (i in 0 until 90) push((150.0 + sin(i * 0.55) * 3.6 + sin(i * 1.6) * 0.9 - px) * 0.35, 0.85, "NEUTRAL")
        for (i in 0 until 90) push(if (i % 6 == 0) 0.35 else -0.70, 0.40, if (i < 15) "BUY" else "STRONG_SELL")
        for (i in 0 until 90) push(if (i % 10 == 0) (if (i % 20 == 0) -6.5 else 5.5) else (if (i % 2 == 0) 2.2 else -2.6), 1.5, "NEUTRAL")

        fun runFold(start: Int, end: Int, enableProtections: Boolean): Pair<Double, Double> {
            var p = PaperPortfolioState()
            for (i in start until end) {
                val slice = bars.subList(0, i + 1)
                val price = slice.last().close
                val atr = if (enableProtections) IndicatorMath.atr(slice, 14).lastOrNull() else null
                val atrMap = if (atr != null && atr > 0.0) mapOf("WF" to atr) else emptyMap()
                val mtm = QuantPaperEngine.markToMarket(p, mapOf("WF" to price), trailingAtrBySymbolUpper = atrMap)
                p = mtm.state
                for ((id, reason) in mtm.triggeredCloses) {
                    p = QuantPaperEngine.closePaperPosition(p, id, reason, slice.last().time).state
                }
                if (p.positions.isEmpty() && i < end - 1) {
                    val closes = slice.map { it.close }
                    val htf = if (enableProtections) QuantPaperEngine.deriveHtfBiasFromLtfBars(slice, 4) else null
                    val conf = QuantPaperEngine.computeConfluence(
                        bars = slice,
                        activePrice = price,
                        ema20Series = IndicatorMath.ema(closes, 20),
                        ema50Series = IndicatorMath.ema(closes, 50),
                        tvRating = ratings[i],
                        tvRsi = null,
                        equity = p.equity,
                        enableRegimeFilter = enableProtections,
                        htfBias = htf,
                    )
                    if (conf.bias != "neutral") {
                        val open = QuantPaperEngine.submitPaperOrder(
                            portfolio = p,
                            killSwitchOn = false,
                            displaySymbol = "WF",
                            action = if (conf.bias == "long") "buy" else "sell",
                            price = price,
                            notionalUsd = conf.notionalUsd,
                            tpPct = conf.tpPct,
                            slPct = conf.slPct,
                            positionId = "wf-$i",
                            openedAtMs = slice.last().time,
                            enforceConsecutiveLossBreaker = enableProtections,
                            consecutiveLossCooldownMs = 3L * 900_000L,
                        )
                        if (open.accepted) p = open.state
                    }
                }
            }
            for (pos in p.positions) {
                p = QuantPaperEngine.closePaperPosition(p, pos.id, "EOD", bars[end - 1].time).state
            }
            return p.journal.netPnl to p.journal.maxDrawdownUsd
        }

        val foldStarts = listOf(125, 185, 245)
        var basePnl = 0.0
        var filtPnl = 0.0
        var baseMaxDd = 0.0
        var filtMaxDd = 0.0
        var chopBaseDd = 0.0
        var chopFiltDd = 0.0
        for ((idx, s) in foldStarts.withIndex()) {
            val end = min(bars.size, s + 60)
            val (bp, bd) = runFold(s, end, false)
            val (fp, fd) = runFold(s, end, true)
            if (idx == 0) {
                chopBaseDd = bd
                chopFiltDd = fd
            }
            println("[WALK-FORWARD FOLD ${idx + 1} ($s..$end)] base=(pnl=$bp dd=$bd) filt=(pnl=$fp dd=$fd)")
            basePnl += bp
            filtPnl += fp
            baseMaxDd = max(baseMaxDd, bd)
            filtMaxDd = max(filtMaxDd, fd)
        }
        println("[WALK-FORWARD] OOS basePnl=$basePnl filtPnl=$filtPnl | baseMaxDd=$baseMaxDd filtMaxDd=$filtMaxDd | chopDd=$chopBaseDd->$chopFiltDd")
        assertTrue(chopFiltDd < chopBaseDd, "Chop fold DD must strictly drop vs unfiltered baseline: base=$chopBaseDd filt=$chopFiltDd")
        assertTrue(filtPnl > 8_000.0, "Protected 3-fold OOS PnL must remain strongly profitable across trend/chop/reversal/gap: $filtPnl")
        assertTrue(filtMaxDd <= 2_000.0, "Protected 3-fold OOS maxDD must stay below $2,000 cap: $filtMaxDd")
    }
}
