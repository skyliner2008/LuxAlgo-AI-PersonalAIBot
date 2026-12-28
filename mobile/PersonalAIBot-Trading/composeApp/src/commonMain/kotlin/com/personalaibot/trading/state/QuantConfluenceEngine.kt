package com.personalaibot.trading.state

import com.personalaibot.trading.indicators.IndicatorMath
import com.personalaibot.trading.model.MarketBar
import com.personalaibot.trading.model.SeedMarketData
import com.personalaibot.trading.theme.formatPrice
import kotlin.math.abs
import kotlin.math.floor

/**
 * Pure 5-Factor Quantitative Confluence, HTF Bias, Dynamic ATR Stop Ratchet,
 * and Quantized Trailing-Stop logic extracted from `QuantPaperEngine.kt` (Cycle 399).
 */
internal object QuantConfluenceEngine {
    fun efficiencyRatio(closes: List<Double>, period: Int = 20): Double? {
        if (closes.size < period + 1 || period < 1) return null
        val start = closes.size - 1 - period
        val end = closes.size - 1
        val netMove = abs(closes[end] - closes[start])
        var path = 0.0
        for (i in start + 1..end) {
            path += abs(closes[i] - closes[i - 1])
        }
        return if (!path.isFinite() || path <= 1e-12) 0.0 else (netMove / path).coerceIn(0.0, 1.0)
    }

    /** Exact parity with Web `computeHtfBiasFromEmas`. */
    fun computeHtfBiasFromEmas(price: Double?, emaFast: Double?, emaSlow: Double?): String? {
        if (price == null || emaFast == null || emaSlow == null) return null
        if (!price.isFinite() || !emaFast.isFinite() || !emaSlow.isFinite()) return null
        if (price <= 0.0 || emaFast <= 0.0 || emaSlow <= 0.0) return null
        return when {
            price > emaFast && emaFast > emaSlow -> "long"
            price < emaFast && emaFast < emaSlow -> "short"
            else -> "neutral"
        }
    }

    fun computeHtfBiasFromBars(htfBars: List<MarketBar>, fastPeriod: Int = 9, slowPeriod: Int = 20): String? {
        if (htfBars.size < slowPeriod) return null
        val closes = htfBars.map { it.close }
        val fast = IndicatorMath.ema(closes, fastPeriod).lastOrNull()
        val slow = IndicatorMath.ema(closes, slowPeriod).lastOrNull()
        return computeHtfBiasFromEmas(closes.lastOrNull(), fast, slow)
    }

    /** Aggregates consecutive LTF bars by `factor` to derive a higher-timeframe bias without extra network calls. */
    fun deriveHtfBiasFromLtfBars(bars: List<MarketBar>, factor: Int = 4): String? {
        if (factor < 2 || bars.size < factor * 20) return null
        val synthetic = bars.chunked(factor).map { chunk ->
            MarketBar(
                time = chunk.last().time,
                open = chunk.first().open,
                high = chunk.maxOf { it.high },
                low = chunk.minOf { it.low },
                close = chunk.last().close,
                volume = chunk.sumOf { it.volume },
            )
        }
        return computeHtfBiasFromBars(synthetic, 9, 20)
    }

    /**
     * Dynamic ATR-based breakeven & trailing-stop ratchet (exact parity with Web `computeDynamicStopUpdate`).
     */
    fun computeDynamicStopUpdate(
        side: String,
        entryPrice: Double,
        currentPrice: Double,
        currentStopLoss: Double?,
        atrValue: Double,
        feeBufferPct: Double = 0.0008,
        breakevenTriggerAtr: Double = 1.0,
        trailTriggerAtr: Double = 1.5,
        trailDistanceAtr: Double = 1.2,
    ): DynamicStopUpdate {
        if (
            currentStopLoss == null ||
            !currentStopLoss.isFinite() ||
            !entryPrice.isFinite() ||
            !currentPrice.isFinite() ||
            !atrValue.isFinite() ||
            entryPrice <= 0.0 ||
            currentPrice <= 0.0 ||
            atrValue <= 0.0
        ) {
            return DynamicStopUpdate(currentStopLoss, DynamicStopMode.UNCHANGED)
        }
        val isLong = side.equals("long", ignoreCase = true)
        val move = if (isLong) currentPrice - entryPrice else entryPrice - currentPrice
        val beStop = if (isLong) entryPrice * (1.0 + feeBufferPct) else entryPrice * (1.0 - feeBufferPct)

        val candidate: Double
        val mode: DynamicStopMode
        when {
            move >= trailTriggerAtr * atrValue -> {
                val trailCandidate = if (isLong) {
                    currentPrice - trailDistanceAtr * atrValue
                } else {
                    currentPrice + trailDistanceAtr * atrValue
                }
                candidate = if (isLong) maxOf(beStop, trailCandidate) else minOf(beStop, trailCandidate)
                mode = DynamicStopMode.TRAILING
            }
            move >= breakevenTriggerAtr * atrValue -> {
                candidate = beStop
                mode = DynamicStopMode.BREAKEVEN
            }
            else -> return DynamicStopUpdate(currentStopLoss, DynamicStopMode.UNCHANGED)
        }

        val improved = if (isLong) {
            candidate > currentStopLoss + 1e-12 && candidate < currentPrice - 1e-12
        } else {
            candidate < currentStopLoss - 1e-12 && candidate > currentPrice + 1e-12
        }
        return if (improved) DynamicStopUpdate(candidate, mode)
        else DynamicStopUpdate(currentStopLoss, DynamicStopMode.UNCHANGED)
    }

    /**
     * Deterministic trailing-stop activation threshold + minimum step-increment quantization.
     * Exact `<= 1e-6` parity with Web `evaluateQuantizedTrailingStop` (`bracket-math.ts`).
     */
    fun evaluateQuantizedTrailingStop(
        side: String,
        entryPrice: Double,
        highWaterPrice: Double,
        currentPrice: Double,
        currentStopPrice: Double,
        trailDistance: Double,
        activationDistance: Double,
        minStepIncrement: Double,
        tickSize: Double? = null,
    ): QuantizedTrailingStopResult {
        if (
            !entryPrice.isFinite() || !currentPrice.isFinite() ||
            !currentStopPrice.isFinite() || !trailDistance.isFinite() ||
            !minStepIncrement.isFinite() ||
            entryPrice <= 0.0 || currentPrice <= 0.0 || trailDistance <= 0.0 || minStepIncrement <= 0.0
        ) {
            return QuantizedTrailingStopResult(false, false, currentStopPrice, highWaterPrice, 0L)
        }
        val isLong = side.equals("buy", ignoreCase = true) || side.equals("long", ignoreCase = true)
        val baseHwm = if (highWaterPrice.isFinite() && highWaterPrice > 0.0) highWaterPrice else entryPrice
        val nextHwm = if (isLong) maxOf(baseHwm, currentPrice) else minOf(baseHwm, currentPrice)
        val safeAct = if (activationDistance.isFinite() && activationDistance > 0.0) activationDistance else 0.0
        val excursion = if (isLong) nextHwm - entryPrice else entryPrice - nextHwm
        if (excursion + 1e-9 < safeAct) {
            return QuantizedTrailingStopResult(false, false, currentStopPrice, nextHwm, 0L)
        }
        val rawCandidate = if (isLong) nextHwm - trailDistance else nextHwm + trailDistance
        val rawGain = if (isLong) rawCandidate - currentStopPrice else currentStopPrice - rawCandidate
        if (rawGain + 1e-9 < minStepIncrement) {
            return QuantizedTrailingStopResult(true, false, currentStopPrice, nextHwm, 0L)
        }
        val steps = floor(rawGain / minStepIncrement + 1e-9).toLong()
        var candidate = if (isLong) {
            currentStopPrice + steps.toDouble() * minStepIncrement
        } else {
            currentStopPrice - steps.toDouble() * minStepIncrement
        }
        if (tickSize != null && tickSize.isFinite() && tickSize > 0.0) {
            candidate = floor(candidate / tickSize + 0.5 + 1e-9) * tickSize
        }
        val validTighten = if (isLong) {
            candidate > currentStopPrice + 1e-9 && candidate < currentPrice - 1e-9
        } else {
            candidate < currentStopPrice - 1e-9 && candidate > currentPrice + 1e-9
        }
        return if (validTighten && steps > 0L) {
            QuantizedTrailingStopResult(true, true, candidate, nextHwm, steps)
        } else {
            QuantizedTrailingStopResult(true, false, currentStopPrice, nextHwm, 0L)
        }
    }

    fun computeConfluence(
        bars: List<MarketBar>,
        activePrice: Double,
        ema20Series: List<Double?>,
        ema50Series: List<Double?>,
        tvRating: String,
        tvRsi: Double?,
        equity: Double,
        riskPerTradePct: Double = 0.75,
        maxPositionNotionalUsd: Double = 20_000.0,
        enableRegimeFilter: Boolean = true,
        htfBias: String? = null,
        symbol: String = "",
        applyVolatilityScaling: Boolean = false,
    ): QuantConfluenceResult {
        val price = activePrice.coerceAtLeast(0.0001)
        val closes = bars.map { it.close }
        val rsi = tvRsi ?: IndicatorMath.rsi(closes, 14).lastOrNull() ?: SeedMarketData.computeRsi14(bars) ?: 50.0
        val ema20 = ema20Series.lastOrNull() ?: IndicatorMath.ema(closes, 20).lastOrNull() ?: price
        val ema50 = ema50Series.lastOrNull() ?: IndicatorMath.ema(closes, 50).lastOrNull() ?: price
        val (sup, res) = SeedMarketData.computeSupportResistance(bars, 40)

        val (_, _, macdHistSeries) = IndicatorMath.macd(closes, 12, 26, 9)
        val macdHist = macdHistSeries.lastOrNull() ?: 0.0

        val wilderAtr = IndicatorMath.atr(bars, 14).lastOrNull()
        val atr14 = wilderAtr ?: run {
            val trs = mutableListOf<Double>()
            for (i in 1 until bars.size) {
                val h = bars[i].high
                val l = bars[i].low
                val pc = bars[i - 1].close
                trs += maxOf(h - l, abs(h - pc), abs(l - pc))
            }
            if (trs.isNotEmpty()) trs.takeLast(14).average() else price * 0.01
        }
        val atrPct = ((atr14 / price) * 100.0).coerceIn(0.25, 4.0)
        val slPct = (atrPct * 1.5).coerceIn(0.5, 2.8)
        val tpPct = (slPct * 2.0).coerceIn(1.0, 5.6)

        val safeEquity = equity.coerceAtLeast(1_000.0)
        val safeRiskPct = if (riskPerTradePct.isFinite()) riskPerTradePct.coerceIn(0.1, 5.0) else 0.75
        val safeMaxPos = if (maxPositionNotionalUsd.isFinite()) maxPositionNotionalUsd.coerceIn(500.0, 100_000.0) else 20_000.0
        val riskBudget = safeEquity * (safeRiskPct / 100.0)
        val volScale = if (applyVolatilityScaling) {
            QuantRiskGuards.computeVolatilityScaleFactor(
                atrPct = atrPct,
                baselineAtrPct = QuantRiskGuards.resolveBaselineAtrPct(symbol),
            )
        } else 1.0
        val rawNotional = (riskBudget / (slPct / 100.0)) * volScale
        val maxCap = minOf(safeEquity * 0.25, safeMaxPos).coerceAtLeast(500.0)
        val steppedNotional = (rawNotional.coerceIn(500.0, maxCap) / 50.0).toInt() * 50.0

        var score = 0
        if (price > ema20 && ema20 > ema50) score += 28
        else if (price < ema20 && ema20 < ema50) score -= 28
        else if (price > ema20) score += 12
        else if (price < ema20) score -= 12

        when {
            rsi in 52.0..70.0 -> score += 20
            rsi in 30.0..48.0 -> score -= 20
            rsi > 74.0 -> score -= 8
            rsi < 26.0 -> score += 8
        }

        if (macdHist > 0.0) score += 16 else if (macdHist < 0.0) score -= 16

        when (tvRating.uppercase()) {
            "STRONG_BUY" -> score += 20
            "BUY" -> score += 12
            "SELL" -> score -= 12
            "STRONG_SELL" -> score -= 20
        }

        val range = (res - sup).coerceAtLeast(price * 0.002)
        val posInRange = ((price - sup) / range).coerceIn(0.0, 1.0)
        if (posInRange >= 0.85 && price > ema20) score += 10
        else if (posInRange <= 0.15 && price < ema20) score -= 10

        val adx14 = if (bars.size >= 28) IndicatorMath.adx(bars, 14, 14).first.lastOrNull() else null
        val er20 = if (bars.size >= 28) efficiencyRatio(closes, 20) else null
        val er28 = if (bars.size >= 29) efficiencyRatio(closes, 28) else null
        val effectiveEr = if (er20 != null && er28 != null) minOf(er20, er28) else er20
        val isChoppyRange = enableRegimeFilter && bars.size >= 28 && effectiveEr != null && (
            (adx14 != null && adx14 < 18.0 && effectiveEr < 0.25) || effectiveEr < 0.18
        )
        val isVolSpike = enableRegimeFilter && bars.size >= 28 && atrPct >= 2.8 && effectiveEr != null && effectiveEr < 0.28

        var htfAdjustedScore = score.coerceIn(-100, 100)
        var htfTag = ""
        val cleanHtf = htfBias?.lowercase()
        if (enableRegimeFilter && (cleanHtf == "long" || cleanHtf == "short") && htfAdjustedScore != 0) {
            val ltfLong = htfAdjustedScore > 0
            val aligned = (ltfLong && cleanHtf == "long") || (!ltfLong && cleanHtf == "short")
            if (aligned) {
                if (!isChoppyRange && !isVolSpike) {
                    htfAdjustedScore = (htfAdjustedScore + if (ltfLong) 12 else -12).coerceIn(-100, 100)
                    htfTag = " · HTF+"
                }
            } else {
                htfAdjustedScore = (htfAdjustedScore + if (ltfLong) -22 else 22).coerceIn(-100, 100)
                htfTag = " · HTF-"
            }
        }
        val rawClampedScore = htfAdjustedScore
        val regimeFactor = when {
            isVolSpike -> 0.50
            isChoppyRange -> 0.45
            else -> 1.0
        }
        val clampedScore = (rawClampedScore * regimeFactor).toInt().coerceIn(-100, 100)
        val entryThreshold = if (isChoppyRange || isVolSpike) 38 else 22
        val bias = when {
            clampedScore >= entryThreshold -> "long"
            clampedScore <= -entryThreshold -> "short"
            else -> "neutral"
        }
        val confidence = when (bias) {
            "neutral" -> (42 + abs(clampedScore) / 2).coerceIn(42, 54)
            else -> (55 + (abs(clampedScore) * 0.38).toInt()).coerceIn(60, 92)
        }
        val regimeTag = when {
            isVolSpike -> " · SPIKE"
            isChoppyRange -> " · CHOP"
            else -> ""
        }
        val breakdown =
            "Score ${if (clampedScore >= 0) "+$clampedScore" else "$clampedScore"}/100 · RSI ${formatPrice(rsi, 1)} · ATR ${formatPrice(atrPct, 2)}% · TV $tvRating$htfTag$regimeTag"
        return QuantConfluenceResult(
            bias = bias,
            confidence = confidence,
            score = clampedScore,
            rsi = rsi,
            macdHist = macdHist,
            atrPct = atrPct,
            slPct = slPct,
            tpPct = tpPct,
            notionalUsd = steppedNotional.coerceAtLeast(500.0),
            support = sup,
            resistance = res,
            breakdown = breakdown,
        )
    }
}
