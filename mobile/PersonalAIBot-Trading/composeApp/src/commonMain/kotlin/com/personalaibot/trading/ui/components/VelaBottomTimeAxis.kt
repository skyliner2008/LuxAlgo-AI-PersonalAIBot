package com.personalaibot.trading.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.IntOffset
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.model.MarketBar
import com.personalaibot.trading.theme.VelaColors
import kotlin.math.max
import kotlin.math.roundToInt

@Composable
internal fun VelaBottomTimeAxis(
    displaySymbol: String,
    timeframe: String,
    timeAxisHeight: Dp,
    priceAxisWidth: Dp,
    startIdx: Int,
    endIdx: Int,
    visibleBars: List<MarketBar>,
    bars: List<MarketBar>,
    crosshairActive: Boolean,
    crosshairIndex: Int?,
    isManualY: Boolean,
    autoLabel: String,
    onHorizontalZoomFactor: (Float) -> Unit,
    onResetTimeAxis: () -> Unit,
    onResetAllAxes: () -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .height(timeAxisHeight)
            .background(Color(0xFF0C0E13))
            .border(0.5.dp, Color(0xFF1A1F2B)),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        BoxWithConstraints(
            modifier = Modifier
                .weight(1f)
                .fillMaxHeight()
                .pointerInput(displaySymbol, timeframe) {
                    detectHorizontalDragGestures { change, dragAmount ->
                        change.consume()
                        val factor = 1f - (dragAmount / 240f)
                        if (factor.isFinite() && factor > 0.05f) {
                            onHorizontalZoomFactor(factor)
                        }
                    }
                }
                .pointerInput(displaySymbol, timeframe) {
                    detectTapGestures(onDoubleTap = { onResetTimeAxis() })
                },
        ) {
            val timeAxisPxW = constraints.maxWidth.toFloat().coerceAtLeast(1f)
            Row(
                modifier = Modifier
                    .fillMaxSize()
                    .padding(horizontal = 12.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                val labels = remember(startIdx, endIdx, visibleBars.size, timeframe) {
                    computeTimeAxisLabels(visibleBars, timeframe)
                }
                labels.forEach { lbl ->
                    Text(
                        text = lbl,
                        fontSize = 10.sp,
                        fontFamily = FontFamily.Monospace,
                        color = VelaColors.TextMuted,
                        maxLines = 1,
                    )
                }
            }

            // Crosshair Full Date-Time Pill aligned to hovered bar X (Vela-style)
            if (crosshairActive && crosshairIndex != null) {
                val gIdx = crosshairIndex
                val localIdx = gIdx - startIdx
                val hoveredBar = bars.getOrNull(gIdx)
                if (hoveredBar != null && localIdx in visibleBars.indices) {
                    val plotW = timeAxisPxW * 0.92f
                    val stepX = plotW / max(1, visibleBars.size)
                    val cx = localIdx * stepX + stepX * 0.5f
                    val pillHalfEstPx = 115f
                    val offsetX = (cx - pillHalfEstPx).coerceIn(4f, max(4f, timeAxisPxW - pillHalfEstPx * 2f - 4f))
                    val dtText = ChartCrosshairHelper.formatCrosshairDateTime(
                        hoveredBar.time,
                        dateOnly = timeframe == "1d" || timeframe == "1w",
                    )
                    Box(
                        modifier = Modifier
                            .align(Alignment.CenterStart)
                            .offset { IntOffset(offsetX.roundToInt(), 0) }
                            .clip(RoundedCornerShape(4.dp))
                            .background(Color(0xFF333C4B))
                            .border(0.7.dp, Color.White.copy(alpha = 0.28f), RoundedCornerShape(4.dp))
                            .padding(horizontal = 7.dp, vertical = 2.dp),
                    ) {
                        Text(
                            text = dtText,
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

        // Corner Auto-Reset button
        Box(
            modifier = Modifier
                .width(priceAxisWidth)
                .fillMaxHeight()
                .clickable(onClick = onResetAllAxes),
            contentAlignment = Alignment.Center,
        ) {
            Text(
                text = if (isManualY) autoLabel else "A",
                fontSize = 10.5.sp,
                fontWeight = FontWeight.Bold,
                color = if (isManualY) VelaColors.AccentCyan else VelaColors.TextMuted,
            )
        }
    }
}
