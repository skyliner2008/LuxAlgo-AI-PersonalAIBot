package com.personalaibot.trading.ui.watchlist

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Edit
import androidx.compose.material.icons.rounded.KeyboardArrowDown
import androidx.compose.material.icons.rounded.Refresh
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.Icon
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.model.WatchlistCategory
import com.personalaibot.trading.theme.VelaColors

@Composable
internal fun WatchlistHeaderSection(
    categories: List<Pair<WatchlistCategory, String>>,
    activeCategory: WatchlistCategory,
    refreshingWatchlist: Boolean,
    editMode: Boolean,
    strings: Strings,
    onSelectCategory: (WatchlistCategory) -> Unit,
    onRefresh: () -> Unit,
    onOpenSearch: () -> Unit,
    onToggleEditMode: (Boolean) -> Unit,
) {
    // Top Header: "My Watchlist v" + "+" (Add/Search) & Edit/Delete Mode button
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 18.dp, vertical = 14.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.SpaceBetween,
    ) {
        Row(
            verticalAlignment = Alignment.CenterVertically,
            modifier = Modifier.clickable {
                val idx = categories.indexOfFirst { it.first == activeCategory }
                val next = categories[(idx + 1) % categories.size].first
                onSelectCategory(next)
            },
        ) {
            Text(
                text = categories.find { it.first == activeCategory }?.second ?: strings.watchlistTitle,
                fontSize = 27.sp,
                fontWeight = FontWeight.Bold,
                color = VelaColors.TextPrimary,
                letterSpacing = (-0.5).sp,
            )
            Spacer(Modifier.width(6.dp))
            Icon(
                imageVector = Icons.Rounded.KeyboardArrowDown,
                contentDescription = null,
                tint = VelaColors.TextSecondary,
                modifier = Modifier.size(22.dp),
            )
        }

        Row(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
            WatchlistCircleHeaderButton(onClick = { if (!refreshingWatchlist) onRefresh() }) {
                if (refreshingWatchlist) {
                    CircularProgressIndicator(
                        modifier = Modifier.size(16.dp),
                        color = VelaColors.AccentCyan,
                        strokeWidth = 2.dp,
                    )
                } else {
                    Icon(
                        imageVector = Icons.Rounded.Refresh,
                        contentDescription = strings.wlRefresh,
                        tint = VelaColors.AccentCyan,
                        modifier = Modifier.size(19.dp),
                    )
                }
            }
            WatchlistCircleHeaderButton(onClick = onOpenSearch) {
                Icon(Icons.Rounded.Add, contentDescription = strings.searchTitle, tint = VelaColors.TextPrimary, modifier = Modifier.size(22.dp))
            }
            if (editMode) {
                Box(
                    modifier = Modifier
                        .clip(RoundedCornerShape(18.dp))
                        .background(VelaColors.BullPillBg)
                        .border(1.dp, VelaColors.AccentCyan, RoundedCornerShape(18.dp))
                        .clickable { onToggleEditMode(false) }
                        .padding(horizontal = 12.dp, vertical = 8.dp),
                ) {
                    Text(strings.doneEditing, fontSize = 12.5.sp, fontWeight = FontWeight.Bold, color = VelaColors.AccentCyan)
                }
            } else {
                WatchlistCircleHeaderButton(onClick = { onToggleEditMode(true) }) {
                    Icon(
                        imageVector = Icons.Rounded.Edit,
                        contentDescription = strings.editWatchlist,
                        tint = VelaColors.TextPrimary,
                        modifier = Modifier.size(18.dp),
                    )
                }
            }
        }
    }

    // Category Horizontal Tab Strip with underline indicator
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .horizontalScroll(rememberScrollState())
            .padding(horizontal = 16.dp),
        horizontalArrangement = Arrangement.spacedBy(20.dp),
    ) {
        categories.forEach { (cat, label) ->
            val selected = cat == activeCategory
            Column(
                modifier = Modifier
                    .clickable { onSelectCategory(cat) }
                    .padding(vertical = 6.dp),
                horizontalAlignment = Alignment.CenterHorizontally,
            ) {
                Text(
                    text = label,
                    fontSize = 15.sp,
                    fontWeight = if (selected) FontWeight.SemiBold else FontWeight.Medium,
                    color = if (selected) VelaColors.TextPrimary else VelaColors.TextSecondary,
                )
                Spacer(Modifier.height(8.dp))
                Box(
                    modifier = Modifier
                        .width(if (selected) 88.dp else 0.dp)
                        .height(2.5.dp)
                        .clip(RoundedCornerShape(2.dp))
                        .background(if (selected) Color(0xFFB7C5DF) else Color.Transparent),
                )
            }
        }
    }
}

@Composable
private fun WatchlistCircleHeaderButton(
    onClick: () -> Unit,
    content: @Composable () -> Unit,
) {
    Box(
        modifier = Modifier
            .size(38.dp)
            .clip(CircleShape)
            .background(VelaColors.SurfaceElevated)
            .border(1.dp, VelaColors.BorderSubtle, CircleShape)
            .clickable(onClick = onClick),
        contentAlignment = Alignment.Center,
    ) {
        content()
    }
}
