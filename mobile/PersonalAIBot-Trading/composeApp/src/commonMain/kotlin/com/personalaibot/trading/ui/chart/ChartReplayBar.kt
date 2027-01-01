package com.personalaibot.trading.ui.chart

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Slider
import androidx.compose.material3.SliderDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.theme.VelaColors

/**
 * Bar-by-Bar Chart Replay Control Strip for Mobile Vela Chart.
 * Slices bars before IndicatorEngine so all 107 Vela studies + SMC replay dynamically candle-by-candle!
 */
@Composable
internal fun ChartReplayControlBar(
    totalBars: Int,
    replayIndex: Int,
    playing: Boolean,
    speedMs: Long,
    onStepBack: () -> Unit,
    onTogglePlay: () -> Unit,
    onStepForward: () -> Unit,
    onCycleSpeed: () -> Unit,
    onSeek: (Int) -> Unit,
    onExit: () -> Unit,
) {
    val minIdx = minOf(25, maxOf(1, totalBars))
    val maxIdx = maxOf(minIdx, totalBars)
    val clamped = replayIndex.coerceIn(minIdx, maxIdx)
    val speedLabel = when {
        speedMs <= 250L -> "4x"
        speedMs <= 500L -> "2x"
        else -> "1x"
    }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .background(Color(0xFF1A140B))
            .border(0.6.dp, VelaColors.WarnAmber.copy(alpha = 0.45f))
            .padding(horizontal = 12.dp, vertical = 6.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.SpaceBetween,
        ) {
            Text(
                text = "REPLAY $clamped/$totalBars",
                fontSize = 10.sp,
                fontFamily = FontFamily.Monospace,
                fontWeight = FontWeight.Bold,
                color = VelaColors.WarnAmber,
            )
            Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                ReplayChip("⏮", VelaColors.TextPrimary, onStepBack)
                ReplayChip(if (playing) "⏸" else "▶", VelaColors.BullBright, onTogglePlay)
                ReplayChip("⏭", VelaColors.TextPrimary, onStepForward)
                ReplayChip(speedLabel, VelaColors.AccentCyan, onCycleSpeed)
                ReplayChip("LIVE ✕", VelaColors.BearBright, onExit)
            }
        }
        Slider(
            value = clamped.toFloat(),
            onValueChange = { onSeek(it.toInt().coerceIn(minIdx, maxIdx)) },
            valueRange = minIdx.toFloat()..maxIdx.toFloat(),
            colors = SliderDefaults.colors(
                thumbColor = VelaColors.WarnAmber,
                activeTrackColor = VelaColors.WarnAmber,
                inactiveTrackColor = VelaColors.BorderSubtle,
            ),
            modifier = Modifier.fillMaxWidth(),
        )
    }
}

@Composable
private fun ReplayChip(label: String, fg: Color, onClick: () -> Unit) {
    Box(
        modifier = Modifier
            .clip(RoundedCornerShape(6.dp))
            .background(VelaColors.SurfaceElevated)
            .border(0.7.dp, fg.copy(alpha = 0.4f), RoundedCornerShape(6.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 8.dp, vertical = 3.dp),
    ) {
        Text(
            text = label,
            fontSize = 10.sp,
            fontFamily = FontFamily.Monospace,
            fontWeight = FontWeight.Bold,
            color = fg,
        )
    }
}
