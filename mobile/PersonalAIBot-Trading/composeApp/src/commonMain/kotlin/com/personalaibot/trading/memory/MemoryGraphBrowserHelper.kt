package com.personalaibot.trading.memory

import kotlin.math.round

data class SleepCycleSummary(
    val totalCycles: Int,
    val hasSlept: Boolean,
    val embeddedCoveragePct: Int,
    val avgEdgesPerNode: Double,
)

/**
 * Pure KMP helper for inspecting Layer 4 GraphRAG triples and Layer 5 Sleep Cycle health.
 */
object MemoryGraphBrowserHelper {
    private val ZERO_WIDTH_BIDI_RE = Regex("[\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u206F\\uFEFF]")
    private val WS_SPLIT_RE = Regex("\\s+")

    fun filterEdges(
        edges: List<GraphEdgeRecord>,
        query: String,
    ): List<GraphEdgeRecord> {
        val sorted = edges.sortedWith(
            compareByDescending<GraphEdgeRecord> { if (it.weight.isFinite()) it.weight else 0.0 }
                .thenByDescending { it.id },
        )
        val tokens = query.replace(ZERO_WIDTH_BIDI_RE, "").trim().lowercase().split(WS_SPLIT_RE).filter { it.isNotEmpty() }
        if (tokens.isEmpty()) return sorted
        return sorted.filter { edge ->
            val haystack = "${edge.sourceName} ${edge.relation} ${edge.targetName}"
                .replace(ZERO_WIDTH_BIDI_RE, "")
                .lowercase()
            tokens.all { tok -> haystack.contains(tok) }
        }
    }

    fun summarizeSleepCycle(stats: MemoryStatsSnapshot): SleepCycleSummary {
        val coverage = if (stats.archivalCount > 0) {
            ((stats.embeddedCount.toDouble() / stats.archivalCount.toDouble()) * 100.0)
                .coerceIn(0.0, 100.0)
                .toInt()
        } else {
            0
        }
        val avgEdges = if (stats.graphNodesCount > 0) {
            stats.graphEdgesCount.toDouble() / stats.graphNodesCount.toDouble()
        } else {
            0.0
        }
        return SleepCycleSummary(
            totalCycles = stats.totalSleepCycles.coerceAtLeast(0),
            hasSlept = stats.lastSleepCycleAt > 0L || stats.totalSleepCycles > 0,
            embeddedCoveragePct = coverage,
            avgEdgesPerNode = if (avgEdges.isFinite()) avgEdges else 0.0,
        )
    }

    fun formatLastSleepAge(lastSleepAtMs: Long, nowMs: Long, neverLabel: String = "never"): String {
        if (lastSleepAtMs <= 0L) return neverLabel
        val elapsedSec = ((nowMs - lastSleepAtMs).coerceAtLeast(0L)) / 1000L
        return when {
            elapsedSec < 60L -> "<1m"
            elapsedSec < 3_600L -> "${elapsedSec / 60L}m"
            elapsedSec < 86_400L -> "${elapsedSec / 3_600L}h"
            else -> "${elapsedSec / 86_400L}d"
        }
    }

    fun formatOneDecimal(value: Double): String {
        if (!value.isFinite()) return "0.0"
        val tenths = round(value * 10.0).toLong()
        val absTenths = if (tenths < 0) -tenths else tenths
        val sign = if (tenths < 0) "-" else ""
        return "$sign${absTenths / 10}.${absTenths % 10}"
    }
}
