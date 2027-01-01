package com.personalaibot.trading.quant

import com.personalaibot.trading.model.MarketBar
import com.personalaibot.trading.model.WatchlistItem
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.round
import kotlin.math.sqrt

enum class MobileRegimeId {
    TRENDING_UP,
    TRENDING_DOWN,
    RANGE_CHOP,
    HIGH_VOL_BREAKOUT,
}

data class MobileRegimeSnapshot(
    val regime: MobileRegimeId,
    val efficiencyRatio10: Double,
    val range5Pct: Double,
    val atrPct: Double,
    val ema20: Double,
    val ema50: Double,
    val trendBias: String,
    val recommendedFamily: String,
)

data class MobileDetectedSetup(
    val symbol: String,
    val timeframe: String,
    val pattern: String,
    val side: String,
    val entryStatus: String,
    val triggerLevel: Double,
    val lastClose: Double,
    val suggestedEntry: Double,
    val suggestedStopLoss: Double,
    val suggestedTakeProfit: Double,
    val rewardRisk: Double,
    val confidence: Int,
    val volumeRatio: Double,
    val rationale: String,
)

data class MobileSectorGroup(
    val sector: String,
    val count: Int,
    val avgChangePct: Double,
    val relativeStrength: Double,
    val advancers: Int,
    val decliners: Int,
    val leaderSymbol: String?,
    val leaderPct: Double,
)

/**
 * On-Device KMP Setup Scanner + Confirmed-Close Entry Timer + Kaufman ER Market Regime + Sector Rotation Map.
 */
object SetupScannerAndRegimeEngine {

    private fun r2(v: Double): Double = if (v.isFinite()) round(v * 100.0) / 100.0 else 0.0
    private fun r4(v: Double): Double = if (v.isFinite()) round(v * 10_000.0) / 10_000.0 else 0.0

    private fun ema(values: List<Double>, period: Int): DoubleArray {
        val out = DoubleArray(values.size)
        if (values.isEmpty()) return out
        val k = 2.0 / (period + 1.0)
        out[0] = values[0]
        for (i in 1 until values.size) {
            out[i] = values[i] * k + out[i - 1] * (1.0 - k)
        }
        return out
    }

    private fun atr14(bars: List<MarketBar>): Double {
        if (bars.size < 2) return 0.0
        val start = max(1, bars.size - 14)
        var sum = 0.0
        var cnt = 0
        for (i in start until bars.size) {
            val c = bars[i]
            val p = bars[i - 1]
            val tr = max(c.high - c.low, max(abs(c.high - p.close), abs(c.low - p.close)))
            if (tr.isFinite() && tr >= 0.0) {
                sum += tr
                cnt++
            }
        }
        return if (cnt > 0) sum / cnt else 0.0
    }

    private fun rsi14(closes: List<Double>): Double {
        if (closes.size < 15) return 50.0
        var gain = 0.0
        var loss = 0.0
        for (i in (closes.size - 14) until closes.size) {
            val d = closes[i] - closes[i - 1]
            if (d > 0.0) gain += d else loss += -d
        }
        if (loss <= 1e-12) return if (gain > 0.0) 100.0 else 50.0
        val rs = gain / loss
        return 100.0 - 100.0 / (1.0 + rs)
    }

    fun computeRegime(rawBars: List<MarketBar>): MobileRegimeSnapshot {
        val bars = rawBars.filter { it.close.isFinite() && it.close > 0.0 && it.high.isFinite() && it.low.isFinite() }
        if (bars.size < 12) {
            val c = bars.lastOrNull()?.close ?: 0.0
            return MobileRegimeSnapshot(MobileRegimeId.RANGE_CHOP, 0.0, 0.0, 0.0, r4(c), r4(c), "NEUTRAL", "MEAN_REVERSION")
        }
        val closes = bars.map { it.close }
        val e20 = ema(closes, 20).last()
        val e50 = ema(closes, 50).last()
        val last = bars.last()
        val netMove = abs(closes.last() - closes[closes.size - 11])
        var pathMove = 0.0
        for (i in (closes.size - 10) until closes.size) {
            pathMove += abs(closes[i] - closes[i - 1])
        }
        val er10 = if (pathMove > 1e-12) netMove / pathMove else 0.0
        val recent5 = bars.takeLast(5)
        val range5Pct = recent5.sumOf { ((it.high - it.low) / max(it.close, 1e-9)) * 100.0 } / recent5.size
        val atrPct = if (last.close > 0.0) (atr14(bars) / last.close) * 100.0 else 0.0

        val bias = when {
            last.close > e20 && e20 > e50 -> "BULL"
            last.close < e20 && e20 < e50 -> "BEAR"
            else -> "NEUTRAL"
        }
        val (regime, family) = when {
            atrPct >= 2.2 && er10 >= 0.45 -> MobileRegimeId.HIGH_VOL_BREAKOUT to "CAUTION_VOLATILITY"
            er10 >= 0.36 && bias == "BULL" -> MobileRegimeId.TRENDING_UP to "TREND_BREAKOUT"
            er10 >= 0.36 && bias == "BEAR" -> MobileRegimeId.TRENDING_DOWN to "TREND_BREAKOUT"
            else -> MobileRegimeId.RANGE_CHOP to "MEAN_REVERSION"
        }
        return MobileRegimeSnapshot(regime, r2(er10), r2(range5Pct), r2(atrPct), r4(e20), r4(e50), bias, family)
    }

    fun scanSetups(symbol: String, timeframe: String, rawBars: List<MarketBar>): List<MobileDetectedSetup> {
        val bars = rawBars.filter {
            it.open.isFinite() && it.high.isFinite() && it.low.isFinite() && it.close.isFinite() && it.close > 0.0
        }
        if (bars.size < 25) return emptyList()
        val regime = computeRegime(bars)
        val closes = bars.map { it.close }
        val ema20Arr = ema(closes, 20)
        val last = bars.last()
        val prev = bars[bars.size - 2]
        val atr = max(atr14(bars), last.close * 0.002)
        val rsi = rsi14(closes)

        val priorVols = bars.dropLast(1).takeLast(20).map { if (it.volume.isFinite()) max(0.0, it.volume) else 0.0 }
        val avgVol = if (priorVols.isNotEmpty()) priorVols.sum() / priorVols.size else 0.0
        val volRatio = if (avgVol > 0.0 && last.volume.isFinite()) max(0.0, last.volume) / avgVol else 1.0

        val out = mutableListOf<MobileDetectedSetup>()
        fun add(pattern: String, side: String, trig: Double, triggered: Boolean, slRaw: Double, rr: Double, baseConf: Int, why: String) {
            val risk = max(abs(last.close - slRaw), atr * 0.5)
            val sl = if (side == "LONG") last.close - risk else last.close + risk
            val tp = if (side == "LONG") last.close + risk * rr else last.close - risk * rr
            val volBoost = if (volRatio >= 1.3) 6 else if (volRatio < 0.7) -5 else 0
            val regBoost = if ((side == "LONG" && regime.trendBias == "BULL") || (side == "SHORT" && regime.trendBias == "BEAR")) 7 else 0
            out.add(
                MobileDetectedSetup(
                    symbol = symbol.uppercase(),
                    timeframe = timeframe,
                    pattern = pattern,
                    side = side,
                    entryStatus = if (triggered) "TRIGGERED" else "WAITING",
                    triggerLevel = r4(trig),
                    lastClose = r4(last.close),
                    suggestedEntry = r4(last.close),
                    suggestedStopLoss = r4(sl),
                    suggestedTakeProfit = r4(tp),
                    rewardRisk = r2(rr),
                    confidence = (baseConf + volBoost + regBoost).coerceIn(35, 92),
                    volumeRatio = r2(volRatio),
                    rationale = why,
                ),
            )
        }

        // 1. ORB-15m
        val orb = bars.dropLast(13).takeLast(3)
        if (orb.size == 3) {
            val orbHi = orb.maxOf { it.high }
            val orbMid = (orbHi + orb.minOf { it.low }) / 2.0
            if (last.close > orbHi && prev.close <= orbHi * 1.003) {
                add("ORB_15M_BREAKOUT", "LONG", orbHi, true, orbMid, 1.8, 72, "Confirmed close above ORB high (${r4(orbHi)})")
            } else if (last.close >= orbHi * 0.996 && last.close <= orbHi) {
                add("ORB_15M_BREAKOUT", "LONG", orbHi, false, orbMid, 1.8, 60, "Approaching ORB high (${r4(orbHi)})")
            }
        }

        // 2. 20-bar breakout / breakdown
        val lb20 = bars.dropLast(1).takeLast(20)
        val hi20 = lb20.maxOf { it.high }
        val lo20 = lb20.minOf { it.low }
        if (last.close > hi20) {
            add("BREAKOUT_20_HIGH", "LONG", hi20, true, last.close - atr * 1.4, 2.0, 74, "Closed above 20-bar high (${r4(hi20)})")
        } else if (last.close >= hi20 * 0.995) {
            add("BREAKOUT_20_HIGH", "LONG", hi20, false, last.close - atr * 1.4, 2.0, 62, "Within 0.5% of 20-bar high")
        }
        if (last.close < lo20) {
            add("BREAKDOWN_20_LOW", "SHORT", lo20, true, last.close + atr * 1.4, 2.0, 72, "Closed below 20-bar low (${r4(lo20)})")
        }

        // 3. EMA20 reclaim
        val e20Now = ema20Arr.last()
        val e20Prev = ema20Arr[ema20Arr.size - 2]
        if (prev.close < e20Prev && last.close > e20Now) {
            add("EMA20_RECLAIM", "LONG", e20Now, true, min(last.low, prev.low) - atr * 0.3, 1.7, 66, "Confirmed close above EMA20 (${r4(e20Now)})")
        }

        // 4. RSI oversold bounce
        if (rsi <= 34.0 && last.close > last.open) {
            add("RSI_OVERSOLD_BOUNCE", "LONG", prev.high, last.close > prev.high, last.low - atr * 0.6, 1.8, 65, "Oversold RSI(${r2(rsi)}) bullish candle")
        }

        // 5. Bollinger squeeze expansion
        val s20 = closes.takeLast(20)
        val mean20 = s20.sum() / 20.0
        val std20 = sqrt(s20.sumOf { (it - mean20) * (it - mean20) } / 20.0)
        val bbw = if (mean20 > 0.0) ((4.0 * std20) / mean20) * 100.0 else 0.0
        if (bbw > 0.0 && bbw < 1.8 && abs(last.close - mean20) > std20 * 1.1) {
            val side = if (last.close > mean20) "LONG" else "SHORT"
            val trig = if (side == "LONG") mean20 + std20 * 1.5 else mean20 - std20 * 1.5
            add("BB_SQUEEZE_EXPANSION", side, trig, if (side == "LONG") last.close > trig else last.close < trig,
                if (side == "LONG") mean20 - atr * 0.8 else mean20 + atr * 0.8, 2.0, 68, "BB squeeze (${r2(bbw)}%) expanding $side")
        }

        return out.sortedByDescending { it.confidence }
    }

    fun buildSectorRotation(watchlist: List<WatchlistItem>): List<MobileSectorGroup> {
        val valid = watchlist.filter { it.price.isFinite() && it.price > 0.0 && it.changePct.isFinite() }
        if (valid.isEmpty()) return emptyList()
        val bench = valid.sumOf { it.changePct } / valid.size
        fun sectorOf(item: WatchlistItem): String {
            val s = item.symbol.uppercase()
            val bare = if (s.contains(':')) s.substringAfterLast(':') else s
            return when {
                s.startsWith("SET:") -> "Thailand SET"
                bare.startsWith("XAU") || bare.startsWith("XAG") || bare.startsWith("GOLD") -> "Precious Metals"
                item.assetClass.equals("crypto", true) || bare.endsWith("USDT") -> "Crypto Majors"
                item.assetClass.equals("forex", true) -> "Forex Majors"
                bare in setOf("NVDA", "AMD", "TSM", "AVGO", "INTC") -> "US Semis & AI"
                bare in setOf("AAPL", "MSFT", "GOOGL", "AMZN", "META", "TSLA") -> "US Mega-Tech"
                else -> "Global Markets"
            }
        }
        return valid.groupBy { sectorOf(it) }.map { (sec, list) ->
            val sorted = list.sortedByDescending { it.changePct }
            val avg = sorted.sumOf { it.changePct } / sorted.size
            MobileSectorGroup(
                sector = sec,
                count = sorted.size,
                avgChangePct = r2(avg),
                relativeStrength = r2(avg - bench),
                advancers = sorted.count { it.changePct > 0.02 },
                decliners = sorted.count { it.changePct < -0.02 },
                leaderSymbol = sorted.firstOrNull()?.displayTitle,
                leaderPct = r2(sorted.firstOrNull()?.changePct ?: 0.0),
            )
        }.sortedByDescending { it.relativeStrength }
    }
}
