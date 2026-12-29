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
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.ChevronLeft
import androidx.compose.material.icons.rounded.ChevronRight
import androidx.compose.material3.Icon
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
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.model.PositionItem
import com.personalaibot.trading.model.TradingUiState
import com.personalaibot.trading.model.WatchlistItem
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.theme.formatPercent
import com.personalaibot.trading.theme.formatPrice
import com.personalaibot.trading.ui.components.AssetEmblem
import com.personalaibot.trading.ui.components.ChartPositionOverlayHelper
import com.personalaibot.trading.ui.screens.ChartSymbolStepperHelper
import com.personalaibot.trading.ui.screens.ChartVolatilityHelper
import com.personalaibot.trading.ui.screens.VolatilityRegime

/**
 * Top Vela Quote Overlay Header extracted from `ChartScreen.kt` (Wave 96 Cycle 546).
 * Preserves exact layout, Watchlist Prev/Next stepper, volatility regime badge, and live P&L chip.
 */
@Composable
fun ChartQuoteHeader(
    state: TradingUiState,
    strings: Strings,
    isUp: Boolean,
    decimals: Int,
    canStepSymbols: Boolean,
    symbolPositionLabel: String?,
    activeSymbolPositions: List<PositionItem>,
    onSelectSymbol: (WatchlistItem) -> Unit,
    onOpenWatchlist: () -> Unit,
    onOpenTradeDialog: () -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 12.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Column(modifier = Modifier.weight(1f)) {
            Row(
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(8.dp),
            ) {
                AssetEmblem(symbol = state.activeSymbol, size = 22.dp)
                Text(
                    text = "${state.activeDisplaySymbol}  ·  ${state.activeExchange}  ·  ${state.activeTimeframe}",
                    fontSize = 14.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = VelaColors.TextPrimary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
                Box(
                    modifier = Modifier
                        .size(14.dp)
                        .clip(CircleShape)
                        .background(VelaColors.BullPillBg),
                    contentAlignment = Alignment.Center,
                ) {
                    Box(
                        modifier = Modifier
                            .size(6.dp)
                            .clip(CircleShape)
                            .background(if (state.liveFeedOnline) VelaColors.BullBright else VelaColors.AccentCyan),
                    )
                }
            }
            Spacer(Modifier.height(2.dp))
            val sign = if (isUp) "+" else "-"
            val lastBar = state.bars.lastOrNull()
            Text(
                text = "C ${formatPrice(state.activePrice, decimals)}  $sign${formatPrice(kotlin.math.abs(state.activeChangeAbs), decimals)} ($sign${formatPercent(state.activeChangePct)})",
                fontSize = 12.sp,
                fontFamily = FontFamily.Monospace,
                fontWeight = FontWeight.SemiBold,
                color = if (isUp) VelaColors.BullBright else VelaColors.BearBright,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
            if (lastBar != null) {
                Text(
                    text = "O ${formatPrice(lastBar.open, decimals)}  H ${formatPrice(lastBar.high, decimals)}  L ${formatPrice(lastBar.low, decimals)}",
                    fontSize = 10.sp,
                    fontFamily = FontFamily.Monospace,
                    color = VelaColors.TextSecondary,
                    maxLines = 1,
                    overflow = TextOverflow.Ellipsis,
                )
            }
        }

        // Compact grouped Prev/Next Watchlist symbol stepper (< 1/9 >) + volatility & optional live P&L badges
        Column(horizontalAlignment = Alignment.End, verticalArrangement = Arrangement.spacedBy(4.dp)) {
            if (canStepSymbols) {
                Row(
                    modifier = Modifier
                        .clip(RoundedCornerShape(8.dp))
                        .background(VelaColors.SurfaceCard)
                        .border(1.dp, VelaColors.BorderSubtle, RoundedCornerShape(8.dp)),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Box(
                        modifier = Modifier
                            .size(26.dp)
                            .clickable {
                                ChartSymbolStepperHelper.stepSymbol(state.watchlist, state.activeSymbol, -1)
                                    ?.let(onSelectSymbol)
                            },
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.ChevronLeft,
                            contentDescription = strings.chartPrevSymbolCd,
                            tint = VelaColors.TextSecondary,
                            modifier = Modifier.size(16.dp),
                        )
                    }
                    if (symbolPositionLabel != null) {
                        Text(
                            text = symbolPositionLabel,
                            fontSize = 10.sp,
                            fontFamily = FontFamily.Monospace,
                            fontWeight = FontWeight.SemiBold,
                            color = VelaColors.TextPrimary,
                            maxLines = 1,
                            modifier = Modifier
                                .clickable { onOpenWatchlist() }
                                .padding(horizontal = 3.dp, vertical = 4.dp),
                        )
                    }
                    Box(
                        modifier = Modifier
                            .size(26.dp)
                            .clickable {
                                ChartSymbolStepperHelper.stepSymbol(state.watchlist, state.activeSymbol, +1)
                                    ?.let(onSelectSymbol)
                            },
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(
                            imageVector = Icons.Rounded.ChevronRight,
                            contentDescription = strings.chartNextSymbolCd,
                            tint = VelaColors.TextSecondary,
                            modifier = Modifier.size(16.dp),
                        )
                    }
                }
            }
            val volSummary = remember(state.bars, state.activePrice) {
                ChartVolatilityHelper.classify(state.bars, state.activePrice)
            }
            if (activeSymbolPositions.isNotEmpty() || volSummary.valid) {
                Row(
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.spacedBy(5.dp),
                ) {
                    if (volSummary.valid) {
                        val volColor = when (volSummary.regime) {
                            VolatilityRegime.SPIKE -> VelaColors.BearBright
                            VolatilityRegime.EXPANDING -> VelaColors.WarnAmber
                            VolatilityRegime.CALM -> VelaColors.AccentCyan
                            VolatilityRegime.NORMAL, VolatilityRegime.UNKNOWN -> VelaColors.TextSecondary
                        }
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(6.dp))
                                .background(volColor.copy(alpha = 0.12f))
                                .border(0.6.dp, volColor.copy(alpha = 0.4f), RoundedCornerShape(6.dp))
                                .padding(horizontal = 5.dp, vertical = 1.5.dp),
                        ) {
                            Text(
                                text = "${ChartVolatilityHelper.formatAtrPct(volSummary)} ${ChartVolatilityHelper.regimeLabel(volSummary.regime, state.lang)}",
                                fontSize = 8.5.sp,
                                fontFamily = FontFamily.Monospace,
                                fontWeight = FontWeight.Bold,
                                color = volColor,
                                maxLines = 1,
                            )
                        }
                    }
                    activeSymbolPositions.firstOrNull()?.let { pos ->
                        val pnlColor = if (pos.unrealizedPnl >= 0.0) VelaColors.BullBright else VelaColors.BearBright
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(6.dp))
                                .background(pnlColor.copy(alpha = 0.14f))
                                .border(0.8.dp, pnlColor.copy(alpha = 0.55f), RoundedCornerShape(6.dp))
                                .clickable { onOpenTradeDialog() }
                                .padding(horizontal = 6.dp, vertical = 2.dp),
                        ) {
                            Text(
                                text = ChartPositionOverlayHelper.formatPnlSummary(pos),
                                fontSize = 9.5.sp,
                                fontFamily = FontFamily.Monospace,
                                fontWeight = FontWeight.Bold,
                                color = pnlColor,
                                maxLines = 1,
                            )
                        }
                    }
                }
            }
        }
    }
}
