package com.personalaibot.trading.ui.components

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import com.personalaibot.trading.indicators.ChartIndicatorBundle
import com.personalaibot.trading.model.MarketBar
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/**
 * Zero-allocation overlay draw pass (VPVR, bands/clouds, zone boxes, horizontal lines,
 * and overlay series/SAR dots) extracted from `VelaChartSubPanes.kt` (Wave 137, Cycle 751).
 */
internal fun DrawScope.drawVelaOverlays(
    visibleBars: List<MarketBar>,
    startIdx: Int,
    indicatorBundle: ChartIndicatorBundle,
    vpvrMaxVol: Double,
    stepX: Float,
    w: Float,
    h: Float,
    priceToY: (Double) -> Float,
    barIdxToX: (Int) -> Float,
    scratchPath: Path,
    scratchFillPath: Path,
    bandScratch: BandScratchBuffer,
) {
    // 1. VPVR (Right-Edge Horizontal Volume Profile)
    if (indicatorBundle.vpvrBuckets.isNotEmpty()) {
        val maxBarW = w * 0.24f
        for (bucket in indicatorBundle.vpvrBuckets) {
            val yTop = priceToY(bucket.priceHigh)
            val yBot = priceToY(bucket.priceLow)
            if (yBot < 0f || yTop > h) continue
            val rowH = max(2f, abs(yBot - yTop) - 1f)
            val totalW = (((bucket.bullVolume + bucket.bearVolume) / max(1e-6, vpvrMaxVol)) * maxBarW).toFloat()
            val bullFrac = (bucket.bullVolume / max(1e-6, bucket.bullVolume + bucket.bearVolume)).toFloat()
            val bullW = totalW * bullFrac
            val bearW = totalW - bullW
            if (bullW > 0.5f) {
                drawRect(
                    color = ChartDrawCache.VPVR_BULL_COLOR,
                    topLeft = Offset(w - totalW, min(yTop, yBot)),
                    size = Size(bullW, rowH),
                )
            }
            if (bearW > 0.5f) {
                drawRect(
                    color = ChartDrawCache.VPVR_BEAR_COLOR,
                    topLeft = Offset(w - bearW, min(yTop, yBot)),
                    size = Size(bearW, rowH),
                )
            }
            if (bucket.isPoc) {
                val pocY = (yTop + yBot) / 2f
                drawLine(
                    color = ChartDrawCache.VPVR_POC_COLOR,
                    start = Offset(w * 0.35f, pocY),
                    end = Offset(w, pocY),
                    strokeWidth = 1.5f,
                    pathEffect = ChartDrawCache.DASH_POC,
                )
            }
        }
    }

    // 2. Shaded Bands & Clouds (Bollinger, Keltner, Donchian, VWAP, Ichimoku Kumo)
    for (band in indicatorBundle.bands) {
        if (band.bearFillHex == null) {
            bandScratch.ensure(visibleBars.size)
            scratchFillPath.reset()
            var lowerCount = 0
            var started = false
            for (i in visibleBars.indices) {
                val g = startIdx + i
                val u = band.upper.getOrNull(g)
                val l = band.lower.getOrNull(g)
                if (u == null || l == null || !u.isFinite() || !l.isFinite()) continue
                val x = i * stepX + stepX * 0.5f
                if (!started) {
                    scratchFillPath.moveTo(x, priceToY(u))
                    started = true
                } else {
                    scratchFillPath.lineTo(x, priceToY(u))
                }
                bandScratch.xs[lowerCount] = x
                bandScratch.ys[lowerCount] = priceToY(l)
                lowerCount++
            }
            if (started && lowerCount >= 2) {
                for (k in lowerCount - 1 downTo 0) {
                    scratchFillPath.lineTo(bandScratch.xs[k], bandScratch.ys[k])
                }
                scratchFillPath.close()
                drawPath(scratchFillPath, color = Color(band.fillHex))
            }
        } else {
            // Segment-by-segment bull/bear cloud fill (Ichimoku Kumo)
            val bullColor = Color(band.fillHex)
            val bearColor = Color(band.bearFillHex)
            for (i in 0 until visibleBars.lastIndex) {
                val g0 = startIdx + i
                val g1 = g0 + 1
                val u0 = band.upper.getOrNull(g0) ?: continue
                val l0 = band.lower.getOrNull(g0) ?: continue
                val u1 = band.upper.getOrNull(g1) ?: continue
                val l1 = band.lower.getOrNull(g1) ?: continue
                if (!u0.isFinite() || !l0.isFinite() || !u1.isFinite() || !l1.isFinite()) continue
                val x0 = i * stepX + stepX * 0.5f
                val x1 = (i + 1) * stepX + stepX * 0.5f
                scratchPath.reset()
                scratchPath.moveTo(x0, priceToY(u0))
                scratchPath.lineTo(x1, priceToY(u1))
                scratchPath.lineTo(x1, priceToY(l1))
                scratchPath.lineTo(x0, priceToY(l0))
                scratchPath.close()
                drawPath(scratchPath, color = if ((u0 + u1) >= (l0 + l1)) bullColor else bearColor)
            }
        }
    }

    // 3. Zone Boxes (Order Blocks, FVG, Premium/Discount, SMC MTF OB Walls V15.6)
    for (box in indicatorBundle.boxes) {
        if (!box.topPrice.isFinite() || !box.bottomPrice.isFinite()) continue
        val span = ChartViewportSpanHelper.clipHorizontalSpan(
            rawStartX = barIdxToX(box.startIndex),
            rawEndX = if (box.endIndex < 0) null else barIdxToX(box.endIndex),
            canvasWidth = w,
            minWidth = 6f,
        ) ?: continue
        val topY = priceToY(box.topPrice)
        val botY = priceToY(box.bottomPrice)
        val minY = min(topY, botY)
        val maxY = max(topY, botY)
        if (maxY < -10f || minY > h + 10f) continue
        val yStart = minY.coerceIn(0f, h)
        val yEnd = maxY.coerceIn(0f, h)
        val boxH = max(3f, yEnd - yStart)
        val boxW = max(1f, span.right - span.left)
        drawRect(
            color = Color(box.fillHex),
            topLeft = Offset(span.left, yStart),
            size = Size(boxW, boxH),
        )
        drawRect(
            color = Color(box.borderHex),
            topLeft = Offset(span.left, yStart),
            size = Size(boxW, boxH),
            style = ChartDrawCache.STROKE_BOX_BORDER,
        )
    }

    // 4. Horizontal Lines (BOS, CHoCH, Liquidity Walls, Pivots, Equilibrium)
    for (hl in indicatorBundle.hLines) {
        if (!hl.price.isFinite()) continue
        val y = priceToY(hl.price)
        if (y < 0f || y > h) continue
        val span = ChartViewportSpanHelper.clipHorizontalSpan(
            rawStartX = barIdxToX(hl.startIndex),
            rawEndX = if (hl.endIndex < 0) null else barIdxToX(hl.endIndex),
            canvasWidth = w,
            minWidth = 4f,
        ) ?: continue
        drawLine(
            color = Color(hl.colorHex),
            start = Offset(span.left, y),
            end = Offset(span.right, y),
            strokeWidth = hl.strokeWidthDp * 1.2f,
            pathEffect = if (hl.dashed) ChartDrawCache.DASH_HLINE else null,
        )
    }

    // 5. Overlay Lines & Parabolic SAR Dots
    for (series in indicatorBundle.lines) {
        if (series.isDots) {
            for (i in visibleBars.indices) {
                val g = startIdx + i
                val v = series.values.getOrNull(g)
                if (v == null || !v.isFinite()) continue
                val x = i * stepX + stepX * 0.5f
                val y = priceToY(v)
                val col = Color(series.perBarColors?.getOrNull(g) ?: series.colorHex)
                drawCircle(color = col, radius = max(2.2f, min(4.2f, stepX * 0.22f)), center = Offset(x, y))
            }
        } else {
            scratchPath.reset()
            var started = false
            for (i in visibleBars.indices) {
                val v = series.values.getOrNull(startIdx + i)
                if (v == null || !v.isFinite()) {
                    started = false
                    continue
                }
                val x = i * stepX + stepX * 0.5f
                val y = priceToY(v)
                if (!started) {
                    scratchPath.moveTo(x, y)
                    started = true
                } else {
                    scratchPath.lineTo(x, y)
                }
            }
            drawPath(
                path = scratchPath,
                color = Color(series.colorHex),
                style = Stroke(
                    width = series.strokeWidthDp * 1.35f,
                    pathEffect = if (series.dashed) ChartDrawCache.DASH_SERIES else null,
                ),
            )
        }
    }
}
