package com.personalaibot.trading.ui.components

import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material3.Icon
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.clipToBounds
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.indicators.ChartIndicatorBundle
import com.personalaibot.trading.model.ChartStyle
import com.personalaibot.trading.model.DecisionMark
import com.personalaibot.trading.model.MarketBar
import com.personalaibot.trading.model.PositionItem
import com.personalaibot.trading.model.PriceAlertItem
import com.personalaibot.trading.model.SeedMarketData
import com.personalaibot.trading.network.ChartHistoryPaginationHelper
import com.personalaibot.trading.theme.VelaColors
import kotlinx.coroutines.delay
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt


/**
 * Native Compose Multiplatform Vela-style Interactive Financial Chart:
 *  - 2-Finger Pinch-to-Zoom & 1-Finger Pan on main plot
 *  - Vertical Drag on Right Price Axis -> stretches/compresses candle height (Y-axis scale)
 *  - Horizontal Drag on Bottom Time Axis -> zooms candle width/spacing (X-axis scale)
 *  - 6 Chart Types: Candles, Hollow Candles, Heikin Ashi, OHLC Bars, Line, Area
 *  - Full Indicator Rendering: Polylines, Parabolic SAR dots, Shaded Bands & Ichimoku Kumo,
 *    OB / FVG / P&D / SMC V15.6 Wall Boxes, BOS/CHoCH & Liquidity Dashed Lines, VPVR Profile,
 *    and Synchronized Lower Sub-Panes (Volume, RSI, MACD, Stochastic, ATR, ADX, MFI, OBV, Custom Pine)
 */
@Composable
fun VelaCandlestickChart(
    displaySymbol: String,
    timeframe: String,
    chartStyle: ChartStyle,
    bars: List<MarketBar>,
    indicatorBundle: ChartIndicatorBundle,
    decisionMarks: List<DecisionMark>,
    showOverlays: Boolean,
    autoLabel: String,
    activeAlerts: List<PriceAlertItem> = emptyList(),
    activePositions: List<PositionItem> = emptyList(),
    onQuickAlertAtPrice: ((Double) -> Unit)? = null,
    onOpenIndicators: () -> Unit = {},
    onRequestMoreHistory: (() -> Unit)? = null,
    showInlineLegendChips: Boolean = false,
    modifier: Modifier = Modifier,
) {
    // Single stable State instances (NEVER recreated on timeframe switch so pointerInput never captures stale state!)
    var visibleCount by remember { mutableFloatStateOf(52f) }
    var rightOffsetBars by remember { mutableFloatStateOf(0f) }
    var priceZoomScale by remember { mutableFloatStateOf(1f) }
    var pricePanRatio by remember { mutableFloatStateOf(0f) }
    var crosshairIndex by remember { mutableStateOf<Int?>(null) }
    var crosshairPrice by remember { mutableStateOf<Double?>(null) }
    var crosshairActive by remember { mutableStateOf(false) }
    var countdownSec by remember { mutableIntStateOf(computeRealBarCountdownSec(timeframe)) }
    val haptic = LocalHapticFeedback.current

    LaunchedEffect(displaySymbol, timeframe) {
        visibleCount = 52f
        rightOffsetBars = 0f
        priceZoomScale = 1f
        pricePanRatio = 0f
        crosshairIndex = null
        crosshairPrice = null
        crosshairActive = false
        countdownSec = computeRealBarCountdownSec(timeframe)
    }

    LaunchedEffect(timeframe) {
        while (true) {
            countdownSec = computeRealBarCountdownSec(timeframe)
            delay(1000)
        }
    }

    val firstBarTime = bars.firstOrNull()?.time ?: 0L
    val lastBar = bars.lastOrNull()
    val renderBars = remember(
        chartStyle,
        bars.size,
        firstBarTime,
        lastBar?.time,
        lastBar?.open,
        lastBar?.high,
        lastBar?.low,
        lastBar?.close,
    ) {
        if (chartStyle == ChartStyle.HEIKIN_ASHI) SeedMarketData.computeHeikinAshi(bars) else bars
    }

    val total = renderBars.size
    val latestTotal by rememberUpdatedState(total)
    val safeVisible = visibleCount.roundToInt().coerceIn(12, max(12, min(240, total)))
    val maxRightOffset = max(0, total - safeVisible)
    val clampedRightOffset = rightOffsetBars.roundToInt().coerceIn(0, maxRightOffset)
    val endIdx = (total - clampedRightOffset).coerceIn(0, total)
    val startIdx = (endIdx - safeVisible).coerceAtLeast(0)
    val visibleBars = if (startIdx < endIdx) renderBars.subList(startIdx, endIdx) else renderBars

    val nearLeftEdge = ChartHistoryPaginationHelper.shouldPrefetchOlder(total, clampedRightOffset, maxRightOffset)
    LaunchedEffect(displaySymbol, timeframe, total, nearLeftEdge) {
        if (nearLeftEdge) {
            onRequestMoreHistory?.invoke()
        }
    }

    val rawMax = visibleBars.maxOfOrNull { it.high } ?: 100.0
    val rawMin = visibleBars.minOfOrNull { it.low } ?: 90.0
    val baseSpan = max((rawMax - rawMin) * 1.28, rawMax * 0.004)
    val midPrice = (rawMax + rawMin) / 2.0 + (baseSpan * pricePanRatio.toDouble())
    val scaledSpan = max(1e-6, baseSpan * priceZoomScale.toDouble())
    val priceHigh = midPrice + scaledSpan / 2.0
    val priceLow = midPrice - scaledSpan / 2.0
    val priceRange = max(1e-6, priceHigh - priceLow)

    // Latest viewport metrics for unified gesture state machine (never stale across recompositions)
    val latestStartIdx by rememberUpdatedState(startIdx)
    val latestVisibleCountInt by rememberUpdatedState(visibleBars.size)
    val latestPriceHigh by rememberUpdatedState(priceHigh)
    val latestPriceRange by rememberUpdatedState(priceRange)

    val liveBar = bars.lastOrNull()
    val livePrice = liveBar?.close ?: 0.0
    val isLiveBull = liveBar == null || liveBar.close >= liveBar.open
    val decimals = when {
        livePrice >= 1000.0 -> 2
        livePrice >= 50.0 -> 2
        livePrice >= 5.0 -> 3
        else -> 5
    }

    val priceAxisWidth = 84.dp
    val timeAxisHeight = 30.dp
    val isManualY = abs(priceZoomScale - 1f) > 0.03f || abs(pricePanRatio) > 0.02f
    val visibleSubPanes = if (showOverlays) indicatorBundle.subPanes.take(3) else emptyList()
    val positionLines = remember(activePositions, decimals) {
        ChartPositionOverlayHelper.buildLines(activePositions, decimals)
    }
    val drawableAlerts = remember(activeAlerts) {
        activeAlerts.filter {
            it.active && !it.triggered && it.targetPrice.isFinite() && it.targetPrice > 0.0
        }
    }
    val vpvrMaxVol = remember(indicatorBundle.vpvrBuckets) {
        indicatorBundle.vpvrBuckets.maxOfOrNull { it.bullVolume + it.bearVolume } ?: 1.0
    }
    // Reusable scratch buffers to keep 120Hz Canvas draw pass free of per-frame Path/List GC churn
    val scratchPath = remember { Path() }
    val scratchFillPath = remember { Path() }
    val bandScratch = remember { BandScratchBuffer(256) }

    Column(
        modifier = modifier.background(VelaColors.ChartBg),
    ) {
        // Upper Row: [Main Plot Canvas (weight 1f)] + [Interactive Draggable Right Price Axis (76.dp)]
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .weight(1f),
        ) {
            // Main Plot Area
            BoxWithConstraints(
                modifier = Modifier
                    .weight(1f)
                    .fillMaxHeight()
                    .clipToBounds()
                    .velaPlotGestures(
                        displaySymbol = displaySymbol,
                        timeframe = timeframe,
                        haptic = haptic,
                        isCrosshairActive = { crosshairActive },
                        getHasCrosshairIndex = { crosshairIndex != null },
                        onApplyPanZoom = { pan, zoom, widthPx, heightPx ->
                            val curTotal = latestTotal
                            if (zoom.isFinite() && zoom > 0.05f && zoom != 1f) {
                                val maxVis = min(240f, max(20f, curTotal.toFloat()))
                                visibleCount = (visibleCount / zoom).coerceIn(12f, maxVis)
                                rightOffsetBars = rightOffsetBars.coerceIn(0f, max(0f, curTotal - visibleCount))
                            }
                            if (pan.x.isFinite() && pan.x != 0f) {
                                val candleW = max(3f, widthPx / visibleCount)
                                val deltaBars = pan.x / candleW
                                rightOffsetBars = (rightOffsetBars + deltaBars).coerceIn(0f, max(0f, curTotal - visibleCount))
                            }
                            if (pan.y.isFinite() && pan.y != 0f && abs(priceZoomScale - 1f) > 0.03f) {
                                val deltaRatio = (pan.y / max(100f, heightPx)) * priceZoomScale
                                pricePanRatio = (pricePanRatio + deltaRatio).coerceIn(-2.0f, 2.0f)
                            }
                        },
                        onScrubCrosshairAt = { pos, widthPx, heightPx ->
                            val hit = ChartCrosshairHelper.projectTouch(
                                touchX = pos.x,
                                touchY = pos.y,
                                canvasWidth = widthPx,
                                canvasHeight = heightPx,
                                startIdx = latestStartIdx,
                                visibleBarCount = latestVisibleCountInt,
                                priceHigh = latestPriceHigh,
                                priceRange = latestPriceRange,
                            )
                            if (hit != null) {
                                crosshairIndex = hit.barIndex
                                crosshairPrice = hit.price
                            }
                        },
                        onSetCrosshairActive = { crosshairActive = it },
                        onClearCrosshair = {
                            crosshairActive = false
                            crosshairIndex = null
                            crosshairPrice = null
                        },
                        onResetScaleAndOffset = {
                            priceZoomScale = 1f
                            pricePanRatio = 0f
                            visibleCount = 52f
                            rightOffsetBars = 0f
                            crosshairActive = false
                            crosshairIndex = null
                            crosshairPrice = null
                        },
                    ),
            ) {
                val plotPxHeight = constraints.maxHeight.toFloat().coerceAtLeast(1f)
                val plotPxWidth = constraints.maxWidth.toFloat().coerceAtLeast(1f)

                // Centered Vela Watermark
                Box(
                    modifier = Modifier.fillMaxSize(),
                    contentAlignment = Alignment.Center,
                ) {
                    Text(
                        text = "$displaySymbol  ·  $timeframe",
                        fontSize = 26.sp,
                        fontWeight = FontWeight.Bold,
                        color = Color.White.copy(alpha = 0.042f),
                        letterSpacing = 1.sp,
                    )
                }

                // Financial Chart Canvas (Grid + Bands + Boxes + VPVR + HLines + Overlay Lines + 6 Chart Styles + Crosshair)
                Canvas(
                    modifier = Modifier
                        .fillMaxSize()
                        .padding(top = 6.dp, bottom = 4.dp),
                ) {
                    drawVelaMainPlot(
                        visibleBars = visibleBars,
                        startIdx = startIdx,
                        chartStyle = chartStyle,
                        indicatorBundle = indicatorBundle,
                        decisionMarks = decisionMarks,
                        showOverlays = showOverlays,
                        priceHigh = priceHigh,
                        priceRange = priceRange,
                        livePrice = livePrice,
                        isLiveBull = isLiveBull,
                        drawableAlerts = drawableAlerts,
                        positionLines = positionLines,
                        vpvrMaxVol = vpvrMaxVol,
                        crosshairIndex = crosshairIndex,
                        crosshairPrice = crosshairPrice,
                        scratchPath = scratchPath,
                        scratchFillPath = scratchFillPath,
                        bandScratch = bandScratch,
                    )
                }

                // Crisp Compact Floating Labels for OB/Liquidity Walls & BOS/CHoCH (aligned to price Y!)
                if (showOverlays) {
                    VelaPlotOverlayLabels(
                        indicatorBundle = indicatorBundle,
                        startIdx = startIdx,
                        visibleBarCount = visibleBars.size,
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
                            .clickable {
                                crosshairActive = false
                                crosshairIndex = null
                                crosshairPrice = null
                            },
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
                            .clickable {
                                priceZoomScale = 1f
                                pricePanRatio = 0f
                            }
                            .padding(horizontal = 8.dp, vertical = 3.dp),
                    ) {
                        Text(autoLabel, fontSize = 10.sp, fontWeight = FontWeight.Bold, color = VelaColors.AccentCyan)
                    }
                }
            }

            // RIGHT PRICE AXIS (Dedicated Vertical Drag Zone to Zoom/Scale Candles Vertically!)
            VelaRightPriceAxis(
                displaySymbol = displaySymbol,
                timeframe = timeframe,
                priceAxisWidth = priceAxisWidth,
                priceHigh = priceHigh,
                priceRange = priceRange,
                decimals = decimals,
                isManualY = isManualY,
                livePrice = livePrice,
                isLiveBull = isLiveBull,
                countdownSec = countdownSec,
                positionLines = positionLines,
                drawableAlerts = drawableAlerts,
                crosshairActive = crosshairActive,
                crosshairIndex = crosshairIndex,
                crosshairPrice = crosshairPrice,
                bars = bars,
                onQuickAlertAtPrice = onQuickAlertAtPrice,
                onVerticalZoomFactor = { factor -> priceZoomScale = (priceZoomScale * factor).coerceIn(0.22f, 4.5f) },
                onResetYScale = {
                    priceZoomScale = 1f
                    pricePanRatio = 0f
                },
            )
        }

        // SYNCHRONIZED LOWER SUB-PANES (Volume, RSI, MACD, Stochastic, ATR, ADX, MFI, OBV, Custom Pine)
        visibleSubPanes.forEach { pane ->
            SubPaneStrip(
                pane = pane,
                startIdx = startIdx,
                visibleCount = visibleBars.size,
                priceAxisWidth = priceAxisWidth,
                heightDp = if (visibleSubPanes.size >= 3) 64 else if (visibleSubPanes.size == 2) 76 else 88,
            )
        }

        // BOTTOM TIME AXIS (Dedicated Horizontal Drag Zone to Zoom/Scale Candles Horizontally + Crosshair Date-Time Tag!)
        VelaBottomTimeAxis(
            displaySymbol = displaySymbol,
            timeframe = timeframe,
            timeAxisHeight = timeAxisHeight,
            priceAxisWidth = priceAxisWidth,
            startIdx = startIdx,
            endIdx = endIdx,
            visibleBars = visibleBars,
            bars = bars,
            crosshairActive = crosshairActive,
            crosshairIndex = crosshairIndex,
            isManualY = isManualY,
            autoLabel = autoLabel,
            onHorizontalZoomFactor = { factor ->
                val maxVis = min(240f, max(20f, latestTotal.toFloat()))
                visibleCount = (visibleCount * factor).coerceIn(12f, maxVis)
                rightOffsetBars = rightOffsetBars.coerceIn(0f, max(0f, latestTotal - visibleCount))
            },
            onResetTimeAxis = {
                visibleCount = 52f
                rightOffsetBars = 0f
            },
            onResetAllAxes = {
                priceZoomScale = 1f
                pricePanRatio = 0f
                visibleCount = 52f
                rightOffsetBars = 0f
            },
        )
    }
}
