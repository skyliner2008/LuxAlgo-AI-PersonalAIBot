package com.personalaibot.trading.ui.quant

import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.tween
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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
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

const val ADVANCED_QUANT_CARD_COUNT = 20

/**
 * Progressive-disclosure container extracted from `QuantAiScreen.kt` housing
 * the 20 secondary Auto-Bot analytics cards behind a single collapsed-by-default
 * accordion so Auto-Bot controls, live status, proposals, and opportunity scanner
 * sit immediately above the fold on Mobile. Zero new fields added to `Strings`.
 */
@Composable
fun AutoBotAnalyticsAccordion(
    equity: Double,
    maxDrawdownUsd: Double,
    maxDrawdownPct: Double,
    positions: List<PositionItem>,
    trades: List<ClosedTradeRecord>,
    lang: AppLang,
    modifier: Modifier = Modifier,
) {
    var expanded by remember { mutableStateOf(false) }
    val chevronAngle by animateFloatAsState(
        targetValue = if (expanded) 90f else 0f,
        animationSpec = tween(durationMillis = 180),
        label = "quant-analytics-chevron",
    )
    val title = when (lang) {
        AppLang.TH -> "วิเคราะห์ Quant ขั้นสูง ($ADVANCED_QUANT_CARD_COUNT)"
        AppLang.EN -> "Advanced Quant Analytics ($ADVANCED_QUANT_CARD_COUNT)"
        AppLang.ZH -> "高级量化分析 ($ADVANCED_QUANT_CARD_COUNT)"
        AppLang.VI -> "Phân tích Quant nâng cao ($ADVANCED_QUANT_CARD_COUNT)"
        AppLang.ID -> "Analitik Quant Lanjutan ($ADVANCED_QUANT_CARD_COUNT)"
    }
    val subtitle = when (lang) {
        AppLang.TH -> if (expanded) "แตะเพื่อซ่อน · ${trades.size} ไม้ที่ปิดแล้ว" else "แตะเพื่อเปิดดูรายละเอียด · ${trades.size} ไม้ที่ปิดแล้ว"
        AppLang.EN -> if (expanded) "Tap to collapse · ${trades.size} closed trades" else "Tap to expand · ${trades.size} closed trades"
        AppLang.ZH -> if (expanded) "点击收起 · ${trades.size} 笔已平仓" else "点击展开 · ${trades.size} 笔已平仓"
        AppLang.VI -> if (expanded) "Chạm để thu gọn · ${trades.size} lệnh đã đóng" else "Chạm để mở rộng · ${trades.size} lệnh đã đóng"
        AppLang.ID -> if (expanded) "Ketuk untuk tutup · ${trades.size} transaksi selesai" else "Ketuk untuk buka · ${trades.size} transaksi selesai"
    }

    Column(
        modifier = modifier.fillMaxWidth(),
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(16.dp))
                .background(VelaColors.SurfaceCard)
                .border(
                    width = 1.dp,
                    color = if (expanded) VelaColors.AccentCyan.copy(alpha = 0.45f) else VelaColors.BorderSubtle,
                    shape = RoundedCornerShape(16.dp),
                )
                .clickable { expanded = !expanded }
                .padding(horizontal = 14.dp, vertical = 12.dp),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Column(
                modifier = Modifier.weight(1f),
                verticalArrangement = Arrangement.spacedBy(2.dp),
            ) {
                Text(
                    text = title,
                    fontSize = 12.5.sp,
                    fontWeight = FontWeight.Bold,
                    color = VelaColors.TextPrimary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    text = subtitle,
                    fontSize = 10.sp,
                    fontFamily = FontFamily.Monospace,
                    color = VelaColors.TextMuted,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
            Icon(
                imageVector = Icons.Rounded.ChevronRight,
                contentDescription = title,
                tint = if (expanded) VelaColors.AccentCyan else VelaColors.TextSecondary,
                modifier = Modifier.size(18.dp).rotate(chevronAngle),
            )
        }

        AnimatedVisibility(visible = expanded) {
            Column(
                modifier = Modifier.fillMaxWidth(),
                verticalArrangement = Arrangement.spacedBy(12.dp),
            ) {
                AutoBotPerformanceCard(trades = trades, lang = lang)
                AutoBotSessionCard(trades = trades, lang = lang)
                AutoBotConsistencyCard(trades = trades, lang = lang)
                AutoBotExtremesCard(trades = trades, lang = lang)
                AutoBotRecoveryCard(
                    equity = equity,
                    maxDrawdownUsd = maxDrawdownUsd,
                    maxDrawdownPct = maxDrawdownPct,
                    trades = trades,
                    lang = lang,
                )
                AutoBotReasonStatsCard(trades = trades, lang = lang)
                AutoBotStreakCard(trades = trades, lang = lang)
                AutoBotConcentrationCard(positions = positions, trades = trades, lang = lang)
                AutoBotPayoffCard(trades = trades, lang = lang)
                AutoBotFeeDragCard(trades = trades, lang = lang)
                AutoBotSizingDriftCard(trades = trades, lang = lang)
                AutoBotRrRealizationCard(trades = trades, lang = lang)
                AutoBotHourEdgeCard(trades = trades, lang = lang)
                AutoBotCooldownGuardCard(
                    equity = equity,
                    maxDrawdownUsd = maxDrawdownUsd,
                    maxDrawdownPct = maxDrawdownPct,
                    trades = trades,
                    lang = lang,
                )
                AutoBotSymbolEdgeCard(trades = trades, lang = lang)
                AutoBotHoldEdgeCard(trades = trades, lang = lang)
                AutoBotDrawdownContribCard(trades = trades, lang = lang)
                AutoBotReturnVolCard(trades = trades, lang = lang)
                AutoBotRegimeDriftCard(trades = trades, lang = lang)
                AutoBotPnlSkewCard(trades = trades, lang = lang)
            }
        }
    }
}
@Composable
private fun AutoBotConsistencyCard(
    trades: List<ClosedTradeRecord>,
    lang: AppLang,
) {
    val gate = remember(trades) { AutoBotConsistencyHelper.evaluate(trades) }
    val statusColor = when (gate.status) {
        ConsistencyGateStatus.PASS -> VelaColors.BullBright
        ConsistencyGateStatus.WARN -> VelaColors.WarnAmber
        ConsistencyGateStatus.BREACH -> VelaColors.BearBright
        ConsistencyGateStatus.NO_PROFIT -> VelaColors.TextMuted
    }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(VelaColors.SurfaceCard)
            .border(
                width = if (gate.status == ConsistencyGateStatus.BREACH) 1.dp else 0.8.dp,
                color = if (gate.status == ConsistencyGateStatus.BREACH) VelaColors.BearBright.copy(alpha = 0.55f) else VelaColors.BorderSubtle,
                shape = RoundedCornerShape(16.dp),
            )
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                modifier = Modifier.weight(1f).padding(end = 6.dp),
            ) {
                Text(
                    text = AutoBotConsistencyHelper.titleLabel(lang),
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold,
                    color = VelaColors.TextPrimary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f, fill = false),
                )
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(6.dp))
                        .background(statusColor.copy(alpha = 0.16f))
                        .padding(horizontal = 6.dp, vertical = 2.dp),
                ) {
                    Text(
                        text = AutoBotConsistencyHelper.statusLabel(gate.status, lang),
                        fontSize = 9.sp,
                        fontWeight = FontWeight.Bold,
                        fontFamily = FontFamily.Monospace,
                        color = statusColor,
                        maxLines = 1,
                    )
                }
            }
            Text(
                text = "${AutoBotConsistencyHelper.formatSharePct(gate.bestDaySharePct)} / ${gate.targetSharePct.toInt()}%",
                fontSize = 10.5.sp,
                fontWeight = FontWeight.Bold,
                fontFamily = FontFamily.Monospace,
                color = statusColor,
                maxLines = 1,
            )
        }
        val peakInfo = gate.bestDayKey?.let { key ->
            "${key.takeLast(5)} (${AutoBotSessionHelper.formatSignedUsd(gate.bestDayPnlUsd)}) · "
        } ?: ""
        Text(
            text = "$peakInfo${AutoBotConsistencyHelper.footerHint(gate, lang)}",
            fontSize = 10.sp,
            color = VelaColors.TextSecondary,
            maxLines = 2,
            overflow = TextOverflow.Ellipsis,
        )
    }
}

@Composable
private fun AutoBotExtremesCard(
    trades: List<ClosedTradeRecord>,
    lang: AppLang,
) {
    val summary = remember(trades) { AutoBotExtremesHelper.summarize(trades) }
    val streakColor = when (summary.activeStreakKind) {
        StreakKind.WIN -> VelaColors.BullBright
        StreakKind.LOSS -> VelaColors.BearBright
        StreakKind.FLAT -> VelaColors.WarnAmber
        StreakKind.NONE -> VelaColors.TextMuted
    }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(VelaColors.SurfaceCard)
            .border(0.8.dp, VelaColors.BorderSubtle, RoundedCornerShape(16.dp))
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = AutoBotExtremesHelper.titleLabel(lang),
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                color = VelaColors.TextPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f, fill = false).padding(end = 6.dp),
            )
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(6.dp))
                    .background(streakColor.copy(alpha = 0.16f))
                    .padding(horizontal = 6.dp, vertical = 2.dp),
            ) {
                Text(
                    text = AutoBotExtremesHelper.streakPillText(summary, lang),
                    fontSize = 9.5.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace,
                    color = streakColor,
                    maxLines = 1,
                )
            }
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            AutoBotExtremeMiniBox(
                label = AutoBotExtremesHelper.bestLabel(lang),
                value = summary.bestTrade?.let { AutoBotSessionHelper.formatSignedUsd(it.netPnlUsd) } ?: "—",
                sub = summary.bestTrade?.symbol?.take(8) ?: "",
                valueColor = VelaColors.BullBright,
                modifier = Modifier.weight(1f),
            )
            AutoBotExtremeMiniBox(
                label = AutoBotExtremesHelper.worstLabel(lang),
                value = summary.worstTrade?.let { AutoBotSessionHelper.formatSignedUsd(it.netPnlUsd) } ?: "—",
                sub = summary.worstTrade?.symbol?.take(8) ?: "",
                valueColor = VelaColors.BearBright,
                modifier = Modifier.weight(1f),
            )
            AutoBotExtremeMiniBox(
                label = AutoBotExtremesHelper.feesLabel(lang),
                value = if (summary.tradeCount > 0) AutoBotExtremesHelper.formatPctOneDecimal(summary.feeDragPct) else "—",
                sub = if (summary.tradeCount > 0) "max ${summary.maxWinStreak}W/${summary.maxLossStreak}L" else "",
                valueColor = VelaColors.AccentCyan,
                modifier = Modifier.weight(1f),
            )
        }
    }
}

@Composable
private fun AutoBotRecoveryCard(
    equity: Double,
    maxDrawdownUsd: Double,
    maxDrawdownPct: Double,
    trades: List<ClosedTradeRecord>,
    lang: AppLang,
) {
    val rec = remember(equity, maxDrawdownUsd, maxDrawdownPct, trades) {
        AutoBotRecoveryHelper.evaluate(
            currentEquity = equity,
            maxDrawdownUsd = maxDrawdownUsd,
            maxDrawdownPct = maxDrawdownPct,
            recentClosedTrades = trades,
        )
    }
    val tierColor = when (rec.tier) {
        RecoveryTier.SAFE -> VelaColors.BullBright
        RecoveryTier.REBUILD -> VelaColors.WarnAmber
        RecoveryTier.CRITICAL -> VelaColors.BearBright
    }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(VelaColors.SurfaceCard)
            .border(0.8.dp, tierColor.copy(alpha = 0.35f), RoundedCornerShape(16.dp))
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = AutoBotRecoveryHelper.titleLabel(lang),
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                color = VelaColors.TextPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f, fill = false).padding(end = 6.dp),
            )
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(6.dp))
                    .background(tierColor.copy(alpha = 0.16f))
                    .padding(horizontal = 6.dp, vertical = 2.dp),
            ) {
                Text(
                    text = AutoBotRecoveryHelper.tierLabel(rec.tier, lang),
                    fontSize = 9.5.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace,
                    color = tierColor,
                    maxLines = 1,
                )
            }
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            AutoBotExtremeMiniBox(
                label = AutoBotRecoveryHelper.maxDdLabel(lang),
                value = "-${OrderSpreadCostHelper.formatFixed(rec.drawdownPct, 1)}%",
                sub = "",
                valueColor = tierColor,
                modifier = Modifier.weight(1f),
            )
            AutoBotExtremeMiniBox(
                label = AutoBotRecoveryHelper.needGainLabel(lang),
                value = "+${OrderSpreadCostHelper.formatFixed(rec.requiredReturnPct, 2)}%",
                sub = "DD/(1-DD)",
                valueColor = VelaColors.AccentCyan,
                modifier = Modifier.weight(1f),
            )
            AutoBotExtremeMiniBox(
                label = AutoBotRecoveryHelper.reclaimLabel(lang),
                value = "$${OrderSpreadCostHelper.formatFixed(rec.profitToReclaimUsd, 0)}",
                sub = rec.avgWinTradesNeeded?.let { "${it}W avg" } ?: "",
                valueColor = VelaColors.TextPrimary,
                modifier = Modifier.weight(1f),
            )
        }
    }
}

@Composable
private fun AutoBotReasonStatsCard(
    trades: List<ClosedTradeRecord>,
    lang: AppLang,
) {
    val stats = remember(trades) { AutoBotReasonStatsHelper.summarize(trades) }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(VelaColors.SurfaceCard)
            .border(0.8.dp, VelaColors.BorderSubtle, RoundedCornerShape(16.dp))
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = AutoBotReasonStatsHelper.titleLabel(lang),
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                color = VelaColors.TextPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f, fill = false).padding(end = 6.dp),
            )
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(6.dp))
                    .background(VelaColors.AccentCyan.copy(alpha = 0.14f))
                    .padding(horizontal = 6.dp, vertical = 2.dp),
            ) {
                Text(
                    text = AutoBotReasonStatsHelper.leaderPillText(stats.topSymbol, lang),
                    fontSize = 9.5.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace,
                    color = VelaColors.AccentCyan,
                    maxLines = 1,
                )
            }
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(5.dp),
        ) {
            stats.rows.forEach { row ->
                val color = when {
                    row.count == 0 -> VelaColors.TextMuted
                    row.netPnlUsd > 1e-9 -> VelaColors.BullBright
                    row.netPnlUsd < -1e-9 -> VelaColors.BearBright
                    else -> VelaColors.TextSecondary
                }
                AutoBotExtremeMiniBox(
                    label = AutoBotReasonStatsHelper.bucketLabel(row.bucket, lang),
                    value = if (row.count > 0) "${row.winRatePct.toInt()}%" else "—",
                    sub = if (row.count > 0) "${row.count}t ${AutoBotSessionHelper.formatSignedUsd(row.netPnlUsd)}" else "0t",
                    valueColor = color,
                    modifier = Modifier.weight(1f),
                )
            }
        }
    }
}

@Composable
private fun AutoBotStreakCard(
    trades: List<ClosedTradeRecord>,
    lang: AppLang,
) {
    val summary = remember(trades) { AutoBotStreakHelper.analyze(trades) }
    val tierColor = when (summary.tiltTier) {
        StreakTiltTier.TILT_STOP -> VelaColors.BearBright
        StreakTiltTier.COOL_DOWN -> VelaColors.WarnAmber
        StreakTiltTier.HOT_RUN -> VelaColors.BullBright
        StreakTiltTier.NEUTRAL -> VelaColors.TextSecondary
    }
    val curColor = when (summary.currentDirection) {
        StreakDirection.WIN -> VelaColors.BullBright
        StreakDirection.LOSS -> VelaColors.BearBright
        StreakDirection.NONE -> VelaColors.TextMuted
    }
    val borderCol = when (summary.tiltTier) {
        StreakTiltTier.TILT_STOP -> VelaColors.BearBright.copy(alpha = 0.55f)
        StreakTiltTier.COOL_DOWN -> VelaColors.WarnAmber.copy(alpha = 0.45f)
        else -> VelaColors.BorderSubtle
    }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(VelaColors.SurfaceCard)
            .border(0.8.dp, borderCol, RoundedCornerShape(16.dp))
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = AutoBotStreakHelper.titleLabel(lang),
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                color = VelaColors.TextPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f, fill = false).padding(end = 6.dp),
            )
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(6.dp))
                    .background(tierColor.copy(alpha = 0.16f))
                    .padding(horizontal = 6.dp, vertical = 2.dp),
            ) {
                Text(
                    text = AutoBotStreakHelper.tierBadge(summary.tiltTier, lang),
                    fontSize = 9.5.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace,
                    color = tierColor,
                    maxLines = 1,
                )
            }
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            AutoBotExtremeMiniBox(
                label = AutoBotStreakHelper.currentLabel(lang),
                value = AutoBotStreakHelper.formatCurrentCode(summary),
                sub = if (summary.currentCount > 0) AutoBotSessionHelper.formatSignedUsd(summary.currentStreakPnlUsd) else "${summary.totalTrades}t",
                valueColor = curColor,
                modifier = Modifier.weight(1f),
            )
            AutoBotExtremeMiniBox(
                label = AutoBotStreakHelper.maxWinLabel(lang),
                value = if (summary.maxWinStreak > 0) "${summary.maxWinStreak}W" else "—",
                sub = "${summary.totalTrades}t",
                valueColor = if (summary.maxWinStreak > 0) VelaColors.BullBright else VelaColors.TextMuted,
                modifier = Modifier.weight(1f),
            )
            AutoBotExtremeMiniBox(
                label = AutoBotStreakHelper.maxLossLabel(lang),
                value = if (summary.maxLossStreak > 0) "${summary.maxLossStreak}L" else "—",
                sub = if (summary.maxLossStreak >= AutoBotStreakHelper.TILT_STOP_LOSS_COUNT) "≥4L" else "<4L",
                valueColor = if (summary.maxLossStreak > 0) VelaColors.BearBright else VelaColors.TextMuted,
                modifier = Modifier.weight(1f),
            )
        }
    }
}

@Composable
private fun AutoBotConcentrationCard(
    positions: List<PositionItem>,
    trades: List<ClosedTradeRecord>,
    lang: AppLang,
) {
    val summary = remember(positions, trades) {
        AutoBotConcentrationHelper.analyze(positions = positions, closedTrades = trades)
    }
    val tierColor = when (summary.tier) {
        ConcentrationTier.SINGLE_BET -> VelaColors.BearBright
        ConcentrationTier.CONCENTRATED -> VelaColors.WarnAmber
        ConcentrationTier.BALANCED -> VelaColors.BullBright
        ConcentrationTier.EMPTY -> VelaColors.TextMuted
    }
    val borderCol = when (summary.tier) {
        ConcentrationTier.SINGLE_BET -> VelaColors.BearBright.copy(alpha = 0.55f)
        ConcentrationTier.CONCENTRATED -> VelaColors.WarnAmber.copy(alpha = 0.45f)
        else -> VelaColors.BorderSubtle
    }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(VelaColors.SurfaceCard)
            .border(0.8.dp, borderCol, RoundedCornerShape(16.dp))
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = AutoBotConcentrationHelper.titleLabel(lang),
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                color = VelaColors.TextPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f, fill = false).padding(end = 6.dp),
            )
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(6.dp))
                    .background(tierColor.copy(alpha = 0.16f))
                    .padding(horizontal = 6.dp, vertical = 2.dp),
            ) {
                Text(
                    text = AutoBotConcentrationHelper.tierBadge(summary.tier, lang),
                    fontSize = 9.5.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace,
                    color = tierColor,
                    maxLines = 1,
                )
            }
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            AutoBotExtremeMiniBox(
                label = AutoBotConcentrationHelper.topLeaderLabel(lang),
                value = summary.topSymbol?.take(8) ?: "—",
                sub = AutoBotConcentrationHelper.formatPct(summary.topSharePct),
                valueColor = if (summary.topSymbol != null) tierColor else VelaColors.TextMuted,
                modifier = Modifier.weight(1f),
            )
            AutoBotExtremeMiniBox(
                label = AutoBotConcentrationHelper.basisLabel(summary.basis, lang),
                value = if (summary.basis == ConcentrationBasis.OPEN_BOOK) {
                    "$${OrderSpreadCostHelper.formatFixed(summary.openTotalNotionalUsd, 0)}"
                } else {
                    "${summary.closedTradeCount}t"
                },
                sub = if (summary.basis == ConcentrationBasis.OPEN_BOOK) "${summary.openSymbolCount} pos" else "${summary.closedUniqueSymbols} sym",
                valueColor = VelaColors.TextPrimary,
                modifier = Modifier.weight(1f),
            )
            AutoBotExtremeMiniBox(
                label = AutoBotConcentrationHelper.symbolsLabel(lang),
                value = "${summary.uniqueSymbols}",
                sub = if (summary.tier == ConcentrationTier.SINGLE_BET) "≥80%" else if (summary.tier == ConcentrationTier.CONCENTRATED) "≥50%" else "<50%",
                valueColor = if (summary.uniqueSymbols >= 3) VelaColors.BullBright else VelaColors.TextSecondary,
                modifier = Modifier.weight(1f),
            )
        }
    }
}

@Composable
private fun AutoBotPayoffCard(
    trades: List<ClosedTradeRecord>,
    lang: AppLang,
) {
    val summary = remember(trades) { AutoBotPayoffHelper.analyze(trades) }
    val tierColor = when (summary.tier) {
        PayoffEdgeTier.POSITIVE_EDGE -> VelaColors.BullBright
        PayoffEdgeTier.MARGINAL -> VelaColors.WarnAmber
        PayoffEdgeTier.NEGATIVE_EDGE -> VelaColors.BearBright
        PayoffEdgeTier.INSUFFICIENT -> VelaColors.TextMuted
    }
    val borderCol = when (summary.tier) {
        PayoffEdgeTier.NEGATIVE_EDGE -> VelaColors.BearBright.copy(alpha = 0.55f)
        PayoffEdgeTier.MARGINAL -> VelaColors.WarnAmber.copy(alpha = 0.45f)
        else -> VelaColors.BorderSubtle
    }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(VelaColors.SurfaceCard)
            .border(0.8.dp, borderCol, RoundedCornerShape(16.dp))
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = AutoBotPayoffHelper.titleLabel(lang),
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                color = VelaColors.TextPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f, fill = false).padding(end = 6.dp),
            )
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(6.dp))
                    .background(tierColor.copy(alpha = 0.16f))
                    .padding(horizontal = 6.dp, vertical = 2.dp),
            ) {
                Text(
                    text = AutoBotPayoffHelper.tierBadge(summary.tier, lang),
                    fontSize = 9.5.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace,
                    color = tierColor,
                    maxLines = 1,
                )
            }
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            AutoBotExtremeMiniBox(
                label = AutoBotPayoffHelper.payoffLabel(lang),
                value = AutoBotPayoffHelper.formatPayoff(summary.payoffRatio),
                sub = if (summary.avgWinUsd != null && summary.avgLossUsd != null) {
                    "$${OrderSpreadCostHelper.formatFixed(summary.avgWinUsd, 0)}/$${OrderSpreadCostHelper.formatFixed(summary.avgLossUsd, 0)}"
                } else {
                    "${summary.winCount}W/${summary.lossCount}L"
                },
                valueColor = if (summary.payoffRatio != null && summary.payoffRatio >= 1.5) VelaColors.BullBright else VelaColors.TextPrimary,
                modifier = Modifier.weight(1f),
            )
            AutoBotExtremeMiniBox(
                label = AutoBotPayoffHelper.breakEvenLabel(lang),
                value = if (summary.breakEvenWinRatePct != null) {
                    "${OrderSpreadCostHelper.formatFixed(summary.breakEvenWinRatePct, 1)}%"
                } else {
                    "—"
                },
                sub = if (summary.winRatePct != null) {
                    "WR ${OrderSpreadCostHelper.formatFixed(summary.winRatePct, 1)}%"
                } else {
                    "0t"
                },
                valueColor = VelaColors.AccentCyan,
                modifier = Modifier.weight(1f),
            )
            AutoBotExtremeMiniBox(
                label = AutoBotPayoffHelper.marginLabel(lang),
                value = AutoBotPayoffHelper.formatSignedPct(summary.edgeMarginPct),
                sub = if (summary.expectancyUsd != null) {
                    AutoBotSessionHelper.formatSignedUsd(summary.expectancyUsd)
                } else {
                    "—"
                },
                valueColor = tierColor,
                modifier = Modifier.weight(1f),
            )
        }
        val expBridge = remember(trades) { AutoBotExpectancyHelper.evaluate(trades) }
        if (expBridge.state != FeeExpectancyState.EMPTY) {
            val expColor = when (expBridge.state) {
                FeeExpectancyState.HEALTHY -> VelaColors.BullBright
                FeeExpectancyState.HEAVY_DRAG -> VelaColors.WarnAmber
                FeeExpectancyState.FEE_KILLED, FeeExpectancyState.NEGATIVE_GROSS -> VelaColors.BearBright
                FeeExpectancyState.EMPTY -> VelaColors.TextMuted
            }
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(8.dp))
                    .background(VelaColors.SurfaceElevated)
                    .padding(horizontal = 8.dp, vertical = 5.dp),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = AutoBotExpectancyHelper.bridgeText(expBridge, lang),
                    fontSize = 9.sp,
                    fontFamily = FontFamily.Monospace,
                    color = VelaColors.TextSecondary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                Spacer(Modifier.width(6.dp))
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(4.dp))
                        .background(expColor.copy(alpha = 0.14f))
                        .padding(horizontal = 4.dp, vertical = 1.dp),
                ) {
                    Text(
                        text = AutoBotExpectancyHelper.stateBadge(expBridge.state, lang),
                        fontSize = 8.sp,
                        fontWeight = FontWeight.Bold,
                        fontFamily = FontFamily.Monospace,
                        color = expColor,
                        maxLines = 1,
                    )
                }
            }
        }
    }
}

@Composable
private fun AutoBotFeeDragCard(
    trades: List<ClosedTradeRecord>,
    lang: AppLang,
) {
    val summary = remember(trades) { AutoBotFeeDragHelper.analyze(trades) }
    val tierColor = when (summary.tier) {
        FeeDragTier.LOW -> VelaColors.BullBright
        FeeDragTier.MODERATE -> VelaColors.WarnAmber
        FeeDragTier.HEAVY -> VelaColors.BearBright
        FeeDragTier.EMPTY -> VelaColors.TextMuted
    }
    val borderCol = when (summary.tier) {
        FeeDragTier.HEAVY -> VelaColors.BearBright.copy(alpha = 0.55f)
        FeeDragTier.MODERATE -> VelaColors.WarnAmber.copy(alpha = 0.45f)
        else -> VelaColors.BorderSubtle
    }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(VelaColors.SurfaceCard)
            .border(0.8.dp, borderCol, RoundedCornerShape(16.dp))
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = AutoBotFeeDragHelper.titleLabel(lang),
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                color = VelaColors.TextPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f, fill = false).padding(end = 6.dp),
            )
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(6.dp))
                    .background(tierColor.copy(alpha = 0.16f))
                    .padding(horizontal = 6.dp, vertical = 2.dp),
            ) {
                Text(
                    text = if (summary.feeFlippedSign) {
                        "${AutoBotFeeDragHelper.tierBadge(summary.tier, lang)} · ${AutoBotFeeDragHelper.flippedTag(lang)}"
                    } else {
                        AutoBotFeeDragHelper.tierBadge(summary.tier, lang)
                    },
                    fontSize = 9.5.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace,
                    color = tierColor,
                    maxLines = 1,
                )
            }
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            AutoBotExtremeMiniBox(
                label = AutoBotFeeDragHelper.feesLabel(lang),
                value = "$${OrderSpreadCostHelper.formatFixed(summary.totalFeesUsd, 2)}",
                sub = if (summary.totalTrades > 0) {
                    "~$${OrderSpreadCostHelper.formatFixed(summary.avgFeeUsd, 2)}/t"
                } else {
                    "0t"
                },
                valueColor = if (summary.totalFeesUsd > 0.0) VelaColors.WarnAmber else VelaColors.TextPrimary,
                modifier = Modifier.weight(1f),
            )
            AutoBotExtremeMiniBox(
                label = AutoBotFeeDragHelper.dragLabel(lang),
                value = AutoBotFeeDragHelper.formatDragPct(summary.feeDragPct),
                sub = "GP $${OrderSpreadCostHelper.formatFixed(summary.grossProfitUsd, 0)}",
                valueColor = tierColor,
                modifier = Modifier.weight(1f),
            )
            AutoBotExtremeMiniBox(
                label = AutoBotFeeDragHelper.grossNetLabel(lang),
                value = AutoBotSessionHelper.formatSignedUsd(summary.netPnlUsd),
                sub = AutoBotSessionHelper.formatSignedUsd(summary.grossNetUsd),
                valueColor = when {
                    summary.netPnlUsd > 1e-9 -> VelaColors.BullBright
                    summary.netPnlUsd < -1e-9 -> VelaColors.BearBright
                    else -> VelaColors.TextPrimary
                },
                modifier = Modifier.weight(1f),
            )
        }
    }
}

@Composable
private fun AutoBotSizingDriftCard(
    trades: List<ClosedTradeRecord>,
    lang: AppLang,
) {
    val summary = remember(trades) { AutoBotSizingDriftHelper.analyze(trades) }
    val tierColor = when (summary.tier) {
        SizingDriftTier.CONSISTENT -> VelaColors.BullBright
        SizingDriftTier.DRIFT -> VelaColors.WarnAmber
        SizingDriftTier.ERRATIC -> VelaColors.BearBright
        SizingDriftTier.INSUFFICIENT -> VelaColors.TextMuted
    }
    val borderCol = when (summary.tier) {
        SizingDriftTier.ERRATIC -> VelaColors.BearBright.copy(alpha = 0.55f)
        SizingDriftTier.DRIFT -> VelaColors.WarnAmber.copy(alpha = 0.45f)
        else -> VelaColors.BorderSubtle
    }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(VelaColors.SurfaceCard)
            .border(0.8.dp, borderCol, RoundedCornerShape(16.dp))
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = AutoBotSizingDriftHelper.titleLabel(lang),
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                color = VelaColors.TextPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f, fill = false).padding(end = 6.dp),
            )
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(6.dp))
                    .background(tierColor.copy(alpha = 0.16f))
                    .padding(horizontal = 6.dp, vertical = 2.dp),
            ) {
                Text(
                    text = AutoBotSizingDriftHelper.tierBadge(summary.tier, lang),
                    fontSize = 9.5.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace,
                    color = tierColor,
                    maxLines = 1,
                )
            }
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            AutoBotExtremeMiniBox(
                label = AutoBotSizingDriftHelper.cvLabel(lang),
                value = if (summary.sampleCount >= AutoBotSizingDriftHelper.MIN_TRADES) {
                    "${OrderSpreadCostHelper.formatFixed(summary.cvPct, 1)}%"
                } else {
                    "—"
                },
                sub = "${summary.sampleCount}t",
                valueColor = tierColor,
                modifier = Modifier.weight(1f),
            )
            AutoBotExtremeMiniBox(
                label = AutoBotSizingDriftHelper.ratioLabel(lang),
                value = if (summary.maxMinRatio > 0.0) {
                    "${OrderSpreadCostHelper.formatFixed(summary.maxMinRatio, 2)}x"
                } else {
                    "—"
                },
                sub = "${AutoBotSizingDriftHelper.formatCompactUsd(summary.minNotionalUsd)}–${AutoBotSizingDriftHelper.formatCompactUsd(summary.maxNotionalUsd)}",
                valueColor = VelaColors.AccentCyan,
                modifier = Modifier.weight(1f),
            )
            AutoBotExtremeMiniBox(
                label = AutoBotSizingDriftHelper.latestLabel(lang),
                value = if (summary.latestNotionalUsd > 0.0) {
                    AutoBotSizingDriftHelper.formatCompactUsd(summary.latestNotionalUsd)
                } else {
                    "—"
                },
                sub = if (summary.avgNotionalUsd > 0.0) {
                    "avg ${AutoBotSizingDriftHelper.formatCompactUsd(summary.avgNotionalUsd)}"
                } else {
                    "—"
                },
                valueColor = if (summary.isLatestSpike) VelaColors.WarnAmber else VelaColors.TextPrimary,
                modifier = Modifier.weight(1f),
            )
        }
    }
}

@Composable
private fun AutoBotRrRealizationCard(
    trades: List<ClosedTradeRecord>,
    lang: AppLang,
) {
    val summary = remember(trades) { AutoBotRrRealizationHelper.analyze(trades) }
    val tierColor = when (summary.tier) {
        RrRealizationTier.OUTPERFORM -> VelaColors.BullBright
        RrRealizationTier.ON_TARGET -> VelaColors.AccentCyan
        RrRealizationTier.EARLY_EXIT -> VelaColors.WarnAmber
        RrRealizationTier.INSUFFICIENT -> VelaColors.TextMuted
    }
    val borderCol = when (summary.tier) {
        RrRealizationTier.EARLY_EXIT -> VelaColors.WarnAmber.copy(alpha = 0.45f)
        RrRealizationTier.OUTPERFORM -> VelaColors.BullBright.copy(alpha = 0.45f)
        else -> VelaColors.BorderSubtle
    }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(VelaColors.SurfaceCard)
            .border(0.8.dp, borderCol, RoundedCornerShape(16.dp))
            .padding(12.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = AutoBotRrRealizationHelper.titleLabel(lang),
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                color = VelaColors.TextPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f, fill = false).padding(end = 6.dp),
            )
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(6.dp))
                    .background(tierColor.copy(alpha = 0.16f))
                    .padding(horizontal = 6.dp, vertical = 2.dp),
            ) {
                Text(
                    text = AutoBotRrRealizationHelper.tierBadge(summary.tier, lang),
                    fontSize = 9.5.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace,
                    color = tierColor,
                    maxLines = 1,
                )
            }
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.spacedBy(6.dp),
        ) {
            AutoBotExtremeMiniBox(
                label = AutoBotRrRealizationHelper.realizedLabel(lang),
                value = AutoBotPayoffHelper.formatPayoff(summary.realizedR),
                sub = "vs ${OrderSpreadCostHelper.formatFixed(summary.plannedR, 1)}R",
                valueColor = tierColor,
                modifier = Modifier.weight(1f),
            )
            AutoBotExtremeMiniBox(
                label = AutoBotRrRealizationHelper.captureLabel(lang),
                value = if (summary.captureRatio != null) {
                    "${OrderSpreadCostHelper.formatFixed(summary.captureRatio * 100.0, 0)}%"
                } else {
                    "—"
                },
                sub = AutoBotRrRealizationHelper.formatSignedGapR(summary.gapR),
                valueColor = VelaColors.AccentCyan,
                modifier = Modifier.weight(1f),
            )
            AutoBotExtremeMiniBox(
                label = AutoBotRrRealizationHelper.exitsLabel(lang),
                value = "${summary.tpHitCount} / ${summary.manualExitCount}",
                sub = "${summary.totalTrades}t",
                valueColor = VelaColors.TextPrimary,
                modifier = Modifier.weight(1f),
            )
        }
    }
}

@Composable
private fun AutoBotExtremeMiniBox(
    label: String,
    value: String,
    sub: String,
    valueColor: Color,
    modifier: Modifier = Modifier,
) {
    Column(
        modifier = modifier
            .clip(RoundedCornerShape(8.dp))
            .background(VelaColors.SurfaceElevated)
            .border(0.6.dp, VelaColors.BorderSubtle, RoundedCornerShape(8.dp))
            .padding(horizontal = 7.dp, vertical = 5.dp),
        verticalArrangement = Arrangement.spacedBy(1.dp),
    ) {
        Text(text = label, fontSize = 9.sp, color = VelaColors.TextMuted, maxLines = 1, overflow = TextOverflow.Ellipsis)
        Text(
            text = value,
            fontSize = 11.sp,
            fontWeight = FontWeight.Bold,
            fontFamily = FontFamily.Monospace,
            color = valueColor,
            maxLines = 1,
            overflow = TextOverflow.Ellipsis,
        )
        if (sub.isNotEmpty()) {
            Text(
                text = sub,
                fontSize = 8.5.sp,
                fontFamily = FontFamily.Monospace,
                color = VelaColors.TextSecondary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@Composable
private fun AutoBotSymbolEdgeCard(
    trades: List<ClosedTradeRecord>,
    lang: AppLang,
) {
    val summary = remember(trades) { AutoBotSymbolEdgeHelper.summarize(trades) }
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
                text = AutoBotSymbolEdgeHelper.cardTitle(lang),
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                color = VelaColors.TextPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            if (summary.totalSymbols > 0) {
                Text(
                    text = "${summary.totalSymbols} SYM · ${summary.validTrades}t",
                    fontSize = 9.5.sp,
                    fontFamily = FontFamily.Monospace,
                    color = VelaColors.TextMuted,
                )
            }
        }
        if (summary.validTrades == 0) {
            Text(
                text = AutoBotSymbolEdgeHelper.emptyHint(lang),
                fontSize = 10.sp,
                color = VelaColors.TextMuted,
            )
        } else {
            Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                for (row in summary.rows) {
                    val isBest = row.symbol == summary.bestSymbol
                    val isWeak = row.symbol == summary.weakSymbol
                    val valColor = when {
                        row.netPnlUsd > 1e-9 -> VelaColors.BullBright
                        row.netPnlUsd < -1e-9 -> VelaColors.BearBright
                        else -> VelaColors.TextSecondary
                    }
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(8.dp))
                            .background(VelaColors.SurfaceElevated)
                            .border(
                                0.6.dp,
                                when {
                                    isBest -> VelaColors.BullBright.copy(alpha = 0.45f)
                                    isWeak -> VelaColors.BearBright.copy(alpha = 0.45f)
                                    else -> VelaColors.BorderSubtle
                                },
                                RoundedCornerShape(8.dp),
                            )
                            .padding(horizontal = 8.dp, vertical = 5.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(5.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = row.symbol,
                                fontSize = 10.5.sp,
                                fontWeight = FontWeight.Bold,
                                fontFamily = FontFamily.Monospace,
                                color = VelaColors.TextPrimary,
                            )
                            if (isBest || isWeak) {
                                val badgeCol = if (isBest) VelaColors.BullBright else VelaColors.BearBright
                                Box(
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(4.dp))
                                        .background(badgeCol.copy(alpha = 0.14f))
                                        .padding(horizontal = 4.dp, vertical = 1.dp),
                                ) {
                                    Text(
                                        text = if (isBest) AutoBotSymbolEdgeHelper.bestTag(lang) else AutoBotSymbolEdgeHelper.weakTag(lang),
                                        fontSize = 8.sp,
                                        fontWeight = FontWeight.Bold,
                                        fontFamily = FontFamily.Monospace,
                                        color = badgeCol,
                                    )
                                }
                            }
                        }
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = "${row.trades}t · ${row.winRatePct.toInt()}% · PF ${AutoBotSymbolEdgeHelper.formatPf(row)}",
                                fontSize = 9.5.sp,
                                fontFamily = FontFamily.Monospace,
                                color = VelaColors.TextSecondary,
                            )
                            Text(
                                text = AutoBotSessionHelper.formatSignedUsd(row.netPnlUsd),
                                fontSize = 10.5.sp,
                                fontWeight = FontWeight.Bold,
                                fontFamily = FontFamily.Monospace,
                                color = valColor,
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun AutoBotHoldEdgeCard(
    trades: List<ClosedTradeRecord>,
    lang: AppLang,
) {
    val summary = remember(trades) { AutoBotHoldEdgeHelper.summarize(trades) }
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
                text = AutoBotHoldEdgeHelper.cardTitle(lang),
                fontSize = 12.sp,
                fontWeight = FontWeight.Bold,
                color = VelaColors.TextPrimary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            if (summary.validTrades > 0) {
                Text(
                    text = "${summary.validTrades}t",
                    fontSize = 9.5.sp,
                    fontFamily = FontFamily.Monospace,
                    color = VelaColors.TextMuted,
                )
            }
        }
        if (summary.validTrades == 0) {
            Text(
                text = AutoBotHoldEdgeHelper.emptyHint(lang),
                fontSize = 10.sp,
                color = VelaColors.TextMuted,
            )
        } else {
            Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                for (row in summary.rows) {
                    val isBest = row.bucket == summary.bestBucket
                    val isWeak = row.bucket == summary.weakBucket
                    val valColor = when {
                        row.netPnlUsd > 1e-9 -> VelaColors.BullBright
                        row.netPnlUsd < -1e-9 -> VelaColors.BearBright
                        else -> VelaColors.TextSecondary
                    }
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(10.dp))
                            .background(VelaColors.SurfaceElevated)
                            .padding(horizontal = 10.dp, vertical = 6.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(6.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = AutoBotHoldEdgeHelper.bucketLabel(row.bucket, lang),
                                fontSize = 10.5.sp,
                                fontWeight = FontWeight.Bold,
                                fontFamily = FontFamily.Monospace,
                                color = VelaColors.TextPrimary,
                            )
                            if (isBest || isWeak) {
                                val badgeCol = if (isBest) VelaColors.BullBright else VelaColors.BearBright
                                Box(
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(4.dp))
                                        .background(badgeCol.copy(alpha = 0.16f))
                                        .padding(horizontal = 4.dp, vertical = 1.dp),
                                ) {
                                    Text(
                                        text = if (isBest) AutoBotHoldEdgeHelper.bestTag(lang) else AutoBotHoldEdgeHelper.weakTag(lang),
                                        fontSize = 8.sp,
                                        fontWeight = FontWeight.Bold,
                                        fontFamily = FontFamily.Monospace,
                                        color = badgeCol,
                                    )
                                }
                            }
                        }
                        Row(
                            horizontalArrangement = Arrangement.spacedBy(8.dp),
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Text(
                                text = "${row.trades}t · ${row.winRatePct.toInt()}%",
                                fontSize = 9.5.sp,
                                fontFamily = FontFamily.Monospace,
                                color = VelaColors.TextSecondary,
                            )
                            Text(
                                text = AutoBotSessionHelper.formatSignedUsd(row.netPnlUsd),
                                fontSize = 10.5.sp,
                                fontWeight = FontWeight.Bold,
                                fontFamily = FontFamily.Monospace,
                                color = valColor,
                            )
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun AutoBotDrawdownContribCard(
    trades: List<ClosedTradeRecord>,
    lang: AppLang,
) {
    val summary = remember(trades) { AutoBotDrawdownContribHelper.summarize(trades) }
    val badgeColor = when (summary.state) {
        DrawdownContribState.CONCENTRATED -> VelaColors.BearBright
        DrawdownContribState.SPREAD -> VelaColors.WarnAmber
        DrawdownContribState.ZERO_LOSS -> VelaColors.BullBright
        DrawdownContribState.EMPTY -> VelaColors.TextMuted
    }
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
                text = AutoBotDrawdownContribHelper.cardTitle(lang),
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
                    text = AutoBotDrawdownContribHelper.stateBadge(summary.state, lang),
                    fontSize = 8.5.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace,
                    color = badgeColor,
                    maxLines = 1,
                )
            }
        }
        when (summary.state) {
            DrawdownContribState.EMPTY -> Text(
                text = AutoBotDrawdownContribHelper.emptyHint(lang),
                fontSize = 10.sp,
                color = VelaColors.TextMuted,
            )
            DrawdownContribState.ZERO_LOSS -> Text(
                text = AutoBotDrawdownContribHelper.zeroLossHint(lang),
                fontSize = 10.sp,
                color = VelaColors.BullBright,
            )
            else -> Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                summary.topLossSymbol?.let { sym ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(10.dp))
                            .background(VelaColors.SurfaceElevated)
                            .padding(horizontal = 10.dp, vertical = 6.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = "${AutoBotDrawdownContribHelper.topSymbolLabel(lang)} · $sym",
                            fontSize = 10.sp,
                            color = VelaColors.TextSecondary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Text(
                            text = "${AutoBotSessionHelper.formatSignedUsd(-summary.topLossSymbolUsd)} (${AutoBotDrawdownContribHelper.formatShare(summary.topLossSymbolSharePct)})",
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Bold,
                            fontFamily = FontFamily.Monospace,
                            color = VelaColors.BearBright,
                        )
                    }
                }
                summary.topLossReason?.let { reason ->
                    Row(
                        modifier = Modifier
                            .fillMaxWidth()
                            .clip(RoundedCornerShape(10.dp))
                            .background(VelaColors.SurfaceElevated)
                            .padding(horizontal = 10.dp, vertical = 6.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = "${AutoBotDrawdownContribHelper.topReasonLabel(lang)} · ${AutoBotReasonStatsHelper.bucketLabel(reason, lang)}",
                            fontSize = 10.sp,
                            color = VelaColors.TextSecondary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Text(
                            text = "${AutoBotSessionHelper.formatSignedUsd(-summary.topLossReasonUsd)} (${AutoBotDrawdownContribHelper.formatShare(summary.topLossReasonSharePct)})",
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Bold,
                            fontFamily = FontFamily.Monospace,
                            color = VelaColors.WarnAmber,
                        )
                    }
                }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = "${summary.lossTrades}/${summary.validTrades}L · ${AutoBotSessionHelper.formatSignedUsd(-summary.grossLossUsd)}",
                        fontSize = 9.5.sp,
                        fontFamily = FontFamily.Monospace,
                        color = VelaColors.TextMuted,
                    )
                    Text(
                        text = AutoBotDrawdownContribHelper.recoveryText(summary, lang),
                        fontSize = 10.sp,
                        fontWeight = FontWeight.Bold,
                        fontFamily = FontFamily.Monospace,
                        color = if (summary.netDeficitUsd <= 1e-9) VelaColors.BullBright else VelaColors.AccentCyan,
                    )
                }
            }
        }
    }
}

@Composable
private fun AutoBotReturnVolCard(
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
private fun AutoBotRegimeDriftCard(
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
private fun AutoBotPnlSkewCard(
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
private fun AutoBotCooldownGuardCard(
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
private fun AutoBotHourEdgeCard(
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
private fun AutoBotSessionCard(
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
private fun AutoBotPerformanceCard(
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
