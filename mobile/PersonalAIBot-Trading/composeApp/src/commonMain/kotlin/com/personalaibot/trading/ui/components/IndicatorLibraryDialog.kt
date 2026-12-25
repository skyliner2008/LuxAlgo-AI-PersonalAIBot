package com.personalaibot.trading.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AutoStories
import androidx.compose.material.icons.outlined.DeleteOutline
import androidx.compose.material.icons.rounded.Add
import androidx.compose.material.icons.rounded.Check
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material.icons.rounded.Code
import androidx.compose.material.icons.rounded.Search
import androidx.compose.material.icons.rounded.Star
import androidx.compose.material.icons.rounded.StarOutline
import androidx.compose.material.icons.rounded.UploadFile
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
import androidx.compose.material3.HorizontalDivider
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
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.window.Dialog
import androidx.compose.ui.window.DialogProperties
import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.i18n.Strings
import com.personalaibot.trading.indicators.CustomPineScript
import com.personalaibot.trading.indicators.IndicatorCategory
import com.personalaibot.trading.indicators.IndicatorDefinition
import com.personalaibot.trading.indicators.IndicatorEngine
import com.personalaibot.trading.indicators.IndicatorPlacement
import com.personalaibot.trading.indicators.OnDevicePineEngine
import com.personalaibot.trading.storage.LocalPrefs
import com.personalaibot.trading.theme.VelaColors

/**
 * Full-Screen Expandable Indicator Library & Pine Script Importer ("The LuxAlgo Library"):
 *  - Accessible from Menu ("The LuxAlgo Library" card + its 4 category chips) AND Chart's Indicator icon
 *  - Search bar + Category filter pills (All, Trend, Momentum, Volume, SMC & ICT, Pine Script)
 *  - 27 Verified Open-Source Native Indicators (including SMC & MTF OB Sweeps V15.6) + Unlimited Custom `.pine` Imports
 *  - Import `.pine` / `.txt` straight from phone storage OR paste Pine Script code directly
 *  - 1-Tap toggle ON/OFF onto the live chart + bottom "View on Chart" CTA
 */
enum class LibraryTabFilter {
    ON_CHART,
    FAVORITES,
    ALL,
    SMC,
    TREND,
    MOMENTUM,
    VOLUME,
    PINE,
}

@Composable
fun IndicatorLibraryDialog(
    lang: AppLang,
    strings: Strings,
    activeIndicatorIds: Set<String>,
    customPineScripts: List<CustomPineScript>,
    initialCategory: IndicatorCategory? = null,
    initialOnChartTab: Boolean = false,
    onToggleIndicator: (String) -> Unit,
    onClearAll: () -> Unit,
    onPickPineFile: () -> Unit,
    onImportPineText: (fileName: String, source: String) -> Unit,
    onDeleteCustomPine: (String) -> Unit,
    onOpenChart: () -> Unit,
    onDismiss: () -> Unit,
) {
    val startTab = remember(initialCategory, initialOnChartTab) {
        when {
            initialOnChartTab -> LibraryTabFilter.ON_CHART
            initialCategory == IndicatorCategory.SMC -> LibraryTabFilter.SMC
            initialCategory == IndicatorCategory.TREND -> LibraryTabFilter.TREND
            initialCategory == IndicatorCategory.MOMENTUM -> LibraryTabFilter.MOMENTUM
            initialCategory == IndicatorCategory.VOLUME -> LibraryTabFilter.VOLUME
            initialCategory == IndicatorCategory.PINE -> LibraryTabFilter.PINE
            else -> LibraryTabFilter.ALL
        }
    }
    var selectedTab by remember(startTab) { mutableStateOf(startTab) }
    var searchQuery by remember { mutableStateOf("") }
    var showPastePineDialog by remember { mutableStateOf(false) }
    var favoriteIds by remember {
        mutableStateOf(
            IndicatorFavoritesHelper.decodeFavoriteIds(
                LocalPrefs.getString(IndicatorFavoritesHelper.PREF_KEY_FAVORITES, ""),
            ),
        )
    }
    val toggleFavorite: (String) -> Unit = { id ->
        val next = IndicatorFavoritesHelper.toggleFavorite(favoriteIds, id)
        favoriteIds = next
        LocalPrefs.putString(
            IndicatorFavoritesHelper.PREF_KEY_FAVORITES,
            IndicatorFavoritesHelper.encodeFavoriteIds(next),
        )
    }

    fun t5(th: String, en: String, zh: String, vi: String, id: String): String = when (lang) {
        AppLang.TH -> th
        AppLang.EN -> en
        AppLang.ZH -> zh
        AppLang.VI -> vi
        AppLang.ID -> id
    }

    val onChartTabLabel = t5("บนกราฟ", "On Chart", "图表中", "Trên biểu đồ", "Di Grafik")
    val allTabLabel = t5("ทั้งหมด", "All", "全部", "Tất cả", "Semua")
    val turnOffLabel = t5("ปิด", "Off", "关闭", "Tắt", "Tutup")

    val customDefs = remember(customPineScripts) {
        customPineScripts.map { s ->
            val meta = OnDevicePineEngine.parseMetadata(s.source, s.fileName)
            IndicatorDefinition(
                id = s.id,
                name = s.name,
                shortName = s.name.take(14),
                category = IndicatorCategory.PINE,
                placement = if (s.overlay) IndicatorPlacement.OVERLAY else IndicatorPlacement.SUBPANE,
                descriptionTh = "ไฟล์นำเข้า: ${s.fileName} · ฟีเจอร์: ${meta.detectedFeatures.joinToString(", ")}",
                descriptionEn = "Imported: ${s.fileName} · Detected: ${meta.detectedFeatures.joinToString(", ")}",
                descriptionZh = "已导入: ${s.fileName} · 检测功能: ${meta.detectedFeatures.joinToString(", ")}",
                descriptionVi = "Đã nhập: ${s.fileName} · Phát hiện: ${meta.detectedFeatures.joinToString(", ")}",
                descriptionId = "Diimpor: ${s.fileName} · Terdeteksi: ${meta.detectedFeatures.joinToString(", ")}",
                accentHex = 0xFF00E5FF,
                isCustomPine = true,
            )
        }
    }

    val allIndicators = remember(customDefs) { customDefs + IndicatorEngine.catalog }
    val activeCount = remember(allIndicators, activeIndicatorIds) {
        allIndicators.count { it.id in activeIndicatorIds }
    }
    val favoritesCount = remember(allIndicators, favoriteIds) {
        IndicatorFavoritesHelper.countFavorites(allIndicators, favoriteIds)
    }
    val favTabLabel = t5("รายการโปรด", "Favorites", "收藏", "Yêu thích", "Favorit")

    val filtered = remember(allIndicators, activeIndicatorIds, favoriteIds, selectedTab, searchQuery) {
        val q = searchQuery.trim().lowercase()
        val base = allIndicators.filter { ind ->
            val tabOk = when (selectedTab) {
                LibraryTabFilter.ON_CHART -> ind.id in activeIndicatorIds
                LibraryTabFilter.FAVORITES -> ind.id in favoriteIds
                LibraryTabFilter.ALL -> true
                LibraryTabFilter.SMC -> ind.category == IndicatorCategory.SMC
                LibraryTabFilter.TREND -> ind.category == IndicatorCategory.TREND
                LibraryTabFilter.MOMENTUM -> ind.category == IndicatorCategory.MOMENTUM
                LibraryTabFilter.VOLUME -> ind.category == IndicatorCategory.VOLUME
                LibraryTabFilter.PINE -> ind.category == IndicatorCategory.PINE
            }
            val qOk = q.isEmpty() ||
                ind.name.lowercase().contains(q) ||
                ind.shortName.lowercase().contains(q) ||
                ind.descriptionTh.lowercase().contains(q) ||
                ind.descriptionEn.lowercase().contains(q) ||
                ind.descriptionZh.lowercase().contains(q) ||
                ind.descriptionVi.lowercase().contains(q) ||
                ind.descriptionId.lowercase().contains(q)
            tabOk && qOk
        }
        val ordered = if (selectedTab == LibraryTabFilter.ON_CHART) {
            base.sortedBy { if (it.placement == IndicatorPlacement.OVERLAY) 0 else 1 }
        } else {
            base
        }
        IndicatorFavoritesHelper.sortPinnedFirst(ordered, favoriteIds)
    }

    Dialog(
        onDismissRequest = onDismiss,
        properties = DialogProperties(usePlatformDefaultWidth = false),
    ) {
        Surface(
            modifier = Modifier
                .fillMaxWidth(0.95f)
                .fillMaxHeight(0.90f),
            shape = RoundedCornerShape(24.dp),
            color = VelaColors.ObsidianBg,
            border = androidx.compose.foundation.BorderStroke(1.2.dp, VelaColors.LibraryGlowBrush),
        ) {
            Column(modifier = Modifier.fillMaxSize()) {
                // Header
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(
                            Brush.horizontalGradient(
                                listOf(Color(0xFF102430), Color(0xFF111621)),
                            ),
                        )
                        .padding(horizontal = 16.dp, vertical = 14.dp),
                    verticalAlignment = Alignment.CenterVertically,
                    horizontalArrangement = Arrangement.SpaceBetween,
                ) {
                    Row(verticalAlignment = Alignment.CenterVertically, modifier = Modifier.weight(1f)) {
                        Box(
                            modifier = Modifier
                                .size(38.dp)
                                .clip(RoundedCornerShape(11.dp))
                                .background(Color(0xFF1A3342)),
                            contentAlignment = Alignment.Center,
                        ) {
                            Icon(Icons.Outlined.AutoStories, contentDescription = null, tint = VelaColors.AccentCyan, modifier = Modifier.size(20.dp))
                        }
                        Spacer(Modifier.width(10.dp))
                        Column {
                            Text(
                                text = strings.menuLibraryTitle,
                                fontSize = 16.5.sp,
                                fontWeight = FontWeight.Bold,
                                color = VelaColors.TextPrimary,
                                maxLines = 1,
                                overflow = TextOverflow.Ellipsis,
                            )
                            Text(
                                text = t5(
                                    "${allIndicators.size} อินดิเคเตอร์ · เปิดใช้งานบนกราฟ ${activeIndicatorIds.size}",
                                    "${allIndicators.size} Indicators · ${activeIndicatorIds.size} Active on Chart",
                                    "${allIndicators.size} 个指标 · 图表已启用 ${activeIndicatorIds.size}",
                                    "${allIndicators.size} chỉ báo · Đang bật ${activeIndicatorIds.size}",
                                    "${allIndicators.size} Indikator · ${activeIndicatorIds.size} Aktif di Grafik",
                                ),
                                fontSize = 11.5.sp,
                                color = VelaColors.AccentCyan,
                            )
                        }
                    }
                    Box(
                        modifier = Modifier
                            .size(32.dp)
                            .clip(CircleShape)
                            .background(VelaColors.SurfaceElevated)
                            .clickable(onClick = onDismiss),
                        contentAlignment = Alignment.Center,
                    ) {
                        Icon(Icons.Rounded.Close, contentDescription = null, tint = VelaColors.TextSecondary, modifier = Modifier.size(18.dp))
                    }
                }

                // Search Bar + Import `.pine` Action Row
                Column(
                    modifier = Modifier
                        .fillMaxWidth()
                        .padding(horizontal = 14.dp, vertical = 10.dp),
                    verticalArrangement = Arrangement.spacedBy(8.dp),
                ) {
                    OutlinedTextField(
                        value = searchQuery,
                        onValueChange = { searchQuery = it },
                        singleLine = true,
                        leadingIcon = {
                            Icon(Icons.Rounded.Search, contentDescription = null, tint = VelaColors.TextMuted, modifier = Modifier.size(18.dp))
                        },
                        placeholder = {
                            Text(
                                text = t5(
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

                    // Import `.pine` File + Paste Pine Code Strip
                    Row(
                        modifier = Modifier.fillMaxWidth(),
                        horizontalArrangement = Arrangement.spacedBy(8.dp),
                    ) {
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
                                text = t5("นำเข้าไฟล์ .pine", "Import .pine File", "导入 .pine 文件", "Nhập tệp .pine", "Impor File .pine"),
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
                                .clickable { showPastePineDialog = true }
                                .padding(horizontal = 10.dp, vertical = 9.dp),
                            verticalAlignment = Alignment.CenterVertically,
                            horizontalArrangement = Arrangement.Center,
                        ) {
                            Icon(Icons.Rounded.Code, contentDescription = null, tint = Color(0xFFF59E0B), modifier = Modifier.size(16.dp))
                            Spacer(Modifier.width(6.dp))
                            Text(
                                text = t5("วางโค้ด PineScript", "Paste Pine Code", "粘贴 Pine 代码", "Dán mã Pine", "Tempel Kode Pine"),
                                fontSize = 12.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = VelaColors.TextPrimary,
                                maxLines = 1,
                            )
                        }
                    }
                }

                // Category Filter Tabs (Tab #1 = "บนกราฟ (N)" active indicators for instant 1-tap removal!)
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
                        LibraryTabFilter.ALL to "$allTabLabel (${allIndicators.size})",
                        LibraryTabFilter.SMC to strings.menuChipSmc,
                        LibraryTabFilter.TREND to strings.menuChipTrend,
                        LibraryTabFilter.MOMENTUM to strings.menuChipMomentum,
                        LibraryTabFilter.VOLUME to strings.menuChipVolume,
                        LibraryTabFilter.PINE to "Pine (${customPineScripts.size})",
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
                                .clickable { selectedTab = tab }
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

                Spacer(Modifier.height(6.dp))
                HorizontalDivider(color = VelaColors.BorderSubtle, thickness = 0.7.dp)

                // Indicator List
                LazyColumn(
                    modifier = Modifier
                        .fillMaxWidth()
                        .weight(1f),
                    contentPadding = PaddingValues(horizontal = 14.dp, vertical = 10.dp),
                    verticalArrangement = Arrangement.spacedBy(9.dp),
                ) {
                    if (filtered.isEmpty()) {
                        item {
                            Column(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .padding(vertical = 32.dp, horizontal = 12.dp),
                                horizontalAlignment = Alignment.CenterHorizontally,
                                verticalArrangement = Arrangement.spacedBy(10.dp),
                            ) {
                                Text(
                                    text = when (selectedTab) {
                                        LibraryTabFilter.ON_CHART -> t5(
                                            "ยังไม่มีอินดิเคเตอร์ที่เปิดใช้งานบนกราฟ",
                                            "No active indicators on chart yet",
                                            "图表上暂无启用的指标",
                                            "Chưa có chỉ báo nào trên biểu đồ",
                                            "Belum ada indikator aktif di grafik",
                                        )
                                        LibraryTabFilter.FAVORITES -> t5(
                                            "ยังไม่มีรายการโปรด — แตะไอคอนดาวเพื่อปักหมุดอินดิเคเตอร์ที่ใช้บ่อย",
                                            "No favorite indicators yet — tap the star icon to pin frequently used ones",
                                            "暂无收藏指标 — 点击星标固定常用指标",
                                            "Chưa có chỉ báo yêu thích — nhấn sao để ghim chỉ báo hay dùng",
                                            "Belum ada indikator favorit — ketuk ikon bintang untuk menyematkan",
                                        )
                                        LibraryTabFilter.PINE -> t5(
                                            "ยังไม่มีไฟล์ Pine Script นำเข้า — กดปุ่ม \"นำเข้าไฟล์ .pine\" ด้านบนได้เลย",
                                            "No custom Pine Scripts yet — tap \"Import .pine File\" above",
                                            "暂无导入的 Pine 脚本 — 点击上方“导入 .pine 文件”",
                                            "Chưa có Pine Script nào — nhấn \"Nhập tệp .pine\" phía trên",
                                            "Belum ada Pine Script — ketuk \"Impor File .pine\" di atas",
                                        )
                                        else -> t5(
                                            "ไม่พบอินดิเคเตอร์ที่ค้นหา",
                                            "No matching indicators",
                                            "未找到匹配的指标",
                                            "Không tìm thấy chỉ báo phù hợp",
                                            "Tidak ada indikator yang cocok",
                                        )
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
                                            .clickable { selectedTab = LibraryTabFilter.ALL }
                                            .padding(horizontal = 14.dp, vertical = 7.dp),
                                    ) {
                                        Text(
                                            text = t5("+ เลือกเพิ่มอินดิเคเตอร์", "+ Browse All Indicators", "+ 浏览全部指标", "+ Duyệt tất cả chỉ báo", "+ Telusuri Semua Indikator"),
                                            fontSize = 12.sp,
                                            fontWeight = FontWeight.Bold,
                                            color = VelaColors.AccentCyan,
                                        )
                                    }
                                }
                            }
                        }
                    } else {
                        items(filtered, key = { it.id }) { ind ->
                            val isActive = ind.id in activeIndicatorIds
                            val accent = Color(ind.accentHex)
                            Row(
                                modifier = Modifier
                                    .fillMaxWidth()
                                    .clip(RoundedCornerShape(16.dp))
                                    .background(if (isActive) Color(0xFF112028) else VelaColors.SurfaceCard)
                                    .border(
                                        1.dp,
                                        if (isActive) accent.copy(alpha = 0.65f) else VelaColors.BorderSubtle,
                                        RoundedCornerShape(16.dp),
                                    )
                                    .clickable { onToggleIndicator(ind.id) }
                                    .padding(horizontal = 13.dp, vertical = 11.dp),
                                verticalAlignment = Alignment.CenterVertically,
                            ) {
                                // Color dot indicator
                                Box(
                                    modifier = Modifier
                                        .size(10.dp)
                                        .clip(CircleShape)
                                        .background(accent),
                                )
                                Spacer(Modifier.width(10.dp))
                                Column(modifier = Modifier.weight(1f)) {
                                    Row(
                                        verticalAlignment = Alignment.CenterVertically,
                                        horizontalArrangement = Arrangement.spacedBy(6.dp),
                                    ) {
                                        Text(
                                            text = ind.name,
                                            fontSize = 13.5.sp,
                                            fontWeight = FontWeight.Bold,
                                            color = VelaColors.TextPrimary,
                                            maxLines = 1,
                                            overflow = TextOverflow.Ellipsis,
                                            modifier = Modifier.weight(1f, fill = false),
                                        )
                                        Box(
                                            modifier = Modifier
                                                .clip(RoundedCornerShape(6.dp))
                                                .background(
                                                    when {
                                                        ind.isCustomPine -> Color(0x28F59E0B)
                                                        ind.placement == IndicatorPlacement.OVERLAY -> Color(0x2200D69F)
                                                        else -> Color(0x22A78BFA)
                                                    },
                                                )
                                                .padding(horizontal = 5.dp, vertical = 1.dp),
                                        ) {
                                            Text(
                                                text = when {
                                                    ind.isCustomPine -> "PINE"
                                                    ind.placement == IndicatorPlacement.OVERLAY -> "Overlay"
                                                    else -> "Sub-Pane"
                                                },
                                                fontSize = 9.5.sp,
                                                fontWeight = FontWeight.SemiBold,
                                                color = when {
                                                    ind.isCustomPine -> Color(0xFFFBBF24)
                                                    ind.placement == IndicatorPlacement.OVERLAY -> VelaColors.BullBright
                                                    else -> Color(0xFFC4B5FD)
                                                },
                                            )
                                        }
                                    }
                                    Spacer(Modifier.height(3.dp))
                                    Text(
                                        text = ind.descriptionFor(lang),
                                        fontSize = 11.5.sp,
                                        lineHeight = 15.5.sp,
                                        color = VelaColors.TextSecondary,
                                        maxLines = 2,
                                        overflow = TextOverflow.Ellipsis,
                                    )
                                }

                                Spacer(Modifier.width(8.dp))

                                val isFav = ind.id in favoriteIds
                                Box(
                                    modifier = Modifier
                                        .size(30.dp)
                                        .clip(RoundedCornerShape(8.dp))
                                        .background(if (isFav) Color(0x26F59E0B) else VelaColors.SurfaceElevated)
                                        .clickable { toggleFavorite(ind.id) },
                                    contentAlignment = Alignment.Center,
                                ) {
                                    Icon(
                                        imageVector = if (isFav) Icons.Rounded.Star else Icons.Rounded.StarOutline,
                                        contentDescription = if (isFav) t5("เลิกปักหมุด", "Unpin favorite", "取消收藏", "Bỏ ghim", "Hapus favorit")
                                        else t5("ปักหมุดโปรด", "Pin favorite", "收藏", "Ghim yêu thích", "Sematkan favorit"),
                                        tint = if (isFav) Color(0xFFFBBF24) else VelaColors.TextMuted,
                                        modifier = Modifier.size(16.dp),
                                    )
                                }

                                Spacer(Modifier.width(6.dp))

                                if (ind.isCustomPine) {
                                    Box(
                                        modifier = Modifier
                                            .size(30.dp)
                                            .clip(RoundedCornerShape(8.dp))
                                            .background(Color(0x22FF5252))
                                            .clickable { onDeleteCustomPine(ind.id) },
                                        contentAlignment = Alignment.Center,
                                    ) {
                                        Icon(Icons.Outlined.DeleteOutline, contentDescription = null, tint = VelaColors.BearBright, modifier = Modifier.size(16.dp))
                                    }
                                    Spacer(Modifier.width(6.dp))
                                }

                                val showRemovePill = isActive && selectedTab == LibraryTabFilter.ON_CHART
                                Box(
                                    modifier = Modifier
                                        .clip(RoundedCornerShape(10.dp))
                                        .background(
                                            when {
                                                showRemovePill -> Color(0x28FF5252)
                                                isActive -> accent.copy(alpha = 0.22f)
                                                else -> VelaColors.SurfaceElevated
                                            },
                                        )
                                        .border(
                                            1.dp,
                                            when {
                                                showRemovePill -> VelaColors.BearBright.copy(alpha = 0.75f)
                                                isActive -> accent
                                                else -> VelaColors.BorderStrong
                                            },
                                            RoundedCornerShape(10.dp),
                                        )
                                        .padding(horizontal = 10.dp, vertical = 6.dp),
                                ) {
                                    Row(verticalAlignment = Alignment.CenterVertically, horizontalArrangement = Arrangement.spacedBy(3.dp)) {
                                        Icon(
                                            imageVector = when {
                                                showRemovePill -> Icons.Rounded.Close
                                                isActive -> Icons.Rounded.Check
                                                else -> Icons.Rounded.Add
                                            },
                                            contentDescription = null,
                                            tint = when {
                                                showRemovePill -> VelaColors.BearBright
                                                isActive -> accent
                                                else -> VelaColors.TextPrimary
                                            },
                                            modifier = Modifier.size(14.dp),
                                        )
                                        Text(
                                            text = when {
                                                showRemovePill -> turnOffLabel
                                                isActive -> t5("เปิดอยู่", "ON", "已启用", "BẬT", "AKTIF")
                                                else -> t5("เพิ่ม", "Add", "添加", "Thêm", "Tambah")
                                            },
                                            fontSize = 11.5.sp,
                                            fontWeight = FontWeight.Bold,
                                            color = when {
                                                showRemovePill -> VelaColors.BearBright
                                                isActive -> accent
                                                else -> VelaColors.TextPrimary
                                            },
                                        )
                                    }
                                }
                            }
                        }
                    }
                }

                // Bottom Bar: Clear + Open Chart CTA
                HorizontalDivider(color = VelaColors.BorderSubtle, thickness = 0.7.dp)
                Row(
                    modifier = Modifier
                        .fillMaxWidth()
                        .background(Color(0xFF0E1118))
                        .padding(horizontal = 14.dp, vertical = 12.dp),
                    horizontalArrangement = Arrangement.spacedBy(10.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    if (activeIndicatorIds.isNotEmpty()) {
                        Box(
                            modifier = Modifier
                                .clip(RoundedCornerShape(12.dp))
                                .background(VelaColors.SurfaceElevated)
                                .border(1.dp, VelaColors.BorderSubtle, RoundedCornerShape(12.dp))
                                .clickable(onClick = onClearAll)
                                .padding(horizontal = 12.dp, vertical = 11.dp),
                        ) {
                            Text(
                                text = t5("ล้างทั้งหมด", "Clear", "清空", "Xóa hết", "Hapus"),
                                fontSize = 12.5.sp,
                                fontWeight = FontWeight.SemiBold,
                                color = VelaColors.TextSecondary,
                            )
                        }
                    }
                    Button(
                        onClick = onOpenChart,
                        modifier = Modifier.weight(1f),
                        shape = RoundedCornerShape(14.dp),
                        colors = ButtonDefaults.buttonColors(
                            containerColor = VelaColors.AccentCyan,
                            contentColor = Color(0xFF061016),
                        ),
                    ) {
                        Text(
                            text = t5(
                                "ดูบนกราฟ (${activeIndicatorIds.size} ตัว)",
                                "View Chart (${activeIndicatorIds.size})",
                                "查看图表 (${activeIndicatorIds.size})",
                                "Xem biểu đồ (${activeIndicatorIds.size})",
                                "Lihat Grafik (${activeIndicatorIds.size})",
                            ),
                            fontSize = 13.5.sp,
                            fontWeight = FontWeight.Bold,
                            maxLines = 1,
                        )
                    }
                }
            }
        }
    }

    if (showPastePineDialog) {
        PastePineCodeDialog(
            lang = lang,
            onImport = { name, code ->
                showPastePineDialog = false
                onImportPineText(name, code)
            },
            onDismiss = { showPastePineDialog = false },
        )
    }
}

@Composable
private fun PastePineCodeDialog(
    lang: AppLang,
    onImport: (fileName: String, source: String) -> Unit,
    onDismiss: () -> Unit,
) {
    fun t5(th: String, en: String, zh: String, vi: String, id: String): String = when (lang) {
        AppLang.TH -> th
        AppLang.EN -> en
        AppLang.ZH -> zh
        AppLang.VI -> vi
        AppLang.ID -> id
    }
    var nameInput by remember { mutableStateOf("custom-indicator.pine") }
    var codeInput by remember {
        mutableStateOf(
            """//@version=6
indicator("My Custom EMA + RSI", overlay=true)
fast = ta.ema(close, 9)
slow = ta.ema(close, 21)
r = ta.rsi(close, 14)
plot(fast, color=color.aqua)
plot(slow, color=color.orange)""",
        )
    }

    Dialog(onDismissRequest = onDismiss) {
        Surface(
            modifier = Modifier.fillMaxWidth(),
            shape = RoundedCornerShape(20.dp),
            color = VelaColors.SurfaceCard,
            border = androidx.compose.foundation.BorderStroke(1.dp, VelaColors.BorderStrong),
        ) {
            Column(
                modifier = Modifier.padding(16.dp),
                verticalArrangement = Arrangement.spacedBy(10.dp),
            ) {
                Row(
                    modifier = Modifier.fillMaxWidth(),
                    horizontalArrangement = Arrangement.SpaceBetween,
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Text(
                        text = t5("วางโค้ด Pine Script (v5 / v6)", "Paste Pine Script (v5 / v6)", "粘贴 Pine Script (v5 / v6)", "Dán Pine Script (v5 / v6)", "Tempel Pine Script (v5 / v6)"),
                        fontSize = 15.sp,
                        fontWeight = FontWeight.Bold,
                        color = VelaColors.TextPrimary,
                    )
                    Icon(
                        Icons.Rounded.Close,
                        contentDescription = null,
                        tint = VelaColors.TextSecondary,
                        modifier = Modifier
                            .size(20.dp)
                            .clickable(onClick = onDismiss),
                    )
                }

                OutlinedTextField(
                    value = nameInput,
                    onValueChange = { nameInput = it },
                    singleLine = true,
                    label = { Text(t5("ชื่อไฟล์ (.pine)", "Filename (.pine)", "文件名 (.pine)", "Tên tệp (.pine)", "Nama file (.pine)"), fontSize = 11.sp) },
                    modifier = Modifier.fillMaxWidth(),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = VelaColors.AccentCyan,
                        unfocusedBorderColor = VelaColors.BorderSubtle,
                        focusedTextColor = VelaColors.TextPrimary,
                        unfocusedTextColor = VelaColors.TextPrimary,
                    ),
                )

                OutlinedTextField(
                    value = codeInput,
                    onValueChange = { codeInput = it },
                    minLines = 7,
                    maxLines = 12,
                    textStyle = androidx.compose.ui.text.TextStyle(
                        fontFamily = FontFamily.Monospace,
                        fontSize = 11.sp,
                        color = VelaColors.TextPrimary,
                    ),
                    modifier = Modifier.fillMaxWidth(),
                    colors = OutlinedTextFieldDefaults.colors(
                        focusedBorderColor = VelaColors.AccentCyan,
                        unfocusedBorderColor = VelaColors.BorderSubtle,
                    ),
                )

                Button(
                    onClick = { onImport(nameInput.trim().ifBlank { "custom.pine" }, codeInput) },
                    modifier = Modifier.fillMaxWidth(),
                    shape = RoundedCornerShape(12.dp),
                    colors = ButtonDefaults.buttonColors(
                        containerColor = VelaColors.AccentCyan,
                        contentColor = Color(0xFF061016),
                    ),
                ) {
                    Text(
                        text = t5("นำเข้าและเพิ่มลงกราฟทันที", "Import & Add to Chart", "导入并添加到图表", "Nhập & thêm vào biểu đồ", "Impor & Tambah ke Grafik"),
                        fontWeight = FontWeight.Bold,
                    )
                }
            }
        }
    }
}
