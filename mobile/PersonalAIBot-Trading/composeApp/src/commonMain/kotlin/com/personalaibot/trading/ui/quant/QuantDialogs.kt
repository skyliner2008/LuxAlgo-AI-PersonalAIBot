package com.personalaibot.trading.ui.quant

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.theme.formatPrice


@Composable
internal fun GeminiLiveTpmDialog(
    state: TradingUiState,
    strings: Strings,
    onDismiss: () -> Unit,
) {
    val ls = state.liveSession
    val tpm = ls.tpm
    val barFraction = (tpm.utilizationPct / 100.0).toFloat().coerceIn(0.02f, 1f)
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
                    Text(strings.quantTpmTitle, fontSize = 15.sp, fontWeight = FontWeight.Bold, color = VelaColors.TextPrimary)
                    Icon(Icons.Rounded.Close, contentDescription = null, tint = VelaColors.TextSecondary, modifier = Modifier.clickable(onClick = onDismiss))
                }
                Text(
                    "Model: ${ls.model} (${ls.transport})\nMode: ${if (ls.hasApiKey) "Direct Gemini Live" else "On-Device Local Quant"} · Standalone",
                    fontSize = 12.sp,
                    fontFamily = FontFamily.Monospace,
                    color = VelaColors.AccentCyan,
                )
                Column(verticalArrangement = Arrangement.spacedBy(6.dp)) {
                    Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                        Text("Sliding 60s Usage", fontSize = 12.sp, color = VelaColors.TextSecondary)
                        Text("${tpm.usedTpm} / ${tpm.limitTpm} TPM (${formatPrice(tpm.utilizationPct, 1)}%)", fontSize = 12.sp, fontFamily = FontFamily.Monospace, color = VelaColors.TextPrimary)
                    }
                    Box(
                        modifier = Modifier
                            .fillMaxWidth()
                            .height(8.dp)
                            .clip(RoundedCornerShape(4.dp))
                            .background(VelaColors.SurfaceElevated),
                    ) {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth(barFraction)
                                .height(8.dp)
                                .clip(RoundedCornerShape(4.dp))
                                .background(
                                    Brush.horizontalGradient(
                                        listOf(VelaColors.BullGreen, if (tpm.throttled) VelaColors.BearRed else VelaColors.AccentCyan),
                                    ),
                                ),
                        )
                    }
                }
                Text(
                    "Router: Auto Free-Tier (Complexity-Based)\nMemory: 5-Layer SQLite (${state.memoryStats.activeVectorSpace}, L3=${state.memoryStats.archivalCount}, Graph=${state.memoryStats.graphNodesCount})\nLive Voice: gemini-4-live (∞ Bidi Audio) → gemini-live-1 (Fallback)\nPulse/Fast: 3.5/3.1-flash-lite (500/d) → 4-live (∞) → gemma-4\nDeep SMC: 3.5/3.1-flash-lite → 4-live → helium/hydrogen → gemma-4 → live-1",
                    fontSize = 11.sp,
                    lineHeight = 16.sp,
                    color = VelaColors.TextSecondary,
                )
            }
        }
    }
}

@Composable
internal fun AgentHistoryDialog(
    state: TradingUiState,
    strings: Strings,
    onOpenChat: () -> Unit,
    onOpenAutoBot: () -> Unit,
    onClear: () -> Unit,
    onDismiss: () -> Unit,
) {
    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(20.dp),
            color = VelaColors.SurfaceCard,
            modifier = Modifier.fillMaxWidth().border(1.dp, VelaColors.BorderStrong, RoundedCornerShape(20.dp)),
        ) {
            Column(modifier = Modifier.padding(18.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        strings.botHistoryTitle,
                        fontSize = 15.5.sp,
                        fontWeight = FontWeight.Bold,
                        color = VelaColors.TextPrimary,
                    )
                    Icon(Icons.Rounded.Close, contentDescription = null, tint = VelaColors.TextSecondary, modifier = Modifier.clickable(onClick = onDismiss))
                }

                // Quick Jump to Saved Chat
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .clip(RoundedCornerShape(12.dp))
                        .background(VelaColors.SurfaceElevated)
                        .clickable(onClick = onOpenChat)
                        .padding(12.dp),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Column(modifier = Modifier.weight(1f)) {
                        Text(
                            "${strings.quantTabChat} (${state.chatMessages.size} ${strings.quantMsgsCount})",
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Bold,
                            color = VelaColors.AccentCyan,
                        )
                        Text(
                            state.chatMessages.lastOrNull()?.content?.replace("\n", " ")?.take(52)
                                ?: strings.quantChatEmptyHint,
                            fontSize = 11.5.sp,
                            color = VelaColors.TextSecondary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                    Icon(Icons.Rounded.ChevronRight, contentDescription = null, tint = VelaColors.AccentCyan)
                }

                // 4-Agent Run History
                Text(
                    "${strings.botLatest4AgentTitle} (${state.agentRuns.size})",
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = VelaColors.TextSecondary,
                )
                if (state.agentRuns.isEmpty()) {
                    Text(
                        strings.botNoRunsYet,
                        fontSize = 12.sp,
                        color = VelaColors.TextMuted,
                    )
                } else {
                    LazyColumn(modifier = Modifier.height(170.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        items(state.agentRuns.take(8)) { run ->
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(10.dp))
                                    .background(VelaColors.SurfaceElevated)
                                    .clickable(onClick = onOpenAutoBot)
                                    .padding(10.dp),
                            ) {
                                Text("${run.finalAction.uppercase()} · ${run.symbol} (${run.modelUsed})", fontSize = 11.5.sp, fontWeight = FontWeight.Bold, color = VelaColors.AccentCyan)
                                run.orderSummary?.let {
                                    Text(it, fontSize = 11.sp, color = VelaColors.TextPrimary)
                                }
                            }
                        }
                    }
                }

                HorizontalDivider(color = VelaColors.BorderSubtle)
                Text(
                    text = strings.botClearAllChats,
                    fontSize = 13.sp,
                    color = VelaColors.BearBright,
                    modifier = Modifier.clickable {
                        onClear()
                        onDismiss()
                    },
                )
            }
        }
    }
}
