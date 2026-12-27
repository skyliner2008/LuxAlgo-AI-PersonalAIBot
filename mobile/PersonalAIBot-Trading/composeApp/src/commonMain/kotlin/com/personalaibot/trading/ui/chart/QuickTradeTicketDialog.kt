package com.personalaibot.trading.ui.chart

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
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
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.model.PositionItem
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.model.WatchlistItem
import com.personalaibot.trading.network.currentTimeMillis
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.theme.formatPrice
import com.personalaibot.trading.ui.components.ChartPositionOverlayHelper
import com.personalaibot.trading.ui.screens.BreakEvenHelper
import com.personalaibot.trading.ui.screens.ChartCleanupHelper
import com.personalaibot.trading.ui.screens.ChartMtfHelper
import com.personalaibot.trading.ui.screens.ChartRiskGuardHelper
import com.personalaibot.trading.ui.screens.ChartRrHelper
import com.personalaibot.trading.ui.screens.ChartVolatilityHelper
import com.personalaibot.trading.ui.screens.CheckStatus
import com.personalaibot.trading.ui.screens.OrderChecklistHelper
import com.personalaibot.trading.ui.screens.OrderSpreadCostHelper
import com.personalaibot.trading.ui.screens.PositionRiskSummaryHelper
import com.personalaibot.trading.ui.screens.RiskGuardIssue
import com.personalaibot.trading.ui.screens.RiskGuardSeverity
import com.personalaibot.trading.ui.screens.RrQuality
import com.personalaibot.trading.ui.screens.SpreadCostTier
import com.personalaibot.trading.ui.screens.WatchlistSessionHelper
import kotlin.math.abs

/**
 * Chart quick-trade order ticket dialog with ATR sizing, R:R preview, risk guardrails,
 * spread cost audit, and pre-trade checklist — extracted from `ChartDialogs.kt`.
 */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun QuickTradeTicketDialog(
    state: TradingUiState,
    strings: Strings,
    activePositions: List<PositionItem> = emptyList(),
    onClosePosition: (String) -> Unit = {},
    onSubmit: (String, Double, Double?, Double?) -> Unit,
    onDismiss: () -> Unit,
) {
    var side by remember { mutableStateOf("buy") }
    var selectedRiskPct by remember { mutableStateOf(0.75) }
    val atrPreview = remember(state.bars, state.activePrice, state.equity, selectedRiskPct) {
        ChartMtfHelper.computeAtrOrderPreview(state.bars, state.activePrice, state.equity, selectedRiskPct)
    }
    var notional by remember { mutableStateOf(atrPreview.notionalUsd.toInt().toString()) }
    var tpPct by remember { mutableStateOf(formatPrice(atrPreview.tpPct, 2).replace(",", "")) }
    var slPct by remember { mutableStateOf(formatPrice(atrPreview.slPct, 2).replace(",", "")) }
    val manualNotional = notional.replace(",", "").toDoubleOrNull() ?: 0.0
    val manualSlPct = slPct.replace(",", "").toDoubleOrNull() ?: 0.0
    val manualTpPct = tpPct.replace(",", "").toDoubleOrNull() ?: 0.0
    val bracketPreview = remember(side, state.activePrice, manualNotional, manualSlPct, manualTpPct, state.riskHud.dailyHeadroom) {
        ChartRrHelper.computeBracketPreview(
            side = side,
            entryPrice = state.activePrice,
            notionalUsd = manualNotional,
            slPct = manualSlPct,
            tpPct = manualTpPct,
            dailyHeadroom = state.riskHud.dailyHeadroom,
        )
    }
    val estRiskUsd = bracketPreview.riskUsd
    val riskGuard = remember(
        manualNotional,
        estRiskUsd,
        state.riskHud.dailyHeadroom,
        state.riskHud.breached,
        state.riskGuardrails.maxPositionNotionalUsd,
        state.riskGuardrails.killSwitchArmed,
        state.killSwitchOn,
    ) {
        ChartRiskGuardHelper.evaluate(
            draftNotionalUsd = manualNotional,
            draftRiskUsd = estRiskUsd,
            dailyHeadroomUsd = state.riskHud.dailyHeadroom,
            maxPositionNotionalUsd = state.riskGuardrails.maxPositionNotionalUsd,
            killSwitchOn = state.killSwitchOn || state.riskGuardrails.killSwitchArmed,
            accountBreached = !state.riskHud.breached.isNullOrBlank(),
        )
    }
    val pxDecimals = if (state.activePrice >= 50.0) 2 else if (state.activePrice >= 5.0) 3 else 5
    val matchedWatchlistItem = remember(state.watchlist, state.activeSymbol, state.activeDisplaySymbol, state.activeExchange, state.activePrice) {
        state.watchlist.firstOrNull {
            it.symbol.equals(state.activeSymbol, ignoreCase = true) ||
                it.displayTitle.equals(state.activeDisplaySymbol, ignoreCase = true)
        } ?: WatchlistItem(
            symbol = state.activeSymbol,
            displayTitle = state.activeDisplaySymbol,
            subtitle = state.activeExchange,
            exchange = state.activeExchange,
            feedMode = if (state.activeSymbol.endsWith("USDT", ignoreCase = true)) "crypto" else "forex",
            assetClass = if (state.activeSymbol.endsWith("USDT", ignoreCase = true)) "crypto" else "equity",
            price = state.activePrice,
            changePct = state.activeChangePct,
            decimals = pxDecimals,
        )
    }
    val orderChecklist = remember(matchedWatchlistItem, state.bars, state.activePrice, bracketPreview.quality, bracketPreview.rrRatio) {
        val vol = ChartVolatilityHelper.classify(state.bars, state.activePrice)
        val sess = WatchlistSessionHelper.resolveSession(matchedWatchlistItem, currentTimeMillis())
        OrderChecklistHelper.evaluate(
            session = sess,
            bid = matchedWatchlistItem.bid,
            ask = matchedWatchlistItem.ask,
            assetClass = matchedWatchlistItem.assetClass,
            volRegime = vol.regime,
            rrQuality = bracketPreview.quality,
            rrRatio = bracketPreview.rrRatio,
        )
    }

    Dialog(onDismissRequest = onDismiss) {
        Surface(
            shape = RoundedCornerShape(20.dp),
            color = VelaColors.SurfaceCard,
            modifier = Modifier.fillMaxWidth().border(1.dp, VelaColors.BorderStrong, RoundedCornerShape(20.dp)),
        ) {
            Column(modifier = Modifier.verticalScroll(rememberScrollState()).padding(18.dp)) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text("${strings.chartTrade} · ${state.activeDisplaySymbol}", fontSize = 15.sp, fontWeight = FontWeight.Bold, color = VelaColors.TextPrimary, modifier = Modifier.weight(1f))
                    Icon(Icons.Rounded.Close, contentDescription = null, tint = VelaColors.TextSecondary, modifier = Modifier.clickable(onClick = onDismiss))
                }
                val closeablePositions = activePositions.filter { ChartCleanupHelper.canClosePosition(it) }
                if (closeablePositions.isNotEmpty()) {
                    Spacer(Modifier.height(10.dp))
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
                                    val beTag = when (state.lang) {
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
                Spacer(Modifier.height(12.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp), modifier = Modifier.fillMaxWidth()) {
                    listOf("buy" to strings.buyLong, "sell" to strings.sellShort).forEach { (id, lbl) ->
                        val active = side == id
                        val bg = if (!active) VelaColors.SurfaceElevated else if (id == "buy") VelaColors.BullGreen else VelaColors.BearRed
                        Box(
                            modifier = Modifier
                                .weight(1f)
                                .clip(RoundedCornerShape(10.dp))
                                .background(bg)
                                .clickable { side = id }
                                .padding(vertical = 10.dp),
                            contentAlignment = Alignment.Center,
                        ) {
                            Text(lbl, fontSize = 13.sp, fontWeight = FontWeight.Bold, color = Color.White)
                        }
                    }
                }
                Spacer(Modifier.height(10.dp))
                // 1-Tap Wilder ATR(14) Risk-Sized Order Preview Card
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
                                .clickable {
                                    notional = atrPreview.notionalUsd.toInt().toString()
                                    tpPct = formatPrice(atrPreview.tpPct, 2).replace(",", "")
                                    slPct = formatPrice(atrPreview.slPct, 2).replace(",", "")
                                }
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
                                        .clickable {
                                            selectedRiskPct = rPct
                                            val next = ChartMtfHelper.computeAtrOrderPreview(state.bars, state.activePrice, state.equity, rPct)
                                            notional = next.notionalUsd.toInt().toString()
                                            tpPct = formatPrice(next.tpPct, 2).replace(",", "")
                                            slPct = formatPrice(next.slPct, 2).replace(",", "")
                                        }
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
                Spacer(Modifier.height(10.dp))
                OutlinedTextField(
                    value = notional,
                    onValueChange = { notional = it },
                    label = { Text(strings.orderNotional, fontSize = 11.sp) },
                    singleLine = true,
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = VelaColors.AccentCyan,
                        unfocusedBorderColor = VelaColors.BorderSubtle,
                        focusedTextColor = VelaColors.TextPrimary,
                        unfocusedTextColor = VelaColors.TextPrimary,
                    ),
                    modifier = Modifier.fillMaxWidth(),
                )
                Spacer(Modifier.height(8.dp))
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    OutlinedTextField(
                        value = tpPct,
                        onValueChange = { tpPct = it },
                        label = { Text(strings.takeProfitPct, fontSize = 11.sp) },
                        singleLine = true,
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = VelaColors.BullBright,
                            unfocusedBorderColor = VelaColors.BorderSubtle,
                            focusedTextColor = VelaColors.TextPrimary,
                            unfocusedTextColor = VelaColors.TextPrimary,
                        ),
                        modifier = Modifier.weight(1f),
                    )
                    OutlinedTextField(
                        value = slPct,
                        onValueChange = { slPct = it },
                        label = { Text(strings.stopLossPct, fontSize = 11.sp) },
                        singleLine = true,
                        colors = OutlinedTextFieldDefaults.colors(
                            focusedBorderColor = VelaColors.BearBright,
                            unfocusedBorderColor = VelaColors.BorderSubtle,
                            focusedTextColor = VelaColors.TextPrimary,
                            unfocusedTextColor = VelaColors.TextPrimary,
                        ),
                        modifier = Modifier.weight(1f),
                    )
                }
                Spacer(Modifier.height(8.dp))
                // ATR Bracket Stepper & R:R Preset Chips
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    listOf(-0.5 to "SL -0.5A", 0.5 to "SL +0.5A").forEach { (delta, lbl) ->
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(6.dp))
                                .background(VelaColors.SurfaceElevated)
                                .border(0.7.dp, VelaColors.BearRed.copy(alpha = 0.45f), RoundedCornerShape(6.dp))
                                .clickable {
                                    val nextSl = ChartRrHelper.stepBracketPct(manualSlPct, atrPreview.atrPct, delta)
                                    slPct = formatPrice(nextSl, 2).replace(",", "")
                                }
                                .padding(horizontal = 6.dp, vertical = 4.dp),
                        ) {
                            Text(lbl, fontSize = 9.5.sp, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.SemiBold, color = VelaColors.BearBright)
                        }
                    }
                    val beBuf = remember { BreakEvenHelper.minBreakEvenBufferPct() }
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(6.dp))
                            .background(VelaColors.BullPillBg)
                            .border(0.7.dp, VelaColors.BullBright.copy(alpha = 0.45f), RoundedCornerShape(6.dp))
                            .clickable { slPct = formatPrice(beBuf, 2).replace(",", "") }
                            .padding(horizontal = 6.dp, vertical = 4.dp),
                    ) {
                        Text(
                            text = "BE",
                            fontSize = 9.5.sp,
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.Bold,
                            color = VelaColors.BullBright,
                        )
                    }
                    Spacer(Modifier.weight(1f))
                    listOf(1.5 to "1:1.5", 2.0 to "1:2", 3.0 to "1:3").forEach { (rr, lbl) ->
                        val activeRr = bracketPreview.rrRatio != null && abs(bracketPreview.rrRatio - rr) < 0.05
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(6.dp))
                                .background(if (activeRr) VelaColors.AccentCyan.copy(alpha = 0.2f) else VelaColors.SurfaceElevated)
                                .border(0.7.dp, if (activeRr) VelaColors.AccentCyan else VelaColors.BorderSubtle, RoundedCornerShape(6.dp))
                                .clickable {
                                    val nextTp = ChartRrHelper.applyRrPreset(manualSlPct, rr)
                                    tpPct = formatPrice(nextTp, 2).replace(",", "")
                                }
                                .padding(horizontal = 6.dp, vertical = 4.dp),
                        ) {
                            Text(lbl, fontSize = 9.5.sp, fontFamily = FontFamily.Monospace, fontWeight = FontWeight.Bold, color = if (activeRr) VelaColors.AccentCyan else VelaColors.TextSecondary)
                        }
                    }
                }
                Spacer(Modifier.height(8.dp))
                // Live Risk-Reward & Projected Bracket Preview Badge
                val rrColor = when (bracketPreview.quality) {
                    RrQuality.STRONG -> VelaColors.BullBright
                    RrQuality.BALANCED -> VelaColors.AccentCyan
                    RrQuality.POOR -> VelaColors.WarnAmber
                    RrQuality.INVALID -> VelaColors.BearBright
                }
                val rrTierText = when (bracketPreview.quality) {
                    RrQuality.STRONG -> when (state.lang) {
                        AppLang.TH -> "คุ้มค่า"
                        AppLang.EN -> "Strong"
                        AppLang.ZH -> "优质"
                        AppLang.VI -> "Tốt"
                        AppLang.ID -> "Kuat"
                    }
                    RrQuality.BALANCED -> when (state.lang) {
                        AppLang.TH -> "สมดุล"
                        AppLang.EN -> "Balanced"
                        AppLang.ZH -> "均衡"
                        AppLang.VI -> "Cân bằng"
                        AppLang.ID -> "Seimbang"
                    }
                    RrQuality.POOR -> when (state.lang) {
                        AppLang.TH -> "ต่ำ"
                        AppLang.EN -> "Low R:R"
                        AppLang.ZH -> "偏低"
                        AppLang.VI -> "Thấp"
                        AppLang.ID -> "Rendah"
                    }
                    RrQuality.INVALID -> when (state.lang) {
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
                Spacer(Modifier.height(10.dp))
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = "${strings.chartAtrEstRisk}: $${formatPrice(estRiskUsd, 2)}",
                        fontSize = 11.sp,
                        fontFamily = FontFamily.Monospace,
                        fontWeight = FontWeight.SemiBold,
                        color = if (bracketPreview.exceedsHeadroom) VelaColors.BearBright else VelaColors.TextPrimary,
                    )
                    Text(
                        text = "Headroom $${formatPrice(state.riskHud.dailyHeadroom, 0)}",
                        fontSize = 11.sp,
                        fontFamily = FontFamily.Monospace,
                        color = VelaColors.TextSecondary,
                    )
                }
                Spacer(Modifier.height(6.dp))
                Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
                    Text(
                        text = OrderChecklistHelper.headerLabel(orderChecklist, state.lang),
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
                                    text = OrderChecklistHelper.pillLabel(chk, state.lang),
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
                                text = OrderSpreadCostHelper.headerLabel(spreadCost, state.lang),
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
                                    text = OrderSpreadCostHelper.tierBadge(spreadCost, state.lang),
                                    fontSize = 8.sp,
                                    fontFamily = FontFamily.Monospace,
                                    fontWeight = FontWeight.Bold,
                                    color = costColor,
                                    maxLines = 1,
                                )
                            }
                        }
                        Text(
                            text = OrderSpreadCostHelper.detailLabel(spreadCost, state.lang),
                            fontSize = 8.5.sp,
                            fontFamily = FontFamily.Monospace,
                            color = VelaColors.TextSecondary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                    }
                }
                val portfolioRisk = remember(state.positions) {
                    PositionRiskSummaryHelper.summarize(state.positions)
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
                                text = PositionRiskSummaryHelper.headerLabel(portfolioRisk, state.lang),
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
                                text = PositionRiskSummaryHelper.exposureChip(portfolioRisk, state.lang),
                                fontSize = 8.5.sp,
                                fontFamily = FontFamily.Monospace,
                                color = VelaColors.TextPrimary,
                                maxLines = 1,
                            )
                            Text(
                                text = PositionRiskSummaryHelper.riskSlChip(portfolioRisk, state.lang),
                                fontSize = 8.5.sp,
                                fontFamily = FontFamily.Monospace,
                                color = VelaColors.AccentCyan,
                                maxLines = 1,
                            )
                            if (portfolioRisk.unprotectedCount > 0) {
                                Text(
                                    text = PositionRiskSummaryHelper.unprotectedChip(portfolioRisk.unprotectedCount, state.lang),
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
                if (riskGuard.issues.isNotEmpty()) {
                    val guardColor = if (riskGuard.severity == RiskGuardSeverity.BLOCKED) VelaColors.BearBright else VelaColors.WarnAmber
                    val issueText = when (riskGuard.primaryIssue) {
                        RiskGuardIssue.KILL_SWITCH -> when (state.lang) {
                            AppLang.TH -> "ล็อกฉุกเฉิน Kill Switch เปิดอยู่ — ปลดล็อกก่อนส่งคำสั่ง"
                            AppLang.EN -> "Kill Switch is armed — disarm before submitting."
                            AppLang.ZH -> "急停开关已启用 — 请先解除后再下单。"
                            AppLang.VI -> "Kill Switch đang bật — mở khóa trước khi đặt lệnh."
                            AppLang.ID -> "Kill Switch aktif — nonaktifkan sebelum mengirim order."
                        }
                        RiskGuardIssue.ACCOUNT_BREACHED -> when (state.lang) {
                            AppLang.TH -> "พอร์ตชนเพดานขาดทุนแล้ว — อนุญาตเฉพาะปิดลดความเสี่ยง"
                            AppLang.EN -> "Account loss limit breached — reduce-only closes allowed."
                            AppLang.ZH -> "账户已触及亏损上限 — 仅允许减仓平仓。"
                            AppLang.VI -> "Tài khoản vượt giới hạn lỗ — chỉ cho phép đóng giảm rủi ro."
                            AppLang.ID -> "Batas rugi akun terlampaui — hanya penutupan reduce-only."
                        }
                        RiskGuardIssue.EXCEEDS_NOTIONAL_CAP -> when (state.lang) {
                            AppLang.TH -> "มูลค่าเกินเพดานสูงสุด $${formatPrice(state.riskGuardrails.maxPositionNotionalUsd, 0)}"
                            AppLang.EN -> "Notional exceeds cap $${formatPrice(state.riskGuardrails.maxPositionNotionalUsd, 0)}"
                            AppLang.ZH -> "名义金额超出上限 $${formatPrice(state.riskGuardrails.maxPositionNotionalUsd, 0)}"
                            AppLang.VI -> "Giá trị vượt trần $${formatPrice(state.riskGuardrails.maxPositionNotionalUsd, 0)}"
                            AppLang.ID -> "Nominal melebihi batas $${formatPrice(state.riskGuardrails.maxPositionNotionalUsd, 0)}"
                        }
                        RiskGuardIssue.EXCEEDS_DAILY_HEADROOM -> when (state.lang) {
                            AppLang.TH -> "ความเสี่ยงเกินงบขาดทุนรายวันคงเหลือ"
                            AppLang.EN -> "Estimated SL risk exceeds remaining daily headroom."
                            AppLang.ZH -> "预估止损风险超出今日剩余额度。"
                            AppLang.VI -> "Rủi ro SL vượt hạn mức lỗ ngày còn lại."
                            AppLang.ID -> "Risiko SL melebihi sisa headroom harian."
                        }
                        RiskGuardIssue.NEAR_DAILY_HEADROOM -> when (state.lang) {
                            AppLang.TH -> "เตือน: ใช้เกิน 75% ของงบขาดทุนรายวันคงเหลือ"
                            AppLang.EN -> "Caution: >75% of remaining daily headroom at risk."
                            AppLang.ZH -> "提示：风险占用今日剩余额度超过 75%。"
                            AppLang.VI -> "Cảnh báo: rủi ro vượt 75% hạn mức lỗ ngày còn lại."
                            AppLang.ID -> "Waspada: >75% sisa headroom harian berisiko."
                        }
                        RiskGuardIssue.INVALID_NOTIONAL, null -> when (state.lang) {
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
                Spacer(Modifier.height(14.dp))
                Button(
                    enabled = riskGuard.canSubmit,
                    onClick = {
                        val cleanNotional = notional.replace(",", "").toDoubleOrNull()?.takeIf { it.isFinite() && it > 0.0 } ?: 2500.0
                        val cleanTp = tpPct.replace(",", "").toDoubleOrNull()?.takeIf { it.isFinite() && it > 0.0 }
                        val cleanSl = slPct.replace(",", "").toDoubleOrNull()?.takeIf { it.isFinite() && it > 0.0 }
                        onSubmit(side, cleanNotional, cleanTp, cleanSl)
                    },
                    colors = ButtonDefaults.buttonColors(
                        containerColor = if (side == "buy") VelaColors.BullGreen else VelaColors.BearRed,
                        disabledContainerColor = VelaColors.BorderSubtle,
                    ),
                    shape = RoundedCornerShape(12.dp),
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text(
                        strings.submitOrder,
                        fontWeight = FontWeight.Bold,
                        color = if (riskGuard.canSubmit) Color.White else VelaColors.TextMuted,
                    )
                }
            }
        }
    }
}
