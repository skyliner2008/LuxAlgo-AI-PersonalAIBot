package com.personalaibot.trading.ui.components

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.indicators.ChartIndicatorBundle
import com.personalaibot.trading.indicators.SubPaneModel
import com.personalaibot.trading.model.ChartStyle
import com.personalaibot.trading.model.DecisionMark
import com.personalaibot.trading.model.MarketBar
import com.personalaibot.trading.model.PriceAlertItem
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.theme.formatPrice
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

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

    // 1. VPVR (Right-Edge Horizontal Volume Profile)
    if (showOverlays && indicatorBundle.vpvrBuckets.isNotEmpty()) {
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
    if (showOverlays) {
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
                    if (u == null || l == null) continue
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
                    val v = series.values.getOrNull(g) ?: continue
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
                    if (v == null) {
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

@Composable
internal fun VelaRightPriceAxis(
    displaySymbol: String,
    timeframe: String,
    priceAxisWidth: Dp,
    priceHigh: Double,
    priceRange: Double,
    decimals: Int,
    isManualY: Boolean,
    livePrice: Double,
    isLiveBull: Boolean,
    countdownSec: Int,
    positionLines: List<PositionChartLine>,
    drawableAlerts: List<PriceAlertItem>,
    crosshairActive: Boolean,
    crosshairIndex: Int?,
    crosshairPrice: Double?,
    bars: List<MarketBar>,
    onQuickAlertAtPrice: ((Double) -> Unit)?,
    onVerticalZoomFactor: (Float) -> Unit,
    onResetYScale: () -> Unit,
) {
    BoxWithConstraints(
        modifier = Modifier
            .width(priceAxisWidth)
            .fillMaxHeight()
            .background(Color(0xFF0C0E13))
            .pointerInput(displaySymbol, timeframe) {
                detectVerticalDragGestures { change, dragAmount ->
                    change.consume()
                    val factor = 1f + (dragAmount / 180f)
                    if (factor.isFinite() && factor > 0.05f) {
                        onVerticalZoomFactor(factor)
                    }
                }
            }
            .pointerInput(displaySymbol, timeframe) {
                detectTapGestures(
                    onDoubleTap = {
                        onResetYScale()
                    },
                )
            },
    ) {
        val axisHeight = maxHeight
        Box(
            modifier = Modifier
                .align(Alignment.CenterStart)
                .width(1.dp)
                .fillMaxHeight()
                .background(Color(0xFF1A1F2B)),
        )

        Column(
            modifier = Modifier
                .fillMaxSize()
                .padding(horizontal = 4.dp, vertical = 6.dp),
            verticalArrangement = Arrangement.SpaceBetween,
            horizontalAlignment = Alignment.End,
        ) {
            for (i in 0..7) {
                val level = priceHigh - priceRange * (i.toDouble() / 7.0)
                Text(
                    text = formatPrice(level, decimals),
                    fontSize = 10.sp,
                    fontFamily = FontFamily.Monospace,
                    color = if (isManualY) VelaColors.AccentCyan.copy(alpha = 0.85f) else VelaColors.TextMuted,
                    maxLines = 1,
                )
            }
        }

        // Live Price Tag + Real Bar-Close Countdown Timer
        val frac = ((priceHigh - livePrice) / priceRange).toFloat().coerceIn(0.03f, 0.86f)
        val placedAxisFracs = mutableListOf(frac)
        // Live Paper Position Entry / TP / SL Right-Axis Price Tags (non-colliding)
        positionLines.take(6).forEach { pLine ->
            val pFrac = ((priceHigh - pLine.price) / priceRange).toFloat()
            if (pFrac !in 0.02f..0.90f || placedAxisFracs.any { abs(pFrac - it) <= 0.065f }) return@forEach
            placedAxisFracs += pFrac
            Box(
                modifier = Modifier
                    .align(Alignment.TopEnd)
                    .padding(top = axisHeight * pFrac)
                    .clip(RoundedCornerShape(topStart = 4.dp, bottomStart = 4.dp))
                    .background(Color(pLine.colorHex))
                    .padding(horizontal = 5.dp, vertical = 2.dp),
            ) {
                Text(
                    text = pLine.shortTag,
                    fontSize = 9.5.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace,
                    color = Color(0xFF0A0D14),
                    maxLines = 1,
                    softWrap = false,
                )
            }
        }
        // Active Price-Alert Right-Axis Pill Tags (avoiding collision with live price & position tags)
        drawableAlerts
            .take(4)
            .forEach { alert ->
                val aFrac = ((priceHigh - alert.targetPrice) / priceRange).toFloat()
                if (aFrac !in 0.02f..0.90f || placedAxisFracs.any { abs(aFrac - it) <= 0.065f }) return@forEach
                placedAxisFracs += aFrac
                val isAbove = alert.condition.equals("ABOVE", ignoreCase = true)
                val aColor = if (isAbove) VelaColors.WarnAmber else VelaColors.AccentCyan
                Box(
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .padding(top = axisHeight * aFrac)
                        .clip(RoundedCornerShape(topStart = 4.dp, bottomStart = 4.dp))
                        .background(aColor)
                        .padding(horizontal = 5.dp, vertical = 2.dp),
                ) {
                    Text(
                        text = formatPrice(alert.targetPrice, decimals),
                        fontSize = 9.5.sp,
                        fontWeight = FontWeight.Bold,
                        fontFamily = FontFamily.Monospace,
                        color = Color(0xFF0A0D14),
                        maxLines = 1,
                        softWrap = false,
                    )
                }
            }
        val countdownLabel = formatCountdownLabel(countdownSec)
        Box(
            modifier = Modifier
                .align(Alignment.TopEnd)
                .padding(top = axisHeight * frac)
                .clip(RoundedCornerShape(topStart = 4.dp, bottomStart = 4.dp))
                .background(if (isLiveBull) VelaColors.BullPriceTag else VelaColors.BearRed)
                .padding(horizontal = 5.dp, vertical = 3.dp),
        ) {
            Column(horizontalAlignment = Alignment.End) {
                Text(
                    text = formatPrice(livePrice, decimals),
                    fontSize = 10.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace,
                    color = Color.White,
                    maxLines = 1,
                    softWrap = false,
                )
                Text(
                    text = countdownLabel,
                    fontSize = 9.sp,
                    fontFamily = FontFamily.Monospace,
                    color = Color.White.copy(alpha = 0.9f),
                    maxLines = 1,
                    softWrap = false,
                )
            }
        }
        // Crosshair Exact Y-Price Badge on Right Price Axis ("+ 3585.920" Vela-style; tap to quick-add alert!)
        if (crosshairActive && crosshairIndex != null) {
            val chPrice = crosshairPrice ?: bars.getOrNull(crosshairIndex!!)?.close
            if (chPrice != null && chPrice.isFinite()) {
                val cFrac = ((priceHigh - chPrice) / priceRange).toFloat().coerceIn(0.02f, 0.91f)
                Box(
                    modifier = Modifier
                        .align(Alignment.TopEnd)
                        .padding(top = axisHeight * cFrac)
                        .clip(RoundedCornerShape(topStart = 4.dp, bottomStart = 4.dp))
                        .background(Color(0xFF333C4B))
                        .border(0.8.dp, Color.White.copy(alpha = 0.28f), RoundedCornerShape(topStart = 4.dp, bottomStart = 4.dp))
                        .clickable(enabled = onQuickAlertAtPrice != null) {
                            onQuickAlertAtPrice?.invoke(chPrice)
                        }
                        .padding(horizontal = 5.dp, vertical = 2.5.dp),
                ) {
                    Text(
                        text = "+ ${formatPrice(chPrice, decimals)}",
                        fontSize = 9.5.sp,
                        fontWeight = FontWeight.Bold,
                        fontFamily = FontFamily.Monospace,
                        color = Color.White,
                        maxLines = 1,
                        softWrap = false,
                    )
                }
            }
        }
    }
}

@Composable
internal fun SubPaneStrip(
    pane: SubPaneModel,
    startIdx: Int,
    visibleCount: Int,
    priceAxisWidth: androidx.compose.ui.unit.Dp,
    heightDp: Int,
) {
    // Compute Y bounds over visible window
    var minV = Double.POSITIVE_INFINITY
    var maxV = Double.NEGATIVE_INFINITY
    for (s in pane.series) {
        for (i in 0 until visibleCount) {
            val v = s.values.getOrNull(startIdx + i) ?: continue
            if (v < minV) minV = v
            if (v > maxV) maxV = v
        }
    }
    for (ref in pane.refLevels) {
        if (ref < minV) minV = ref
        if (ref > maxV) maxV = ref
    }
    if (!minV.isFinite() || !maxV.isFinite()) {
        minV = 0.0
        maxV = 100.0
    }
    val lo = pane.fixedMin ?: (minV - abs(maxV - minV) * 0.12)
    val hi = pane.fixedMax ?: (maxV + abs(maxV - minV) * 0.12)
    val span = max(1e-6, hi - lo)

    val latestVal = pane.series.lastOrNull()?.values?.lastOrNull { it != null }
    val scratchPath = remember { Path() }
    val fmtLatest = latestVal?.let {
        when {
            abs(it) >= 10000 -> "${(it / 1000).roundToInt()}K"
            abs(it) >= 100 -> formatPrice(it, 1)
            else -> formatPrice(it, 2)
        }
    } ?: "—"

    Row(
        modifier = Modifier
            .fillMaxWidth()
            .height(heightDp.dp)
            .background(Color(0xFF0A0D12))
            .border(0.5.dp, Color(0xFF1A202D)),
    ) {
        Box(
            modifier = Modifier
                .weight(1f)
                .fillMaxHeight(),
        ) {
            Canvas(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(top = 14.dp, bottom = 4.dp),
            ) {
                val w = size.width
                val h = size.height
                if (visibleCount <= 0 || w <= 0f || h <= 0f) return@Canvas

                fun valToY(v: Double): Float {
                    if (!v.isFinite()) return h * 0.5f
                    val f = ((hi - v) / span).toFloat().coerceIn(0f, 1f)
                    return f * h
                }

                // Reference level dashed lines (70/50/30, 80/20, 0)
                for (ref in pane.refLevels) {
                    val y = valToY(ref)
                    drawLine(
                        color = ChartDrawCache.SUBPANE_REF_COLOR,
                        start = Offset(0f, y),
                        end = Offset(w, y),
                        strokeWidth = 1f,
                        pathEffect = ChartDrawCache.DASH_SUBPANE_REF,
                    )
                }

                val plotW = w * 0.92f
                val stepX = plotW / max(1, visibleCount)
                val barW = max(1.8f, stepX * 0.62f)
                val zeroY = valToY(0.0)

                for (s in pane.series) {
                    if (s.isHistogram) {
                        for (i in 0 until visibleCount) {
                            val g = startIdx + i
                            val v = s.values.getOrNull(g) ?: continue
                            val cx = i * stepX + stepX * 0.5f
                            val y = valToY(v)
                            val baseY = if (lo >= 0.0) h else zeroY
                            val topY = min(y, baseY)
                            val barH = max(1.5f, abs(baseY - y))
                            val col = Color(s.perBarColors?.getOrNull(g) ?: s.colorHex)
                            drawRect(
                                color = col,
                                topLeft = Offset(cx - barW * 0.5f, topY),
                                size = Size(barW, barH),
                            )
                        }
                    } else {
                        scratchPath.reset()
                        var started = false
                        for (i in 0 until visibleCount) {
                            val v = s.values.getOrNull(startIdx + i)
                            if (v == null) {
                                started = false
                                continue
                            }
                            val x = i * stepX + stepX * 0.5f
                            val y = valToY(v)
                            if (!started) {
                                scratchPath.moveTo(x, y)
                                started = true
                            } else {
                                scratchPath.lineTo(x, y)
                            }
                        }
                        drawPath(scratchPath, color = Color(s.colorHex), style = Stroke(width = s.strokeWidthDp * 1.25f))
                    }
                }
            }

            // Sub-pane title & live numeric readout
            Row(
                modifier = Modifier
                    .align(Alignment.TopStart)
                    .padding(start = 8.dp, top = 2.dp),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = pane.title,
                    fontSize = 9.5.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = VelaColors.TextSecondary,
                )
                Text(
                    text = fmtLatest,
                    fontSize = 9.5.sp,
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.Bold,
                    color = Color(pane.series.lastOrNull()?.colorHex ?: 0xFF38BDF8),
                )
            }
        }

        // Right Mini Scale Column aligned with main price axis
        Column(
            modifier = Modifier
                .width(priceAxisWidth)
                .fillMaxHeight()
                .background(Color(0xFF0C0E13))
                .border(0.5.dp, Color(0xFF1A1F2B))
                .padding(horizontal = 4.dp, vertical = 4.dp),
            verticalArrangement = Arrangement.SpaceBetween,
            horizontalAlignment = Alignment.End,
        ) {
            Text(
                text = compactAxisVal(hi),
                fontSize = 9.sp,
                fontFamily = FontFamily.Monospace,
                color = VelaColors.TextMuted,
                maxLines = 1,
            )
            Text(
                text = fmtLatest,
                fontSize = 9.5.sp,
                fontFamily = FontFamily.Monospace,
                fontWeight = FontWeight.Bold,
                color = Color(pane.series.lastOrNull()?.colorHex ?: 0xFFE2E8F0),
                maxLines = 1,
            )
            Text(
                text = compactAxisVal(lo),
                fontSize = 9.sp,
                fontFamily = FontFamily.Monospace,
                color = VelaColors.TextMuted,
                maxLines = 1,
            )
        }
    }
}
