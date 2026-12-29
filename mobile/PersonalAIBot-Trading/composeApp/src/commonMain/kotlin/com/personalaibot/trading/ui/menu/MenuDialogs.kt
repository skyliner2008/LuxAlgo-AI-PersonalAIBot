package com.personalaibot.trading.ui.menu

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Icon
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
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
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.theme.formatPrice
import com.personalaibot.trading.theme.formatSignedMoney
import com.personalaibot.trading.ui.screens.*


@OptIn(ExperimentalLayoutApi::class)
@Composable

fun PortfolioSnapshotDialog(
    state: TradingUiState,
    onClosePosition: (String) -> Unit,
    onDismiss: () -> Unit,
) {
    fun t5(th: String, en: String, zh: String, vi: String, id: String): String = when (state.lang) {
        AppLang.TH -> th
        AppLang.EN -> en
        AppLang.ZH -> zh
        AppLang.VI -> vi
        AppLang.ID -> id
    }
    var sortMode by remember { mutableStateOf(PortfolioSortMode.PNL) }
    val metrics = remember(state.positions, state.equity) {
        PortfolioHelper.computeMetrics(state.positions, state.equity)
    }
    val equitySummary = remember(state.journal.recentClosedTrades, state.journal.netPnl) {
        PortfolioEquityHelper.summarize(
            closedTradesNewestFirst = state.journal.recentClosedTrades,
            initialCapital = 100_000.0,
            lifetimeNetPnl = state.journal.netPnl,
        )
    }
    val sortedPositions = remember(state.positions, sortMode) {
        PortfolioHelper.sortPositions(state.positions, sortMode)
    }
    val concColor = when {
        metrics.maxConcentrationPct >= 40.0 -> VelaColors.WarnAmber
        metrics.positionCount > 0 -> VelaColors.AccentCyan
        else -> VelaColors.TextMuted
    }

    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(20.dp),
            color = VelaColors.SurfaceCard,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(max = 580.dp)
                .border(1.dp, VelaColors.BorderStrong, RoundedCornerShape(20.dp)),
        ) {
            Column(
                modifier = Modifier
                    .verticalScroll(rememberScrollState())
                    .padding(18.dp),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        t5(
                            "พอร์ตจำลองบนเครื่อง",
                            "On-Device Paper Portfolio",
                            "本地模拟持仓组合",
                            "Danh mục giấy cục bộ",
                            "Portofolio Paper Lokal",
                        ),
                        fontSize = 15.5.sp,
                        fontWeight = FontWeight.Bold,
                        color = VelaColors.TextPrimary,
                        modifier = Modifier.weight(1f),
                    )
                    Icon(
                        Icons.Rounded.Close,
                        contentDescription = null,
                        tint = VelaColors.TextSecondary,
                        modifier = Modifier.clickable(onClick = onDismiss),
                    )
                }
                Text(
                    "${t5("ทุน", "Equity", "净值", "Vốn", "Ekuitas")}: $${formatPrice(state.equity, 2)}",
                    fontSize = 15.sp,
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.Bold,
                    color = VelaColors.TextPrimary,
                )
                Text(
                    "${t5("กำไร/ขาดทุนค้าง", "Unrealized P&L", "浮动盈亏", "Lãi/Lỗ thả nổi", "P&L Mengambang")}: ${formatSignedMoney(state.unrealizedPnl)}",
                    fontSize = 12.5.sp,
                    fontFamily = FontFamily.Monospace,
                    color = if (state.unrealizedPnl >= 0) VelaColors.BullBright else VelaColors.BearBright,
                )
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                    MemoryStatPill(
                        label = t5("มูลค่าถือครอง", "Exposure", "敞口", "Giá trị", "Eksposur"),
                        value = "$${formatPrice(metrics.totalNotionalUsd, 0)}",
                        color = VelaColors.TextPrimary,
                        modifier = Modifier.weight(1f),
                    )
                    MemoryStatPill(
                        label = t5("บวก/ลบ", "Win / Loss", "盈 / 亏", "Lãi / Lỗ", "Win / Loss"),
                        value = "${metrics.winningCount}/${metrics.losingCount}",
                        color = if (metrics.winningCount >= metrics.losingCount) VelaColors.BullBright else VelaColors.BearBright,
                        modifier = Modifier.weight(1f),
                    )
                    MemoryStatPill(
                        label = metrics.topSymbol ?: t5("สูงสุด", "Top Wt", "最大占比", "Tỷ trọng", "Bobot"),
                        value = "${formatPrice(metrics.maxConcentrationPct, 0)}%",
                        color = concColor,
                        modifier = Modifier.weight(1f),
                    )
                }
                PortfolioEquitySparklineCard(
                    summary = equitySummary,
                    lang = state.lang,
                )
                HorizontalDivider(color = VelaColors.BorderSubtle)
                if (sortedPositions.isEmpty()) {
                    Text(
                        t5(
                            "ยังไม่มีไม้ที่เปิดอยู่ กดส่งคำสั่งได้จากแท็บกราฟ",
                            "No open positions. Place a trade from the Chart tab.",
                            "暂无持仓，请在图表页下单。",
                            "Chưa có vị thế mở. Đặt lệnh từ tab Biểu đồ.",
                            "Belum ada posisi terbuka. Buka order dari tab Grafik.",
                        ),
                        fontSize = 12.sp,
                        color = VelaColors.TextSecondary,
                    )
                } else {
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            t5("เรียงตาม:", "Sort:", "排序:", "Sắp xếp:", "Urut:"),
                            fontSize = 10.sp,
                            color = VelaColors.TextMuted,
                        )
                        listOf(
                            PortfolioSortMode.PNL to "P&L",
                            PortfolioSortMode.SIZE to t5("ขนาด", "Size", "规模", "Cỡ", "Ukuran"),
                            PortfolioSortMode.SYMBOL to t5("ชื่อ", "Symbol", "代码", "Mã", "Simbol"),
                        ).forEach { (mode, lbl) ->
                            val active = sortMode == mode
                            Box(
                                modifier = Modifier
                                    .clip(RoundedCornerShape(8.dp))
                                    .background(if (active) VelaColors.AccentCyan.copy(alpha = 0.2f) else VelaColors.SurfaceElevated)
                                    .border(0.7.dp, if (active) VelaColors.AccentCyan else VelaColors.BorderSubtle, RoundedCornerShape(8.dp))
                                    .clickable { sortMode = mode }
                                    .padding(horizontal = 8.dp, vertical = 3.dp),
                            ) {
                                Text(
                                    lbl,
                                    fontSize = 10.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = if (active) VelaColors.AccentCyan else VelaColors.TextSecondary,
                                )
                            }
                        }
                    }
                    sortedPositions.forEach { pos ->
                        val notional = PortfolioHelper.positionNotional(pos)
                        val pxDec = if ((if (pos.currentPrice > 0.0) pos.currentPrice else pos.averageEntryPrice) >= 50.0) 2
                        else if ((if (pos.currentPrice > 0.0) pos.currentPrice else pos.averageEntryPrice) >= 5.0) 3
                        else 5
                        val pnlColor = if (pos.unrealizedPnl >= 0.0) VelaColors.BullBright else VelaColors.BearBright
                        val pctSign = if (pos.unrealizedPnlPct >= 0.0) "+" else ""
                        Row(
                            modifier = Modifier
                                .fillMaxWidth()
                                .clip(RoundedCornerShape(10.dp))
                                .background(VelaColors.SurfaceElevated)
                                .border(0.6.dp, VelaColors.BorderSubtle, RoundedCornerShape(10.dp))
                                .padding(horizontal = 10.dp, vertical = 8.dp),
                            horizontalArrangement = Arrangement.SpaceBetween,
                            verticalAlignment = Alignment.CenterVertically,
                        ) {
                            Column(modifier = Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
                                Text(
                                    "${pos.side.uppercase()} ${pos.symbol} · $${formatPrice(notional, 0)}",
                                    fontSize = 12.sp,
                                    fontWeight = FontWeight.Bold,
                                    color = VelaColors.TextPrimary,
                                    maxLines = 1,
                                    overflow = TextOverflow.Ellipsis,
                                )
                                Text(
                                    "${formatSignedMoney(pos.unrealizedPnl)} ($pctSign${formatPrice(pos.unrealizedPnlPct, 2)}%)",
                                    fontSize = 11.sp,
                                    fontFamily = FontFamily.Monospace,
                                    fontWeight = FontWeight.SemiBold,
                                    color = pnlColor,
                                )
                                if (pos.averageEntryPrice > 0.0) {
                                    Text(
                                        "${formatPrice(pos.averageEntryPrice, pxDec)} → ${formatPrice(if (pos.currentPrice > 0.0) pos.currentPrice else pos.averageEntryPrice, pxDec)}",
                                        fontSize = 9.5.sp,
                                        fontFamily = FontFamily.Monospace,
                                        color = VelaColors.TextMuted,
                                    )
                                }
                            }
                            if (pos.id.isNotBlank()) {
                                Box(
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(8.dp))
                                        .background(VelaColors.BearPillBg)
                                        .border(0.6.dp, VelaColors.BearRed.copy(alpha = 0.6f), RoundedCornerShape(8.dp))
                                        .clickable { onClosePosition(pos.id) }
                                        .padding(horizontal = 10.dp, vertical = 5.dp),
                                ) {
                                    Text(
                                        t5("ปิด", "Close", "平仓", "Đóng", "Tutup"),
                                        fontSize = 11.sp,
                                        fontWeight = FontWeight.Bold,
                                        color = VelaColors.BearBright,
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
