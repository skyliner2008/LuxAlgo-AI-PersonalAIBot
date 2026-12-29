package com.personalaibot.trading.ui.components

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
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
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.outlined.AutoStories
import androidx.compose.material.icons.rounded.Close
import androidx.compose.material3.Button
import androidx.compose.material3.ButtonDefaults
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
import androidx.compose.ui.graphics.Brush
import androidx.compose.ui.graphics.Color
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

                IndicatorLibrarySearchAndImport(
                    lang = lang,
                    searchQuery = searchQuery,
                    onSearchQueryChange = { searchQuery = it },
                    onPickPineFile = onPickPineFile,
                    onOpenPastePine = { showPastePineDialog = true },
                )

                IndicatorLibraryFilterTabs(
                    strings = strings,
                    selectedTab = selectedTab,
                    onSelectTab = { selectedTab = it },
                    onChartTabLabel = onChartTabLabel,
                    favTabLabel = favTabLabel,
                    allTabLabel = allTabLabel,
                    activeCount = activeCount,
                    favoritesCount = favoritesCount,
                    totalCount = allIndicators.size,
                    customPineCount = customPineScripts.size,
                )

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
                            IndicatorLibraryEmptyState(
                                lang = lang,
                                selectedTab = selectedTab,
                                onBrowseAll = { selectedTab = LibraryTabFilter.ALL },
                            )
                        }
                    } else {
                        items(filtered, key = { it.id }) { ind ->
                            val isActive = ind.id in activeIndicatorIds
                            IndicatorCatalogRow(
                                ind = ind,
                                lang = lang,
                                isActive = isActive,
                                isFav = ind.id in favoriteIds,
                                showRemovePill = isActive && selectedTab == LibraryTabFilter.ON_CHART,
                                turnOffLabel = turnOffLabel,
                                onToggleIndicator = onToggleIndicator,
                                onToggleFavorite = toggleFavorite,
                                onDeleteCustomPine = onDeleteCustomPine,
                            )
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
