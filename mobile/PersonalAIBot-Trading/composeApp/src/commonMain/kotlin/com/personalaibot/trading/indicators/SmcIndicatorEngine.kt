package com.personalaibot.trading.indicators

import com.personalaibot.trading.model.MarketBar
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/** Extracted SMC, Price Action, Pivot Points, and VPVR computation engine (same package as IndicatorEngine). */
internal object SmcIndicatorEngine {
    internal fun computePivotPoints(bars: List<MarketBar>, out: MutableList<OverlayHLine>) {
        if (bars.size < 20) return
        val split = max(1, bars.size - 24)
        val prevSlice = bars.subList(max(0, split - 24), split)
        val pHigh = prevSlice.maxOf { it.high }
        val pLow = prevSlice.minOf { it.low }
        val pClose = prevSlice.last().close
        val p = (pHigh + pLow + pClose) / 3.0
        val range = pHigh - pLow
        val r1 = 2.0 * p - pLow
        val s1 = 2.0 * p - pHigh
        val r2 = p + range
        val s2 = p - range

        out += OverlayHLine("piv-p", split, -1, p, 0xFFFBBF24, "P", dashed = false, strokeWidthDp = 1.3f)
        out += OverlayHLine("piv-r1", split, -1, r1, 0xCCFF5252, "R1", dashed = true)
        out += OverlayHLine("piv-r2", split, -1, r2, 0x99FF5252, "R2", dashed = true)
        out += OverlayHLine("piv-s1", split, -1, s1, 0xCC00D69F, "S1", dashed = true)
        out += OverlayHLine("piv-s2", split, -1, s2, 0x9900D69F, "S2", dashed = true)
    }

    internal fun computeVpvr(bars: List<MarketBar>, rowCount: Int): List<VpvrBucket> {
        val window = bars.takeLast(min(80, bars.size))
        val hi = window.maxOfOrNull { it.high } ?: return emptyList()
        val lo = window.minOfOrNull { it.low } ?: return emptyList()
        if (hi <= lo) return emptyList()
        val step = (hi - lo) / rowCount
        val bullVols = DoubleArray(rowCount)
        val bearVols = DoubleArray(rowCount)
        for (b in window) {
            val mid = (b.high + b.low + b.close) / 3.0
            val idx = ((mid - lo) / step).toInt().coerceIn(0, rowCount - 1)
            val v = if (b.volume > 0.0) b.volume else 1.0
            if (b.close >= b.open) bullVols[idx] += v else bearVols[idx] += v
        }
        var pocIdx = 0
        var maxTotal = -1.0
        for (i in 0 until rowCount) {
            val tot = bullVols[i] + bearVols[i]
            if (tot > maxTotal) {
                maxTotal = tot
                pocIdx = i
            }
        }
        return List(rowCount) { i ->
            VpvrBucket(
                priceLow = lo + i * step,
                priceHigh = lo + (i + 1) * step,
                bullVolume = bullVols[i],
                bearVolume = bearVols[i],
                isPoc = i == pocIdx,
            )
        }
    }

    internal fun computeSmcStructure(
        bars: List<MarketBar>,
        hLines: MutableList<OverlayHLine>,
        markers: MutableList<OverlayMarker>,
    ) {
        val n = bars.size
        if (n < 15) return
        val left = 3
        val right = 3
        var lastSwingHigh = bars[0].high
        var lastSwingHighIdx = 0
        var lastSwingLow = bars[0].low
        var lastSwingLowIdx = 0
        var highBroken = false
        var lowBroken = false
        var trend = 0 // 1 bull, -1 bear

        val events = mutableListOf<OverlayHLine>()
        for (i in left until n) {
            val pIdx = i - right
            if (pIdx >= left) {
                var isHigh = true
                var isLow = true
                for (k in (pIdx - left)..(pIdx + right)) {
                    if (k == pIdx || k < 0 || k >= n) continue
                    if (bars[k].high > bars[pIdx].high) isHigh = false
                    if (bars[k].low < bars[pIdx].low) isLow = false
                }
                if (isHigh) {
                    lastSwingHigh = bars[pIdx].high
                    lastSwingHighIdx = pIdx
                    highBroken = false
                }
                if (isLow) {
                    lastSwingLow = bars[pIdx].low
                    lastSwingLowIdx = pIdx
                    lowBroken = false
                }
            }
            if (!highBroken && bars[i].close > lastSwingHigh && i > lastSwingHighIdx + 1) {
                val label = if (trend == -1) "CHoCH" else "BOS"
                trend = 1
                highBroken = true
                events += OverlayHLine("smc-h-$i", lastSwingHighIdx, i, lastSwingHigh, 0xFF00D69F, label, dashed = label == "CHoCH", strokeWidthDp = 1.4f)
            } else if (!lowBroken && bars[i].close < lastSwingLow && i > lastSwingLowIdx + 1) {
                val label = if (trend == 1) "CHoCH" else "BOS"
                trend = -1
                lowBroken = true
                events += OverlayHLine("smc-l-$i", lastSwingLowIdx, i, lastSwingLow, 0xFFFF5252, label, dashed = label == "CHoCH", strokeWidthDp = 1.4f)
            }
        }
        hLines += events.takeLast(8)
        // Strong/Weak Swing extremes
        val recent = bars.takeLast(min(40, n))
        val offset = n - recent.size
        var maxIdx = 0
        var minIdx = 0
        for (j in recent.indices) {
            if (recent[j].high > recent[maxIdx].high) maxIdx = j
            if (recent[j].low < recent[minIdx].low) minIdx = j
        }
        markers += OverlayMarker(offset + maxIdx, recent[maxIdx].high, true, if (trend == -1) "Strong H" else "Weak H", 0xFFFF5252)
        markers += OverlayMarker(offset + minIdx, recent[minIdx].low, false, if (trend == 1) "Strong L" else "Weak L", 0xFF00D69F)
    }

    internal fun computeSmcOrderBlocks(
        bars: List<MarketBar>,
        boxes: MutableList<OverlayBoxZone>,
    ) {
        val n = bars.size
        val atrVals = IndicatorMath.atr(bars, 14)
        val activeObs = mutableListOf<OverlayBoxZone>()
        for (i in 15 until n) {
            val a = atrVals[i] ?: continue
            val b = bars[i]
            val body = abs(b.close - b.open)
            if (body < a * 1.15) continue
            val isBullDisp = b.close > b.open
            // Look back up to 5 bars for last opposite-color candle
            var obIdx = -1
            for (k in (i - 1) downTo max(0, i - 5)) {
                val prev = bars[k]
                if (isBullDisp && prev.close < prev.open) { obIdx = k; break }
                if (!isBullDisp && prev.close > prev.open) { obIdx = k; break }
            }
            if (obIdx >= 0) {
                val obBar = bars[obIdx]
                val top = max(obBar.open, obBar.close)
                val bot = min(obBar.open, obBar.close)
                // Check if unmitigated by subsequent closes
                var mitigated = false
                for (m in (i + 1) until n) {
                    if (isBullDisp && bars[m].low < bot) { mitigated = true; break }
                    if (!isBullDisp && bars[m].high > top) { mitigated = true; break }
                }
                if (!mitigated) {
                    activeObs += OverlayBoxZone(
                        id = "ob-$obIdx",
                        startIndex = obIdx,
                        endIndex = -1,
                        topPrice = top,
                        bottomPrice = bot,
                        fillHex = if (isBullDisp) 0x2E00D69FL else 0x2EFF5252L,
                        borderHex = if (isBullDisp) 0xAA00D69F else 0xAAFF5252,
                        label = if (isBullDisp) "Bull OB" else "Bear OB",
                        labelColorHex = if (isBullDisp) 0xFF00E5A8 else 0xFFFF6B6B,
                    )
                }
            }
        }
        boxes += activeObs.takeLast(6)
    }

    internal fun computeSmcFvg(
        bars: List<MarketBar>,
        boxes: MutableList<OverlayBoxZone>,
    ) {
        val n = bars.size
        val atrVals = IndicatorMath.atr(bars, 14)
        val fvgs = mutableListOf<OverlayBoxZone>()
        for (i in 2 until n) {
            val a = atrVals[i] ?: 0.0
            val minGap = a * 0.2
            // Bullish FVG: low[i] > high[i-2]
            if (bars[i].low - bars[i - 2].high > minGap) {
                val top = bars[i].low
                val bot = bars[i - 2].high
                var filled = false
                for (m in (i + 1) until n) {
                    if (bars[m].low <= bot) { filled = true; break }
                }
                if (!filled) {
                    fvgs += OverlayBoxZone("fvg-b-$i", i - 1, -1, top, bot, 0x228B5CF6L, 0x88A78BFA, "FVG+", 0xFFC4B5FD)
                }
            }
            // Bearish FVG: high[i] < low[i-2]
            if (bars[i - 2].low - bars[i].high > minGap) {
                val top = bars[i - 2].low
                val bot = bars[i].high
                var filled = false
                for (m in (i + 1) until n) {
                    if (bars[m].high >= top) { filled = true; break }
                }
                if (!filled) {
                    fvgs += OverlayBoxZone("fvg-s-$i", i - 1, -1, top, bot, 0x22EC4899L, 0x88F472B6, "FVG-", 0xFFF9A8D4)
                }
            }
        }
        boxes += fvgs.takeLast(6)
    }

    internal fun computeSmcLiquidity(
        bars: List<MarketBar>,
        hLines: MutableList<OverlayHLine>,
        markers: MutableList<OverlayMarker>,
    ) {
        val n = bars.size
        if (n < 12) return
        val thresholdPct = 0.0018 // 0.18% tolerance for Equal Highs / Equal Lows
        val eqLines = mutableListOf<OverlayHLine>()
        val startScan = max(1, n - 55)
        for (i in startScan until (n - 2)) {
            val isPivotHigh = bars[i].high >= bars[i - 1].high && bars[i].high >= bars[i + 1].high
            val isPivotLow = bars[i].low <= bars[i - 1].low && bars[i].low <= bars[i + 1].low
            if (isPivotHigh) {
                for (j in (i + 2) until min(n - 1, i + 14)) {
                    val jPivot = bars[j].high >= bars[j - 1].high && bars[j].high >= bars[j + 1].high
                    if (jPivot && abs(bars[i].high - bars[j].high) / max(1e-6, bars[i].high) <= thresholdPct) {
                        val lvl = (bars[i].high + bars[j].high) / 2.0
                        val swept = (j + 1 until n).any { bars[it].high > lvl * 1.0005 }
                        if (!swept) {
                            eqLines += OverlayHLine("eqh-$j", i, -1, lvl, 0xCCFF5252, "EQH 🧲", dashed = true)
                        } else {
                            markers += OverlayMarker(j, lvl, true, "Sweep", 0xFFFF8A65)
                        }
                        break
                    }
                }
            }
            if (isPivotLow) {
                for (j in (i + 2) until min(n - 1, i + 14)) {
                    val jPivot = bars[j].low <= bars[j - 1].low && bars[j].low <= bars[j + 1].low
                    if (jPivot && abs(bars[i].low - bars[j].low) / max(1e-6, bars[i].low) <= thresholdPct) {
                        val lvl = (bars[i].low + bars[j].low) / 2.0
                        val swept = (j + 1 until n).any { bars[it].low < lvl * 0.9995 }
                        if (!swept) {
                            eqLines += OverlayHLine("eql-$j", i, -1, lvl, 0xCC00D69F, "EQL 🧲", dashed = true)
                        } else {
                            markers += OverlayMarker(j, lvl, false, "Sweep", 0xFF4ADE80)
                        }
                        break
                    }
                }
            }
        }
        hLines += eqLines.takeLast(6)
    }

    internal fun computeSmcPremiumDiscount(
        bars: List<MarketBar>,
        boxes: MutableList<OverlayBoxZone>,
        hLines: MutableList<OverlayHLine>,
    ) {
        val window = min(48, bars.size)
        val startIdx = bars.size - window
        val hi = bars.subList(startIdx, bars.size).maxOf { it.high }
        val lo = bars.subList(startIdx, bars.size).minOf { it.low }
        val eq = (hi + lo) / 2.0
        val premLow = hi - (hi - lo) * 0.25
        val discHigh = lo + (hi - lo) * 0.25
        boxes += OverlayBoxZone("pd-prem", startIdx, -1, hi, premLow, 0x18FF5252L, 0x55FF5252L, "PREMIUM", 0xFFFF8A80)
        boxes += OverlayBoxZone("pd-disc", startIdx, -1, discHigh, lo, 0x1800D69FL, 0x5500D69FL, "DISCOUNT", 0xFF69F0AE)
        hLines += OverlayHLine("pd-eq", startIdx, -1, eq, 0x9994A3B8, "EQ 50%", dashed = true, strokeWidthDp = 1.0f)
    }

    /** Delegated to [SmcMtfAndPriceAction] (Wave 94, Cycle 533). */
    internal fun computeSmcMtfV156(
        bars: List<MarketBar>,
        boxes: MutableList<OverlayBoxZone>,
        hLines: MutableList<OverlayHLine>,
        markers: MutableList<OverlayMarker>,
    ) = SmcMtfAndPriceAction.computeSmcMtfV156(bars, boxes, hLines, markers)

    /** Delegated to [SmcMtfAndPriceAction] (Wave 94, Cycle 533). */
    internal fun computePriceActionPatterns(
        bars: List<MarketBar>,
        markers: MutableList<OverlayMarker>,
        lookbackSwing: Int = 10,
        maxMarkers: Int = 24,
    ) = SmcMtfAndPriceAction.computePriceActionPatterns(bars, markers, lookbackSwing, maxMarkers)

    internal fun aggregateBars(bars: List<MarketBar>, factor: Int): List<MarketBar> {
        if (factor <= 1) return bars
        val out = mutableListOf<MarketBar>()
        var i = 0
        while (i < bars.size) {
            val end = min(bars.size, i + factor)
            val slice = bars.subList(i, end)
            out += MarketBar(
                time = slice.first().time,
                open = slice.first().open,
                high = slice.maxOf { it.high },
                low = slice.minOf { it.low },
                close = slice.last().close,
                volume = slice.sumOf { it.volume },
            )
            i = end
        }
        return out
    }
}
