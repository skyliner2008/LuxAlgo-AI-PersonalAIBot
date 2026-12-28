package com.personalaibot.trading.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.indicators.ChartIndicatorBundle
import com.personalaibot.trading.model.MarketBar
import com.personalaibot.trading.model.PriceAlertItem
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.theme.formatPrice
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.roundToInt

/**
 * Pure main-plot overlay composables extracted from `VelaCandlestickChart.kt`
 * (Wave 69, Cycle 408) so `VelaCandlestickChart.kt` drops comfortably `< 720` lines
 * with zero visual or behavioral changes.
 */
@Composable
internal fun BoxScope.VelaPlotOverlayLabels(
    indicatorBundle: ChartIndicatorBundle,
    startIdx: Int,
    visibleBarCount: Int,
    priceHigh: Double,
    priceLow: Double,
    priceRange: Double,
    plotPxHeight: Float,
    plotPxWidth: Float,
) {
    val labelPlacements = remember(indicatorBundle.boxes, indicatorBundle.hLines, priceHigh, priceLow, plotPxHeight) {
        val placedYs = mutableListOf<Float>()
        val out = mutableListOf<Triple<String, Long, Float>>()
        fun tryPlace(text: String, colorHex: Long, price: Double) {
            if (text.isBlank()) return
            val frac = ((priceHigh - price) / priceRange).toFloat()
            if (frac !in 0.04f..0.93f) return
            val yPx = frac * plotPxHeight
            if (placedYs.any { abs(it - yPx) < 34f }) return
            placedYs += yPx
            out += Triple(text, colorHex, yPx)
        }
        indicatorBundle.boxes.take(6).forEach { b ->
            tryPlace(b.label, b.labelColorHex, (b.topPrice + b.bottomPrice) / 2.0)
        }
        indicatorBundle.hLines.takeLast(6).forEach { hl ->
            tryPlace(hl.label, hl.colorHex, hl.price)
        }
        out
    }

    labelPlacements.forEach { (txt, colHex, yPx) ->
        Box(
            modifier = Modifier
                .align(Alignment.TopEnd)
                .offset { IntOffset(-8, (yPx - 14f).roundToInt().coerceAtLeast(4)) }
                .clip(RoundedCornerShape(4.dp))
                .background(Color(0xD90E131B))
                .border(0.7.dp, Color(colHex).copy(alpha = 0.65f), RoundedCornerShape(4.dp))
                .padding(horizontal = 5.dp, vertical = 1.dp),
        ) {
            Text(
                text = txt,
                fontSize = 9.sp,
                fontWeight = FontWeight.SemiBold,
                color = Color(colHex),
                maxLines = 1,
            )
        }
    }

    // Compact 2D-deconflicted Price-Action / Liquidity Sweep micro-badges (newest-first, max 10)
    val paMarkerTags = remember(indicatorBundle.markers, startIdx, visibleBarCount, priceHigh, priceLow, plotPxHeight, plotPxWidth) {
        val placed = mutableListOf<Pair<Float, Float>>()
        val out = mutableListOf<Triple<String, Long, Pair<Int, Int>>>()
        val stepXPx = (plotPxWidth * 0.92f) / max(1, visibleBarCount)
        val maxX = max(4f, plotPxWidth - 62f)
        val maxY = max(28f, plotPxHeight - 24f)
        for (mk in indicatorBundle.markers.asReversed()) {
            if (out.size >= 10) break
            if (mk.text !in PA_PATTERN_LABELS) continue
            val local = mk.barIndex - startIdx
            if (local !in 0 until visibleBarCount) continue
            val frac = ((priceHigh - mk.price) / priceRange).toFloat()
            if (frac !in 0.03f..0.95f) continue
            val xPx = (local * stepXPx + stepXPx * 0.5f - 18f).coerceIn(4f, maxX)
            val yPx = (frac * plotPxHeight + if (mk.isAbove) -36f else 18f).coerceIn(28f, maxY)
            if (placed.any { abs(it.first - xPx) < 42f && abs(it.second - yPx) < 22f }) continue
            placed += xPx to yPx
            out += Triple(mk.text, mk.colorHex, xPx.roundToInt() to yPx.roundToInt())
        }
        out
    }
    paMarkerTags.forEach { (txt, colHex, pos) ->
        Box(
            modifier = Modifier
                .align(Alignment.TopStart)
                .offset { IntOffset(pos.first, pos.second) }
                .clip(RoundedCornerShape(3.dp))
                .background(Color(0xDC0E131B))
                .border(0.7.dp, Color(colHex).copy(alpha = 0.78f), RoundedCornerShape(3.dp))
                .padding(horizontal = 3.5.dp, vertical = 1.dp),
        ) {
            Text(
                text = txt,
                fontSize = 8.sp,
                fontWeight = FontWeight.Bold,
                fontFamily = FontFamily.Monospace,
                color = Color(colHex),
                maxLines = 1,
            )
        }
    }
}

@Composable
internal fun BoxScope.VelaPlotLeftPills(
    positionLines: List<PositionChartLine>,
    drawableAlerts: List<PriceAlertItem>,
    priceHigh: Double,
    priceRange: Double,
    plotPxHeight: Float,
    decimals: Int,
) {
    val placedLeftYs = mutableListOf<Float>()
    positionLines.take(6).forEach { pLine ->
        val frac = ((priceHigh - pLine.price) / priceRange).toFloat()
        if (frac !in 0.03f..0.93f) return@forEach
        val yPx = frac * plotPxHeight
        if (placedLeftYs.any { abs(it - yPx) < 28f }) return@forEach
        placedLeftYs += yPx
        val col = Color(pLine.colorHex)
        Box(
            modifier = Modifier
                .align(Alignment.TopStart)
                .offset { IntOffset(8, (yPx - 20f).roundToInt().coerceAtLeast(4)) }
                .clip(RoundedCornerShape(5.dp))
                .background(Color(0xEB0D131D))
                .border(1.dp, col.copy(alpha = 0.9f), RoundedCornerShape(5.dp))
                .padding(horizontal = 6.dp, vertical = 1.5.dp),
        ) {
            Text(
                text = pLine.label,
                fontSize = 9.sp,
                fontWeight = FontWeight.Bold,
                fontFamily = FontFamily.Monospace,
                color = col,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
    drawableAlerts.take(6).forEach { alert ->
        val frac = ((priceHigh - alert.targetPrice) / priceRange).toFloat()
        if (frac !in 0.03f..0.93f) return@forEach
        val yPx = frac * plotPxHeight
        if (placedLeftYs.any { abs(it - yPx) < 28f }) return@forEach
        placedLeftYs += yPx
        val isAbove = alert.condition.equals("ABOVE", ignoreCase = true)
        val col = if (isAbove) VelaColors.WarnAmber else VelaColors.AccentCyan
        val arrow = if (isAbove) "▲" else "▼"
        val tagText = buildString {
            append(arrow)
            append(" ")
            append(formatPrice(alert.targetPrice, decimals))
            if (alert.note.isNotBlank()) {
                append(" · ")
                append(alert.note.take(18))
            }
        }
        Box(
            modifier = Modifier
                .align(Alignment.TopStart)
                .offset { IntOffset(8, (yPx - 19f).roundToInt().coerceAtLeast(4)) }
                .clip(RoundedCornerShape(5.dp))
                .background(Color(0xE610141D))
                .border(0.9.dp, col.copy(alpha = 0.85f), RoundedCornerShape(5.dp))
                .padding(horizontal = 6.dp, vertical = 1.5.dp),
        ) {
            Text(
                text = tagText,
                fontSize = 9.sp,
                fontWeight = FontWeight.Bold,
                fontFamily = FontFamily.Monospace,
                color = col,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun BoxScope.VelaCrosshairHudOrLegend(
    crosshairIndex: Int?,
    crosshairPrice: Double?,
    bars: List<MarketBar>,
    timeframe: String,
    decimals: Int,
    showInlineLegendChips: Boolean,
    showOverlays: Boolean,
    indicatorBundle: ChartIndicatorBundle,
    onQuickAlertAtPrice: ((Double) -> Unit)?,
    onOpenIndicators: () -> Unit,
) {
    if (crosshairIndex != null) {
        bars.getOrNull(crosshairIndex)?.let { b ->
            val barUp = b.close >= b.open
            val pct = if (b.open > 0.0) ((b.close - b.open) / b.open) * 100.0 else 0.0
            val pctSign = if (pct >= 0.0) "+" else ""
            val timeLbl = formatEpochLabel(b.time, timeframe == "1d" || timeframe == "1w")
            val volLbl = when {
                b.volume >= 1_000_000.0 -> "${formatPrice(b.volume / 1_000_000.0, 2)}M"
                b.volume >= 1_000.0 -> "${formatPrice(b.volume / 1_000.0, 1)}K"
                else -> formatPrice(b.volume, 1)
            }
            Column(
                modifier = Modifier
                    .align(Alignment.TopStart)
                    .padding(start = 8.dp, top = 6.dp)
                    .clip(RoundedCornerShape(8.dp))
                    .background(Color(0xEB10151E))
                    .border(1.dp, VelaColors.AccentCyan.copy(alpha = 0.55f), RoundedCornerShape(8.dp))
                    .padding(horizontal = 9.dp, vertical = 5.dp),
            ) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    Text(
                        text = "$timeLbl  ·  $pctSign${formatPrice(pct, 2)}%  ·  Vol $volLbl",
                        fontSize = 9.5.sp,
                        fontWeight = FontWeight.Bold,
                        fontFamily = FontFamily.Monospace,
                        color = if (barUp) VelaColors.BullBright else VelaColors.BearBright,
                        maxLines = 1,
                    )
                    if (onQuickAlertAtPrice != null) {
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(4.dp))
                                .background(VelaColors.WarnAmber.copy(alpha = 0.18f))
                                .border(0.7.dp, VelaColors.WarnAmber.copy(alpha = 0.7f), RoundedCornerShape(4.dp))
                                .clickable { onQuickAlertAtPrice(crosshairPrice ?: b.close) }
                                .padding(horizontal = 5.dp, vertical = 1.dp),
                        ) {
                            Text(
                                text = "+ Alert",
                                fontSize = 8.5.sp,
                                fontWeight = FontWeight.Bold,
                                color = VelaColors.WarnAmber,
                                maxLines = 1,
                            )
                        }
                    }
                }
                Text(
                    text = "O ${formatPrice(b.open, decimals)}   H ${formatPrice(b.high, decimals)}",
                    fontSize = 9.5.sp,
                    fontFamily = FontFamily.Monospace,
                    color = VelaColors.TextPrimary,
                    maxLines = 1,
                )
                Text(
                    text = "L ${formatPrice(b.low, decimals)}   C ${formatPrice(b.close, decimals)}",
                    fontSize = 9.5.sp,
                    fontFamily = FontFamily.Monospace,
                    color = VelaColors.TextPrimary,
                    maxLines = 1,
                )
            }
        }
    } else if (showInlineLegendChips && showOverlays && indicatorBundle.legendChips.isNotEmpty()) {
        FlowRow(
            modifier = Modifier
                .align(Alignment.TopStart)
                .padding(start = 8.dp, top = 5.dp, end = 96.dp),
            horizontalArrangement = Arrangement.spacedBy(4.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            indicatorBundle.legendChips.take(5).forEach { (lbl, hex) ->
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(6.dp))
                        .background(Color(0xCC0D1219))
                        .border(0.7.dp, Color(hex).copy(alpha = 0.55f), RoundedCornerShape(6.dp))
                        .clickable(onClick = onOpenIndicators)
                        .padding(horizontal = 6.dp, vertical = 2.dp),
                ) {
                    Text(
                        text = lbl,
                        fontSize = 9.5.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = Color(hex),
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
            if (indicatorBundle.legendChips.size > 5) {
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(6.dp))
                        .background(Color(0xCC0D1219))
                        .border(0.7.dp, VelaColors.AccentCyan.copy(alpha = 0.5f), RoundedCornerShape(6.dp))
                        .clickable(onClick = onOpenIndicators)
                        .padding(horizontal = 6.dp, vertical = 2.dp),
                ) {
                    Text(
                        text = "+${indicatorBundle.legendChips.size - 5}",
                        fontSize = 9.5.sp,
                        fontWeight = FontWeight.Bold,
                        color = VelaColors.AccentCyan,
                    )
                }
            }
        }
    }
}
