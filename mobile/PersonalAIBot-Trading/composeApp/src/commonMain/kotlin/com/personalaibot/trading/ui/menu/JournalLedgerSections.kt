package com.personalaibot.trading.ui.menu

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
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.model.ClosedTradeRecord
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.theme.formatPrice
import com.personalaibot.trading.theme.formatSignedMoney
import com.personalaibot.trading.ui.screens.SymbolPerformanceRow
import kotlin.math.abs

/**
 * Per-Symbol Performance Breakdown & Closed Trade Ledger sections extracted from
 * [JournalRiskDialog] (Wave 103, Cycle 581) — zero visual/i18n drift, zero new Strings.
 */
@Composable
internal fun JournalSymbolBreakdownSection(
    symbolRows: List<SymbolPerformanceRow>,
    maxAbsSymPnl: Double,
    selectedSymbolFilter: String?,
    onSelectSymbolFilter: (String?) -> Unit,
    t5: (String, String, String, String, String) -> String,
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.SpaceBetween,
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = "${t5("แยกตามสัญลักษณ์", "By Symbol", "按品种统计", "Theo mã", "Per Simbol")} (${symbolRows.size})",
            fontSize = 11.sp,
            fontWeight = FontWeight.Bold,
            color = VelaColors.AccentCyan,
        )
        if (selectedSymbolFilter != null) {
            Text(
                text = "${t5("ล้าง", "Clear", "清除", "Xóa", "Reset")} ($selectedSymbolFilter)",
                fontSize = 10.sp,
                fontWeight = FontWeight.SemiBold,
                color = VelaColors.WarnAmber,
                modifier = Modifier
                    .clip(RoundedCornerShape(6.dp))
                    .clickable { onSelectSymbolFilter(null) }
                    .padding(horizontal = 6.dp, vertical = 2.dp),
            )
        }
    }
    Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
        symbolRows.forEach { row ->
            val isActive = selectedSymbolFilter == row.symbol
            val barFrac = (abs(row.netPnl) / maxAbsSymPnl).toFloat().coerceIn(0.05f, 1f)
            val rowColor = if (row.netPnl >= 0.0) VelaColors.BullBright else VelaColors.BearBright
            val pfLabel = when {
                row.profitFactorInfinite -> "∞"
                row.profitFactor != null -> formatPrice(row.profitFactor, 2)
                else -> "—"
            }
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .clip(RoundedCornerShape(8.dp))
                    .background(if (isActive) VelaColors.AccentCyan.copy(alpha = 0.1f) else VelaColors.SurfaceElevated)
                    .border(
                        0.7.dp,
                        if (isActive) VelaColors.AccentCyan else VelaColors.BorderSubtle,
                        RoundedCornerShape(8.dp),
                    )
                    .clickable { onSelectSymbolFilter(if (isActive) null else row.symbol) }
                    .padding(horizontal = 9.dp, vertical = 6.dp),
                verticalArrangement = Arrangement.spacedBy(3.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = "${row.symbol}  ·  ${row.trades} (${row.wins}/${row.losses}/${row.breakevens})",
                        fontSize = 10.5.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = VelaColors.TextPrimary,
                    )
                    Text(
                        text = formatSignedMoney(row.netPnl),
                        fontSize = 10.5.sp,
                        fontWeight = FontWeight.Bold,
                        fontFamily = FontFamily.Monospace,
                        color = rowColor,
                    )
                }
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(
                        modifier = Modifier
                            .weight(1f)
                            .height(4.dp)
                            .clip(RoundedCornerShape(2.dp))
                            .background(VelaColors.SurfaceCard),
                    ) {
                        Box(
                            modifier = Modifier
                                .fillMaxWidth(barFrac)
                                .height(4.dp)
                                .clip(RoundedCornerShape(2.dp))
                                .background(rowColor),
                        )
                    }
                    Spacer(Modifier.width(8.dp))
                    Text(
                        text = "WR ${formatPrice(row.winRatePct, 0)}% · PF $pfLabel",
                        fontSize = 9.5.sp,
                        fontFamily = FontFamily.Monospace,
                        color = VelaColors.TextMuted,
                    )
                }
            }
        }
    }
}

@Composable
internal fun JournalClosedTradesList(visibleTrades: List<ClosedTradeRecord>) {
    visibleTrades.forEach { tr ->
        val isLong = !tr.side.equals("short", ignoreCase = true)
        val sideColor = if (isLong) VelaColors.BullBright else VelaColors.BearBright
        val pnlColor = if (tr.netPnlUsd >= 0.0) VelaColors.BullBright else VelaColors.BearBright
        val reasonColor = when {
            tr.closeReason.contains("TP", ignoreCase = true) -> VelaColors.BullBright
            tr.closeReason.contains("SL", ignoreCase = true) -> VelaColors.BearBright
            else -> VelaColors.TextSecondary
        }
        val pctSign = if (tr.returnPct >= 0.0) "+" else ""
        val pxDec = if (tr.exitPrice >= 50.0) 2 else if (tr.exitPrice >= 5.0) 3 else 5
        Column(
            modifier = Modifier
                .fillMaxWidth()
                .clip(RoundedCornerShape(10.dp))
                .background(VelaColors.SurfaceElevated)
                .border(0.6.dp, VelaColors.BorderSubtle, RoundedCornerShape(10.dp))
                .padding(horizontal = 10.dp, vertical = 7.dp),
            verticalArrangement = Arrangement.spacedBy(2.dp),
        ) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.SpaceBetween,
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Row(horizontalArrangement = Arrangement.spacedBy(6.dp), verticalAlignment = Alignment.CenterVertically) {
                    Text(
                        if (isLong) "LONG" else "SHORT",
                        fontSize = 9.5.sp,
                        fontWeight = FontWeight.Bold,
                        color = sideColor,
                    )
                    Text(
                        tr.symbol,
                        fontSize = 12.sp,
                        fontWeight = FontWeight.SemiBold,
                        color = VelaColors.TextPrimary,
                    )
                    Text(
                        tr.closeReason,
                        fontSize = 9.sp,
                        fontWeight = FontWeight.Bold,
                        color = reasonColor,
                    )
                }
                Text(
                    "${formatSignedMoney(tr.netPnlUsd)} ($pctSign${formatPrice(tr.returnPct, 2)}%)",
                    fontSize = 11.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace,
                    color = pnlColor,
                )
            }
            Text(
                "${formatPrice(tr.entryPrice, pxDec)} → ${formatPrice(tr.exitPrice, pxDec)}  ·  Fee $${formatPrice(tr.feesUsd, 2)}",
                fontSize = 10.sp,
                fontFamily = FontFamily.Monospace,
                color = VelaColors.TextMuted,
            )
        }
    }
}
