package com.personalaibot.trading.ui.components

import com.personalaibot.trading.indicators.SubPaneModel
import com.personalaibot.trading.model.MarketBar
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Pure viewport-slice and Y-axis bounds helper extracted from `VelaChartHelpers.kt`
 * (Wave 108, Cycle 606) so both files stay comfortably below 390 lines.
 * Guarantees finite, non-empty, IOOB-free bounds across empty (0), sparse (< 5), and full (3,000+)
 * bar histories even under rapid pinch-zoom/pan or non-finite input values.
 */
object ChartViewportBoundsHelper {
    const val MIN_VISIBLE_BARS = 12
    const val MAX_VISIBLE_BARS = 240
    const val DEFAULT_VISIBLE_BARS = 52
    private const val MIN_SPAN = 1e-6

    data class ViewportSlice(
        val safeVisible: Int,
        val maxRightOffset: Int,
        val clampedRightOffset: Int,
        val startIdx: Int,
        val endIdx: Int,
    )

    data class PriceBounds(
        val priceHigh: Double,
        val priceLow: Double,
        val priceRange: Double,
    )

    data class SubPaneBounds(
        val lo: Double,
        val hi: Double,
        val span: Double,
        val latestValue: Double?,
    )

    fun computeSlice(
        totalBars: Int,
        visibleCount: Float,
        rightOffsetBars: Float,
    ): ViewportSlice {
        val total = totalBars.coerceAtLeast(0)
        val maxVis = max(MIN_VISIBLE_BARS, min(MAX_VISIBLE_BARS, total))
        val rawVis = if (visibleCount.isFinite()) visibleCount else DEFAULT_VISIBLE_BARS.toFloat()
        val safeVisible = rawVis.roundToInt().coerceIn(MIN_VISIBLE_BARS, maxVis)
        val maxRightOffset = max(0, total - safeVisible)
        val rawOffset = if (rightOffsetBars.isFinite()) rightOffsetBars else 0f
        val clampedRightOffset = rawOffset.roundToInt().coerceIn(0, maxRightOffset)
        val endIdx = (total - clampedRightOffset).coerceIn(0, total)
        val startIdx = (endIdx - safeVisible).coerceIn(0, endIdx)
        return ViewportSlice(
            safeVisible = safeVisible,
            maxRightOffset = maxRightOffset,
            clampedRightOffset = clampedRightOffset,
            startIdx = startIdx,
            endIdx = endIdx,
        )
    }

    fun computePriceBounds(
        visibleBars: List<MarketBar>,
        priceZoomScale: Float,
        pricePanRatio: Float,
    ): PriceBounds {
        var rawMax = Double.NEGATIVE_INFINITY
        var rawMin = Double.POSITIVE_INFINITY
        for (bar in visibleBars) {
            if (bar.high.isFinite() && bar.high > rawMax) rawMax = bar.high
            if (bar.low.isFinite() && bar.low < rawMin) rawMin = bar.low
            if (bar.close.isFinite()) {
                if (bar.close > rawMax) rawMax = bar.close
                if (bar.close < rawMin) rawMin = bar.close
            }
        }
        if (!rawMax.isFinite() || !rawMin.isFinite()) {
            rawMax = 100.0
            rawMin = 90.0
        } else if (rawMax < rawMin) {
            val tmp = rawMax
            rawMax = rawMin
            rawMin = tmp
        }
        val safeZoom = if (priceZoomScale.isFinite()) priceZoomScale.toDouble().coerceIn(0.22, 4.5) else 1.0
        val safePan = if (pricePanRatio.isFinite()) pricePanRatio.toDouble().coerceIn(-2.0, 2.0) else 0.0
        val baseSpan = max(MIN_SPAN, max((rawMax - rawMin) * 1.28, abs(rawMax) * 0.004))
        val midPrice = (rawMax + rawMin) / 2.0 + (baseSpan * safePan)
        val scaledSpan = max(MIN_SPAN, baseSpan * safeZoom)
        val priceHigh = midPrice + scaledSpan / 2.0
        val priceLow = midPrice - scaledSpan / 2.0
        val priceRange = max(MIN_SPAN, priceHigh - priceLow)
        return PriceBounds(
            priceHigh = if (priceHigh.isFinite()) priceHigh else 100.0,
            priceLow = if (priceLow.isFinite()) priceLow else 90.0,
            priceRange = if (priceRange.isFinite()) priceRange else 10.0,
        )
    }

    fun computeSubPaneBounds(
        pane: SubPaneModel,
        startIdx: Int,
        visibleCount: Int,
    ): SubPaneBounds {
        val safeStart = startIdx.coerceAtLeast(0)
        val safeCount = visibleCount.coerceAtLeast(0)
        var minV = Double.POSITIVE_INFINITY
        var maxV = Double.NEGATIVE_INFINITY
        for (s in pane.series) {
            val values = s.values
            if (values.isEmpty() || safeCount <= 0) continue
            val from = safeStart.coerceAtMost(values.size)
            val until = (safeStart.toLong() + safeCount.toLong()).coerceAtMost(values.size.toLong()).toInt()
            for (idx in from until until) {
                val v = values[idx] ?: continue
                if (!v.isFinite()) continue
                if (v < minV) minV = v
                if (v > maxV) maxV = v
            }
        }
        for (ref in pane.refLevels) {
            if (!ref.isFinite()) continue
            if (ref < minV) minV = ref
            if (ref > maxV) maxV = ref
        }
        if (!minV.isFinite() || !maxV.isFinite()) {
            minV = 0.0
            maxV = 100.0
        }
        val pad = max(0.5, abs(maxV - minV) * 0.12)
        val autoLo = minV - pad
        val autoHi = maxV + pad
        val fixedMin = pane.fixedMin?.takeIf { it.isFinite() }
        val fixedMax = pane.fixedMax?.takeIf { it.isFinite() }
        val lo: Double
        val hi: Double
        if (fixedMin != null && fixedMax != null && fixedMax > fixedMin) {
            lo = fixedMin
            hi = fixedMax
        } else {
            lo = fixedMin ?: autoLo
            val candidateHi = fixedMax ?: autoHi
            hi = if (candidateHi > lo + MIN_SPAN) candidateHi else lo + max(1.0, abs(lo) * 0.05)
        }
        val span = max(MIN_SPAN, hi - lo)
        val latest = pane.series.lastOrNull()?.values?.lastOrNull { it != null && it.isFinite() }
        return SubPaneBounds(lo = lo, hi = hi, span = span, latestValue = latest)
    }
}
