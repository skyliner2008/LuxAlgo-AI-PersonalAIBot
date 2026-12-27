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

    /**
     * Faithful On-Device Mobile Port of © skyliner_jojo's
     * **SMC & Multi-TF Order Blocks Sweeps V15.6**:
     *  - Synthesizes 3 higher-TF aggregations (1x Chart, 3x MTF, 6x HTF) on-device
     *  - Detects unmitigated 🧱 OB Walls (with WSS displacement score clamped 0.3..2.0)
     *  - Detects unswept 🧲 Liquidity Walls (1-bar fractal EQH/EQL + swing liquidity, merged via ATR tolerance 0.15x)
     *  - Scores Approach Pressure (APS) and NetBias = (weight / 2.7) / APS
     *  - Applies V15.0 validated rule: 🎯 Break Magnet requires NetBias > 4.4 AND weight >= 6.0 (⭐4+) on OB Walls ONLY;
     *    ⭐4+ carries ⚠ warning; Liquidity Walls withhold 🎯 per V14.3 measurement.
     */
    internal fun computeSmcMtfV156(
        bars: List<MarketBar>,
        boxes: MutableList<OverlayBoxZone>,
        hLines: MutableList<OverlayHLine>,
        markers: MutableList<OverlayMarker>,
    ) {
        val n = bars.size
        if (n < 24) return
        val atrList = IndicatorMath.atr(bars, 14)
        val currentAtr = atrList.lastOrNull() ?: max(1e-4, (bars.last().high - bars.last().low))

        // Approach Pressure Score (APS): 5-bar momentum relative to ATR
        val mom5 = abs(bars.last().close - bars[max(0, n - 6)].close)
        val lastRange = max(1e-6, bars.last().high - bars.last().low)
        val aps = ((mom5 / max(1e-6, currentAtr * 2.2)) * 0.65 + (lastRange / max(1e-6, currentAtr)) * 0.35)
            .coerceIn(0.35, 3.0)

        data class RawWall(
            val isBull: Boolean,
            val top: Double,
            val bottom: Double,
            val startIdx: Int,
            val tfLabel: String,
            val weight: Double,
            val isOb: Boolean,
        )

        val rawObs = mutableListOf<RawWall>()
        val rawLiqs = mutableListOf<RawWall>()

        // Aggregate helper (1x = Chart, 3x = MTF, 6x = HTF)
        val tfConfigs = listOf(
            Triple(1, "LTF", 1.2),
            Triple(3, "MTF", 2.2),
            Triple(6, "HTF", 3.4),
        )

        for ((factor, tfTag, baseWeight) in tfConfigs) {
            val aggBars = aggregateBars(bars, factor)
            val aggAtr = IndicatorMath.atr(aggBars, min(14, max(4, aggBars.size / 3)))
            val m = aggBars.size
            for (i in 4 until m) {
                val a = aggAtr[i] ?: currentAtr
                val b = aggBars[i]
                val disp = abs(b.close - b.open)
                // OB detection (last opposite candle before >= 1.2x ATR breakout)
                if (disp >= a * 1.2) {
                    val isBull = b.close > b.open
                    var k = i - 1
                    while (k >= max(0, i - 3)) {
                        val prev = aggBars[k]
                        val opposite = if (isBull) prev.close < prev.open else prev.close > prev.open
                        if (opposite) {
                            val top = max(prev.open, prev.close)
                            val bot = min(prev.open, prev.close)
                            val origStart = (k * factor).coerceIn(0, n - 1)
                            val mitigated = ((origStart + factor) until n).any { idx ->
                                if (isBull) bars[idx].low < bot else bars[idx].high > top
                            }
                            if (!mitigated) {
                                val wss = (disp / max(1e-6, a)).coerceIn(0.3, 2.0)
                                rawObs += RawWall(isBull, top, bot, origStart, tfTag, baseWeight * wss, isOb = true)
                            }
                            break
                        }
                        k--
                    }
                }
                // 1-bar fractal swing liquidity
                if (i in 2 until (m - 1)) {
                    val isPh = aggBars[i].high >= aggBars[i - 1].high && aggBars[i].high >= aggBars[i + 1].high
                    val isPl = aggBars[i].low <= aggBars[i - 1].low && aggBars[i].low <= aggBars[i + 1].low
                    val origIdx = (i * factor).coerceIn(0, n - 1)
                    if (isPh) {
                        val lvl = aggBars[i].high
                        val swept = ((origIdx + factor) until n).any { bars[it].high > lvl }
                        if (!swept) rawLiqs += RawWall(false, lvl, lvl, origIdx, tfTag, baseWeight, isOb = false)
                    }
                    if (isPl) {
                        val lvl = aggBars[i].low
                        val swept = ((origIdx + factor) until n).any { bars[it].low < lvl }
                        if (!swept) rawLiqs += RawWall(true, lvl, lvl, origIdx, tfTag, baseWeight, isOb = false)
                    }
                }
            }
        }

        // Cluster merge nearby walls within ATR tolerance (V15.3/V15.5)
        val mergeTol = max(currentAtr * 0.45, bars.last().close * 0.0008)

        fun mergeWalls(raw: List<RawWall>): List<RawWall> {
            val merged = mutableListOf<RawWall>()
            for (w in raw) {
                val midW = (w.top + w.bottom) / 2.0
                val matchIdx = merged.indexOfFirst { m ->
                    m.isBull == w.isBull && abs((m.top + m.bottom) / 2.0 - midW) <= mergeTol
                }
                if (matchIdx >= 0) {
                    val cur = merged[matchIdx]
                    val combinedTf = if (w.tfLabel in cur.tfLabel) cur.tfLabel else "${cur.tfLabel}+${w.tfLabel}"
                    merged[matchIdx] = cur.copy(
                        top = max(cur.top, w.top),
                        bottom = min(cur.bottom, w.bottom),
                        startIdx = min(cur.startIdx, w.startIdx),
                        tfLabel = combinedTf,
                        weight = cur.weight + w.weight,
                    )
                } else {
                    merged += w
                }
            }
            return merged.sortedByDescending { it.weight }
        }

        fun starsLabel(weight: Double): String = when {
            weight >= 9.0 -> "⭐5⚠"
            weight >= 6.0 -> "⭐4⚠"
            weight >= 4.0 -> "★★★"
            weight >= 2.0 -> "★★"
            else -> "★"
        }

        // Structure BOS/CHoCH first so 🧱 OB & 🧲 Liquidity Wall labels get right-edge priority
        computeSmcStructure(bars, hLines, markers)

        // Emit top 🧱 OB Walls with V15.0 🎯 Break Magnet gate (NetBias > 4.4 && weight >= 6.0)
        val mergedObs = mergeWalls(rawObs).take(5)
        for ((idx, ob) in mergedObs.withIndex()) {
            val netBias = (ob.weight / 2.7) / aps
            val isTarget = netBias >= 4.4 && ob.weight >= 6.0
            val stars = starsLabel(ob.weight)
            val tag = buildString {
                append("🧱 ")
                append(ob.tfLabel)
                append(" ")
                append(stars)
                if (isTarget) append(" 🎯")
            }
            val fillHex = when {
                isTarget -> 0x38F59E0BL
                ob.isBull -> 0x3000D69FL
                else -> 0x30FF5252L
            }
            val borderHex = when {
                isTarget -> 0xFFF59E0B
                ob.isBull -> 0xCC00D69F
                else -> 0xCCFF5252
            }
            boxes += OverlayBoxZone(
                id = "v156-ob-$idx",
                startIndex = max(ob.startIdx, n - 45),
                endIndex = -1,
                topPrice = ob.top,
                bottomPrice = ob.bottom,
                fillHex = fillHex,
                borderHex = borderHex,
                label = tag,
                labelColorHex = if (isTarget) 0xFFFDE047 else if (ob.isBull) 0xFF6EE7B7 else 0xFFFCA5A5,
            )
        }

        // Emit top 🧲 Liquidity Walls (verdict withheld on Liquidity per V14.3)
        val mergedLiqs = mergeWalls(rawLiqs).take(5)
        for ((idx, lq) in mergedLiqs.withIndex()) {
            val stars = starsLabel(lq.weight)
            hLines += OverlayHLine(
                id = "v156-lq-$idx",
                startIndex = max(lq.startIdx, n - 45),
                endIndex = -1,
                price = (lq.top + lq.bottom) / 2.0,
                colorHex = if (lq.isBull) 0xCC22D3EE else 0xCCF43F5E,
                label = "🧲 ${lq.tfLabel} $stars",
                dashed = true,
                strokeWidthDp = if (lq.weight >= 6.0) 1.6f else 1.1f,
            )
        }
    }

    internal fun computePriceActionPatterns(
        bars: List<MarketBar>,
        markers: MutableList<OverlayMarker>,
        lookbackSwing: Int = 10,
        maxMarkers: Int = 24,
    ) {
        val n = bars.size
        if (n < 2 || maxMarkers <= 0) return

        fun isValidBar(b: MarketBar): Boolean =
            b.open.isFinite() && b.high.isFinite() && b.low.isFinite() && b.close.isFinite() && b.high > b.low

        val found = mutableListOf<OverlayMarker>()
        for (i in 1 until n) {
            val cur = bars[i]
            if (!isValidBar(cur)) continue
            val range = cur.high - cur.low
            if (range <= 1e-8) continue

            val bodyTop = max(cur.open, cur.close)
            val bodyBot = min(cur.open, cur.close)
            val body = bodyTop - bodyBot
            val upperWick = cur.high - bodyTop
            val lowerWick = bodyBot - cur.low

            // Priority 1: Liquidity Sweep (wick pierces prior lookbackSwing extreme, closes back inside)
            if (lookbackSwing > 0 && i >= lookbackSwing) {
                var priorHigh = Double.NEGATIVE_INFINITY
                var priorLow = Double.POSITIVE_INFINITY
                var validPrior = 0
                for (k in (i - lookbackSwing) until i) {
                    val pk = bars[k]
                    if (!pk.high.isFinite() || !pk.low.isFinite()) continue
                    if (pk.high > priorHigh) priorHigh = pk.high
                    if (pk.low < priorLow) priorLow = pk.low
                    validPrior++
                }
                if (validPrior >= min(lookbackSwing, 3)) {
                    val bullSweep = cur.low < priorLow && cur.close > priorLow && lowerWick >= range * 0.30
                    val bearSweep = cur.high > priorHigh && cur.close < priorHigh && upperWick >= range * 0.30
                    if (bullSweep && (!bearSweep || lowerWick >= upperWick)) {
                        found += OverlayMarker(i, cur.low, isAbove = false, text = "SW↑", colorHex = 0xFF22D3EE)
                        continue
                    }
                    if (bearSweep) {
                        found += OverlayMarker(i, cur.high, isAbove = true, text = "SW↓", colorHex = 0xFFF59E0B)
                        continue
                    }
                }
            }

            // Priority 2: Bullish / Bearish Engulfing
            val prev = bars[i - 1]
            if (isValidBar(prev)) {
                val prevTop = max(prev.open, prev.close)
                val prevBot = min(prev.open, prev.close)
                val prevBody = prevTop - prevBot
                if (prevBody > 1e-8 && body >= range * 0.50 && body >= prevBody * 1.05) {
                    val bullEngulf = prev.close < prev.open && cur.close > cur.open && bodyBot <= prevBot && bodyTop >= prevTop
                    val bearEngulf = prev.close > prev.open && cur.close < cur.open && bodyBot <= prevBot && bodyTop >= prevTop
                    if (bullEngulf) {
                        found += OverlayMarker(i, cur.low, isAbove = false, text = "EG↑", colorHex = 0xFF00D69F)
                        continue
                    }
                    if (bearEngulf) {
                        found += OverlayMarker(i, cur.high, isAbove = true, text = "EG↓", colorHex = 0xFFFF5252)
                        continue
                    }
                }
            }

            // Priority 3: Pin-Bar (Hammer / Shooting Star)
            val effBody = max(body, range * 0.05)
            val bullPin = lowerWick >= effBody * 2.0 && upperWick <= range * 0.25 && bodyBot >= cur.low + range * 0.60
            val bearPin = upperWick >= effBody * 2.0 && lowerWick <= range * 0.25 && bodyTop <= cur.high - range * 0.60
            if (bullPin) {
                found += OverlayMarker(i, cur.low, isAbove = false, text = "PN↑", colorHex = 0xFF4ADE80)
            } else if (bearPin) {
                found += OverlayMarker(i, cur.high, isAbove = true, text = "PN↓", colorHex = 0xFFFB7185)
            }
        }
        markers += found.takeLast(maxMarkers)
    }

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
