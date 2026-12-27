package com.personalaibot.trading.ui.menu

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.ContentCopy
import androidx.compose.material.icons.rounded.Share
import androidx.compose.material3.HorizontalDivider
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
import androidx.compose.ui.platform.LocalClipboardManager
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.storage.PlatformShare
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.theme.formatPrice
import com.personalaibot.trading.theme.formatSignedMoney
import com.personalaibot.trading.ui.screens.*
import kotlinx.coroutines.delay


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

@Composable
fun JournalRiskDialog(state: TradingUiState, strings: Strings, onDismiss: () -> Unit) {
    val j = state.journal
    val winRateText = j.winRate?.let { "${formatPrice(it * 100.0, 1)}%" } ?: "—"
    val pfText = j.profitFactor?.let { formatPrice(it, 2) } ?: "—"
    val edgeText = j.edgeScore?.let { formatPrice(it, 1) } ?: "—"
    val netColor = if (j.netPnl >= 0.0) VelaColors.BullBright else VelaColors.BearBright
    val clipboard = LocalClipboardManager.current
    var copied by remember { mutableStateOf(false) }
    var selectedSymbolFilter by remember { mutableStateOf<String?>(null) }

    val curve = remember(j.recentClosedTrades, j.netPnl) {
        JournalEquityHelper.buildEquityCurve(
            tradesNewestFirst = j.recentClosedTrades,
            initialCapital = 100_000.0,
            currentNetPnl = j.netPnl,
        )
    }
    val symbolRows = remember(j.recentClosedTrades) {
        JournalAnalyticsHelper.computeSymbolBreakdown(j.recentClosedTrades)
    }
    val detailSummary = remember(j.recentClosedTrades) {
        JournalAnalyticsHelper.computeDetailSummary(j.recentClosedTrades)
    }
    val maxAbsSymPnl = remember(symbolRows) {
        symbolRows.maxOfOrNull { kotlin.math.abs(it.netPnl) }?.coerceAtLeast(1.0) ?: 1.0
    }
    val visibleTrades = remember(j.recentClosedTrades, selectedSymbolFilter) {
        JournalAnalyticsHelper.filterTradesBySymbol(j.recentClosedTrades, selectedSymbolFilter)
    }

    LaunchedEffect(copied) {
        if (copied) {
            delay(2_000L)
            copied = false
        }
    }

    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(20.dp),
            color = VelaColors.SurfaceCard,
            modifier = Modifier
                .fillMaxWidth()
                .heightIn(max = 600.dp)
                .border(1.dp, VelaColors.BorderStrong, RoundedCornerShape(20.dp)),
        ) {
            Column(
                modifier = Modifier
                    .padding(18.dp)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        strings.menuJournalRisk,
                        fontSize = 15.sp,
                        fontWeight = FontWeight.Bold,
                        color = VelaColors.TextPrimary,
                        modifier = Modifier.weight(1f),
                        maxLines = 2,
                    )
                    Icon(
                        Icons.Rounded.Close,
                        contentDescription = null,
                        tint = VelaColors.TextSecondary,
                        modifier = Modifier.clickable(onClick = onDismiss),
                    )
                }
                Text("Rule: ${state.riskHud.ruleName}", fontSize = 12.sp, color = VelaColors.AccentCyan)
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    Column(
                        modifier = Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(10.dp))
                            .background(VelaColors.SurfaceElevated)
                            .padding(10.dp),
                    ) {
                        Text("Edge Score", fontSize = 10.sp, color = VelaColors.TextMuted)
                        Text(edgeText, fontSize = 15.sp, fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace, color = VelaColors.WarnAmber)
                    }
                    Column(
                        modifier = Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(10.dp))
                            .background(VelaColors.SurfaceElevated)
                            .padding(10.dp),
                    ) {
                        Text(strings.journalWinRate, fontSize = 10.sp, color = VelaColors.TextMuted)
                        Text(winRateText, fontSize = 15.sp, fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace, color = VelaColors.TextPrimary)
                    }
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    Column(
                        modifier = Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(10.dp))
                            .background(VelaColors.SurfaceElevated)
                            .padding(10.dp),
                    ) {
                        Text(strings.journalProfitFactor, fontSize = 10.sp, color = VelaColors.TextMuted)
                        Text(pfText, fontSize = 15.sp, fontWeight = FontWeight.Bold, fontFamily = FontFamily.Monospace, color = VelaColors.AccentCyan)
                    }
                    Column(
                        modifier = Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(10.dp))
                            .background(VelaColors.SurfaceElevated)
                            .padding(10.dp),
                    ) {
                        Text(strings.journalMaxDd, fontSize = 10.sp, color = VelaColors.TextMuted)
                        Text(
                            "-$${formatPrice(j.maxDrawdownUsd, 0)} (${formatPrice(j.maxDrawdownPct, 2)}%)",
                            fontSize = 13.sp,
                            fontWeight = FontWeight.Bold,
                            fontFamily = FontFamily.Monospace,
                            color = VelaColors.BearBright,
                            maxLines = 1,
                        )
                    }
                }
                Text(
                    "Daily DD: $${formatPrice(state.riskHud.dailyHeadroom, 0)} · Max DD: $${formatPrice(state.riskHud.maxHeadroom, 0)}",
                    fontSize = 11.sp,
                    fontFamily = FontFamily.Monospace,
                    color = VelaColors.TextSecondary,
                )
                MiniEquityCurveCard(
                    curve = curve,
                    title = strings.journalEquityCurveTitle,
                    emptyLabel = strings.journalEmptyHistory,
                )
                if (j.recentClosedTrades.isNotEmpty()) {
                    fun t5(th: String, en: String, zh: String, vi: String, id: String): String = when (state.lang) {
                        AppLang.TH -> th
                        AppLang.EN -> en
                        AppLang.ZH -> zh
                        AppLang.VI -> vi
                        AppLang.ID -> id
                    }
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                    ) {
                        MemoryStatPill(
                            label = t5("คาดหวัง/ไม้", "Expectancy", "单笔期望", "Kỳ vọng", "Ekspektasi"),
                            value = formatSignedMoney(detailSummary.expectancyUsd),
                            color = if (detailSummary.expectancyUsd >= 0.0) VelaColors.BullBright else VelaColors.BearBright,
                            modifier = Modifier.weight(1f),
                        )
                        MemoryStatPill(
                            label = t5("เฉลี่ยกำไร", "Avg Win", "均盈", "TB lãi", "Avg Profit"),
                            value = "+$${formatPrice(detailSummary.avgWinUsd, 0)}",
                            color = VelaColors.BullBright,
                            modifier = Modifier.weight(1f),
                        )
                        MemoryStatPill(
                            label = t5("เฉลี่ยขาดทุน", "Avg Loss", "均亏", "TB lỗ", "Avg Rugi"),
                            value = "-$${formatPrice(detailSummary.avgLossUsd, 0)}",
                            color = VelaColors.BearBright,
                            modifier = Modifier.weight(1f),
                        )
                    }
                    Text(
                        text = "TP ${detailSummary.tpHits} · SL ${detailSummary.slHits} · MAN ${detailSummary.manualExits}  ·  ${t5("ค่าธรรมเนียม", "Fees", "手续费", "Phí", "Biaya")} $${formatPrice(detailSummary.totalFeesUsd, 2)}",
                        fontSize = 10.sp,
                        fontFamily = FontFamily.Monospace,
                        color = VelaColors.TextMuted,
                    )
                    if (symbolRows.isNotEmpty()) {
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
                                        .clickable { selectedSymbolFilter = null }
                                        .padding(horizontal = 6.dp, vertical = 2.dp),
                                )
                            }
                        }
                        Column(verticalArrangement = Arrangement.spacedBy(5.dp)) {
                            symbolRows.forEach { row ->
                                val isActive = selectedSymbolFilter == row.symbol
                                val barFrac = (kotlin.math.abs(row.netPnl) / maxAbsSymPnl).toFloat().coerceIn(0.05f, 1f)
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
                                        .clickable { selectedSymbolFilter = if (isActive) null else row.symbol }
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
                }
                Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.SpaceBetween) {
                    Text("Closed: ${j.closedTrades} / ${j.totalTrades}", fontSize = 12.sp, color = VelaColors.TextPrimary)
                    Text(
                        formatSignedMoney(j.netPnl),
                        fontSize = 12.5.sp,
                        fontWeight = FontWeight.Bold,
                        fontFamily = FontFamily.Monospace,
                        color = netColor,
                    )
                }
                HorizontalDivider(color = VelaColors.BorderSubtle)
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        "${strings.journalHistoryTitle} (${visibleTrades.size})",
                        fontSize = 12.sp,
                        fontWeight = FontWeight.Bold,
                        color = VelaColors.TextPrimary,
                        modifier = Modifier.weight(1f),
                        maxLines = 2,
                    )
                    Row(horizontalArrangement = Arrangement.spacedBy(6.dp)) {
                        val copyBg = if (copied) VelaColors.BullBright.copy(alpha = 0.2f) else VelaColors.SurfaceElevated
                        val copyTint = if (copied) VelaColors.BullBright else VelaColors.TextSecondary
                        Row(
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .background(copyBg)
                                .border(0.7.dp, VelaColors.BorderSubtle, RoundedCornerShape(8.dp))
                                .clickable {
                                    val text = JournalEquityHelper.formatLedgerExport(j, state.riskHud.ruleName)
                                    clipboard.setText(AnnotatedString(text))
                                    copied = true
                                }
                                .padding(horizontal = 8.dp, vertical = 5.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Icon(
                                if (copied) Icons.Rounded.Check else Icons.Rounded.ContentCopy,
                                contentDescription = strings.journalCopyLedger,
                                tint = copyTint,
                                modifier = Modifier.size(13.dp),
                            )
                            Text(
                                if (copied) strings.journalCopied else strings.journalCopyLedger,
                                fontSize = 10.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = copyTint,
                                maxLines = 1,
                            )
                        }
                        Row(
                            modifier = Modifier
                                .clip(RoundedCornerShape(8.dp))
                                .background(VelaColors.AccentCyan.copy(alpha = 0.14f))
                                .border(0.7.dp, VelaColors.AccentCyan.copy(alpha = 0.4f), RoundedCornerShape(8.dp))
                                .clickable {
                                    val text = JournalEquityHelper.formatLedgerExport(j, state.riskHud.ruleName)
                                    val launched = PlatformShare.shareText(strings.menuJournalRisk, text)
                                    if (!launched) {
                                        clipboard.setText(AnnotatedString(text))
                                        copied = true
                                    }
                                }
                                .padding(horizontal = 8.dp, vertical = 5.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.spacedBy(4.dp),
                        ) {
                            Icon(
                                Icons.Rounded.Share,
                                contentDescription = strings.journalShareLedger,
                                tint = VelaColors.AccentCyan,
                                modifier = Modifier.size(13.dp),
                            )
                            Text(
                                strings.journalShareLedger,
                                fontSize = 10.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = VelaColors.AccentCyan,
                                maxLines = 1,
                            )
                        }
                    }
                }
                if (visibleTrades.isEmpty()) {
                    Text(
                        strings.journalEmptyHistory,
                        fontSize = 11.5.sp,
                        color = VelaColors.TextMuted,
                        modifier = Modifier.padding(vertical = 8.dp),
                    )
                } else {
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
            }
        }
    }
}
