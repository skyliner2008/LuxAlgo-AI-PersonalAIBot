package com.personalaibot.trading.ui.watchlist

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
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
import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.theme.VelaColors
import com.personalaibot.trading.ui.screens.AllocationSourceMode
import com.personalaibot.trading.ui.screens.WatchlistAllocationHelper
import com.personalaibot.trading.ui.screens.AllocationSummary
import com.personalaibot.trading.ui.screens.WatchlistAssetFilter

@Composable
internal fun WatchlistFilterPillsRow(
    filterPills: List<Pair<WatchlistAssetFilter, String>>,
    filterCounts: Map<WatchlistAssetFilter, Int>,
    assetFilter: WatchlistAssetFilter,
    onSelectFilter: (WatchlistAssetFilter) -> Unit,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .horizontalScroll(rememberScrollState())
            .padding(horizontal = 16.dp, vertical = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        filterPills.forEach { (filter, label) ->
            val count = filterCounts[filter] ?: 0
            val selected = assetFilter == filter
            Row(
                modifier = Modifier
                    .clip(RoundedCornerShape(16.dp))
                    .background(
                        if (selected) VelaColors.AccentCyan.copy(alpha = 0.16f)
                        else VelaColors.SurfaceElevated,
                    )
                    .border(
                        0.8.dp,
                        if (selected) VelaColors.AccentCyan.copy(alpha = 0.7f)
                        else VelaColors.BorderSubtle,
                        RoundedCornerShape(16.dp),
                    )
                    .clickable { onSelectFilter(filter) }
                    .padding(horizontal = 11.dp, vertical = 5.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(5.dp),
            ) {
                Text(
                    text = label,
                    fontSize = 11.5.sp,
                    fontWeight = if (selected) FontWeight.Bold else FontWeight.Medium,
                    color = if (selected) VelaColors.AccentCyan else VelaColors.TextSecondary,
                    maxLines = 1,
                )
                Text(
                    text = "$count",
                    fontSize = 10.sp,
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.SemiBold,
                    color = if (selected) VelaColors.AccentCyan else VelaColors.TextMuted,
                )
            }
        }
    }
}

@Composable
internal fun WatchlistAllocationRow(
    allocation: AllocationSummary,
    lang: AppLang,
) {
    if (allocation.mode == AllocationSourceMode.EMPTY) return
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .horizontalScroll(rememberScrollState())
            .padding(horizontal = 16.dp, vertical = 5.dp),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(
            text = WatchlistAllocationHelper.headerLabel(allocation, lang),
            fontSize = 10.sp,
            fontWeight = FontWeight.SemiBold,
            color = VelaColors.TextMuted,
            maxLines = 1,
        )
        allocation.slices.forEach { slice ->
            val isDomWarn = allocation.isConcentrated && slice.bucket == allocation.dominantBucket
            val chipColor = if (isDomWarn) VelaColors.WarnAmber else VelaColors.AccentCyan
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(8.dp))
                    .background(chipColor.copy(alpha = if (isDomWarn) 0.14f else 0.10f))
                    .border(0.6.dp, chipColor.copy(alpha = if (isDomWarn) 0.55f else 0.30f), RoundedCornerShape(8.dp))
                    .padding(horizontal = 7.dp, vertical = 2.dp),
            ) {
                Text(
                    text = WatchlistAllocationHelper.chipLabel(slice, lang),
                    fontSize = 9.5.sp,
                    fontFamily = FontFamily.Monospace,
                    fontWeight = if (isDomWarn) FontWeight.Bold else FontWeight.Medium,
                    color = chipColor,
                    maxLines = 1,
                )
            }
        }
        if (allocation.isConcentrated) {
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(8.dp))
                    .background(VelaColors.BearPillBg)
                    .border(0.6.dp, VelaColors.WarnAmber.copy(alpha = 0.6f), RoundedCornerShape(8.dp))
                    .padding(horizontal = 6.dp, vertical = 2.dp),
            ) {
                Text(
                    text = WatchlistAllocationHelper.concentrationBadge(lang),
                    fontSize = 9.sp,
                    fontFamily = FontFamily.Monospace,
                    fontWeight = FontWeight.Bold,
                    color = VelaColors.WarnAmber,
                    maxLines = 1,
                )
            }
        }
    }
}
