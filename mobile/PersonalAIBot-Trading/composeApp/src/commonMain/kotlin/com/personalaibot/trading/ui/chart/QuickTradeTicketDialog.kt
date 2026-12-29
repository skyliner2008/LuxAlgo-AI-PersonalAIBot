package com.personalaibot.trading.ui.chart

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
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.model.PositionItem
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.model.WatchlistItem
import com.personalaibot.trading.network.currentTimeMillis
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.theme.formatPrice
import com.personalaibot.trading.ui.screens.BreakEvenHelper
import com.personalaibot.trading.ui.screens.ChartCleanupHelper
import com.personalaibot.trading.ui.screens.ChartMtfHelper
import com.personalaibot.trading.ui.screens.ChartRiskGuardHelper
import com.personalaibot.trading.ui.screens.ChartRrHelper
import com.personalaibot.trading.ui.screens.ChartVolatilityHelper
import com.personalaibot.trading.ui.screens.OrderChecklistHelper
import com.personalaibot.trading.ui.screens.WatchlistSessionHelper
import kotlin.math.abs

/**
 * Chart quick-trade order ticket dialog with ATR sizing, R:R preview, risk guardrails,
 * spread cost audit, and pre-trade checklist — extracted from `ChartDialogs.kt`.
 */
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
                    QuickTradeOpenPositionsSection(
                        closeablePositions = closeablePositions,
                        strings = strings,
                        lang = state.lang,
                        onClosePosition = onClosePosition,
                    )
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
                QuickTradeAtrSizingCard(
                    atrPreview = atrPreview,
                    pxDecimals = pxDecimals,
                    selectedRiskPct = selectedRiskPct,
                    strings = strings,
                    onApplyAtr = {
                        notional = atrPreview.notionalUsd.toInt().toString()
                        tpPct = formatPrice(atrPreview.tpPct, 2).replace(",", "")
                        slPct = formatPrice(atrPreview.slPct, 2).replace(",", "")
                    },
                    onSelectRiskPct = { rPct ->
                        selectedRiskPct = rPct
                        val next = ChartMtfHelper.computeAtrOrderPreview(state.bars, state.activePrice, state.equity, rPct)
                        notional = next.notionalUsd.toInt().toString()
                        tpPct = formatPrice(next.tpPct, 2).replace(",", "")
                        slPct = formatPrice(next.slPct, 2).replace(",", "")
                    },
                )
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
                QuickTradeRrPreviewBadge(bracketPreview = bracketPreview, pxDecimals = pxDecimals, lang = state.lang)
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
                QuickTradeChecklistAndCostSection(
                    orderChecklist = orderChecklist,
                    manualNotional = manualNotional,
                    matchedWatchlistItem = matchedWatchlistItem,
                    manualTpPct = manualTpPct,
                    positions = state.positions,
                    lang = state.lang,
                )
                QuickTradeRiskGuardBanner(
                    riskGuard = riskGuard,
                    maxPositionNotionalUsd = state.riskGuardrails.maxPositionNotionalUsd,
                    lang = state.lang,
                )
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
