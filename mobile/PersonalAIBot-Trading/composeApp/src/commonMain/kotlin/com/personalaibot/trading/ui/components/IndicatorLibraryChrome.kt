package com.personalaibot.trading.ui.components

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
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.rounded.Code
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.UploadFile
import androidx.compose.material3.Icon
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.OutlinedTextFieldDefaults
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.theme.VelaColors

private fun indLibT5(lang: AppLang, th: String, en: String, zh: String, vi: String, id: String): String = when (lang) {
    AppLang.TH -> th
    AppLang.EN -> en
    AppLang.ZH -> zh
    AppLang.VI -> vi
    AppLang.ID -> id
}

/**
 * Search bar, Pine import action strip, category tabs, and empty state
 * extracted from [IndicatorLibraryDialog] (Wave 93 Cycle 529, zero new Strings).
 */
@Composable
internal fun IndicatorLibrarySearchAndImport(
    lang: AppLang,
    searchQuery: String,
    onSearchQueryChange: (String) -> Unit,
    onPickPineFile: () -> Unit,
    onOpenPastePine: () -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(horizontal = 14.dp, vertical = 10.dp),
        verticalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        OutlinedTextField(
            value = searchQuery,
            onValueChange = onSearchQueryChange,
            singleLine = true,
            leadingIcon = {
                Icon(Icons.Rounded.Search, contentDescription = null, tint = VelaColors.TextMuted, modifier = Modifier.size(18.dp))
            },
            placeholder = {
                Text(
                    text = indLibT5(
                        lang,
                        "ค้นหา SMC, V15.6, RSI, MACD, Bollinger, VWAP...",
                        "Search SMC, V15.6, RSI, MACD, Bollinger, VWAP...",
                        "搜索 SMC、V15.6、RSI、MACD、Bollinger、VWAP...",
                        "Tìm SMC, V15.6, RSI, MACD, Bollinger, VWAP...",
                        "Cari SMC, V15.6, RSI, MACD, Bollinger, VWAP...",
                    ),
                    fontSize = 12.5.sp,
                    color = VelaColors.TextMuted,
                )
            },
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(14.dp),
            colors = OutlinedTextFieldDefaults.colors(
                focusedBorderColor = VelaColors.AccentCyan,
                unfocusedBorderColor = VelaColors.BorderSubtle,
                focusedTextColor = VelaColors.TextPrimary,
                unfocusedTextColor = VelaColors.TextPrimary,
                focusedContainerColor = VelaColors.SurfaceCard,
                unfocusedContainerColor = VelaColors.SurfaceCard,
            ),
        )
        Row(modifier = Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(
                modifier = Modifier
                    .weight(1f)
                    .clip(RoundedCornerShape(12.dp))
                    .background(Color(0xFF102833))
                    .border(1.dp, VelaColors.AccentCyan.copy(alpha = 0.55f), RoundedCornerShape(12.dp))
                    .clickable(onClick = onPickPineFile)
                    .padding(horizontal = 10.dp, vertical = 9.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.Center,
            ) {
                Icon(Icons.Rounded.UploadFile, contentDescription = null, tint = VelaColors.AccentCyan, modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(6.dp))
                Text(
                    text = indLibT5(lang, "นำเข้าไฟล์ .pine", "Import .pine File", "导入 .pine 文件", "Nhập tệp .pine", "Impor File .pine"),
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = VelaColors.AccentCyan,
                    maxLines = 1,
                )
            }
            Row(
                modifier = Modifier
                    .weight(1f)
                    .clip(RoundedCornerShape(12.dp))
                    .background(VelaColors.SurfaceCard)
                    .border(1.dp, VelaColors.BorderSubtle, RoundedCornerShape(12.dp))
                    .clickable(onClick = onOpenPastePine)
                    .padding(horizontal = 10.dp, vertical = 9.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.Center,
            ) {
                Icon(Icons.Rounded.Code, contentDescription = null, tint = Color(0xFFF59E0B), modifier = Modifier.size(16.dp))
                Spacer(Modifier.width(6.dp))
                Text(
                    text = indLibT5(lang, "วางโค้ด PineScript", "Paste Pine Code", "粘贴 Pine 代码", "Dán mã Pine", "Tempel Kode Pine"),
                    fontSize = 12.sp,
                    fontWeight = FontWeight.SemiBold,
                    color = VelaColors.TextPrimary,
                    maxLines = 1,
                )
            }
        }
    }
}

@Composable
internal fun IndicatorLibraryFilterTabs(
    strings: Strings,
    selectedTab: LibraryTabFilter,
    onSelectTab: (LibraryTabFilter) -> Unit,
    onChartTabLabel: String,
    favTabLabel: String,
    allTabLabel: String,
    activeCount: Int,
    favoritesCount: Int,
    totalCount: Int,
    customPineCount: Int,
) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .horizontalScroll(rememberScrollState())
            .padding(horizontal = 14.dp, vertical = 2.dp),
        horizontalArrangement = Arrangement.spacedBy(7.dp),
    ) {
        val tabs: List<Pair<LibraryTabFilter, String>> = listOf(
            LibraryTabFilter.ON_CHART to "$onChartTabLabel ($activeCount)",
            LibraryTabFilter.FAVORITES to "★ $favTabLabel ($favoritesCount)",
            LibraryTabFilter.ALL to "$allTabLabel ($totalCount)",
            LibraryTabFilter.SMC to strings.menuChipSmc,
            LibraryTabFilter.TREND to strings.menuChipTrend,
            LibraryTabFilter.MOMENTUM to strings.menuChipMomentum,
            LibraryTabFilter.VOLUME to strings.menuChipVolume,
            LibraryTabFilter.PINE to "Pine ($customPineCount)",
        )
        tabs.forEach { (tab, title) ->
            val selected = selectedTab == tab
            val isOnChartTab = tab == LibraryTabFilter.ON_CHART
            val accentColor = if (isOnChartTab) VelaColors.BullBright else VelaColors.AccentCyan
            Row(
                modifier = Modifier
                    .clip(RoundedCornerShape(16.dp))
                    .background(
                        when {
                            selected -> accentColor.copy(alpha = 0.22f)
                            isOnChartTab && activeCount > 0 -> Color(0xFF0F261F)
                            else -> VelaColors.SurfaceCard
                        },
                    )
                    .border(
                        1.dp,
                        when {
                            selected -> accentColor
                            isOnChartTab && activeCount > 0 -> VelaColors.BullBright.copy(alpha = 0.45f)
                            else -> VelaColors.BorderSubtle
                        },
                        RoundedCornerShape(16.dp),
                    )
                    .clickable { onSelectTab(tab) }
                    .padding(horizontal = 12.dp, vertical = 6.dp),
                verticalAlignment = Alignment.CenterVertically,
                horizontalArrangement = Arrangement.spacedBy(5.dp),
            ) {
                if (isOnChartTab && activeCount > 0) {
                    Box(
                        modifier = Modifier
                            .size(6.5.dp)
                            .clip(CircleShape)
                            .background(VelaColors.BullBright),
                    )
                }
                Text(
                    text = title,
                    fontSize = 12.sp,
                    fontWeight = if (selected || (isOnChartTab && activeCount > 0)) FontWeight.Bold else FontWeight.Medium,
                    color = when {
                        selected -> accentColor
                        isOnChartTab && activeCount > 0 -> VelaColors.BullBright
                        else -> VelaColors.TextSecondary
                    },
                )
            }
        }
    }
}

@Composable
internal fun IndicatorLibraryEmptyState(
    lang: AppLang,
    selectedTab: LibraryTabFilter,
    onBrowseAll: () -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .padding(vertical = 32.dp, horizontal = 12.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(10.dp),
    ) {
        Text(
            text = when (selectedTab) {
                LibraryTabFilter.ON_CHART -> indLibT5(lang, "ยังไม่มีอินดิเคเตอร์ที่เปิดใช้งานบนกราฟ", "No active indicators on chart yet", "图表上暂无启用的指标", "Chưa có chỉ báo nào trên biểu đồ", "Belum ada indikator aktif di grafik")
                LibraryTabFilter.FAVORITES -> indLibT5(lang, "ยังไม่มีรายการโปรด — แตะไอคอนดาวเพื่อปักหมุดอินดิเคเตอร์ที่ใช้บ่อย", "No favorite indicators yet — tap the star icon to pin frequently used ones", "暂无收藏指标 — 点击星标固定常用指标", "Chưa có chỉ báo yêu thích — nhấn sao để ghim chỉ báo hay dùng", "Belum ada indikator favorit — ketuk ikon bintang untuk menyematkan")
                LibraryTabFilter.PINE -> indLibT5(lang, "ยังไม่มีไฟล์ Pine Script นำเข้า — กดปุ่ม \"นำเข้าไฟล์ .pine\" ด้านบนได้เลย", "No custom Pine Scripts yet — tap \"Import .pine File\" above", "暂无导入的 Pine 脚本 — 点击上方“导入 .pine 文件”", "Chưa có Pine Script nào — nhấn \"Nhập tệp .pine\" phía trên", "Belum ada Pine Script — ketuk \"Impor File .pine\" di atas")
                else -> indLibT5(lang, "ไม่พบอินดิเคเตอร์ที่ค้นหา", "No matching indicators", "未找到匹配的指标", "Không tìm thấy chỉ báo phù hợp", "Tidak ada indikator yang cocok")
            },
            fontSize = 12.5.sp,
            color = VelaColors.TextMuted,
        )
        if (selectedTab == LibraryTabFilter.ON_CHART || selectedTab == LibraryTabFilter.FAVORITES) {
            Box(
                modifier = Modifier
                    .clip(RoundedCornerShape(12.dp))
                    .background(VelaColors.AccentCyan.copy(alpha = 0.16f))
                    .border(1.dp, VelaColors.AccentCyan.copy(alpha = 0.55f), RoundedCornerShape(12.dp))
                    .clickable(onClick = onBrowseAll)
                    .padding(horizontal = 14.dp, vertical = 7.dp),
            ) {
                Text(
                    text = indLibT5(lang, "+ เลือกเพิ่มอินดิเคเตอร์", "+ Browse All Indicators", "+ 浏览全部指标", "+ Duyệt tất cả chỉ báo", "+ Telusuri Semua Indikator"),
                    fontSize = 12.sp,
                    fontWeight = FontWeight.Bold,
                    color = VelaColors.AccentCyan,
                )
            }
        }
    }
}
