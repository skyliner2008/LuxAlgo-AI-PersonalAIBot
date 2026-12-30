package com.personalaibot.trading.ui.components

import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.PathEffect
import androidx.compose.ui.graphics.drawscope.Stroke
import com.personalaibot.trading.indicators.SubPaneModel
import com.personalaibot.trading.model.MarketBar
import com.personalaibot.trading.model.PositionItem
import com.personalaibot.trading.model.PriceAlertItem
import com.personalaibot.trading.network.currentTimeMillis
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.theme.formatPrice
import com.personalaibot.trading.theme.formatSignedMoney
import kotlin.math.abs
import kotlin.math.max
import kotlin.math.min
import kotlin.math.roundToInt

internal val PA_PATTERN_LABELS = setOf("SW↑", "SW↓", "EG↑", "EG↓", "PN↑", "PN↓")

internal object ChartDrawCache {
    val GRID_COLOR = Color(0xFF151922)
    val VPVR_BULL_COLOR = Color(0x4500D69F)
    val VPVR_BEAR_COLOR = Color(0x45FF5252)
    val VPVR_POC_COLOR = Color(0xCCFBBF24)
    val CROSSHAIR_COLOR = Color.White.copy(alpha = 0.48f)
    val SUBPANE_REF_COLOR = Color(0x55718096)

    val DASH_POC = PathEffect.dashPathEffect(floatArrayOf(5f, 4f))
    val DASH_HLINE = PathEffect.dashPathEffect(floatArrayOf(6f, 5f))
    val DASH_SERIES = PathEffect.dashPathEffect(floatArrayOf(6f, 5f))
    val DASH_LIVE = PathEffect.dashPathEffect(floatArrayOf(6f, 6f))
    val DASH_ALERT = PathEffect.dashPathEffect(floatArrayOf(10f, 6f))
    val DASH_POSITION = PathEffect.dashPathEffect(floatArrayOf(9f, 5f))
    val DASH_CROSSHAIR = PathEffect.dashPathEffect(floatArrayOf(5f, 5f))
    val DASH_SUBPANE_REF = PathEffect.dashPathEffect(floatArrayOf(5f, 5f))

    val STROKE_BOX_BORDER = Stroke(width = 1.2f)
    val STROKE_AREA_LINE = Stroke(width = 3.0f)

    val AREA_FILL_BRUSH = Brush.verticalGradient(
        colors = listOf(VelaColors.AccentCyan.copy(alpha = 0.32f), Color.Transparent),
    )
}

internal class BandScratchBuffer(initialCapacity: Int = 256) {
    var xs = FloatArray(initialCapacity)
    var ys = FloatArray(initialCapacity)

    fun ensure(size: Int) {
        if (xs.size < size) {
            xs = FloatArray(size)
            ys = FloatArray(size)
        }
    }
}

/**
 * Pure horizontal span projection & viewport culling for indicator boxes and lines.
 * Prevents `IllegalArgumentException: Cannot coerce value to an empty range` when panning/zooming
 * pushes `startIndex` near or past the right edge of the canvas (e.g. SMC V15.6 BOS/CHoCH & OB walls),
 * and culls completely off-screen shapes instead of pinning slivers to canvas edges.
 */
object ChartViewportSpanHelper {
    data class HorizontalSpan(val left: Float, val right: Float)

    fun clipHorizontalSpan(
        rawStartX: Float,
        rawEndX: Float?,
        canvasWidth: Float,
        minWidth: Float = 4f,
    ): HorizontalSpan? {
        if (!canvasWidth.isFinite() || canvasWidth <= 0f) return null
        if (!rawStartX.isFinite()) return null
        if (rawEndX == null) {
            if (rawStartX >= canvasWidth) return null
            val clampedLeft = rawStartX.coerceIn(0f, canvasWidth)
            val clampedRight = canvasWidth
            if (clampedRight <= clampedLeft) return null
            return HorizontalSpan(left = clampedLeft, right = clampedRight)
        }
        if (!rawEndX.isFinite()) return null
        val lo = min(rawStartX, rawEndX)
        val hi = max(rawStartX, rawEndX)
        if (hi <= 0f || lo >= canvasWidth) return null
        val clampedLeft = lo.coerceIn(0f, canvasWidth)
        var clampedRight = hi.coerceIn(clampedLeft, canvasWidth)
        val safeMinW = minWidth.coerceAtLeast(0f)
        if (clampedRight - clampedLeft < safeMinW) {
            clampedRight = (clampedLeft + safeMinW).coerceAtMost(canvasWidth)
        }
        if (clampedRight <= clampedLeft) return null
        return HorizontalSpan(left = clampedLeft, right = clampedRight)
    }
}

/**
 * Pure viewport-slice and Y-axis bounds helper shared by `VelaCandlestickChart` and `SubPaneStrip`.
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
            val until = (safeStart + safeCount).coerceAtMost(values.size)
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

/**
 * Pure KMP touch-to-crosshair projection & full date-time axis badge formatting
 * for Vela/TradingView-style long-press X/Y crosshair scrub mode.
 */
object ChartCrosshairHelper {
    const val LONG_PRESS_ACTIVATE_MS = 260L

    data class CrosshairProjection(
        val barIndex: Int,
        val price: Double,
        val xFraction: Float,
        val yFraction: Float,
    )

    fun projectTouch(
        touchX: Float,
        touchY: Float,
        canvasWidth: Float,
        canvasHeight: Float,
        startIdx: Int,
        visibleBarCount: Int,
        priceHigh: Double,
        priceRange: Double,
    ): CrosshairProjection? {
        if (visibleBarCount <= 0) return null
        if (!touchX.isFinite() || !touchY.isFinite()) return null
        if (!canvasWidth.isFinite() || canvasWidth <= 0f) return null
        if (!canvasHeight.isFinite() || canvasHeight <= 0f) return null
        if (!priceHigh.isFinite() || !priceRange.isFinite() || priceRange <= 0.0) return null

        val plotW = canvasWidth * 0.92f
        val stepX = plotW / visibleBarCount.toFloat()
        if (stepX <= 0f) return null

        val slot = (touchX / stepX).toInt().coerceIn(0, visibleBarCount - 1)
        val barIndex = (startIdx + slot).coerceAtLeast(0)
        val barCenterX = slot * stepX + stepX * 0.5f
        val xFrac = (barCenterX / canvasWidth).coerceIn(0.02f, 0.98f)
        val yFrac = (touchY / canvasHeight).coerceIn(0f, 1f)
        val price = priceHigh - (yFrac.toDouble() * priceRange)
        if (!price.isFinite()) return null

        return CrosshairProjection(
            barIndex = barIndex,
            price = price,
            xFraction = xFrac,
            yFraction = yFrac,
        )
    }

    /** Formats epoch ms into Bangkok (UTC+7) full crosshair date-time tag (e.g. "พฤหัส 24 ธ.ค. 26 09:00"). */
    fun formatCrosshairDateTime(epochMs: Long, dateOnly: Boolean = false): String {
        if (epochMs <= 0L) return "--:--"
        val localSec = (epochMs / 1000L) + (7L * 3600L)
        val daySec = ((localSec % 86400L) + 86400L) % 86400L
        val hh = (daySec / 3600L).toString().padStart(2, '0')
        val mm = ((daySec % 3600L) / 60L).toString().padStart(2, '0')

        val daysSinceEpoch = if (localSec >= 0L) localSec / 86400L else (localSec - 86399L) / 86400L
        // 1970-01-01 was Thursday (index 4 where 0=Sun..6=Sat)
        val dow = (((daysSinceEpoch + 4L) % 7L) + 7L) % 7L
        val dowTh = listOf("อา.", "จ.", "อ.", "พ.", "พฤ.", "ศ.", "ส.")
        val dStr = dowTh.getOrNull(dow.toInt()) ?: ""

        val z = daysSinceEpoch + 719468L
        val era = (if (z >= 0L) z else z - 146096L) / 146097L
        val doe = z - era * 146097L
        val yoe = (doe - doe / 1460L + doe / 36524L - doe / 146096L) / 365L
        val year = yoe + era * 400L
        val doy = doe - (365L * yoe + yoe / 4L - yoe / 100L)
        val mp = (5L * doy + 2L) / 153L
        val day = doy - (153L * mp + 2L) / 5L + 1L
        val month = mp + (if (mp < 10L) 3L else -9L)
        val adjYear = if (month <= 2L) year + 1L else year
        val yy = ((adjYear % 100L) + 100L) % 100L
        val monthsTh = listOf("ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค.")
        val mStr = monthsTh.getOrNull((month - 1L).toInt()) ?: "$month"
        return if (dateOnly) {
            "$dStr $day $mStr ${yy.toString().padStart(2, '0')}"
        } else {
            "$dStr $day $mStr ${yy.toString().padStart(2, '0')} $hh:$mm"
        }
    }
}

internal enum class ChartGestureMode {
    PENDING,
    PAN_ZOOM,
    CROSSHAIR_SCRUB,
}

/**
 * Pure matching & condition-suggestion logic for price-alert lines overlaid on the chart.
 */
object ChartAlertOverlayHelper {
    fun filterActiveForSymbol(alerts: List<PriceAlertItem>, activeSymbol: String): List<PriceAlertItem> {
        val normActive = activeSymbol.trim().uppercase()
        val bareActive = normActive.substringAfter(":")
        return alerts.filter { al ->
            if (!al.active || al.triggered) return@filter false
            if (!al.targetPrice.isFinite() || al.targetPrice <= 0.0) return@filter false
            val normAlert = al.symbol.trim().uppercase()
            val bareAlert = normAlert.substringAfter(":")
            normAlert == normActive || (bareActive.isNotEmpty() && bareAlert == bareActive)
        }
    }

    fun suggestedCondition(targetPrice: Double, currentPrice: Double): String =
        if (targetPrice >= currentPrice) "ABOVE" else "BELOW"
}

/**
 * Pure descriptor for an open paper position's Entry / Take-Profit / Stop-Loss price line.
 */
data class PositionChartLine(
    val id: String,
    val kind: String, // "ENTRY", "TP", "SL"
    val price: Double,
    val colorHex: Long,
    val dashed: Boolean,
    val label: String,
    val shortTag: String,
)

/**
 * Pure matching & line-builder helpers for live paper position overlays on the chart.
 */
object ChartPositionOverlayHelper {
    private const val DUST_QTY = 1e-6
    const val COLOR_LONG_ENTRY = 0xFF06B6D4L
    const val COLOR_SHORT_ENTRY = 0xFFF97316L
    const val COLOR_TP = 0xFF10B981L
    const val COLOR_SL = 0xFFF43F5EL

    fun filterActiveForSymbol(
        positions: List<PositionItem>,
        activeSymbol: String,
        displaySymbol: String = activeSymbol,
    ): List<PositionItem> {
        val normActive = activeSymbol.trim().uppercase()
        val bareActive = normActive.substringAfter(":")
        val normDisplay = displaySymbol.trim().uppercase()
        return positions.filter { pos ->
            if (!pos.quantity.isFinite() || abs(pos.quantity) <= DUST_QTY) return@filter false
            if (!pos.averageEntryPrice.isFinite() || pos.averageEntryPrice <= 0.0) return@filter false
            val normPos = pos.symbol.trim().uppercase()
            val barePos = normPos.substringAfter(":")
            normPos == normActive ||
                normPos == normDisplay ||
                (bareActive.isNotEmpty() && barePos == bareActive)
        }
    }

    fun formatPnlSummary(pos: PositionItem): String {
        val isLong = !pos.side.equals("short", ignoreCase = true)
        val sideLabel = if (isLong) "LONG" else "SHORT"
        return "$sideLabel ${formatSignedMoney(pos.unrealizedPnl)}"
    }

    fun buildLines(positions: List<PositionItem>, decimals: Int = 2): List<PositionChartLine> {
        val out = mutableListOf<PositionChartLine>()
        for (pos in positions) {
            if (!pos.quantity.isFinite() || abs(pos.quantity) <= DUST_QTY) continue
            if (!pos.averageEntryPrice.isFinite() || pos.averageEntryPrice <= 0.0) continue
            val isLong = !pos.side.equals("short", ignoreCase = true)
            val entryCol = if (isLong) COLOR_LONG_ENTRY else COLOR_SHORT_ENTRY
            val keyPrefix = pos.id.ifBlank { "${pos.symbol}-${pos.side}" }
            val sideLabel = if (isLong) "LONG" else "SHORT"
            val entryPx = formatPrice(pos.averageEntryPrice, decimals)
            out += PositionChartLine(
                id = "$keyPrefix:entry",
                kind = "ENTRY",
                price = pos.averageEntryPrice,
                colorHex = entryCol,
                dashed = false,
                label = "$sideLabel @ $entryPx (${formatSignedMoney(pos.unrealizedPnl)})",
                shortTag = entryPx,
            )
            pos.takeProfit?.takeIf { it.isFinite() && it > 0.0 }?.let { tp ->
                val tpPx = formatPrice(tp, decimals)
                out += PositionChartLine(
                    id = "$keyPrefix:tp",
                    kind = "TP",
                    price = tp,
                    colorHex = COLOR_TP,
                    dashed = true,
                    label = "TP @ $tpPx",
                    shortTag = tpPx,
                )
            }
            pos.stopLoss?.takeIf { it.isFinite() && it > 0.0 }?.let { sl ->
                val slPx = formatPrice(sl, decimals)
                out += PositionChartLine(
                    id = "$keyPrefix:sl",
                    kind = "SL",
                    price = sl,
                    colorHex = COLOR_SL,
                    dashed = true,
                    label = "SL @ $slPx",
                    shortTag = slPx,
                )
            }
        }
        return out
    }
}

internal fun compactAxisVal(v: Double): String = when {
    abs(v) >= 1_000_000 -> "${formatPrice(v / 1_000_000, 1)}M"
    abs(v) >= 10_000 -> "${formatPrice(v / 1_000, 0)}K"
    abs(v) >= 100 -> formatPrice(v, 0)
    else -> formatPrice(v, 1)
}

/** Pure KMP UTC+7 (Bangkok) timestamp labels from actual visible bars. */
internal fun computeTimeAxisLabels(bars: List<MarketBar>, timeframe: String): List<String> {
    if (bars.isEmpty()) return listOf("--:--", "--:--", "--:--", "--:--")
    val indices = listOf(
        (bars.size * 0.12).toInt().coerceIn(0, bars.lastIndex),
        (bars.size * 0.38).toInt().coerceIn(0, bars.lastIndex),
        (bars.size * 0.64).toInt().coerceIn(0, bars.lastIndex),
        (bars.size * 0.90).toInt().coerceIn(0, bars.lastIndex),
    )
    val isDailyOrHigher = timeframe == "1d" || timeframe == "1w"
    return indices.map { idx -> formatEpochLabel(bars[idx].time, isDailyOrHigher) }
}

internal fun formatEpochLabel(epochMs: Long, dateOnly: Boolean): String {
    if (epochMs <= 0L) return "--:--"
    val localSec = (epochMs / 1000L) + (7L * 3600L)
    val daySec = ((localSec % 86400L) + 86400L) % 86400L
    val hh = (daySec / 3600L).toString().padStart(2, '0')
    val mm = ((daySec % 3600L) / 60L).toString().padStart(2, '0')
    if (!dateOnly) return "$hh:$mm"

    val z = (localSec / 86400L) + 719468L
    val era = (if (z >= 0) z else z - 146096L) / 146097L
    val doe = z - era * 146097L
    val yoe = (doe - doe / 1460L + doe / 36524L - doe / 146096L) / 365L
    val doy = doe - (365L * yoe + yoe / 4L - yoe / 100L)
    val mp = (5L * doy + 2L) / 153L
    val day = doy - (153L * mp + 2L) / 5L + 1L
    val month = mp + (if (mp < 10L) 3L else -9L)
    val monthsTh = listOf("ม.ค.", "ก.พ.", "มี.ค.", "เม.ย.", "พ.ค.", "มิ.ย.", "ก.ค.", "ส.ค.", "ก.ย.", "ต.ค.", "พ.ย.", "ธ.ค.")
    val mStr = monthsTh.getOrNull((month - 1).toInt()) ?: "$month"
    return "$day $mStr"
}

internal fun timeframePeriodSeconds(tf: String): Long = when (tf.lowercase()) {
    "1m" -> 60L
    "3m" -> 180L
    "5m" -> 300L
    "15m" -> 900L
    "30m" -> 1_800L
    "1h" -> 3_600L
    "2h" -> 7_200L
    "4h" -> 14_400L
    "1d" -> 86_400L
    "1w" -> 604_800L
    else -> 900L
}

internal fun computeRealBarCountdownSec(tf: String): Int {
    val period = timeframePeriodSeconds(tf)
    val nowSec = currentTimeMillis() / 1000L
    val rem = period - (nowSec % period)
    return rem.coerceIn(1L, period).toInt()
}

internal fun formatCountdownLabel(seconds: Int): String {
    val safe = seconds.coerceAtLeast(0)
    val hrs = safe / 3600
    val mins = (safe % 3600) / 60
    val secs = safe % 60
    return if (hrs > 0) {
        "${hrs.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}"
    } else {
        "${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}"
    }
}
