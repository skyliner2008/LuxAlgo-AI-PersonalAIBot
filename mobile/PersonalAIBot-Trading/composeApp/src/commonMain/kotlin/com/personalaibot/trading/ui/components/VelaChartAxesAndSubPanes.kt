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
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.indicators.SubPaneModel
import com.personalaibot.trading.model.MarketBar
import com.personalaibot.trading.model.PriceAlertItem
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.theme.formatPrice
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

/**
 * Right price axis & bottom oscillator sub-pane strips extracted from `VelaChartSubPanes.kt`
 * (Wave 72, Cycle 421) so both chart files stay comfortably `< 680` lines with zero visual drift.
 */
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
            val chPrice = crosshairPrice ?: bars.getOrNull(crosshairIndex)?.close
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
    priceAxisWidth: Dp,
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
