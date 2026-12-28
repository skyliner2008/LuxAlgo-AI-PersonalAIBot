package com.personalaibot.trading.ui.chart

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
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
import com.personalaibot.trading.model.PositionItem
import com.personalaibot.trading.model.WatchlistItem
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.theme.formatPrice
import com.personalaibot.trading.ui.screens.BracketPreview
import com.personalaibot.trading.ui.screens.ChartRrHelper
import com.personalaibot.trading.ui.screens.CheckStatus
import com.personalaibot.trading.ui.screens.ChartRiskGuardResult
import com.personalaibot.trading.ui.screens.OrderChecklistHelper
import com.personalaibot.trading.ui.screens.OrderChecklistSummary
import com.personalaibot.trading.ui.screens.OrderSpreadCostHelper
import com.personalaibot.trading.ui.screens.PositionRiskSummaryHelper
import com.personalaibot.trading.ui.screens.RiskGuardIssue
import com.personalaibot.trading.ui.screens.RiskGuardSeverity
import com.personalaibot.trading.ui.screens.RrQuality
import com.personalaibot.trading.ui.screens.SpreadCostTier

/**
 * Pure R:R preview, checklist/spread-cost/portfolio-risk, and risk-guard banner composables
 * extracted from `QuickTradeTicketDialog.kt` (Wave 73, Cycle 428) with zero visual drift.
 */
@Composable
internal fun QuickTradeRrPreviewBadge(
    bracketPreview: BracketPreview,
    pxDecimals: Int,
    lang: AppLang,
) {
    // Live Risk-Reward & Projected Bracket Preview Badge
    val rrColor = when (bracketPreview.quality) {
        RrQuality.STRONG -> VelaColors.BullBright
        RrQuality.BALANCED -> VelaColors.AccentCyan
        RrQuality.POOR -> VelaColors.WarnAmber
        RrQuality.INVALID -> VelaColors.BearBright
    }
    val rrTierText = when (bracketPreview.quality) {
        RrQuality.STRONG -> when (lang) {
            AppLang.TH -> "คุ้มค่า"
            AppLang.EN -> "Strong"
            AppLang.ZH -> "优质"
            AppLang.VI -> "Tốt"
            AppLang.ID -> "Kuat"
        }
        RrQuality.BALANCED -> when (lang) {
            AppLang.TH -> "สมดุล"
            AppLang.EN -> "Balanced"
            AppLang.ZH -> "均衡"
            AppLang.VI -> "Cân bằng"
            AppLang.ID -> "Seimbang"
        }
        RrQuality.POOR -> when (lang) {
            AppLang.TH -> "ต่ำ"
            AppLang.EN -> "Low R:R"
            AppLang.ZH -> "偏低"
            AppLang.VI -> "Thấp"
            AppLang.ID -> "Rendah"
        }
        RrQuality.INVALID -> when (lang) {
            AppLang.TH -> "ตั้งค่า SL/TP"
            AppLang.EN -> "Set SL/TP"
            AppLang.ZH -> "设置 SL/TP"
            AppLang.VI -> "Đặt SL/TP"
            AppLang.ID -> "Atur SL/TP"
        }
    }
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(10.dp))
            .background(rrColor.copy(alpha = 0.08f))
            .border(0.7.dp, rrColor.copy(alpha = 0.35f), RoundedCornerShape(10.dp))
            .padding(horizontal = 10.dp, vertical = 7.dp),
        verticalArrangement = Arrangement.spacedBy(3.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = "R:R ${ChartRrHelper.formatRrLabel(bracketPreview.rrRatio)} · $rrTierText",
                fontSize = 10.5.sp,
                fontFamily = FontFamily.Monospace,
                fontWeight = FontWeight.Bold,
                color = rrColor,
            )
            Text(
                text = "+$${formatPrice(bracketPreview.rewardUsd, 0)} / -$${formatPrice(bracketPreview.riskUsd, 0)}",
                fontSize = 10.5.sp,
                fontFamily = FontFamily.Monospace,
                fontWeight = FontWeight.SemiBold,
                color = VelaColors.TextPrimary,
            )
        }
        if (bracketPreview.tpPrice > 0.0 && bracketPreview.slPrice > 0.0) {
            Text(
                text = "TP ${formatPrice(bracketPreview.tpPrice, pxDecimals)}  ·  SL ${formatPrice(bracketPreview.slPrice, pxDecimals)}",
                fontSize = 10.sp,
                fontFamily = FontFamily.Monospace,
                color = VelaColors.TextSecondary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
}

@OptIn(ExperimentalLayoutApi::class)
@Composable
internal fun QuickTradeChecklistAndCostSection(
    orderChecklist: OrderChecklistSummary,
    manualNotional: Double,
    matchedWatchlistItem: WatchlistItem,
    manualTpPct: Double,
    positions: List<PositionItem>,
    lang: AppLang,
) {
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text(
            text = OrderChecklistHelper.headerLabel(orderChecklist, lang),
            fontSize = 9.5.sp,
            fontFamily = FontFamily.Monospace,
            fontWeight = FontWeight.SemiBold,
            color = if (orderChecklist.ready) VelaColors.BullBright else VelaColors.WarnAmber,
        )
        FlowRow(
            horizontalArrangement = Arrangement.spacedBy(5.dp),
            verticalArrangement = Arrangement.spacedBy(4.dp),
        ) {
            orderChecklist.items.forEach { chk ->
                val chkColor = when (chk.status) {
                    CheckStatus.PASS -> VelaColors.BullBright
                    CheckStatus.WARN -> VelaColors.WarnAmber
                    CheckStatus.UNKNOWN -> VelaColors.TextMuted
                }
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(6.dp))
                        .background(chkColor.copy(alpha = 0.12f))
                        .border(0.6.dp, chkColor.copy(alpha = 0.4f), RoundedCornerShape(6.dp))
                        .padding(horizontal = 6.dp, vertical = 2.dp),
                ) {
                    Text(
                        text = OrderChecklistHelper.pillLabel(chk, lang),
                        fontSize = 8.5.sp,
                        fontFamily = FontFamily.Monospace,
                        fontWeight = FontWeight.Bold,
                        color = chkColor,
                        maxLines = 1,
                    )
                }
            }
        }
    }
    val spreadCost = remember(
        manualNotional,
        matchedWatchlistItem.bid,
        matchedWatchlistItem.ask,
        manualTpPct,
    ) {
        OrderSpreadCostHelper.estimate(
            notionalUsd = manualNotional,
            bid = matchedWatchlistItem.bid,
            ask = matchedWatchlistItem.ask,
            tpPct = if (manualTpPct > 0.0) manualTpPct else null,
        )
    }
    if (spreadCost != null) {
        Spacer(Modifier.height(6.dp))
        val costColor = when (spreadCost.tier) {
            SpreadCostTier.LOW -> VelaColors.BullBright
            SpreadCostTier.MODERATE -> VelaColors.WarnAmber
            SpreadCostTier.HIGH -> VelaColors.BearBright
        }
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(8.dp))
                .background(VelaColors.SurfaceElevated)
                .border(0.7.dp, costColor.copy(alpha = 0.4f), RoundedCornerShape(8.dp))
                .padding(horizontal = 8.dp, vertical = 5.dp),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = OrderSpreadCostHelper.headerLabel(spreadCost, lang),
                    fontSize = 9.sp,
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.SemiBold,
                    color = VelaColors.TextPrimary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                    modifier = Modifier.weight(1f),
                )
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(5.dp))
                        .background(costColor.copy(alpha = 0.14f))
                        .border(0.6.dp, costColor.copy(alpha = 0.45f), RoundedCornerShape(5.dp))
                        .padding(horizontal = 5.dp, vertical = 1.dp),
                ) {
                    Text(
                        text = OrderSpreadCostHelper.tierBadge(spreadCost, lang),
                        fontSize = 8.sp,
                        fontFamily = FontFamily.Monospace,
                        fontWeight = FontWeight.Bold,
                        color = costColor,
                        maxLines = 1,
                    )
                }
            }
            Text(
                text = OrderSpreadCostHelper.detailLabel(spreadCost, lang),
                fontSize = 8.5.sp,
                fontFamily = FontFamily.Monospace,
                color = VelaColors.TextSecondary,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
    }
    val portfolioRisk = remember(positions) {
        PositionRiskSummaryHelper.summarize(positions)
    }
    if (portfolioRisk.positionCount > 0) {
        Spacer(Modifier.height(6.dp))
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(8.dp))
                .background(VelaColors.SurfaceElevated)
                .border(
                    0.7.dp,
                    if (portfolioRisk.unprotectedCount > 0) VelaColors.WarnAmber.copy(alpha = 0.45f) else VelaColors.BorderSubtle,
                    RoundedCornerShape(8.dp),
                )
                .padding(horizontal = 8.dp, vertical = 5.dp),
            verticalArrangement = Arrangement.spacedBy(3.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = PositionRiskSummaryHelper.headerLabel(portfolioRisk, lang),
                    fontSize = 9.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = VelaColors.TextSecondary,
                    maxLines = 1,
                )
                Text(
                    text = PositionRiskSummaryHelper.formatCompactUsd(portfolioRisk.totalUnrealizedPnlUsd, signed = true),
                    fontSize = 9.5.sp,
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.Bold,
                    color = if (portfolioRisk.totalUnrealizedPnlUsd >= 0.0) VelaColors.BullBright else VelaColors.BearBright,
                    maxLines = 1,
                )
            }
            FlowRow(
                horizontalArrangement = Arrangement.spacedBy(6.dp),
                verticalArrangement = Arrangement.spacedBy(3.dp),
            ) {
                Text(
                    text = PositionRiskSummaryHelper.exposureChip(portfolioRisk, lang),
                    fontSize = 8.5.sp,
                    fontFamily = FontFamily.Monospace,
                    color = VelaColors.TextPrimary,
                    maxLines = 1,
                )
                Text(
                    text = PositionRiskSummaryHelper.riskSlChip(portfolioRisk, lang),
                    fontSize = 8.5.sp,
                    fontFamily = FontFamily.Monospace,
                    color = VelaColors.AccentCyan,
                    maxLines = 1,
                )
                if (portfolioRisk.unprotectedCount > 0) {
                    Text(
                        text = PositionRiskSummaryHelper.unprotectedChip(portfolioRisk.unprotectedCount, lang),
                        fontSize = 8.5.sp,
                        fontFamily = FontFamily.Monospace,
                        fontWeight = FontWeight.Bold,
                        color = VelaColors.WarnAmber,
                        maxLines = 1,
                    )
                }
            }
        }
    }
}

@Composable
internal fun QuickTradeRiskGuardBanner(
    riskGuard: ChartRiskGuardResult,
    maxPositionNotionalUsd: Double,
    lang: AppLang,
) {
    if (riskGuard.issues.isNotEmpty()) {
        val guardColor = if (riskGuard.severity == RiskGuardSeverity.BLOCKED) VelaColors.BearBright else VelaColors.WarnAmber
        val issueText = when (riskGuard.primaryIssue) {
            RiskGuardIssue.KILL_SWITCH -> when (lang) {
                AppLang.TH -> "ล็อกฉุกเฉิน Kill Switch เปิดอยู่ — ปลดล็อกก่อนส่งคำสั่ง"
                AppLang.EN -> "Kill Switch is armed — disarm before submitting."
                AppLang.ZH -> "急停开关已启用 — 请先解除后再下单。"
                AppLang.VI -> "Kill Switch đang bật — mở khóa trước khi đặt lệnh."
                AppLang.ID -> "Kill Switch aktif — nonaktifkan sebelum mengirim order."
            }
            RiskGuardIssue.ACCOUNT_BREACHED -> when (lang) {
                AppLang.TH -> "พอร์ตชนเพดานขาดทุนแล้ว — อนุญาตเฉพาะปิดลดความเสี่ยง"
                AppLang.EN -> "Account loss limit breached — reduce-only closes allowed."
                AppLang.ZH -> "账户已触及亏损上限 — 仅允许减仓平仓。"
                AppLang.VI -> "Tài khoản vượt giới hạn lỗ — chỉ cho phép đóng giảm rủi ro."
                AppLang.ID -> "Batas rugi akun terlampaui — hanya penutupan reduce-only."
            }
            RiskGuardIssue.EXCEEDS_NOTIONAL_CAP -> when (lang) {
                AppLang.TH -> "มูลค่าเกินเพดานสูงสุด $${formatPrice(maxPositionNotionalUsd, 0)}"
                AppLang.EN -> "Notional exceeds cap $${formatPrice(maxPositionNotionalUsd, 0)}"
                AppLang.ZH -> "名义金额超出上限 $${formatPrice(maxPositionNotionalUsd, 0)}"
                AppLang.VI -> "Giá trị vượt trần $${formatPrice(maxPositionNotionalUsd, 0)}"
                AppLang.ID -> "Nominal melebihi batas $${formatPrice(maxPositionNotionalUsd, 0)}"
            }
            RiskGuardIssue.EXCEEDS_DAILY_HEADROOM -> when (lang) {
                AppLang.TH -> "ความเสี่ยงเกินงบขาดทุนรายวันคงเหลือ"
                AppLang.EN -> "Estimated SL risk exceeds remaining daily headroom."
                AppLang.ZH -> "预估止损风险超出今日剩余额度。"
                AppLang.VI -> "Rủi ro SL vượt hạn mức lỗ ngày còn lại."
                AppLang.ID -> "Risiko SL melebihi sisa headroom harian."
            }
            RiskGuardIssue.NEAR_DAILY_HEADROOM -> when (lang) {
                AppLang.TH -> "เตือน: ใช้เกิน 75% ของงบขาดทุนรายวันคงเหลือ"
                AppLang.EN -> "Caution: >75% of remaining daily headroom at risk."
                AppLang.ZH -> "提示：风险占用今日剩余额度超过 75%。"
                AppLang.VI -> "Cảnh báo: rủi ro vượt 75% hạn mức lỗ ngày còn lại."
                AppLang.ID -> "Waspada: >75% sisa headroom harian berisiko."
            }
            RiskGuardIssue.INVALID_NOTIONAL, null -> when (lang) {
                AppLang.TH -> "ระบุมูลค่าคำสั่งให้มากกว่า 0"
                AppLang.EN -> "Enter an order notional greater than 0."
                AppLang.ZH -> "请输入大于 0 的下单金额。"
                AppLang.VI -> "Nhập giá trị lệnh lớn hơn 0."
                AppLang.ID -> "Masukkan nominal order lebih dari 0."
            }
        }
        Spacer(Modifier.height(8.dp))
        Box(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(9.dp))
                .background(guardColor.copy(alpha = 0.14f))
                .border(0.8.dp, guardColor.copy(alpha = 0.55f), RoundedCornerShape(9.dp))
                .padding(horizontal = 10.dp, vertical = 6.dp),
        ) {
            Text(
                text = issueText,
                fontSize = 10.sp,
                fontWeight = FontWeight.SemiBold,
                color = guardColor,
            )
        }
    }
}
