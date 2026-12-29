package com.personalaibot.trading.indicators

import com.personalaibot.trading.model.MarketBar
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/**
 * Extracted SMC Multi-TF V15.6 Wall Engine & Price Action Patterns helper.
 * Extracted from [SmcIndicatorEngine] (Wave 94, Cycle 533) — strict acyclic DAG, zero caller changes.
 */
internal object SmcMtfAndPriceAction {

    /**
     * Faithful On-Device Mobile Port of © skyliner_jojo's
     * **SMC & Multi-TF Order Blocks Sweeps V15.6**:
     *  - Synthesizes 3 higher-TF aggregations (1x Chart, 3x MTF, 6x HTF) on-device
     *  - Detects unmitigated OB Walls (with WSS displacement score clamped 0.3..2.0)
     *  - Detects unswept Liquidity Walls (1-bar fractal EQH/EQL + swing liquidity, merged via ATR tolerance 0.15x)
     *  - Scores Approach Pressure (APS) and NetBias = (weight / 2.7) / APS
     *  - Applies V15.0 validated rule: Break Magnet requires NetBias > 4.4 AND weight >= 6.0 on OB Walls ONLY.
     */
    fun computeSmcMtfV156(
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
            val aggBars = SmcIndicatorEngine.aggregateBars(bars, factor)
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

        // Structure BOS/CHoCH first so OB & Liquidity Wall labels get right-edge priority
        SmcIndicatorEngine.computeSmcStructure(bars, hLines, markers)

        // Emit top OB Walls with V15.0 Break Magnet gate (NetBias > 4.4 && weight >= 6.0)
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

        // Emit top Liquidity Walls (verdict withheld on Liquidity per V14.3)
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

    fun computePriceActionPatterns(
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
}
