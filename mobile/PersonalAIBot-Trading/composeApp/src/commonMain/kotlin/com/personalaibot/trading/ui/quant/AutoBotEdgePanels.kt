package com.personalaibot.trading.ui.quant

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.remember
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.ClosedTradeRecord
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.ui.screens.*
@Composable
internal fun AutoBotConsistencyCard(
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
internal fun AutoBotExtremesCard(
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
internal fun AutoBotRecoveryCard(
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


