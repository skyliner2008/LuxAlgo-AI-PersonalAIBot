package com.personalaibot.trading.ui.quant

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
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
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import com.personalaibot.trading.model.PositionItem
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.theme.formatPrice
import com.personalaibot.trading.ui.screens.*
@Composable
internal fun AutoBotReturnVolCard(
    trades: List<ClosedTradeRecord>,
    lang: AppLang,
) {
    val summary = remember(trades) { AutoBotReturnVolHelper.summarize(trades) }
    val badgeColor = when (summary.state) {
        ReturnVolState.TAIL_RISK -> VelaColors.BearBright
        ReturnVolState.SMOOTH -> VelaColors.BullBright
        ReturnVolState.VOLATILE -> VelaColors.WarnAmber
        ReturnVolState.INSUFFICIENT, ReturnVolState.EMPTY -> VelaColors.TextMuted
    }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(VelaColors.SurfaceCard)
            .border(1.dp, VelaColors.BorderSubtle, RoundedCornerShape(16.dp))
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = AutoBotReturnVolHelper.cardTitle(lang),
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                color = VelaColors.TextPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(6.dp))
                    .background(badgeColor.copy(alpha = 0.14f))
                    .border(0.6.dp, badgeColor.copy(alpha = 0.4f), RoundedCornerShape(6.dp))
                    .padding(horizontal = 6.dp, vertical = 2.dp),
            ) {
                Text(
                    text = AutoBotReturnVolHelper.stateBadge(summary.state, lang),
                    fontSize = 8.5.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace,
                    color = badgeColor,
                    maxLines = 1,
                )
            }
        }
        if (summary.state == ReturnVolState.EMPTY || summary.state == ReturnVolState.INSUFFICIENT) {
            Text(
                text = AutoBotReturnVolHelper.emptyHint(lang),
                fontSize = 10.sp,
                color = VelaColors.TextMuted,
            )
        } else {
            Text(
                text = AutoBotReturnVolHelper.metricsText(summary, lang),
                fontSize = 10.sp,
                fontFamily = FontFamily.Monospace,
                color = if (summary.state == ReturnVolState.TAIL_RISK) VelaColors.BearBright else VelaColors.AccentCyan,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
internal fun AutoBotRegimeDriftCard(
    trades: List<ClosedTradeRecord>,
    lang: AppLang,
) {
    val summary = remember(trades) { AutoBotRegimeDriftHelper.summarize(trades) }
    val badgeColor = when (summary.state) {
        RegimeDriftState.IMPROVING -> VelaColors.BullBright
        RegimeDriftState.DECAYING -> VelaColors.BearBright
        RegimeDriftState.STABLE -> VelaColors.AccentCyan
        RegimeDriftState.LOW_SAMPLE -> VelaColors.TextMuted
    }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(VelaColors.SurfaceCard)
            .border(1.dp, VelaColors.BorderSubtle, RoundedCornerShape(16.dp))
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = AutoBotRegimeDriftHelper.cardTitle(lang),
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                color = VelaColors.TextPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(6.dp))
                    .background(badgeColor.copy(alpha = 0.14f))
                    .border(0.6.dp, badgeColor.copy(alpha = 0.4f), RoundedCornerShape(6.dp))
                    .padding(horizontal = 6.dp, vertical = 2.dp),
            ) {
                Text(
                    text = AutoBotRegimeDriftHelper.stateBadge(summary.state, lang),
                    fontSize = 8.5.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace,
                    color = badgeColor,
                    maxLines = 1,
                )
            }
        }
        if (summary.state == RegimeDriftState.LOW_SAMPLE) {
            Text(
                text = AutoBotRegimeDriftHelper.emptyHint(lang),
                fontSize = 10.sp,
                color = VelaColors.TextMuted,
            )
        } else {
            Text(
                text = AutoBotRegimeDriftHelper.metricsText(summary, lang),
                fontSize = 10.sp,
                fontFamily = FontFamily.Monospace,
                color = badgeColor,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
internal fun AutoBotPnlSkewCard(
    trades: List<ClosedTradeRecord>,
    lang: AppLang,
) {
    val summary = remember(trades) { AutoBotPnlSkewHelper.summarize(trades) }
    val badgeColor = when (summary.state) {
        PnlSkewState.LOTTERY_DRIVEN -> VelaColors.WarnAmber
        PnlSkewState.NEGATIVE_SKEW -> VelaColors.BearBright
        PnlSkewState.BALANCED -> VelaColors.BullBright
        PnlSkewState.EMPTY -> VelaColors.TextMuted
    }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(VelaColors.SurfaceCard)
            .border(1.dp, VelaColors.BorderSubtle, RoundedCornerShape(16.dp))
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = AutoBotPnlSkewHelper.cardTitle(lang),
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                color = VelaColors.TextPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(6.dp))
                    .background(badgeColor.copy(alpha = 0.14f))
                    .border(0.6.dp, badgeColor.copy(alpha = 0.4f), RoundedCornerShape(6.dp))
                    .padding(horizontal = 6.dp, vertical = 2.dp),
            ) {
                Text(
                    text = AutoBotPnlSkewHelper.stateBadge(summary.state, lang),
                    fontSize = 8.5.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace,
                    color = badgeColor,
                    maxLines = 1,
                )
            }
        }
        if (summary.state == PnlSkewState.EMPTY) {
            Text(
                text = AutoBotPnlSkewHelper.emptyHint(lang),
                fontSize = 10.sp,
                color = VelaColors.TextMuted,
            )
        } else {
            Text(
                text = AutoBotPnlSkewHelper.metricsText(summary, lang),
                fontSize = 10.sp,
                fontFamily = FontFamily.Monospace,
                color = badgeColor,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
internal fun AutoBotCooldownGuardCard(
    equity: Double,
    maxDrawdownUsd: Double,
    maxDrawdownPct: Double,
    trades: List<ClosedTradeRecord>,
    lang: AppLang,
) {
    val guard = remember(equity, maxDrawdownUsd, maxDrawdownPct, trades) {
        AutoBotCooldownGuardHelper.evaluate(
            currentEquity = equity,
            maxDrawdownUsd = maxDrawdownUsd,
            maxDrawdownPct = maxDrawdownPct,
            tradesNewestFirst = trades,
        )
    }
    val tone = when (guard.action) {
        AutoBotGuardAction.COOLDOWN -> VelaColors.BearBright
        AutoBotGuardAction.REDUCE_SIZE -> VelaColors.WarnAmber
        AutoBotGuardAction.ACTIVE -> VelaColors.BullBright
    }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(VelaColors.SurfaceCard)
            .border(1.dp, tone.copy(alpha = if (guard.action == AutoBotGuardAction.ACTIVE) 0.28f else 0.55f), RoundedCornerShape(16.dp))
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = AutoBotCooldownGuardHelper.cardTitle(lang),
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                color = VelaColors.TextPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(4.dp))
                    .background(tone.copy(alpha = 0.14f))
                    .border(0.6.dp, tone.copy(alpha = 0.45f), RoundedCornerShape(4.dp))
                    .padding(horizontal = 6.dp, vertical = 1.dp),
            ) {
                Text(
                    text = AutoBotCooldownGuardHelper.actionLabel(guard.action, lang),
                    fontSize = 8.5.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace,
                    color = tone,
                    maxLines = 1,
                )
            }
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            AutoBotExtremeMiniBox(
                label = AutoBotCooldownGuardHelper.streakLabel(lang),
                value = "${guard.consecutiveLosses}L",
                sub = if (guard.recommendedPauseMin > 0) "${guard.recommendedPauseMin}m" else "OK",
                valueColor = if (guard.triggeredByStreak) tone else VelaColors.TextPrimary,
                modifier = Modifier.weight(1f),
            )
            AutoBotExtremeMiniBox(
                label = AutoBotCooldownGuardHelper.ddLabel(lang),
                value = "${OrderSpreadCostHelper.formatFixed(guard.drawdownPct, 1)}%",
                sub = "+${OrderSpreadCostHelper.formatFixed(guard.requiredReturnPct, 1)}%",
                valueColor = if (guard.triggeredByDrawdown) tone else VelaColors.TextPrimary,
                modifier = Modifier.weight(1f),
            )
            AutoBotExtremeMiniBox(
                label = AutoBotCooldownGuardHelper.sizeLabel(lang),
                value = "${OrderSpreadCostHelper.formatFixed(guard.sizeMultiplier, 1)}x",
                sub = if (guard.action == AutoBotGuardAction.ACTIVE) "FULL" else "CAP",
                valueColor = tone,
                modifier = Modifier.weight(1f),
            )
        }
    }
}

@Composable
internal fun AutoBotHourEdgeCard(
    trades: List<ClosedTradeRecord>,
    lang: AppLang,
) {
    val summary = remember(trades) { AutoBotHourEdgeHelper.summarize(trades) }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(VelaColors.SurfaceCard)
            .border(1.dp, VelaColors.BorderSubtle, RoundedCornerShape(16.dp))
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = AutoBotHourEdgeHelper.cardTitle(lang),
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                color = VelaColors.TextPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            if (summary.bestBlock != null || summary.worstBlock != null) {
                Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                    summary.bestBlock?.let { best ->
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(4.dp))
                                .background(VelaColors.BullBright.copy(alpha = 0.14f))
                                .border(0.6.dp, VelaColors.BullBright.copy(alpha = 0.45f), RoundedCornerShape(4.dp))
                                .padding(horizontal = 5.dp, vertical = 1.dp),
                        ) {
                            Text(
                                text = "${AutoBotHourEdgeHelper.bestTag(lang)} ${best.hoursLabel}",
                                fontSize = 8.5.sp,
                                fontWeight = FontWeight.Bold,
                                fontFamily = FontFamily.Monospace,
                                color = VelaColors.BullBright,
                                maxLines = 1,
                            )
                        }
                    }
                    summary.worstBlock?.let { worst ->
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(4.dp))
                                .background(VelaColors.BearBright.copy(alpha = 0.14f))
                                .border(0.6.dp, VelaColors.BearBright.copy(alpha = 0.45f), RoundedCornerShape(4.dp))
                                .padding(horizontal = 5.dp, vertical = 1.dp),
                        ) {
                            Text(
                                text = "${AutoBotHourEdgeHelper.worstTag(lang)} ${worst.hoursLabel}",
                                fontSize = 8.5.sp,
                                fontWeight = FontWeight.Bold,
                                fontFamily = FontFamily.Monospace,
                                color = VelaColors.BearBright,
                                maxLines = 1,
                            )
                        }
                    }
                }
            }
        }
        if (summary.validTrades == 0) {
            Text(
                text = AutoBotHourEdgeHelper.emptyHint(lang),
                fontSize = 10.sp,
                color = VelaColors.TextMuted,
            )
        } else {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                for (b in summary.buckets) {
                    val col = when {
                        b.trades == 0 -> VelaColors.TextMuted
                        b.netPnlUsd > 1e-9 -> VelaColors.BullBright
                        b.netPnlUsd < -1e-9 -> VelaColors.BearBright
                        else -> VelaColors.TextSecondary
                    }
                    val wr = b.winRatePct?.let { "${it.toInt()}%" } ?: "—"
                    AutoBotExtremeMiniBox(
                        label = b.block.hoursLabel,
                        value = if (b.trades == 0) "—" else AutoBotSessionHelper.formatSignedUsd(b.netPnlUsd),
                        sub = "${b.trades}t · $wr",
                        valueColor = col,
                        modifier = Modifier.weight(1f),
                    )
                }
            }
        }
    }
}

@Composable
internal fun AutoBotSessionCard(
    trades: List<ClosedTradeRecord>,
    lang: AppLang,
) {
    val summary = remember(trades) { AutoBotSessionHelper.summarize(trades) }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(VelaColors.SurfaceCard)
            .border(1.dp, VelaColors.BorderSubtle, RoundedCornerShape(16.dp))
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = AutoBotSessionHelper.cardTitle(lang),
                fontSize = 12.5.sp,
                fontWeight = FontWeight.Bold,
                color = VelaColors.TextPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f).padding(end = 6.dp),
            )
            if (summary.bestSession != null) {
                Text(
                    text = "${AutoBotSessionHelper.bestTag(lang)} · ${AutoBotSessionHelper.sessionLabel(summary.bestSession, lang)}",
                    fontSize = 9.5.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace,
                    color = VelaColors.BullBright,
                    maxLines = 1,
                )
            }
        }
        if (summary.validTrades == 0) {
            Text(
                text = AutoBotSessionHelper.emptyHint(lang),
                fontSize = 10.5.sp,
                color = VelaColors.TextSecondary,
            )
        } else {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(6.dp),
            ) {
                summary.buckets.forEach { b ->
                    val isBest = summary.bestSession == b.session
                    val isPos = b.trades > 0 && b.netPnlUsd > 1e-9
                    val isNeg = b.trades > 0 && b.netPnlUsd < -1e-9
                    val barFrac = if (summary.maxAbsPnlUsd > 0.0) {
                        (kotlin.math.abs(b.netPnlUsd) / summary.maxAbsPnlUsd).toFloat().coerceIn(0f, 1f)
                    } else 0f
                    val pnlColor = when {
                        isPos -> VelaColors.BullBright
                        isNeg -> VelaColors.BearBright
                        else -> VelaColors.TextMuted
                    }
                    Column(
                        modifier = Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(10.dp))
                            .background(VelaColors.SurfaceElevated)
                            .border(
                                width = if (isBest) 1.dp else 0.7.dp,
                                color = if (isBest) VelaColors.BullBright.copy(alpha = 0.65f) else VelaColors.BorderSubtle,
                                shape = RoundedCornerShape(10.dp),
                            )
                            .padding(horizontal = 8.dp, vertical = 7.dp),
                        verticalArrangement = Arrangement.spacedBy(3.dp),
                    ) {
                        Row(
                            modifier = Modifier.fillMaxWidth(),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = AutoBotSessionHelper.sessionLabel(b.session, lang),
                                fontSize = 10.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = VelaColors.TextSecondary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Text(
                                text = b.session.hoursLabel,
                                fontSize = 8.sp,
                                fontFamily = FontFamily.Monospace,
                                color = VelaColors.TextMuted,
                                maxLines = 1,
                            )
                        }
                        Text(
                            text = if (b.trades == 0) "—" else AutoBotSessionHelper.formatSignedUsd(b.netPnlUsd),
                            fontSize = 12.sp,
                            fontWeight = FontWeight.Bold,
                            fontFamily = FontFamily.Monospace,
                            color = pnlColor,
                            maxLines = 1,
                        )
                        Text(
                            text = if (b.trades == 0) {
                                "0"
                            } else {
                                val wr = b.winRatePct?.let { "${kotlin.math.round(it).toInt()}%" } ?: "—"
                                "${b.trades} · $wr · PF ${AutoBotSessionHelper.formatPf(b)}"
                            },
                            fontSize = 8.5.sp,
                            fontFamily = FontFamily.Monospace,
                            color = VelaColors.TextMuted,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Box(
                            modifier = Modifier
                                .fillMaxWidth()
                                .height(3.dp)
                                .clip(RoundedCornerShape(2.dp))
                                .background(VelaColors.BorderSubtle),
                        ) {
                            if (b.trades > 0 && barFrac > 0f) {
                                Box(
                                    modifier = Modifier
                                        .fillMaxWidth(barFrac)
                                        .height(3.dp)
                                        .clip(RoundedCornerShape(2.dp))
                                        .background(if (isPos) VelaColors.BullBright else VelaColors.BearBright),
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
internal fun AutoBotPerformanceCard(
    trades: List<ClosedTradeRecord>,
    lang: AppLang,
) {
    fun t5(th: String, en: String, zh: String, vi: String, id: String): String = when (lang) {
        AppLang.TH -> th
        AppLang.EN -> en
        AppLang.ZH -> zh
        AppLang.VI -> vi
        AppLang.ID -> id
    }

    val perf = remember(trades) { AutoBotPerformanceHelper.summarize(trades) }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(VelaColors.SurfaceCard)
            .border(1.dp, VelaColors.BorderSubtle, RoundedCornerShape(16.dp))
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = t5(
                    "ผลงานตามฝั่ง & รูปแบบการปิดไม้",
                    "Direction Hit-Rate & Exit Mix",
                    "多空胜率与平仓构成",
                    "Tỷ lệ Long/Short & Thoát lệnh",
                    "Win-Rate Arah & Mix Exit",
                ),
                fontSize = 12.5.sp,
                fontWeight = FontWeight.Bold,
                color = VelaColors.TextPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f).padding(end = 6.dp),
            )
            Text(
                text = if (perf.totalClosed > 0) {
                    "${perf.totalClosed} ${t5("ไม้", "closed", "笔", "lệnh", "tutup")}"
                } else {
                    t5("ยังไม่มีประวัติ", "No trades yet", "暂无记录", "Chưa có lệnh", "Belum ada")
                },
                fontSize = 10.sp,
                fontFamily = FontFamily.Monospace,
                color = VelaColors.TextMuted,
            )
        }

        if (perf.totalClosed == 0) {
            Text(
                text = t5(
                    "เมื่อปิดออเดอร์จำลองแล้ว จะสรุป Win Rate / PF แยก Long-Short และสัดส่วน TP/SL/Manual อัตโนมัติ",
                    "Close a paper trade to view Long vs Short win rate, PF & TP/SL/Manual mix.",
                    "平仓模拟单后将自动汇总多空胜率、盈亏比与止盈/止损/手动占比。",
                    "Đóng lệnh paper để xem tỷ lệ thắng Long/Short, PF và TP/SL/Manual.",
                    "Tutup posisi paper untuk melihat win-rate Long/Short, PF & mix TP/SL/Manual.",
                ),
                fontSize = 10.5.sp,
                color = VelaColors.TextSecondary,
            )
        } else {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                DirectionPerfTile(
                    label = t5("LONG (ขาขึ้น)", "LONG", "多头 LONG", "LONG", "LONG"),
                    stats = perf.longStats,
                    isBest = perf.bestDirection == "long",
                    accent = VelaColors.BullBright,
                    lang = lang,
                    modifier = Modifier.weight(1f),
                )
                DirectionPerfTile(
                    label = t5("SHORT (ขาลง)", "SHORT", "空头 SHORT", "SHORT", "SHORT"),
                    stats = perf.shortStats,
                    isBest = perf.bestDirection == "short",
                    accent = VelaColors.BearBright,
                    lang = lang,
                    modifier = Modifier.weight(1f),
                )
            }

            // TP / SL / Manual Exit Mix Bar
            val mix = perf.exitMix
            Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = t5("สัดส่วนออกออเดอร์", "Exit Mix", "平仓占比", "Tỷ trọng thoát", "Mix Exit") +
                            " · TP ${mix.tpHits} · SL ${mix.slHits} · " +
                            t5("มือ", "MAN", "手动", "THỦ", "MAN") + " ${mix.manualCloses}",
                        fontSize = 10.sp,
                        fontFamily = FontFamily.Monospace,
                        color = VelaColors.TextSecondary,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                    Text(
                        text = "${t5("ฟี", "Fees", "费", "Phí", "Fee")} $${formatPrice(perf.totalFeesUsd, 2)}",
                        fontSize = 9.5.sp,
                        fontFamily = FontFamily.Monospace,
                        color = VelaColors.WarnAmber,
                    )
                }
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .height(5.dp)
                        .clip(RoundedCornerShape(3.dp))
                        .background(VelaColors.BorderSubtle),
                ) {
                    if (mix.tpHits > 0) {
                        Box(modifier = Modifier.weight(mix.tpHits.toFloat()).height(5.dp).background(VelaColors.BullBright))
                    }
                    if (mix.slHits > 0) {
                        Box(modifier = Modifier.weight(mix.slHits.toFloat()).height(5.dp).background(VelaColors.BearBright))
                    }
                    if (mix.manualCloses > 0) {
                        Box(modifier = Modifier.weight(mix.manualCloses.toFloat()).height(5.dp).background(VelaColors.AccentCyan))
                    }
                }
            }
        }
    }
}

@Composable
private fun DirectionPerfTile(
    label: String,
    stats: DirectionPerfStats,
    isBest: Boolean,
    accent: Color,
    lang: AppLang,
    modifier: Modifier = Modifier,
) {
    val wrText = stats.winRatePct?.let { "${kotlin.math.round(it).toInt()}%" } ?: "—"
    val pfText = AutoBotPerformanceHelper.formatPf(stats)
    val avgRet = if (stats.trades > 0) AutoBotPerformanceHelper.formatSignedPct(stats.avgReturnPct) else "—"
    val pnlColor = when {
        stats.trades == 0 -> VelaColors.TextMuted
        stats.netPnlUsd > 0.0 -> VelaColors.BullBright
        stats.netPnlUsd < 0.0 -> VelaColors.BearBright
        else -> VelaColors.TextSecondary
    }
    val bestTag = when (lang) {
        AppLang.TH -> "เด่น"
        AppLang.EN -> "LEAD"
        AppLang.ZH -> "领先"
        AppLang.VI -> "TỐT"
        AppLang.ID -> "UNGGUL"
    }

    Column(
        modifier = modifier
            .clip(RoundedCornerShape(10.dp))
            .background(VelaColors.ObsidianBg)
            .border(
                width = if (isBest) 1.dp else 0.7.dp,
                color = if (isBest) accent.copy(alpha = 0.65f) else VelaColors.BorderSubtle,
                shape = RoundedCornerShape(10.dp),
            )
            .padding(horizontal = 9.dp, vertical = 7.dp),
        verticalArrangement = Arrangement.spacedBy(2.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = label,
                fontSize = 9.5.sp,
                fontWeight = FontWeight.Bold,
                fontFamily = FontFamily.Monospace,
                color = accent,
                maxLines = 1,
            )
            if (isBest) {
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(4.dp))
                        .background(accent.copy(alpha = 0.16f))
                        .padding(horizontal = 4.dp, vertical = 1.dp),
                ) {
                    Text(
                        text = bestTag,
                        fontSize = 8.sp,
                        fontWeight = FontWeight.Bold,
                        color = accent,
                    )
                }
            }
        }
        Text(
            text = "WR $wrText · PF $pfText",
            fontSize = 11.sp,
            fontWeight = FontWeight.Bold,
            fontFamily = FontFamily.Monospace,
            color = VelaColors.TextPrimary,
            maxLines = 1,
        )
        Text(
            text = "${stats.wins}W/${stats.losses}L · $avgRet",
            fontSize = 9.5.sp,
            fontFamily = FontFamily.Monospace,
            color = pnlColor,
            maxLines = 1,
        )
    }
}
