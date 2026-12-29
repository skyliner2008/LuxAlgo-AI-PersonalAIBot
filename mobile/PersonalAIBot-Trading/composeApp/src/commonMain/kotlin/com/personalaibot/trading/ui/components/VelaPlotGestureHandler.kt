package com.personalaibot.trading.ui.components

import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.hapticfeedback.HapticFeedback
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import com.personalaibot.trading.network.currentTimeMillis
import kotlinx.coroutines.withTimeoutOrNull
import kotlin.math.hypot

/**
 * Unified Vela main-plot gesture handler:
 *  - 2-finger pinch-to-zoom & pan
 *  - 1-finger pan (horizontal bars + vertical Y-pan when manually zoomed)
 *  - Long-press -> X/Y crosshair scrub mode with haptic feedback
 *  - Quick tap / double-tap -> toggle crosshair or reset chart scale & offset
 */
internal fun Modifier.velaPlotGestures(
    displaySymbol: String,
    timeframe: String,
    haptic: HapticFeedback,
    isCrosshairActive: () -> Boolean,
    getHasCrosshairIndex: () -> Boolean,
    onApplyPanZoom: (pan: Offset, zoom: Float, widthPx: Float, heightPx: Float) -> Unit,
    onScrubCrosshairAt: (pos: Offset, widthPx: Float, heightPx: Float) -> Unit,
    onSetCrosshairActive: (Boolean) -> Unit,
    onClearCrosshair: () -> Unit,
    onResetScaleAndOffset: () -> Unit,
): Modifier = this.pointerInput(displaySymbol, timeframe) {
    var lastTapTimeMs = 0L

    awaitEachGesture {
        val firstDown = awaitFirstDown(requireUnconsumed = false)
        val downPos = firstDown.position
        val downTime = currentTimeMillis()
        val touchSlop = viewConfiguration.touchSlop
        val wasCrosshairActive = isCrosshairActive()

        var mode = if (wasCrosshairActive) ChartGestureMode.CROSSHAIR_SCRUB else ChartGestureMode.PENDING
        var moved = false
        var multiTouchSeen = false
        var prevCentroid = downPos
        var prevSpan = 0f

        if (mode == ChartGestureMode.CROSSHAIR_SCRUB) {
            onScrubCrosshairAt(downPos, size.width.toFloat(), size.height.toFloat())
        }

        while (true) {
            val event = if (mode == ChartGestureMode.PENDING) {
                val remaining = (ChartCrosshairHelper.LONG_PRESS_ACTIVATE_MS - (currentTimeMillis() - downTime))
                    .coerceAtLeast(1L)
                withTimeoutOrNull(remaining) { awaitPointerEvent() }
            } else {
                awaitPointerEvent()
            }

            if (event == null) {
                // Long-press fired while finger held still -> switch to X/Y Crosshair Scrub Mode!
                mode = ChartGestureMode.CROSSHAIR_SCRUB
                onSetCrosshairActive(true)
                haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                onScrubCrosshairAt(downPos, size.width.toFloat(), size.height.toFloat())
                continue
            }

            val pressed = event.changes.filter { it.pressed }
            if (pressed.isEmpty()) {
                if (!moved && !multiTouchSeen) {
                    val now = currentTimeMillis()
                    if (wasCrosshairActive) {
                        // Quick tap while Crosshair Mode was already active -> exit Crosshair Mode
                        onClearCrosshair()
                    } else if (mode == ChartGestureMode.PENDING) {
                        if (now - lastTapTimeMs <= 300L) {
                            // Double-tap -> Auto-reset chart scale & offset
                            onResetScaleAndOffset()
                            lastTapTimeMs = 0L
                        } else {
                            lastTapTimeMs = now
                            onScrubCrosshairAt(downPos, size.width.toFloat(), size.height.toFloat())
                            onSetCrosshairActive(getHasCrosshairIndex())
                        }
                    }
                }
                break
            }

            if (pressed.size >= 2) {
                val p0 = pressed[0].position
                val p1 = pressed[1].position
                val centroid = Offset((p0.x + p1.x) * 0.5f, (p0.y + p1.y) * 0.5f)
                val span = hypot(p1.x - p0.x, p1.y - p0.y)
                if (!multiTouchSeen) {
                    multiTouchSeen = true
                    mode = ChartGestureMode.PAN_ZOOM
                    prevCentroid = centroid
                    prevSpan = span
                } else {
                    val zoom = if (prevSpan > 10f && span > 10f) span / prevSpan else 1f
                    onApplyPanZoom(centroid - prevCentroid, zoom, size.width.toFloat(), size.height.toFloat())
                    prevCentroid = centroid
                    prevSpan = span
                }
                event.changes.forEach { it.consume() }
                continue
            }

            val cur = pressed[0]
            val pos = cur.position
            if (!moved && hypot(pos.x - downPos.x, pos.y - downPos.y) > touchSlop) {
                moved = true
                if (mode == ChartGestureMode.PENDING) {
                    mode = ChartGestureMode.PAN_ZOOM
                    prevCentroid = pos
                }
            }

            when (mode) {
                ChartGestureMode.CROSSHAIR_SCRUB -> {
                    onScrubCrosshairAt(pos, size.width.toFloat(), size.height.toFloat())
                    cur.consume()
                }
                ChartGestureMode.PAN_ZOOM -> {
                    if (!multiTouchSeen) {
                        onApplyPanZoom(pos - prevCentroid, 1f, size.width.toFloat(), size.height.toFloat())
                        prevCentroid = pos
                    }
                    cur.consume()
                }
                ChartGestureMode.PENDING -> Unit
            }
        }
    }
}
