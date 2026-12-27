package com.personalaibot.trading.ui.watchlist

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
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
import com.personalaibot.trading.model.WatchlistItem
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.ui.screens.WatchlistCostRatioHelper
import com.personalaibot.trading.ui.screens.WatchlistLiquidityWindowHelper
import com.personalaibot.trading.ui.screens.WatchlistMoversHelper
import com.personalaibot.trading.ui.screens.WatchlistRatingSkewHelper
import com.personalaibot.trading.ui.screens.WatchlistRatingSkewState
import com.personalaibot.trading.ui.screens.WatchlistSpreadAuditHelper
import com.personalaibot.trading.ui.screens.WatchlistVolSkewState
import com.personalaibot.trading.ui.screens.WatchlistVolatilitySkewHelper

/**
 * Collapsible Market Breadth, Top Movers & Session Liquidity summary card
 * extracted from `WatchlistScreen.kt` (Cycle 316) with zero extra API calls.
 */
@Composable
internal fun WatchlistBreadthCard(
    filteredItems: List<WatchlistItem>,
    nowUtcMs: Long,
    lang: AppLang,
    openNowOnly: Boolean,
    breadthExpanded: Boolean,
    onToggleOpenNow: () -> Unit,
    onToggleExpanded: () -> Unit,
    onOpenSymbol: (WatchlistItem) -> Unit,
) {
    if (filteredItems.isEmpty()) return
    val breadth = remember(filteredItems, nowUtcMs) {
        WatchlistMoversHelper.summarize(filteredItems, nowUtcMs)
    }
    if (breadth.total <= 0) return

    val wideSpreadCount = remember(filteredItems) {
        WatchlistSpreadAuditHelper.countWideSpreads(filteredItems)
    }
    val highFrictionCount = remember(filteredItems) {
        WatchlistCostRatioHelper.countHighFriction(filteredItems)
    }
    val liquidityWindow = remember(nowUtcMs) {
        WatchlistLiquidityWindowHelper.evaluate(nowUtcMs)
    }
    val ratingSkew = remember(filteredItems) {
        WatchlistRatingSkewHelper.summarize(filteredItems)
    }
    val volSkew = remember(filteredItems) {
        WatchlistVolatilitySkewHelper.summarize(filteredItems)
    }

    val openLabel = when (lang) {
        AppLang.TH -> "เปิด"
        AppLang.EN -> "Open"
        AppLang.ZH -> "开市"
        AppLang.VI -> "Mở"
        AppLang.ID -> "Buka"
    }
    val adLabel = when (lang) {
        AppLang.TH -> "ขึ้น/ลง"
        AppLang.EN -> "A/D"
        AppLang.ZH -> "涨跌比"
        AppLang.VI -> "A/D"
        AppLang.ID -> "A/D"
    }

    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 16.dp, vertical = 4.dp)
            .clip(RoundedCornerShape(10.dp))
            .background(VelaColors.SurfaceCard)
            .border(0.7.dp, VelaColors.BorderSubtle, RoundedCornerShape(10.dp))
            .padding(horizontal = 10.dp, vertical = 7.dp),
        verticalArrangement = Arrangement.spacedBy(5.dp),
    ) {
        Row(
            modifier = Modifier.fillMaxWidth(),
            horizontalArrangement = Arrangement.SpaceBetween,
            verticalAlignment = Alignment.CenterVertically,
        ) {
            Row(
                horizontalArrangement = Arrangement.spacedBy(7.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Text(
                    text = "▲ ${breadth.advancers}",
                    fontSize = 10.5.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace,
                    color = VelaColors.BullBright,
                )
                Text(
                    text = "▼ ${breadth.decliners}",
                    fontSize = 10.5.sp,
                    fontWeight = FontWeight.Bold,
                    fontFamily = FontFamily.Monospace,
                    color = VelaColors.BearBright,
                )
                Text(
                    text = "$adLabel ${WatchlistMoversHelper.formatRatio(breadth)}",
                    fontSize = 10.sp,
                    fontFamily = FontFamily.Monospace,
                    color = VelaColors.TextSecondary,
                )
            }
            Row(
                horizontalArrangement = Arrangement.spacedBy(5.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(6.dp))
                        .background(if (openNowOnly) VelaColors.AccentCyan.copy(alpha = 0.2f) else VelaColors.SurfaceElevated)
                        .border(
                            0.7.dp,
                            if (openNowOnly) VelaColors.AccentCyan else VelaColors.BorderSubtle,
                            RoundedCornerShape(6.dp),
                        )
                        .clickable(onClick = onToggleOpenNow)
                        .padding(horizontal = 6.dp, vertical = 2.dp),
                ) {
                    Text(
                        text = "$openLabel ${breadth.openSessions}/${filteredItems.size}",
                        fontSize = 9.5.sp,
                        fontWeight = if (openNowOnly) FontWeight.Bold else FontWeight.Medium,
                        fontFamily = FontFamily.Monospace,
                        color = if (openNowOnly) VelaColors.AccentCyan else VelaColors.TextSecondary,
                    )
                }
                val wlDetailCount =
                    (if (liquidityWindow != null) 1 else 0) +
                        (if (ratingSkew.state != WatchlistRatingSkewState.EMPTY) 1 else 0) +
                        (if (volSkew.state != WatchlistVolSkewState.EMPTY) 1 else 0) +
                        (if (wideSpreadCount > 0) 1 else 0) +
                        (if (highFrictionCount > 0) 1 else 0) +
                        (if (breadth.topGainer != null || breadth.topLoser != null) 1 else 0)
                if (wlDetailCount > 0) {
                    val toggleLabel = when (lang) {
                        AppLang.TH -> if (breadthExpanded) "ซ่อน ▲" else "รายละเอียด +$wlDetailCount"
                        AppLang.EN -> if (breadthExpanded) "Hide ▲" else "Details +$wlDetailCount"
                        AppLang.ZH -> if (breadthExpanded) "收起 ▲" else "详情 +$wlDetailCount"
                        AppLang.VI -> if (breadthExpanded) "Ẩn ▲" else "Chi tiết +$wlDetailCount"
                        AppLang.ID -> if (breadthExpanded) "Tutup ▲" else "Detail +$wlDetailCount"
                    }
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(6.dp))
                            .background(if (breadthExpanded) VelaColors.AccentCyan.copy(alpha = 0.14f) else VelaColors.SurfaceElevated)
                            .border(
                                0.7.dp,
                                if (breadthExpanded) VelaColors.AccentCyan.copy(alpha = 0.55f) else VelaColors.BorderSubtle,
                                RoundedCornerShape(6.dp),
                            )
                            .clickable(onClick = onToggleExpanded)
                            .padding(horizontal = 6.dp, vertical = 2.dp),
                    ) {
                        Text(
                            text = toggleLabel,
                            fontSize = 9.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = if (breadthExpanded) VelaColors.AccentCyan else VelaColors.TextSecondary,
                            maxLines = 1,
                        )
                    }
                }
            }
        }
        Row(
            modifier = Modifier
                .fillMaxWidth()
                .height(3.dp)
                .clip(RoundedCornerShape(2.dp))
                .background(VelaColors.BorderSubtle),
        ) {
            if (breadth.advancers > 0) {
                Box(modifier = Modifier.weight(breadth.advancers.toFloat()).height(3.dp).background(VelaColors.BullBright))
            }
            if (breadth.flat > 0) {
                Box(modifier = Modifier.weight(breadth.flat.toFloat()).height(3.dp).background(VelaColors.TextMuted.copy(alpha = 0.5f)))
            }
            if (breadth.decliners > 0) {
                Box(modifier = Modifier.weight(breadth.decliners.toFloat()).height(3.dp).background(VelaColors.BearBright))
            }
        }
        if (breadthExpanded) {
            Row(
                modifier = Modifier
                    .fillMaxWidth()
                    .horizontalScroll(rememberScrollState()),
                horizontalArrangement = Arrangement.spacedBy(5.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                if (liquidityWindow != null) {
                    val liqColor = when {
                        liquidityWindow.isPeakLiquidity -> VelaColors.BullBright
                        liquidityWindow.isThinLiquidity -> VelaColors.WarnAmber
                        else -> VelaColors.AccentCyan
                    }
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(5.dp))
                            .background(liqColor.copy(alpha = 0.14f))
                            .border(0.6.dp, liqColor.copy(alpha = 0.45f), RoundedCornerShape(5.dp))
                            .padding(horizontal = 5.dp, vertical = 1.dp),
                    ) {
                        Text(
                            text = WatchlistLiquidityWindowHelper.pillText(liquidityWindow.kind, lang),
                            fontSize = 8.5.sp,
                            fontWeight = FontWeight.Bold,
                            fontFamily = FontFamily.Monospace,
                            color = liqColor,
                            maxLines = 1,
                        )
                    }
                }
                if (ratingSkew.state != WatchlistRatingSkewState.EMPTY) {
                    val rColor = when (ratingSkew.state) {
                        WatchlistRatingSkewState.BULLISH -> VelaColors.BullBright
                        WatchlistRatingSkewState.BEARISH -> VelaColors.BearBright
                        WatchlistRatingSkewState.MIXED, WatchlistRatingSkewState.EMPTY -> VelaColors.TextSecondary
                    }
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(5.dp))
                            .background(rColor.copy(alpha = 0.14f))
                            .border(0.6.dp, rColor.copy(alpha = 0.4f), RoundedCornerShape(5.dp))
                            .padding(horizontal = 5.dp, vertical = 1.dp),
                    ) {
                        Text(
                            text = WatchlistRatingSkewHelper.pillText(ratingSkew, lang),
                            fontSize = 8.5.sp,
                            fontWeight = FontWeight.Bold,
                            fontFamily = FontFamily.Monospace,
                            color = rColor,
                            maxLines = 1,
                        )
                    }
                }
                if (volSkew.state != WatchlistVolSkewState.EMPTY) {
                    val vColor = when (volSkew.state) {
                        WatchlistVolSkewState.OUTLIER_SPIKE -> VelaColors.WarnAmber
                        WatchlistVolSkewState.ACTIVE -> VelaColors.AccentCyan
                        WatchlistVolSkewState.CALM, WatchlistVolSkewState.EMPTY -> VelaColors.TextSecondary
                    }
                    Box(
                        modifier = Modifier
                            .clip(RoundedCornerShape(5.dp))
                            .background(vColor.copy(alpha = 0.14f))
                            .border(0.6.dp, vColor.copy(alpha = 0.4f), RoundedCornerShape(5.dp))
                            .padding(horizontal = 5.dp, vertical = 1.dp),
                    ) {
                        Text(
                            text = WatchlistVolatilitySkewHelper.pillText(volSkew, lang),
                            fontSize = 8.5.sp,
                            fontWeight = FontWeight.Bold,
                            fontFamily = FontFamily.Monospace,
                            color = vColor,
                            maxLines = 1,
                        )
                    }
                }
                if (wideSpreadCount > 0) {
                    Text(
                        text = WatchlistSpreadAuditHelper.wideCountLabel(wideSpreadCount, lang),
                        fontSize = 9.5.sp,
                        fontWeight = FontWeight.Bold,
                        fontFamily = FontFamily.Monospace,
                        color = VelaColors.BearBright,
                    )
                }
                if (highFrictionCount > 0) {
                    Text(
                        text = WatchlistCostRatioHelper.highFrictionCountLabel(highFrictionCount, lang),
                        fontSize = 9.5.sp,
                        fontWeight = FontWeight.Bold,
                        fontFamily = FontFamily.Monospace,
                        color = VelaColors.WarnAmber,
                    )
                }
            }
        }
        if (breadthExpanded && (breadth.topGainer != null || breadth.topLoser != null)) {
            Row(
                modifier = Modifier.fillMaxWidth(),
                horizontalArrangement = Arrangement.spacedBy(8.dp),
                verticalAlignment = Alignment.CenterVertically,
            ) {
                breadth.topGainer?.let { g ->
                    val item = filteredItems.firstOrNull { it.symbol == g.symbol }
                    Row(
                        modifier = Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(6.dp))
                            .background(VelaColors.BullBright.copy(alpha = 0.10f))
                            .clickable(enabled = item != null) { item?.let(onOpenSymbol) }
                            .padding(horizontal = 7.dp, vertical = 3.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = g.displayTitle.take(10),
                            fontSize = 9.5.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = VelaColors.TextPrimary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Text(
                            text = WatchlistMoversHelper.formatSignedPct(g.changePct),
                            fontSize = 9.5.sp,
                            fontWeight = FontWeight.Bold,
                            fontFamily = FontFamily.Monospace,
                            color = VelaColors.BullBright,
                        )
                    }
                }
                breadth.topLoser?.let { l ->
                    val item = filteredItems.firstOrNull { it.symbol == l.symbol }
                    Row(
                        modifier = Modifier
                            .weight(1f)
                            .clip(RoundedCornerShape(6.dp))
                            .background(VelaColors.BearBright.copy(alpha = 0.10f))
                            .clickable(enabled = item != null) { item?.let(onOpenSymbol) }
                            .padding(horizontal = 7.dp, vertical = 3.dp),
                        horizontalArrangement = Arrangement.SpaceBetween,
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Text(
                            text = l.displayTitle.take(10),
                            fontSize = 9.5.sp,
                            fontWeight = FontWeight.SemiBold,
                            color = VelaColors.TextPrimary,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Text(
                            text = WatchlistMoversHelper.formatSignedPct(l.changePct),
                            fontSize = 9.5.sp,
                            fontWeight = FontWeight.Bold,
                            fontFamily = FontFamily.Monospace,
                            color = VelaColors.BearBright,
                        )
                    }
                }
            }
        }
    }
}
