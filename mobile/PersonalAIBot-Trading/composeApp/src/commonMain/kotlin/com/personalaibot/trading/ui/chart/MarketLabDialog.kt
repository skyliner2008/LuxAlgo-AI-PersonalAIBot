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
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.network.MobileNewsMacroBundle
import com.personalaibot.trading.network.NewsAndMacroProvider
import com.personalaibot.trading.quant.SetupScannerAndRegimeEngine
import com.personalaibot.trading.quant.TimeMachineResult
import com.personalaibot.trading.quant.TimeMachineVerdict
import com.personalaibot.trading.quant.TradeTimeMachineEngine
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.theme.formatPrice

private enum class MobileLabTab { TIME_MACHINE, NEWS_MACRO, SCANNER, SECTORS }

/**
 * Mobile Market Lab Modal (opened from Chart ⋮ Intel button):
 *  1. Trade Time Machine (10,000-path on-device bootstrap replay + historical backtest)
 *  2. Live Multi-Source News + Forex Factory Economic Calendar
 *  3. Setup Scanner + Confirmed-Close Entry Timer + Market Regime Filter
 *  4. Sector Rotation Map + Bar Replay launch
 */
@Composable
fun MarketLabDialog(
    state: TradingUiState,
    onStartReplay: () -> Unit,
    onDismiss: () -> Unit,
) {
    val isTh = state.lang == AppLang.TH
    var tab by remember { mutableStateOf(MobileLabTab.TIME_MACHINE) }
    var tmSide by remember { mutableStateOf("LONG") }
    var tmResult by remember(state.activeSymbol, state.activeTimeframe, tmSide) {
        val px = state.activePrice.takeIf { it > 0.0 } ?: state.bars.lastOrNull()?.close ?: 100.0
        val sl = if (tmSide == "LONG") px * 0.994 else px * 1.006
        val tp = if (tmSide == "LONG") px * 1.012 else px * 0.988
        mutableStateOf<TimeMachineResult?>(
            TradeTimeMachineEngine.run(
                symbol = state.activeDisplaySymbol,
                timeframe = state.activeTimeframe,
                side = tmSide,
                entry = px,
                stopLoss = sl,
                takeProfit = tp,
                bars = state.bars,
                paths = 10_000,
            ),
        )
    }
    val regime = remember(state.bars) { SetupScannerAndRegimeEngine.computeRegime(state.bars) }
    val setups = remember(state.activeDisplaySymbol, state.activeTimeframe, state.bars) {
        SetupScannerAndRegimeEngine.scanSetups(state.activeDisplaySymbol, state.activeTimeframe, state.bars)
    }
    val sectors = remember(state.watchlist) { SetupScannerAndRegimeEngine.buildSectorRotation(state.watchlist) }

    var newsBundle by remember { mutableStateOf<MobileNewsMacroBundle?>(null) }
    var loadingNews by remember { mutableStateOf(false) }

    LaunchedEffect(tab, state.activeSymbol) {
        if (tab == MobileLabTab.NEWS_MACRO && newsBundle == null && !loadingNews) {
            loadingNews = true
            newsBundle = runCatching { NewsAndMacroProvider.fetchBundle(state.activeSymbol) }.getOrNull()
            loadingNews = false
        }
    }

    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(20.dp),
            color = VelaColors.SurfaceCard,
            modifier = Modifier.fillMaxWidth().border(1.dp, VelaColors.AccentCyan.copy(alpha = 0.45f), RoundedCornerShape(20.dp)),
        ) {
            Column(
                modifier = Modifier.padding(16.dp).heightIn(max = 580.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = if (isTh) "Market Lab · ${state.activeDisplaySymbol}" else "Market Lab · ${state.activeDisplaySymbol}",
                        fontSize = 14.sp,
                        fontWeight = FontWeight.Bold,
                        color = VelaColors.TextPrimary,
                        modifier = Modifier.weight(1f),
                    )
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(6.dp))
                            .background(VelaColors.WarnAmber.copy(alpha = 0.16f))
                            .border(0.7.dp, VelaColors.WarnAmber.copy(alpha = 0.5f), RoundedCornerShape(6.dp))
                            .clickable {
                                onDismiss()
                                onStartReplay()
                            }
                            .padding(horizontal = 8.dp, vertical = 3.dp),
                    ) {
                        Text(
                            text = if (isTh) "▶ ย้อนแท่ง" else "▶ Replay",
                            fontSize = 10.sp,
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.Bold,
                            color = VelaColors.WarnAmber,
                        )
                    }
                    Icon(
                        Icons.Rounded.Close,
                        contentDescription = null,
                        tint = VelaColors.TextSecondary,
                        modifier = Modifier.padding(start = 8.dp).clickable(onClick = onDismiss),
                    )
                }

                // Sub-tabs
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    listOf(
                        MobileLabTab.TIME_MACHINE to "10K Sim",
                        MobileLabTab.NEWS_MACRO to if (isTh) "ข่าว+FF" else "News+FF",
                        MobileLabTab.SCANNER to if (isTh) "สแกน" else "Scanner",
                        MobileLabTab.SECTORS to if (isTh) "กลุ่ม" else "Sectors",
                    ).forEach { (id, label) ->
                        val active = tab == id
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(8.dp))
                                .background(if (active) VelaColors.AccentCyan.copy(alpha = 0.18f) else VelaColors.SurfaceElevated)
                                .border(
                                    0.7.dp,
                                    if (active) VelaColors.AccentCyan else VelaColors.BorderSubtle,
                                    RoundedCornerShape(8.dp),
                                )
                                .clickable { tab = id }
                                .padding(vertical = 6.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(
                                text = label,
                                fontSize = 10.sp,
                                fontWeight = FontWeight.Bold,
                                color = if (active) VelaColors.AccentCyan else VelaColors.TextSecondary,
                                maxLines = 1,
                            )
                        }
                    }
                }

                Column(
                    modifier = Modifier.fillMaxWidth().weight(1f, fill = false).verticalScroll(rememberScrollState()),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    when (tab) {
                        MobileLabTab.TIME_MACHINE -> {
                            Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                                listOf("LONG", "SHORT").forEach { s ->
                                    val sel = tmSide == s
                                    val c = if (s == "LONG") VelaColors.BullBright else VelaColors.BearBright
                                    Box(
                                        modifier = Modifier
                                            .weight(1f)
                                            .clip(RoundedCornerShape(8.dp))
                                            .background(if (sel) c.copy(alpha = 0.18f) else VelaColors.SurfaceElevated)
                                            .border(0.8.dp, if (sel) c else VelaColors.BorderSubtle, RoundedCornerShape(8.dp))
                                            .clickable { tmSide = s }
                                            .padding(vertical = 6.dp),
                                        contentAlignment = Alignment.Center,
                                    ) {
                                        Text(s, fontSize = 11.sp, fontWeight = FontWeight.Bold, color = if (sel) c else VelaColors.TextSecondary)
                                    }
                                }
                            }
                            tmResult?.let { tm ->
                                val vColor = when (tm.verdict) {
                                    TimeMachineVerdict.FAVORABLE_EDGE -> VelaColors.BullBright
                                    TimeMachineVerdict.NEGATIVE_EDGE -> VelaColors.BearBright
                                    else -> VelaColors.WarnAmber
                                }
                                Column(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(12.dp))
                                        .background(VelaColors.SurfaceElevated)
                                        .padding(12.dp),
                                    verticalArrangement = Arrangement.spacedBy(6.dp),
                                ) {
                                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                        Text("${tm.symbol} ${tm.side} (${tm.rewardRisk}R)", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = VelaColors.TextPrimary)
                                        Text(tm.verdict.name, fontSize = 10.sp, fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace, color = vColor)
                                    }
                                    Text(
                                        "Entry ${formatPrice(tm.entry)} · SL ${formatPrice(tm.stopLoss)} · TP ${formatPrice(tm.takeProfit)}",
                                        fontSize = 10.5.sp,
                                        fontFamily = FontFamily.Monospace,
                                        color = VelaColors.TextSecondary,
                                    )
                                    Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                        Text("TP First: ${tm.targetFirstPct}%", fontSize = 11.5.sp, fontWeight = FontWeight.Bold, color = VelaColors.BullBright)
                                        Text("SL First: ${tm.stopFirstPct}%", fontSize = 11.5.sp, fontWeight = FontWeight.Bold, color = VelaColors.BearBright)
                                        Text("Avg: ${if (tm.avgR >= 0) "+" else ""}${tm.avgR}R", fontSize = 11.5.sp, fontWeight = FontWeight.Bold, color = vColor)
                                    }
                                    Text(
                                        "10,000 Replays · BE WR ${tm.breakevenWinRatePct}% · P10/P90: ${tm.p10R}R / +${tm.p90R}R",
                                        fontSize = 10.sp,
                                        fontFamily = FontFamily.Monospace,
                                        color = VelaColors.TextMuted,
                                    )
                                    Text(
                                        "History: ${tm.historicalTargetFirst} TP / ${tm.historicalStopFirst} SL / ${tm.historicalOpen} Open (WR ${tm.historicalWinRatePct}%)",
                                        fontSize = 10.sp,
                                        fontFamily = FontFamily.Monospace,
                                        color = VelaColors.AccentCyan,
                                    )
                                }
                            }
                        }

                        MobileLabTab.NEWS_MACRO -> {
                            if (loadingNews && newsBundle == null) {
                                Text(
                                    if (isTh) "กำลังดึงข่าวสด & Forex Factory..." else "Loading live news & Forex Factory...",
                                    fontSize = 11.sp,
                                    color = VelaColors.TextMuted,
                                )
                            } else {
                                val b = newsBundle
                                Text(
                                    text = if (isTh) "ปฏิทิน Forex Factory (ข่าวแรง: ${b?.highImpactCount ?: 0})" else "Forex Factory Calendar (High: ${b?.highImpactCount ?: 0})",
                                    fontSize = 11.5.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = VelaColors.WarnAmber,
                                )
                                (b?.calendarEvents ?: emptyList()).take(8).forEach { ev ->
                                    val impCol = when (ev.impact) {
                                        "High" -> VelaColors.BearBright
                                        "Medium" -> VelaColors.WarnAmber
                                        else -> VelaColors.TextMuted
                                    }
                                    Column(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .clip(RoundedCornerShape(8.dp))
                                            .background(VelaColors.SurfaceElevated)
                                            .padding(8.dp),
                                    ) {
                                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                            Text("[${ev.country}] ${ev.title}", fontSize = 11.sp, fontWeight = FontWeight.SemiBold, color = VelaColors.TextPrimary, maxLines = 1, overflow = TextOverflow.Ellipsis, modifier = Modifier.weight(1f))
                                            Text(ev.impact, fontSize = 9.5.sp, fontWeight = FontWeight.Bold, color = impCol)
                                        }
                                        Text("${ev.dateLabel}  Fcst:${ev.forecast.ifEmpty { "-" }}  Prev:${ev.previous.ifEmpty { "-" }}", fontSize = 9.5.sp, fontFamily = FontFamily.Monospace, color = VelaColors.TextMuted)
                                    }
                                }
                                Spacer(Modifier.height(4.dp))
                                Text(
                                    text = if (isTh) "ข่าวสด (${b?.sourcesOk?.joinToString(", ") ?: "-"})" else "Live News (${b?.sourcesOk?.joinToString(", ") ?: "-"})",
                                    fontSize = 11.5.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = VelaColors.AccentCyan,
                                )
                                (b?.news ?: emptyList()).take(10).forEach { item ->
                                    Column(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .clip(RoundedCornerShape(8.dp))
                                            .background(VelaColors.SurfaceElevated)
                                            .padding(8.dp),
                                    ) {
                                        Text(item.title, fontSize = 11.sp, color = VelaColors.TextPrimary, maxLines = 2, overflow = TextOverflow.Ellipsis)
                                        Text("${item.source} · ${item.tags.joinToString(" · ")}", fontSize = 9.5.sp, fontFamily = FontFamily.Monospace, color = VelaColors.AccentCyan)
                                    }
                                }
                            }
                        }

                        MobileLabTab.SCANNER -> {
                            Column(
                                modifier = Modifier.fillMaxWidth().clip(RoundedCornerShape(10.dp)).background(VelaColors.SurfaceElevated).padding(10.dp),
                                verticalArrangement = Arrangement.spacedBy(3.dp),
                            ) {
                                Text("Market Regime: ${regime.regime.name}", fontSize = 12.sp, fontWeight = FontWeight.Bold, color = VelaColors.AccentCyan)
                                Text(
                                    "ER(10): ${regime.efficiencyRatio10} · ATR: ${regime.atrPct}% · Bias: ${regime.trendBias} · Mode: ${regime.recommendedFamily}",
                                    fontSize = 10.sp,
                                    fontFamily = FontFamily.Monospace,
                                    color = VelaColors.TextSecondary,
                                )
                            }
                            if (setups.isEmpty()) {
                                Text(
                                    if (isTh) "ยังไม่พบ Setup ที่ปิดแท่งยืนยันในแท่งล่าสุด" else "No confirmed-close setups on latest bar.",
                                    fontSize = 11.sp,
                                    color = VelaColors.TextMuted,
                                )
                            } else {
                                setups.forEach { s ->
                                    Column(
                                        modifier = Modifier
                                            .fillMaxWidth()
                                            .clip(RoundedCornerShape(10.dp))
                                            .background(VelaColors.SurfaceElevated)
                                            .clickable {
                                                tmSide = s.side
                                                tmResult = TradeTimeMachineEngine.run(
                                                    symbol = s.symbol,
                                                    timeframe = s.timeframe,
                                                    side = s.side,
                                                    entry = s.suggestedEntry,
                                                    stopLoss = s.suggestedStopLoss,
                                                    takeProfit = s.suggestedTakeProfit,
                                                    bars = state.bars,
                                                )
                                                tab = MobileLabTab.TIME_MACHINE
                                            }
                                            .padding(10.dp),
                                        verticalArrangement = Arrangement.spacedBy(3.dp),
                                    ) {
                                        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                                            Text("${s.pattern} (${s.side})", fontSize = 11.sp, fontWeight = FontWeight.Bold, color = if (s.side == "LONG") VelaColors.BullBright else VelaColors.BearBright)
                                            Text("${s.entryStatus} · ${s.confidence}%", fontSize = 10.sp, fontFamily = FontFamily.Monospace, color = VelaColors.WarnAmber)
                                        }
                                        Text(s.rationale, fontSize = 10.sp, color = VelaColors.TextSecondary)
                                        Text(
                                            if (isTh) "แตะเพื่อจำลอง 10,000 รอบใน Time Machine →" else "Tap to simulate 10K replays in Time Machine →",
                                            fontSize = 9.5.sp,
                                            color = VelaColors.AccentCyan,
                                        )
                                    }
                                }
                            }
                        }

                        MobileLabTab.SECTORS -> {
                            Text(
                                if (isTh) "TradingView TA: ${state.intelSummary.tvRating} · RSI ${state.intelSummary.tvRsi?.let { formatPrice(it, 1) } ?: "-"}"
                                else "TradingView TA: ${state.intelSummary.tvRating} · RSI ${state.intelSummary.tvRsi?.let { formatPrice(it, 1) } ?: "-"}",
                                fontSize = 11.sp,
                                fontFamily = FontFamily.Monospace,
                                color = VelaColors.AccentCyan,
                            )
                            sectors.forEach { sec ->
                                val col = if (sec.avgChangePct >= 0.0) VelaColors.BullBright else VelaColors.BearBright
                                Row(
                                    modifier = Modifier
                                        .fillMaxWidth()
                                        .clip(RoundedCornerShape(10.dp))
                                        .background(VelaColors.SurfaceElevated)
                                        .padding(10.dp),
                                    horizontalArrangement = Arrangement.SpaceBetween,
                                    verticalAlignment = Alignment.CenterVertically,
                                ) {
                                    Column(Modifier.weight(1f)) {
                                        Text(sec.sector, fontSize = 11.5.sp, fontWeight = FontWeight.Bold, color = VelaColors.TextPrimary)
                                        Text(
                                            "RS ${if (sec.relativeStrength >= 0) "+" else ""}${sec.relativeStrength}% · ${sec.advancers}▲/${sec.decliners}▼ · Top ${sec.leaderSymbol ?: "-"}",
                                            fontSize = 9.5.sp,
                                            fontFamily = FontFamily.Monospace,
                                            color = VelaColors.TextMuted,
                                        )
                                    }
                                    Text(
                                        "${if (sec.avgChangePct >= 0) "+" else ""}${sec.avgChangePct}%",
                                        fontSize = 12.sp,
                                        fontFamily = FontFamily.Monospace,
                                        fontWeight = FontWeight.Bold,
                                        color = col,
                                    )
                                }
                            }
                        }
                    }
                }
            }
        }
    }
}
