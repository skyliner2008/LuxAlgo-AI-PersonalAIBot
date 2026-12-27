package com.personalaibot.trading.ui.chart

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.rounded.ShowChart
import androidx.compose.material.icons.outlined.CandlestickChart
import androidx.compose.material.icons.rounded.AreaChart
import androidx.compose.material.icons.rounded.BarChart
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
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
import androidx.compose.ui.window.Dialog
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.model.AVAILABLE_TIMEFRAMES
import com.personalaibot.trading.model.ChartStyle
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.theme.formatPrice

/**
 * Lightweight chart pickers & strategy/intel dialogs.
 * Heavy dialogs were extracted to `ChartAlertDialog.kt` and `QuickTradeTicketDialog.kt`.
 */
fun styleIcon(style: ChartStyle) = when (style) {
    ChartStyle.CANDLES, ChartStyle.HOLLOW_CANDLES, ChartStyle.HEIKIN_ASHI -> Icons.Outlined.CandlestickChart
    ChartStyle.BARS -> Icons.Rounded.BarChart
    ChartStyle.LINE -> Icons.AutoMirrored.Rounded.ShowChart
    ChartStyle.AREA -> Icons.Rounded.AreaChart
}

@Composable
fun TimeframePickerDialog(
    title: String,
    activeTimeframe: String,
    onPick: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(20.dp),
            color = VelaColors.SurfaceCard,
            modifier = Modifier.fillMaxWidth().border(1.dp, VelaColors.BorderStrong, RoundedCornerShape(20.dp)),
        ) {
            Column(modifier = Modifier.padding(18.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(title, fontSize = 16.sp, fontWeight = FontWeight.Bold, color = VelaColors.TextPrimary)
                    Icon(Icons.Rounded.Close, contentDescription = null, tint = VelaColors.TextSecondary, modifier = Modifier.clickable(onClick = onDismiss))
                }
                Spacer(Modifier.height(14.dp))
                AVAILABLE_TIMEFRAMES.chunked(5).forEach { rowItems ->
                    Row(
                        modifier = Modifier.fillMaxWidth().padding(vertical = 4.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
                        rowItems.forEach { tf ->
                            val selected = tf == activeTimeframe
                            Box(
                                modifier = Modifier
                                    .weight(1f)
                                    .clip(RoundedCornerShape(12.dp))
                                    .background(if (selected) VelaColors.BullPillBg else VelaColors.SurfaceElevated)
                                    .border(1.2.dp, if (selected) VelaColors.AccentCyan else VelaColors.BorderSubtle, RoundedCornerShape(12.dp))
                                    .clickable { onPick(tf) }
                                    .padding(vertical = 12.dp),
                                contentAlignment = Alignment.Center,
                            ) {
                                Text(
                                    text = tf,
                                    fontSize = 14.sp,
                                    fontWeight = FontWeight.Bold,
                                    fontFamily = FontFamily.Monospace,
                                    color = if (selected) VelaColors.AccentCyan else VelaColors.TextPrimary,
                                )
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun ChartStylePickerDialog(
    strings: Strings,
    activeStyle: ChartStyle,
    onPick: (ChartStyle) -> Unit,
    onDismiss: () -> Unit,
) {
    val options = listOf(
        ChartStyle.CANDLES to strings.chartStyleCandles,
        ChartStyle.HOLLOW_CANDLES to strings.chartStyleHollow,
        ChartStyle.HEIKIN_ASHI to strings.chartStyleHeikinAshi,
        ChartStyle.BARS to strings.chartStyleBars,
        ChartStyle.LINE to strings.chartStyleLine,
        ChartStyle.AREA to strings.chartStyleArea,
    )
    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(20.dp),
            color = VelaColors.SurfaceCard,
            modifier = Modifier.fillMaxWidth().border(1.dp, VelaColors.BorderStrong, RoundedCornerShape(20.dp)),
        ) {
            Column(modifier = Modifier.padding(18.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(strings.chartStyleTitle, fontSize = 16.sp, fontWeight = FontWeight.Bold, color = VelaColors.TextPrimary)
                    Icon(Icons.Rounded.Close, contentDescription = null, tint = VelaColors.TextSecondary, modifier = Modifier.clickable(onClick = onDismiss))
                }
                Spacer(Modifier.height(10.dp))
                options.forEach { (style, label) ->
                    val selected = style == activeStyle
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(12.dp))
                            .background(if (selected) VelaColors.BullPillBg else Color.Transparent)
                            .clickable { onPick(style) }
                            .padding(horizontal = 12.dp, vertical = 12.dp),
                        verticalAlignment = Alignment.CenterVertically,
                        horizontalArrangement = Arrangement.SpaceBetween,
                    ) {
                        Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            Icon(
                                imageVector = styleIcon(style),
                                contentDescription = null,
                                tint = if (selected) VelaColors.AccentCyan else VelaColors.TextSecondary,
                                modifier = Modifier.size(20.dp),
                            )
                            Text(
                                text = label,
                                fontSize = 14.5.sp,
                                fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                                color = if (selected) VelaColors.AccentCyan else VelaColors.TextPrimary,
                            )
                        }
                        if (selected) {
                            Icon(Icons.Rounded.Check, contentDescription = null, tint = VelaColors.AccentCyan, modifier = Modifier.size(18.dp))
                        }
                    }
                }
            }
        }
    }
}

@Composable
fun PineStrategyDialog(
    state: TradingUiState,
    strings: Strings,
    showOverlays: Boolean,
    onToggleOverlays: () -> Unit,
    onRun: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(20.dp),
            color = VelaColors.SurfaceCard,
            modifier = Modifier.fillMaxWidth().border(1.dp, VelaColors.BorderStrong, RoundedCornerShape(20.dp)),
        ) {
            Column(modifier = Modifier.padding(18.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(strings.pineStudioTitle, fontSize = 15.sp, fontWeight = FontWeight.Bold, color = VelaColors.TextPrimary)
                    Icon(Icons.Rounded.Close, contentDescription = null, tint = VelaColors.TextSecondary, modifier = Modifier.clickable(onClick = onDismiss))
                }
                Spacer(Modifier.height(10.dp))
                // EMA Overlay toggle
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(10.dp))
                        .background(VelaColors.SurfaceElevated)
                        .clickable(onClick = onToggleOverlays)
                        .padding(horizontal = 12.dp, vertical = 10.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("EMA 20 / EMA 50 Overlay", fontSize = 13.5.sp, fontWeight = FontWeight.SemiBold, color = VelaColors.TextPrimary)
                    Text(
                        if (showOverlays) "ON" else "OFF",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        color = if (showOverlays) VelaColors.AccentCyan else VelaColors.TextMuted,
                    )
                }
                Spacer(Modifier.height(10.dp))
                state.pineStrategies.forEach { strat ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(10.dp))
                            .clickable { onRun(strat.id) }
                            .padding(vertical = 10.dp, horizontal = 6.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(modifier = Modifier.weight(1f)) {
                            Text(strat.name, fontSize = 14.sp, fontWeight = FontWeight.SemiBold, color = VelaColors.TextPrimary)
                            Text(strat.description.ifEmpty { strat.id }, fontSize = 11.sp, color = VelaColors.TextMuted)
                        }
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .background(VelaColors.BullPillBg)
                                .padding(horizontal = 10.dp, vertical = 5.dp),
                        ) {
                            Text("RUN", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = VelaColors.AccentCyan)
                        }
                    }
                    HorizontalDivider(color = VelaColors.BorderSubtle, thickness = 0.5.dp)
                }
            }
        }
    }
}

@Composable
fun Intel360Dialog(
    state: TradingUiState,
    strings: Strings,
    onDismiss: () -> Unit,
) {
    val intel = state.intelSummary
    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(20.dp),
            color = VelaColors.SurfaceCard,
            modifier = Modifier.fillMaxWidth().border(1.dp, VelaColors.AccentCyan.copy(alpha = 0.45f), RoundedCornerShape(20.dp)),
        ) {
            Column(modifier = Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(strings.intel360Title, fontSize = 14.sp, fontWeight = FontWeight.Bold, color = VelaColors.TextPrimary, modifier = Modifier.weight(1f))
                    Icon(Icons.Rounded.Close, contentDescription = null, tint = VelaColors.TextSecondary, modifier = Modifier.clickable(onClick = onDismiss))
                }
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(VelaColors.SurfaceElevated)
                        .padding(12.dp),
                ) {
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text("TradingView Live TA (${intel.symbol})", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = VelaColors.AccentCyan)
                        Text(
                            "Rating: ${intel.tvRating}  ·  RSI(14): ${intel.tvRsi?.let { formatPrice(it, 1) } ?: "—"}",
                            fontSize = 12.sp,
                            fontFamily = FontFamily.Monospace,
                            color = VelaColors.TextPrimary,
                        )
                    }
                }
                Box(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(VelaColors.SurfaceElevated)
                        .padding(12.dp),
                ) {
                    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                        Text("Key Structure Levels (On-Device)", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = VelaColors.BullBright)
                        Text(
                            "Support: ${intel.supportLevel?.let { formatPrice(it) } ?: "—"}  ·  Resistance: ${intel.resistanceLevel?.let { formatPrice(it) } ?: "—"}",
                            fontSize = 12.sp,
                            fontFamily = FontFamily.Monospace,
                            color = VelaColors.TextPrimary,
                        )
                    }
                }
                if (intel.edgeSummary.isNotEmpty()) {
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(12.dp))
                            .background(VelaColors.SurfaceElevated)
                            .padding(12.dp),
                    ) {
                        Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                            Text("Quant Summary", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = VelaColors.WarnAmber)
                            intel.edgeSummary.forEach { line ->
                                Text("• $line", fontSize = 11.5.sp, color = VelaColors.TextPrimary)
                            }
                        }
                    }
                }
            }
        }
    }
}
