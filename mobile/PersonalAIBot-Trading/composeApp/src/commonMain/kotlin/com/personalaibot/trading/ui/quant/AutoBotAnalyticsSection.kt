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
