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
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.model.PositionItem
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.theme.formatPrice
import com.personalaibot.trading.ui.components.ChartPositionOverlayHelper
import com.personalaibot.trading.ui.screens.AtrOrderPreview
import com.personalaibot.trading.ui.screens.BreakEvenHelper

/**
 * Open positions & ATR(14) risk-sizing sections extracted from `QuickTradeTicketDialog.kt`
 * (Wave 99, Cycle 561) — zero visual/API/i18n drift.
 */
@Composable
internal fun QuickTradeOpenPositionsSection(
    closeablePositions: List<PositionItem>,
    strings: Strings,
    lang: AppLang,
    onClosePosition: (String) -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(VelaColors.SurfaceElevated)
            .border(0.8.dp, VelaColors.BorderStrong, RoundedCornerShape(12.dp))
            .padding(10.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Text(
            text = "${strings.chartOpenPositions} (${closeablePositions.size})",
            fontSize = 11.sp,
            fontWeight = FontWeight.Bold,
            color = VelaColors.TextSecondary,
        )
        closeablePositions.forEach { pos ->
            val pnlColor = if (pos.unrealizedPnl >= 0.0) VelaColors.BullBright else VelaColors.BearBright
            val be = remember(pos) { BreakEvenHelper.analyzePosition(pos) }
            Column(verticalArrangement = Arrangement.spacedBy(2.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = "${pos.side.uppercase()} · ${ChartPositionOverlayHelper.formatPnlSummary(pos)}",
                        fontSize = 11.5.sp,
                        fontFamily = FontFamily.Monospace,
                        fontWeight = FontWeight.SemiBold,
                        color = pnlColor,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                        modifier = Modifier.weight(1f),
                    )
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(8.dp))
                            .background(VelaColors.BearPillBg)
                            .border(0.8.dp, VelaColors.BearRed.copy(alpha = 0.65f), RoundedCornerShape(8.dp))
                            .clickable { onClosePosition(pos.id) }
                            .padding(horizontal = 10.dp, vertical = 5.dp),
                    ) {
                        Text(
                            text = strings.chartClosePosBtn,
                            fontSize = 11.sp,
                            fontWeight = FontWeight.Bold,
                            color = VelaColors.BearBright,
                        )
                    }
                }
                if (be != null) {
                    val beColor = if (be.isAboveBreakEven) VelaColors.BullBright else VelaColors.WarnAmber
                    val beTag = when (lang) {
                        AppLang.TH -> "คุ้มทุน"
                        AppLang.EN -> "BE"
                        AppLang.ZH -> "保本"
                        AppLang.VI -> "Hòa"
                        AppLang.ID -> "BE"
                    }
                    val riskPart = if (be.stopRiskUsd != null) " · SL -$${formatPrice(be.stopRiskUsd, 0)}" else ""
                    Text(
                        text = "$beTag ${formatPrice(be.breakEvenPrice, be.decimals)} · Fee $${formatPrice(be.estRoundTripFeeUsd, 2)}$riskPart",
                        fontSize = 9.5.sp,
                        fontFamily = FontFamily.Monospace,
                        color = beColor,
                        maxLines = 1,
                        overflow = TextOverflow.Ellipsis,
                    )
                }
            }
        }
    }
}

@Composable
internal fun QuickTradeAtrSizingCard(
    atrPreview: AtrOrderPreview,
    pxDecimals: Int,
    selectedRiskPct: Double,
    strings: Strings,
    onApplyAtr: () -> Unit,
    onSelectRiskPct: (Double) -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(12.dp))
            .background(VelaColors.SurfaceElevated)
            .border(0.8.dp, VelaColors.AccentCyan.copy(alpha = 0.35f), RoundedCornerShape(12.dp))
            .padding(10.dp),
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Text(
                text = "ATR(14) ${formatPrice(atrPreview.atr14, pxDecimals)} (${formatPrice(atrPreview.atrPct, 2)}%) · R:R ${formatPrice(atrPreview.riskReward, 1)}",
                fontSize = 10.5.sp,
                fontFamily = FontFamily.Monospace,
                fontWeight = FontWeight.SemiBold,
                color = VelaColors.AccentCyan,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
                modifier = Modifier.weight(1f),
            )
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(7.dp))
                    .background(VelaColors.AccentCyan.copy(alpha = 0.18f))
                    .border(0.8.dp, VelaColors.AccentCyan, RoundedCornerShape(7.dp))
                    .clickable(onClick = onApplyAtr)
                    .padding(horizontal = 8.dp, vertical = 3.dp),
            ) {
                Text(
                    text = strings.chartAtrApply,
                    fontSize = 10.sp,
                    fontWeight = FontWeight.Bold,
                    color = VelaColors.AccentCyan,
                    maxLines = 1,
                )
            }
        }
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Row(horizontalArrangement = Arrangement.spacedBy(5.dp)) {
                listOf(0.5, 0.75, 1.0).forEach { rPct ->
                    val selected = selectedRiskPct == rPct
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(6.dp))
                            .background(if (selected) VelaColors.AccentCyan.copy(alpha = 0.22f) else VelaColors.SurfaceCard)
                            .border(0.7.dp, if (selected) VelaColors.AccentCyan else VelaColors.BorderSubtle, RoundedCornerShape(6.dp))
                            .clickable { onSelectRiskPct(rPct) }
                            .padding(horizontal = 6.dp, vertical = 2.dp),
                    ) {
                        Text(
                            text = "$rPct%",
                            fontSize = 10.sp,
                            fontWeight = FontWeight.Bold,
                            fontFamily = FontFamily.Monospace,
                            color = if (selected) VelaColors.AccentCyan else VelaColors.TextSecondary,
                        )
                    }
                }
            }
            Text(
                text = "${strings.chartAtrSizeLabel}: $${formatPrice(atrPreview.notionalUsd, 0)} · ${strings.chartAtrRiskLabel}: $${formatPrice(atrPreview.riskUsd, 0)}",
                fontSize = 10.sp,
                fontFamily = FontFamily.Monospace,
                color = VelaColors.TextPrimary,
                maxLines = 1,
            )
        }
    }
}
