package com.personalaibot.trading.ui.chart

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.rememberScrollState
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
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.ui.screens.ActiveIndicatorChip
import com.personalaibot.trading.ui.screens.MtfTrendDirection
import com.personalaibot.trading.ui.screens.MtfTrendState

/**
 * Chart top MTF confluence strip and active-indicator chip strip
 * extracted from `ChartControlBars.kt` (Cycle 811).
 */
@Composable
internal fun ChartMtfConfluenceStrip(
    strings: Strings,
    mtfOverall: MtfTrendDirection,
    mtfStates: List<MtfTrendState>,
    activeMtfMap: Map<String, String>,
    activeTimeframe: String,
    barsSize: Int,
    onSelectTimeframe: (String) -> Unit,
) {
    val overallCol = when (mtfOverall) {
        MtfTrendDirection.BULL -> VelaColors.BullBright
        MtfTrendDirection.BEAR -> VelaColors.BearBright
        MtfTrendDirection.NEUTRAL -> VelaColors.TextMuted
    }
    val overallText = when (mtfOverall) {
        MtfTrendDirection.BULL -> strings.chartMtfBull
        MtfTrendDirection.BEAR -> strings.chartMtfBear
        MtfTrendDirection.NEUTRAL -> strings.chartMtfMixed
    }
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 12.dp, vertical = 3.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            horizontalArrangement = Arrangement.spacedBy(5.dp),
        ) {
            Text(
                text = strings.chartMtfLabel,
                fontSize = 10.sp,
                fontWeight = FontWeight.Bold,
                fontFamily = FontFamily.Monospace,
                color = VelaColors.TextMuted,
            )
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(5.dp))
                    .background(overallCol.copy(alpha = 0.14f))
                    .border(0.7.dp, overallCol.copy(alpha = 0.45f), RoundedCornerShape(5.dp))
                    .padding(horizontal = 6.dp, vertical = 1.5.dp),
            ) {
                Text(
                    text = overallText,
                    fontSize = 9.5.sp,
                    fontWeight = FontWeight.Bold,
                    color = overallCol,
                    maxLines = 1,
                )
            }
        }
        Row(horizontalArrangement = Arrangement.spacedBy(5.dp), verticalAlignment = Alignment.CenterVertically) {
            mtfStates.forEach { mtf ->
                val isCurrent = mtf.timeframe == activeTimeframe
                val loaded = activeMtfMap.containsKey(mtf.timeframe) || (mtf.timeframe == activeTimeframe && barsSize >= 20)
                val col = when {
                    !loaded -> VelaColors.TextMuted
                    mtf.direction == MtfTrendDirection.BULL -> VelaColors.BullBright
                    mtf.direction == MtfTrendDirection.BEAR -> VelaColors.BearBright
                    else -> VelaColors.TextSecondary
                }
                val glyph = when {
                    !loaded -> "·"
                    mtf.direction == MtfTrendDirection.BULL -> "▲"
                    mtf.direction == MtfTrendDirection.BEAR -> "▼"
                    else -> "–"
                }
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(6.dp))
                        .background(if (isCurrent) VelaColors.AccentCyan.copy(alpha = 0.16f) else col.copy(alpha = 0.10f))
                        .border(
                            width = if (isCurrent) 1.dp else 0.6.dp,
                            color = if (isCurrent) VelaColors.AccentCyan else col.copy(alpha = 0.35f),
                            shape = RoundedCornerShape(6.dp),
                        )
                        .clickable { onSelectTimeframe(mtf.timeframe) }
                        .padding(horizontal = 7.dp, vertical = 2.5.dp),
                ) {
                    Text(
                        text = "${mtf.timeframe} $glyph",
                        fontSize = 10.sp,
                        fontWeight = FontWeight.Bold,
                        fontFamily = FontFamily.Monospace,
                        color = if (isCurrent) VelaColors.AccentCyan else col,
                        maxLines = 1,
                    )
                }
            }
        }
    }
}

@Composable
internal fun ActiveIndicatorChipsBar(
    activeChips: List<ActiveIndicatorChip>,
    strings: Strings,
    onToggleIndicator: (String) -> Unit,
    onClearIndicators: () -> Unit,
) {
    if (activeChips.isEmpty()) return
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .horizontalScroll(rememberScrollState())
            .padding(horizontal = 12.dp, vertical = 2.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(5.dp),
    ) {
        activeChips.forEach { chip ->
            val accent = Color(chip.accentHex)
            Row(
                modifier = Modifier
                    .clip(RoundedCornerShape(6.dp))
                    .background(VelaColors.SurfaceCard)
                    .border(0.7.dp, accent.copy(alpha = 0.45f), RoundedCornerShape(6.dp))
                    .clickable { onToggleIndicator(chip.id) }
                    .padding(horizontal = 6.dp, vertical = 2.5.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                Box(
                    modifier = Modifier
                        .size(5.5.dp)
                        .clip(CircleShape)
                        .background(accent),
                )
                Text(
                    text = chip.label,
                    fontSize = 9.5.sp,
                    fontWeight = FontWeight.SemiBold,
                    fontFamily = FontFamily.Monospace,
                    color = VelaColors.TextPrimary,
                    maxLines = 1,
                )
                Icon(
                    imageVector = Icons.Rounded.Close,
                    contentDescription = "${strings.chartRemoveIndicatorCd}: ${chip.label}",
                    tint = VelaColors.TextMuted,
                    modifier = Modifier.size(11.dp),
                )
            }
        }
        if (activeChips.size >= 2) {
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(6.dp))
                    .background(VelaColors.BearBright.copy(alpha = 0.12f))
                    .border(0.7.dp, VelaColors.BearBright.copy(alpha = 0.4f), RoundedCornerShape(6.dp))
                    .clickable(onClick = onClearIndicators)
                    .padding(horizontal = 7.dp, vertical = 2.5.dp),
            ) {
                Text(
                    text = strings.chartClearIndicators,
                    fontSize = 9.5.sp,
                    fontWeight = FontWeight.Bold,
                    color = VelaColors.BearBright,
                    maxLines = 1,
                )
            }
        }
    }
}
