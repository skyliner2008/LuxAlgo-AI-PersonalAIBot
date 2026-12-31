package com.personalaibot.trading.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.indicators.ChartIndicatorBundle
import com.personalaibot.trading.model.MarketBar
import com.personalaibot.trading.model.PriceAlertItem
import com.personalaibot.trading.theme.VelaColors

/**
 * Plot overlay chrome (labels, left pills, crosshair HUD/legend, close button,
 * emblem, and manual Y-scale auto-reset pill) extracted from `VelaCandlestickChart.kt`
 * (Wave 138, Cycle 756).
 */
@Composable
internal fun BoxScope.VelaPlotChrome(
    showOverlays: Boolean,
    indicatorBundle: ChartIndicatorBundle,
    startIdx: Int,
    visibleBarCount: Int,
    priceHigh: Double,
    priceLow: Double,
    priceRange: Double,
    plotPxHeight: Float,
    plotPxWidth: Float,
    positionLines: List<PositionChartLine>,
    drawableAlerts: List<PriceAlertItem>,
    decimals: Int,
    crosshairActive: Boolean,
    crosshairIndex: Int?,
    crosshairPrice: Double?,
    bars: List<MarketBar>,
    timeframe: String,
    showInlineLegendChips: Boolean,
    isManualY: Boolean,
    autoLabel: String,
    onQuickAlertAtPrice: ((Double) -> Unit)?,
    onOpenIndicators: () -> Unit,
    onClearCrosshair: () -> Unit,
    onResetYScale: () -> Unit,
) {
    // Crisp Compact Floating Labels for OB/Liquidity Walls & BOS/CHoCH (aligned to price Y!)
    if (showOverlays) {
        VelaPlotOverlayLabels(
            indicatorBundle = indicatorBundle,
            startIdx = startIdx,
            visibleBarCount = visibleBarCount,
            priceHigh = priceHigh,
            priceLow = priceLow,
            priceRange = priceRange,
            plotPxHeight = plotPxHeight,
            plotPxWidth = plotPxWidth,
        )
    }

    // Active Price-Alert & Live Paper Position Pills on left side of main plot
    if (drawableAlerts.isNotEmpty() || positionLines.isNotEmpty()) {
        VelaPlotLeftPills(
            positionLines = positionLines,
            drawableAlerts = drawableAlerts,
            priceHigh = priceHigh,
            priceRange = priceRange,
            plotPxHeight = plotPxHeight,
            decimals = decimals,
        )
    }

    // Top-Left Active Indicator Legend Chips OR Upgraded Crosshair OHLCV + Time HUD
    VelaCrosshairHudOrLegend(
        crosshairIndex = crosshairIndex,
        crosshairPrice = crosshairPrice,
        bars = bars,
        timeframe = timeframe,
        decimals = decimals,
        showInlineLegendChips = showInlineLegendChips,
        showOverlays = showOverlays,
        indicatorBundle = indicatorBundle,
        onQuickAlertAtPrice = onQuickAlertAtPrice,
        onOpenIndicators = onOpenIndicators,
    )

    // Top-Right Circular Close Button to exit Crosshair Scrub Mode (Vela-style)
    if (crosshairActive && crosshairIndex != null) {
        Box(
            modifier = Modifier
                .align(Alignment.TopEnd)
                .padding(top = 6.dp, end = 8.dp)
                .size(28.dp)
                .clip(CircleShape)
                .background(Color(0xE6141923))
                .border(1.dp, Color.White.copy(alpha = 0.25f), CircleShape)
                .clickable { onClearCrosshair() },
            contentAlignment = Alignment.Center,
        ) {
            Icon(
                imageVector = Icons.Rounded.Close,
                contentDescription = "Close crosshair",
                tint = Color.White,
                modifier = Modifier.size(16.dp),
            )
        }
    }

    // Bottom-left Signature Emblem
    PersonalBotEmblem(
        modifier = Modifier
            .align(Alignment.BottomStart)
            .padding(start = 10.dp, bottom = 8.dp)
            .size(20.dp),
        color = Color.White.copy(alpha = 0.72f),
    )

    // Manual Y-scale Auto Reset Pill
    if (isManualY) {
        Box(
            modifier = Modifier
                .align(Alignment.BottomEnd)
                .padding(end = 8.dp, bottom = 8.dp)
                .clip(RoundedCornerShape(8.dp))
                .background(VelaColors.SurfaceElevated)
                .border(1.dp, VelaColors.AccentCyan.copy(alpha = 0.6f), RoundedCornerShape(8.dp))
                .clickable { onResetYScale() }
                .padding(horizontal = 8.dp, vertical = 3.dp),
        ) {
            Text(autoLabel, fontSize = 10.sp, fontWeight = FontWeight.Bold, color = VelaColors.AccentCyan)
        }
    }
}
