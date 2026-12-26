package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.TradingUiState

enum class StorageFootprintTier {
    LEAN,
    NORMAL,
    HEAVY,
}

data class StorageAuditRow(
    val id: String,
    val count: Int,
    val estBytes: Long,
)

data class StorageFootprintSummary(
    val tier: StorageFootprintTier,
    val totalItems: Int,
    val estTotalBytes: Long,
    val estTotalKb: Double,
    val rows: List<StorageAuditRow>,
    val heaviestId: String?,
)

/**
 * Pure KMP on-device storage & preferences footprint auditor covering watchlist, alerts,
 * custom Pine scripts, chat transcript + pins, closed journal ledger, and 5-layer memory.
 * Zero new fields added to `Strings` (JVM 255-slot guard).
 */
object LocalStorageAuditHelper {
    const val NORMAL_BYTES_THRESHOLD: Long = 250_000L
    const val HEAVY_BYTES_THRESHOLD: Long = 2_000_000L
    const val NORMAL_ITEMS_THRESHOLD: Int = 200
    const val HEAVY_ITEMS_THRESHOLD: Int = 1_500

    fun summarize(state: TradingUiState): StorageFootprintSummary {
        val ms = state.memoryStats
        val memoryCount = ms.coreCount + ms.workingCount + ms.archivalCount + ms.graphNodesCount + ms.graphEdgesCount
        return summarizeCounts(
            watchlistCount = state.watchlist.size,
            alertsCount = state.alerts.size,
            pineScriptsCount = state.customPineScripts.size,
            chatMessagesCount = state.chatMessages.size,
            pinnedChatCount = state.pinnedChatMessageIds.size,
            closedTradesCount = state.journal.recentClosedTrades.size,
            memoryItemsCount = memoryCount,
            embeddedVectorsCount = ms.embeddedCount,
        )
    }

    fun summarizeCounts(
        watchlistCount: Int,
        alertsCount: Int,
        pineScriptsCount: Int,
        chatMessagesCount: Int,
        pinnedChatCount: Int,
        closedTradesCount: Int,
        memoryItemsCount: Int,
        embeddedVectorsCount: Int,
    ): StorageFootprintSummary {
        val wl = watchlistCount.coerceAtLeast(0)
        val al = alertsCount.coerceAtLeast(0)
        val pine = pineScriptsCount.coerceAtLeast(0)
        val chat = chatMessagesCount.coerceAtLeast(0)
        val pins = pinnedChatCount.coerceAtLeast(0)
        val journal = closedTradesCount.coerceAtLeast(0)
        val mem = memoryItemsCount.coerceAtLeast(0)
        val emb = embeddedVectorsCount.coerceAtLeast(0)

        val rows = listOf(
            StorageAuditRow("memory", mem, mem * 320L + emb * 3_072L),
            StorageAuditRow("pine", pine, pine * 4_096L),
            StorageAuditRow("chat", chat, chat * 520L + pins * 24L),
            StorageAuditRow("journal", journal, journal * 220L),
            StorageAuditRow("watchlist", wl, wl * 180L),
            StorageAuditRow("alerts", al, al * 160L),
        )
        val totalItems = wl + al + pine + chat + journal + mem
        val estTotalBytes = rows.sumOf { it.estBytes }
        val estTotalKb = estTotalBytes / 1024.0
        val heaviest = rows.filter { it.estBytes > 0L }.maxByOrNull { it.estBytes }?.id

        val tier = when {
            estTotalBytes >= HEAVY_BYTES_THRESHOLD || totalItems >= HEAVY_ITEMS_THRESHOLD -> StorageFootprintTier.HEAVY
            estTotalBytes >= NORMAL_BYTES_THRESHOLD || totalItems >= NORMAL_ITEMS_THRESHOLD -> StorageFootprintTier.NORMAL
            else -> StorageFootprintTier.LEAN
        }

        return StorageFootprintSummary(
            tier = tier,
            totalItems = totalItems,
            estTotalBytes = estTotalBytes,
            estTotalKb = estTotalKb,
            rows = rows,
            heaviestId = heaviest,
        )
    }

    fun formatBytes(bytes: Long): String {
        val safe = bytes.coerceAtLeast(0L)
        return when {
            safe < 1_024L -> "$safe B"
            safe < 1_048_576L -> "${OrderSpreadCostHelper.formatFixed(safe / 1_024.0, 1)} KB"
            else -> "${OrderSpreadCostHelper.formatFixed(safe / 1_048_576.0, 2)} MB"
        }
    }

    fun headerLabel(lang: AppLang): String = when (lang) {
        AppLang.TH -> "ขนาดพื้นที่จัดเก็บ (ประมาณ)"
        AppLang.EN -> "Storage Footprint (Est.)"
        AppLang.ZH -> "本地存储占用 (估算)"
        AppLang.VI -> "Dung lượng lưu trữ (Ước tính)"
        AppLang.ID -> "Ukuran Penyimpanan (Est.)"
    }

    fun tierLabel(tier: StorageFootprintTier, lang: AppLang): String = when (tier) {
        StorageFootprintTier.LEAN -> when (lang) {
            AppLang.TH -> "เบา"
            AppLang.EN -> "LEAN"
            AppLang.ZH -> "轻量"
            AppLang.VI -> "NHẸ"
            AppLang.ID -> "RINGAN"
        }
        StorageFootprintTier.NORMAL -> when (lang) {
            AppLang.TH -> "ปกติ"
            AppLang.EN -> "NORMAL"
            AppLang.ZH -> "正常"
            AppLang.VI -> "THƯỜNG"
            AppLang.ID -> "NORMAL"
        }
        StorageFootprintTier.HEAVY -> when (lang) {
            AppLang.TH -> "หนัก"
            AppLang.EN -> "HEAVY"
            AppLang.ZH -> "偏大"
            AppLang.VI -> "NẶNG"
            AppLang.ID -> "BERAT"
        }
    }

    fun rowLabel(id: String, lang: AppLang): String = when (id) {
        "memory" -> when (lang) {
            AppLang.TH -> "ความจำ 5 ชั้น + เวกเตอร์"
            AppLang.EN -> "5-Layer Memory & Vectors"
            AppLang.ZH -> "5层记忆与向量"
            AppLang.VI -> "Bộ nhớ 5 lớp & Vector"
            AppLang.ID -> "Memori 5 Lapis & Vektor"
        }
        "pine" -> when (lang) {
            AppLang.TH -> "สคริปต์ Pine"
            AppLang.EN -> "Pine Scripts"
            AppLang.ZH -> "Pine 脚本"
            AppLang.VI -> "Tập lệnh Pine"
            AppLang.ID -> "Skrip Pine"
        }
        "chat" -> when (lang) {
            AppLang.TH -> "ประวัติแชท"
            AppLang.EN -> "Chat History"
            AppLang.ZH -> "聊天记录"
            AppLang.VI -> "Lịch sử chat"
            AppLang.ID -> "Riwayat Chat"
        }
        "journal" -> when (lang) {
            AppLang.TH -> "บันทึกเทรดปิดแล้ว"
            AppLang.EN -> "Closed Journal"
            AppLang.ZH -> "已平仓日志"
            AppLang.VI -> "Nhật ký lệnh"
            AppLang.ID -> "Jurnal Tertutup"
        }
        "watchlist" -> when (lang) {
            AppLang.TH -> "รายการติดตาม"
            AppLang.EN -> "Watchlist"
            AppLang.ZH -> "自选列表"
            AppLang.VI -> "Danh sách theo dõi"
            AppLang.ID -> "Daftar Pantau"
        }
        else -> when (lang) {
            AppLang.TH -> "การแจ้งเตือน"
            AppLang.EN -> "Price Alerts"
            AppLang.ZH -> "价格提醒"
            AppLang.VI -> "Cảnh báo giá"
            AppLang.ID -> "Peringatan Harga"
        }
    }
}
