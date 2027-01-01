package com.personalaibot.trading.quant

import com.personalaibot.trading.model.MarketBar
import kotlin.math.abs
import kotlin.math.floor
import kotlin.math.max
import kotlin.math.min
import kotlin.math.round

enum class TimeMachineVerdict {
    FAVORABLE_EDGE,
    COIN_FLIP,
    NEGATIVE_EDGE,
    LOW_SAMPLE,
}

data class TimeMachineResult(
    val symbol: String,
    val timeframe: String,
    val side: String,
    val entry: Double,
    val stopLoss: Double,
    val takeProfit: Double,
    val rewardRisk: Double,
    val breakevenWinRatePct: Double,
    val paths: Int,
    val horizonBars: Int,
    val seed: Int,
    val sourceBars: Int,
    val targetFirstPct: Double,
    val stopFirstPct: Double,
    val openAtClosePct: Double,
    val avgR: Double,
    val medianR: Double,
    val p10R: Double,
    val p90R: Double,
    val historicalSetups: Int,
    val historicalTargetFirst: Int,
    val historicalStopFirst: Int,
    val historicalOpen: Int,
    val historicalWinRatePct: Double,
    val historicalAvgR: Double,
    val verdict: TimeMachineVerdict,
)

/**
 * Trade Time Machine — On-Device KMP 10,000-Path Seeded Bootstrap Replay + Historical Setup Backtest.
 * Mirrors Web `packages/engines/risk/src/time-machine.ts`.
 */
object TradeTimeMachineEngine {

    private data class RelativeStep(
        val highRet: Double,
        val lowRet: Double,
        val closeRet: Double,
        val hourBucket: Int,
    )

    private class DeterministicRng(seed: Int) {
        private var state: UInt = seed.toUInt()
        fun nextDouble(): Double {
            state += 0x6D2B79F5u
            var t = state xor (state shr 15)
            t *= (1u or state)
            t = (t + ((t xor (t shr 7)) * (61u or t))) xor t
            val res = t xor (t shr 14)
            return res.toDouble() / 4294967296.0
        }
    }

    private fun r2(v: Double): Double = if (v.isFinite()) round(v * 100.0) / 100.0 else 0.0
    private fun r4(v: Double): Double = if (v.isFinite()) round(v * 10_000.0) / 10_000.0 else 0.0

    fun run(
        symbol: String,
        timeframe: String = "15m",
        side: String = "LONG",
        entry: Double,
        stopLoss: Double,
        takeProfit: Double,
        bars: List<MarketBar>,
        paths: Int = 10_000,
        horizonBars: Int = 24,
        seed: Int = 19,
    ): TimeMachineResult {
        val normSide = if (side.trim().uppercase() == "SHORT") "SHORT" else "LONG"
        val safePaths = paths.coerceIn(250, 25_000)
        val safeHorizon = horizonBars.coerceIn(4, 120)
        val cleanBars = bars.filter {
            it.open.isFinite() && it.high.isFinite() && it.low.isFinite() && it.close.isFinite() &&
                it.open > 0.0 && it.high > 0.0 && it.low > 0.0 && it.close > 0.0
        }
        val lastClose = cleanBars.lastOrNull()?.close ?: 100.0
        val safeEntry = if (entry.isFinite() && entry > 0.0) entry else lastClose
        val fallbackRisk = max(safeEntry * 0.006, 1e-6)
        val rawSl = if (stopLoss.isFinite() && stopLoss > 0.0) stopLoss else {
            if (normSide == "LONG") safeEntry - fallbackRisk else safeEntry + fallbackRisk
        }
        val rawTp = if (takeProfit.isFinite() && takeProfit > 0.0) takeProfit else {
            if (normSide == "LONG") safeEntry + fallbackRisk * 2.0 else safeEntry - fallbackRisk * 2.0
        }
        val safeSl = if (normSide == "LONG") min(rawSl, safeEntry - 1e-6) else max(rawSl, safeEntry + 1e-6)
        val safeTp = if (normSide == "LONG") max(rawTp, safeEntry + 1e-6) else min(rawTp, safeEntry - 1e-6)

        val riskPerUnit = max(abs(safeEntry - safeSl), 1e-9)
        val rewardPerUnit = max(abs(safeTp - safeEntry), 1e-9)
        val rr = rewardPerUnit / riskPerUnit
        val beWr = (1.0 / (1.0 + rr)) * 100.0

        val steps = ArrayList<RelativeStep>(cleanBars.size)
        val buckets = HashMap<Int, MutableList<RelativeStep>>()
        for (b in cleanBars) {
            val base = b.open
            val hRet = max(0.0, (max(b.high, base) - base) / base)
            val lRet = min(0.0, (min(b.low, base) - base) / base)
            val cRet = (b.close - base) / base
            if (!hRet.isFinite() || !lRet.isFinite() || !cRet.isFinite()) continue
            val tsSec = if (b.time > 1_000_000_000_000L) b.time / 1000L else b.time
            val utcHour = (((tsSec / 3600L) % 24L) + 24L) % 24L
            val bucket = (utcHour / 4L).toInt()
            val step = RelativeStep(hRet, lRet, cRet, bucket)
            steps.add(step)
            buckets.getOrPut(bucket) { ArrayList() }.add(step)
        }

        if (steps.size < 10) {
            return TimeMachineResult(
                symbol = symbol.trim().uppercase().ifEmpty { "UNKNOWN" },
                timeframe = timeframe,
                side = normSide,
                entry = r4(safeEntry),
                stopLoss = r4(safeSl),
                takeProfit = r4(safeTp),
                rewardRisk = r2(rr),
                breakevenWinRatePct = r2(beWr),
                paths = safePaths,
                horizonBars = safeHorizon,
                seed = seed,
                sourceBars = cleanBars.size,
                targetFirstPct = 0.0,
                stopFirstPct = 0.0,
                openAtClosePct = 100.0,
                avgR = 0.0,
                medianR = 0.0,
                p10R = 0.0,
                p90R = 0.0,
                historicalSetups = 0,
                historicalTargetFirst = 0,
                historicalStopFirst = 0,
                historicalOpen = 0,
                historicalWinRatePct = 0.0,
                historicalAvgR = 0.0,
                verdict = TimeMachineVerdict.LOW_SAMPLE,
            )
        }

        val rng = DeterministicRng(seed)
        val startBucket = steps.last().hourBucket
        var tpHits = 0
        var slHits = 0
        var openHits = 0
        var sumR = 0.0
        val samples = DoubleArray(safePaths)

        for (p in 0 until safePaths) {
            var px = safeEntry
            var outR = 0.0
            var done = false
            for (k in 0 until safeHorizon) {
                val bIdx = (startBucket + (k / 4)) % 6
                val bPool = buckets[bIdx]
                val pool = if (bPool != null && bPool.size >= 8) bPool else steps
                val pick = floor(rng.nextDouble() * pool.size).toInt().coerceIn(0, pool.size - 1)
                val st = pool[pick]
                val hi = px * (1.0 + st.highRet)
                val lo = max(1e-9, px * (1.0 + st.lowRet))
                val cl = max(1e-9, px * (1.0 + st.closeRet))
                if (normSide == "LONG") {
                    if (lo <= safeSl) {
                        slHits++
                        outR = -1.0
                        done = true
                        break
                    }
                    if (hi >= safeTp) {
                        tpHits++
                        outR = rr
                        done = true
                        break
                    }
                } else {
                    if (hi >= safeSl) {
                        slHits++
                        outR = -1.0
                        done = true
                        break
                    }
                    if (lo <= safeTp) {
                        tpHits++
                        outR = rr
                        done = true
                        break
                    }
                }
                px = cl
            }
            if (!done) {
                openHits++
                outR = if (normSide == "LONG") (px - safeEntry) / riskPerUnit else (safeEntry - px) / riskPerUnit
            }
            samples[p] = outR
            sumR += outR
        }

        samples.sort()
        fun pct(p: Double): Double = samples[floor(p * (samples.size - 1)).toInt().coerceIn(0, samples.size - 1)]

        val avgR = sumR / safePaths
        val tpPct = (tpHits.toDouble() / safePaths) * 100.0
        val slPct = (slHits.toDouble() / safePaths) * 100.0
        val openPct = (openHits.toDouble() / safePaths) * 100.0

        val slFrac = riskPerUnit / safeEntry
        val tpFrac = rewardPerUnit / safeEntry
        val stride = max(1, safeHorizon / 3)
        var hSetups = 0
        var hTp = 0
        var hSl = 0
        var hOpen = 0
        var hSumR = 0.0
        var i = 0
        while (i + safeHorizon < cleanBars.size) {
            val hEntry = cleanBars[i].close
            val hSlPx = if (normSide == "LONG") hEntry * (1.0 - slFrac) else hEntry * (1.0 + slFrac)
            val hTpPx = if (normSide == "LONG") hEntry * (1.0 + tpFrac) else hEntry * (1.0 - tpFrac)
            val hRisk = max(abs(hEntry - hSlPx), 1e-9)
            hSetups++
            var resolved = false
            for (j in (i + 1)..min(cleanBars.lastIndex, i + safeHorizon)) {
                val bar = cleanBars[j]
                if (normSide == "LONG") {
                    if (bar.low <= hSlPx) { hSl++; hSumR -= 1.0; resolved = true; break }
                    if (bar.high >= hTpPx) { hTp++; hSumR += rr; resolved = true; break }
                } else {
                    if (bar.high >= hSlPx) { hSl++; hSumR -= 1.0; resolved = true; break }
                    if (bar.low <= hTpPx) { hTp++; hSumR += rr; resolved = true; break }
                }
            }
            if (!resolved) {
                hOpen++
                val endCl = cleanBars[min(cleanBars.lastIndex, i + safeHorizon)].close
                hSumR += if (normSide == "LONG") (endCl - hEntry) / hRisk else (hEntry - endCl) / hRisk
            }
            i += stride
        }
        val hDecided = hTp + hSl
        val hWr = if (hDecided > 0) (hTp.toDouble() / hDecided) * 100.0 else 0.0
        val hAvgR = if (hSetups > 0) hSumR / hSetups else 0.0

        val verdict = when {
            cleanBars.size < 30 -> TimeMachineVerdict.LOW_SAMPLE
            avgR >= 0.12 && tpPct > beWr * 0.85 -> TimeMachineVerdict.FAVORABLE_EDGE
            avgR <= -0.10 -> TimeMachineVerdict.NEGATIVE_EDGE
            else -> TimeMachineVerdict.COIN_FLIP
        }

        return TimeMachineResult(
            symbol = symbol.trim().uppercase().ifEmpty { "UNKNOWN" },
            timeframe = timeframe,
            side = normSide,
            entry = r4(safeEntry),
            stopLoss = r4(safeSl),
            takeProfit = r4(safeTp),
            rewardRisk = r2(rr),
            breakevenWinRatePct = r2(beWr),
            paths = safePaths,
            horizonBars = safeHorizon,
            seed = seed,
            sourceBars = cleanBars.size,
            targetFirstPct = r2(tpPct),
            stopFirstPct = r2(slPct),
            openAtClosePct = r2(openPct),
            avgR = r2(avgR),
            medianR = r2(pct(0.5)),
            p10R = r2(pct(0.1)),
            p90R = r2(pct(0.9)),
            historicalSetups = hSetups,
            historicalTargetFirst = hTp,
            historicalStopFirst = hSl,
            historicalOpen = hOpen,
            historicalWinRatePct = r2(hWr),
            historicalAvgR = r2(hAvgR),
            verdict = verdict,
        )
    }
}
