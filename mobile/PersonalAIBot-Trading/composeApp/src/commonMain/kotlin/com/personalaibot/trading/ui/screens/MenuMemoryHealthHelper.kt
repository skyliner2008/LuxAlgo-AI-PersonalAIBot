package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.memory.MemoryStatsSnapshot
import kotlin.math.roundToInt

enum class MemoryHealthTier {
    READY,
    PARTIAL,
    OFFLINE,
    EMPTY,
}

data class MenuMemoryHealthSummary(
    val tier: MemoryHealthTier,
    val archivalCount: Int,
    val embeddedCount: Int,
    val embedCoveragePct: Int,
    val onnxLoaded: Boolean,
    val vectorSpace: String,
    val totalSleepCycles: Int,
    val lastSleepAgeHours: Double?,
    val isSleepStale: Boolean,
)

/**
 * Pure KMP 5-Layer Memory recall/embedding readiness & Sleep Cycle freshness
 * summary helper for `MenuScreen`. Zero new fields added to `Strings`.
 */
object MenuMemoryHealthHelper {
    const val READY_EMBED_PCT: Int = 80
    const val SLEEP_STALE_HOURS: Double = 48.0
    private const val MS_PER_HOUR: Double = 3_600_000.0

    fun evaluate(
        stats: MemoryStatsSnapshot,
        onnxLoaded: Boolean,
        nowMs: Long,
    ): MenuMemoryHealthSummary {
        val core = stats.coreCount.coerceAtLeast(0)
        val working = stats.workingCount.coerceAtLeast(0)
        val archival = stats.archivalCount.coerceAtLeast(0)
        val embedded = stats.embeddedCount.coerceIn(0, archival)
        val graphNodes = stats.graphNodesCount.coerceAtLeast(0)
        val graphEdges = stats.graphEdgesCount.coerceAtLeast(0)
        val totalItems = core + working + archival + graphNodes + graphEdges

        val embedCoveragePct = if (archival > 0) {
            ((embedded.toDouble() / archival.toDouble()) * 100.0).roundToInt().coerceIn(0, 100)
        } else {
            0
        }

        val vectorSpace = stats.activeVectorSpace.trim().ifBlank { "none" }

        val lastSleepAgeHours = if (
            stats.lastSleepCycleAt > 0L &&
            nowMs > 0L &&
            nowMs >= stats.lastSleepCycleAt
        ) {
            (nowMs - stats.lastSleepCycleAt).toDouble() / MS_PER_HOUR
        } else {
            null
        }

        val isSleepStale = archival > 0 && (
            lastSleepAgeHours == null || lastSleepAgeHours >= SLEEP_STALE_HOURS
        )

        val tier = when {
            totalItems == 0 && !onnxLoaded -> MemoryHealthTier.EMPTY
            !onnxLoaded -> MemoryHealthTier.OFFLINE
            archival == 0 || embedCoveragePct >= READY_EMBED_PCT -> MemoryHealthTier.READY
            else -> MemoryHealthTier.PARTIAL
        }

        return MenuMemoryHealthSummary(
            tier = tier,
            archivalCount = archival,
            embeddedCount = embedded,
            embedCoveragePct = embedCoveragePct,
            onnxLoaded = onnxLoaded,
            vectorSpace = vectorSpace,
            totalSleepCycles = stats.totalSleepCycles.coerceAtLeast(0),
            lastSleepAgeHours = lastSleepAgeHours,
            isSleepStale = isSleepStale,
        )
    }

    fun formatSleepAge(ageHours: Double?, lang: AppLang): String {
        if (ageHours == null || !ageHours.isFinite()) {
            return when (lang) {
                AppLang.TH -> "ยังไม่เคย"
                AppLang.EN -> "never"
                AppLang.ZH -> "从未"
                AppLang.VI -> "chưa"
                AppLang.ID -> "belum"
            }
        }
        return when {
            ageHours < 1.0 -> "<1h"
            ageHours < 48.0 -> "${ageHours.roundToInt()}h"
            else -> "${(ageHours / 24.0).roundToInt()}d"
        }
    }

    fun badgeText(tier: MemoryHealthTier, lang: AppLang): String = when (tier) {
        MemoryHealthTier.READY -> when (lang) {
            AppLang.TH -> "พร้อมใช้งาน"
            AppLang.EN -> "READY"
            AppLang.ZH -> "就绪"
            AppLang.VI -> "SẴN SÀNG"
            AppLang.ID -> "SIAP"
        }
        MemoryHealthTier.PARTIAL -> when (lang) {
            AppLang.TH -> "ยังไม่ครบ"
            AppLang.EN -> "PARTIAL"
            AppLang.ZH -> "部分向量化"
            AppLang.VI -> "CHƯA ĐỦ"
            AppLang.ID -> "SEBAGIAN"
        }
        MemoryHealthTier.OFFLINE -> when (lang) {
            AppLang.TH -> "ออฟไลน์"
            AppLang.EN -> "OFFLINE"
            AppLang.ZH -> "离线"
            AppLang.VI -> "NGOẠI TUYẾN"
            AppLang.ID -> "LURING"
        }
        MemoryHealthTier.EMPTY -> when (lang) {
            AppLang.TH -> "ว่างเปล่า"
            AppLang.EN -> "EMPTY"
            AppLang.ZH -> "暂无记忆"
            AppLang.VI -> "TRỐNG"
            AppLang.ID -> "KOSONG"
        }
    }

    fun pillText(summary: MenuMemoryHealthSummary, lang: AppLang): String {
        val modelLabel = if (summary.onnxLoaded) "768d ONNX" else summary.vectorSpace
        val sleep = formatSleepAge(summary.lastSleepAgeHours, lang)
        val cov = "${summary.embeddedCount}/${summary.archivalCount} (${summary.embedCoveragePct}%)"
        return when (lang) {
            AppLang.TH -> "เวกเตอร์ $cov · $modelLabel · หลับ $sleep"
            AppLang.EN -> "Vec $cov · $modelLabel · Sleep $sleep"
            AppLang.ZH -> "向量 $cov · $modelLabel · 整合 $sleep"
            AppLang.VI -> "Vector $cov · $modelLabel · Ngủ $sleep"
            AppLang.ID -> "Vek $cov · $modelLabel · Tidur $sleep"
        }
    }
}
