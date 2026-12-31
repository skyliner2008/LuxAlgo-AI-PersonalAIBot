package com.personalaibot.trading.ui.components

import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import com.personalaibot.trading.indicators.ChartIndicatorBundle
import com.personalaibot.trading.model.ChartStyle
import com.personalaibot.trading.model.DecisionMark
import com.personalaibot.trading.model.MarketBar
import com.personalaibot.trading.model.PriceAlertItem
import com.personalaibot.trading.theme.VelaColors
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min

/** Zero-allocation main plot draw pass reusing caller-owned scratch Paths & BandScratchBuffer. */
internal fun DrawScope.drawVelaMainPlot(
    visibleBars: List<MarketBar>,
    startIdx: Int,
    chartStyle: ChartStyle,
    indicatorBundle: ChartIndicatorBundle,
    decisionMarks: List<DecisionMark>,
    showOverlays: Boolean,
    priceHigh: Double,
    priceRange: Double,
    livePrice: Double,
    isLiveBull: Boolean,
    drawableAlerts: List<PriceAlertItem>,
    positionLines: List<PositionChartLine>,
    vpvrMaxVol: Double,
    crosshairIndex: Int?,
    crosshairPrice: Double?,
    scratchPath: Path,
    scratchFillPath: Path,
    bandScratch: BandScratchBuffer,
) {
    val w = size.width
    val h = size.height
    if (visibleBars.isEmpty() || w <= 0f || h <= 0f) return

    fun priceToY(p: Double): Float {
        if (!p.isFinite()) return h * 0.5f
        val frac = ((priceHigh - p) / priceRange).toFloat().coerceIn(-0.4f, 1.4f)
        return frac * h
    }

    // Subtle dark gridlines
    val hGrid = 8
    for (i in 0..hGrid) {
        val y = h * (i.toFloat() / hGrid)
        drawLine(color = ChartDrawCache.GRID_COLOR, start = Offset(0f, y), end = Offset(w, y), strokeWidth = 1f)
    }
    val vGrid = 4
    for (i in 1 until vGrid) {
        val x = w * (i.toFloat() / vGrid)
        drawLine(color = ChartDrawCache.GRID_COLOR, start = Offset(x, 0f), end = Offset(x, h), strokeWidth = 1f)
    }

    val plotW = w * 0.92f
    val stepX = plotW / max(1, visibleBars.size)
    val bodyW = max(2.2f, stepX * 0.64f)

    fun barIdxToX(globalIdx: Int): Float {
        val local = globalIdx - startIdx
        return local * stepX + stepX * 0.5f
    }

    // 1–5. Overlays (VPVR, bands/clouds, zone boxes, horizontal lines, overlay series/SAR dots)
    if (showOverlays) {
        drawVelaOverlays(
            visibleBars = visibleBars,
            startIdx = startIdx,
            indicatorBundle = indicatorBundle,
            vpvrMaxVol = vpvrMaxVol,
            stepX = stepX,
            w = w,
            h = h,
            priceToY = ::priceToY,
            barIdxToX = ::barIdxToX,
            scratchPath = scratchPath,
            scratchFillPath = scratchFillPath,
            bandScratch = bandScratch,
        )
    }

    // 6. Render Selected Chart Style (All 6 Types!)
    when (chartStyle) {
        ChartStyle.LINE, ChartStyle.AREA -> {
            scratchPath.reset()
            var firstX = 0f
            var lastX = 0f
            for (i in visibleBars.indices) {
                val x = i * stepX + stepX * 0.5f
                val y = priceToY(visibleBars[i].close)
                if (i == 0) {
                    firstX = x
                    scratchPath.moveTo(x, y)
                } else {
                    scratchPath.lineTo(x, y)
                }
                lastX = x
            }
            if (chartStyle == ChartStyle.AREA && visibleBars.size >= 2) {
                scratchFillPath.reset()
                scratchFillPath.addPath(scratchPath)
                scratchFillPath.lineTo(lastX, h)
                scratchFillPath.lineTo(firstX, h)
                scratchFillPath.close()
                drawPath(
                    path = scratchFillPath,
                    brush = ChartDrawCache.AREA_FILL_BRUSH,
                )
            }
            drawPath(scratchPath, color = VelaColors.AccentCyan, style = ChartDrawCache.STROKE_AREA_LINE)
        }

        ChartStyle.BARS -> {
            val tickW = max(3f, bodyW * 0.55f)
            val strokeW = max(1.6f, bodyW * 0.22f)
            for (i in visibleBars.indices) {
                val bar = visibleBars[i]
                val cx = i * stepX + stepX * 0.5f
                val cColor = if (bar.close >= bar.open) VelaColors.BullGreen else VelaColors.BearRed
                val highY = priceToY(bar.high)
                val lowY = priceToY(bar.low)
                val openY = priceToY(bar.open)
                val closeY = priceToY(bar.close)
                drawLine(cColor, Offset(cx, highY), Offset(cx, lowY), strokeWidth = strokeW)
                drawLine(cColor, Offset(cx - tickW, openY), Offset(cx, openY), strokeWidth = strokeW)
                drawLine(cColor, Offset(cx, closeY), Offset(cx + tickW, closeY), strokeWidth = strokeW)
            }
        }

        ChartStyle.CANDLES, ChartStyle.HOLLOW_CANDLES, ChartStyle.HEIKIN_ASHI -> {
            for (i in visibleBars.indices) {
                val bar = visibleBars[i]
                val cx = i * stepX + stepX * 0.5f
                val bull = bar.close >= bar.open
                val cColor = if (bull) VelaColors.BullGreen else VelaColors.BearRed
                val highY = priceToY(bar.high)
                val lowY = priceToY(bar.low)
                val openY = priceToY(bar.open)
                val closeY = priceToY(bar.close)
                val topY = min(openY, closeY)
                val bodyH = max(1.8f, abs(closeY - openY))

                if (chartStyle == ChartStyle.HOLLOW_CANDLES && bull) {
                    drawLine(cColor, Offset(cx, highY), Offset(cx, topY), strokeWidth = max(1.2f, bodyW * 0.20f))
                    drawLine(cColor, Offset(cx, topY + bodyH), Offset(cx, lowY), strokeWidth = max(1.2f, bodyW * 0.20f))
                    drawRect(
                        color = cColor,
                        topLeft = Offset(cx - bodyW * 0.5f, topY),
                        size = Size(bodyW, bodyH),
                        style = Stroke(width = max(1.5f, bodyW * 0.16f)),
                    )
                } else {
                    drawLine(cColor, Offset(cx, highY), Offset(cx, lowY), strokeWidth = max(1.2f, bodyW * 0.20f))
                    drawRect(
                        color = cColor,
                        topLeft = Offset(cx - bodyW * 0.5f, topY),
                        size = Size(bodyW, bodyH),
                    )
                }
            }
        }
    }

    // 7. Indicator Signal Markers & Decision Marks
    if (showOverlays) {
        for (mk in indicatorBundle.markers) {
            val local = mk.barIndex - startIdx
            if (local !in visibleBars.indices) continue
            val cx = local * stepX + stepX * 0.5f
            val y = priceToY(mk.price)
            val color = Color(mk.colorHex)
            when {
                mk.text == "SW↑" || mk.text == "SW↓" -> {
                    val cy = if (mk.isAbove) y - 10f else y + 10f
                    scratchPath.reset()
                    scratchPath.moveTo(cx, cy - 6f)
                    scratchPath.lineTo(cx + 5.5f, cy)
                    scratchPath.lineTo(cx, cy + 6f)
                    scratchPath.lineTo(cx - 5.5f, cy)
                    scratchPath.close()
                    drawPath(scratchPath, color = color)
                }
                mk.text in PA_PATTERN_LABELS -> {
                    scratchPath.reset()
                    if (mk.isAbove) {
                        scratchPath.moveTo(cx, y - 6f)
                        scratchPath.lineTo(cx - 5.2f, y - 15f)
                        scratchPath.lineTo(cx + 5.2f, y - 15f)
                    } else {
                        scratchPath.moveTo(cx, y + 6f)
                        scratchPath.lineTo(cx - 5.2f, y + 15f)
                        scratchPath.lineTo(cx + 5.2f, y + 15f)
                    }
                    scratchPath.close()
                    drawPath(scratchPath, color = color)
                }
                else -> drawCircle(color, radius = 4.2f, center = Offset(cx, if (mk.isAbove) y - 7f else y + 7f))
            }
        }
    }

    for (mark in decisionMarks) {
        val idx = visibleBars.indexOfLast { it.time <= mark.time }
        if (idx >= 0) {
            val cx = idx * stepX + stepX * 0.5f
            val y = priceToY(mark.price)
            val isBuy = mark.action.equals("buy", ignoreCase = true)
            val color = if (isBuy) VelaColors.BullBright else VelaColors.BearBright
            scratchPath.reset()
            if (isBuy) {
                scratchPath.moveTo(cx, y + 10f)
                scratchPath.lineTo(cx - 7f, y + 22f)
                scratchPath.lineTo(cx + 7f, y + 22f)
            } else {
                scratchPath.moveTo(cx, y - 10f)
                scratchPath.lineTo(cx - 7f, y - 22f)
                scratchPath.lineTo(cx + 7f, y - 22f)
            }
            scratchPath.close()
            drawPath(scratchPath, color = color)
        }
    }

    // Live dashed price line
    val liveY = priceToY(livePrice)
    if (liveY in 0f..h) {
        drawLine(
            color = (if (isLiveBull) VelaColors.BullGreen else VelaColors.BearRed).copy(alpha = 0.72f),
            start = Offset(0f, liveY),
            end = Offset(w, liveY),
            strokeWidth = 1.4f,
            pathEffect = ChartDrawCache.DASH_LIVE,
        )
    }

    // Active Price-Alert Horizontal Dashed Lines
    for (alert in drawableAlerts) {
        val ay = priceToY(alert.targetPrice)
        if (ay < 0f || ay > h) continue
        val isAbove = alert.condition.equals("ABOVE", ignoreCase = true)
        val alertColor = if (isAbove) VelaColors.WarnAmber else VelaColors.AccentCyan
        drawLine(
            color = alertColor.copy(alpha = 0.90f),
            start = Offset(0f, ay),
            end = Offset(w, ay),
            strokeWidth = 1.7f,
            pathEffect = ChartDrawCache.DASH_ALERT,
        )
    }

    // Live Paper Position Entry (solid), TP (emerald dashed), SL (rose dashed)
    for (pLine in positionLines) {
        val py = priceToY(pLine.price)
        if (py < 0f || py > h) continue
        drawLine(
            color = Color(pLine.colorHex).copy(alpha = if (pLine.dashed) 0.92f else 0.98f),
            start = Offset(0f, py),
            end = Offset(w, py),
            strokeWidth = if (pLine.dashed) 1.7f else 2.2f,
            pathEffect = if (pLine.dashed) ChartDrawCache.DASH_POSITION else null,
        )
    }

    // Crosshair X/Y lines (X snapped to hovered candle, Y tracks exact finger price)
    crosshairIndex?.let { gIdx ->
        val localIdx = gIdx - startIdx
        if (localIdx in visibleBars.indices) {
            val bar = visibleBars[localIdx]
            val cx = localIdx * stepX + stepX * 0.5f
            val closeY = priceToY(bar.close)
            val cy = priceToY(crosshairPrice ?: bar.close).coerceIn(0f, h)
            drawLine(ChartDrawCache.CROSSHAIR_COLOR, Offset(cx, 0f), Offset(cx, h), strokeWidth = 1.2f, pathEffect = ChartDrawCache.DASH_CROSSHAIR)
            drawLine(ChartDrawCache.CROSSHAIR_COLOR, Offset(0f, cy), Offset(w, cy), strokeWidth = 1.2f, pathEffect = ChartDrawCache.DASH_CROSSHAIR)
            drawCircle(VelaColors.AccentCyan.copy(alpha = 0.7f), radius = 4f, center = Offset(cx, closeY))
            drawCircle(Color.White, radius = 3.5f, center = Offset(cx, cy))
        }
    }
}
