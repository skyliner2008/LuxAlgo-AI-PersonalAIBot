package com.personalaibot.trading.memory

enum class MemorySleepAction {
    HEALTHY,
    RUN_SLEEP_SOON,
    SLEEP_RECOMMENDED,
    INITIALIZE_MEMORY,
}

data class MemoryAuditResult(
    val totalItems: Int,
    val unembeddedCount: Int,
    val embeddedCoveragePct: Int,
    val sleepOverdueHours: Long?,
    val recommendedAction: MemorySleepAction,
    val estimatedDbKb: Int,
)

/**
 * Pure KMP 5-Layer Memory health & sleep-cycle recommendation auditor.
 */
object MemoryBackupAuditHelper {

    fun audit(stats: MemoryStatsSnapshot, nowMs: Long): MemoryAuditResult {
        val core = stats.coreCount.coerceAtLeast(0)
        val working = stats.workingCount.coerceAtLeast(0)
        val archival = stats.archivalCount.coerceAtLeast(0)
        val embedded = stats.embeddedCount.coerceAtLeast(0)
        val nodes = stats.graphNodesCount.coerceAtLeast(0)
        val edges = stats.graphEdgesCount.coerceAtLeast(0)

        val totalItems = core + working + archival + nodes + edges
        val unembedded = (archival - embedded).coerceAtLeast(0)
        val sleepSummary = MemoryGraphBrowserHelper.summarizeSleepCycle(stats)
        val sleepOverdueHours = if (stats.lastSleepCycleAt > 0L && nowMs >= stats.lastSleepCycleAt) {
            (nowMs - stats.lastSleepCycleAt) / 3_600_000L
        } else {
            null
        }
        val estKb = core + working + (archival * 2) + (embedded * 3) + nodes + edges

        val action = when {
            totalItems == 0 -> MemorySleepAction.INITIALIZE_MEMORY
            unembedded >= 5 || working >= 12 || (archival >= 10 && sleepOverdueHours != null && sleepOverdueHours >= 48L) ->
                MemorySleepAction.SLEEP_RECOMMENDED
            unembedded > 0 || (archival >= 3 && stats.totalSleepCycles == 0) || (sleepOverdueHours != null && sleepOverdueHours >= 24L) ->
                MemorySleepAction.RUN_SLEEP_SOON
            else -> MemorySleepAction.HEALTHY
        }

        return MemoryAuditResult(
            totalItems = totalItems,
            unembeddedCount = unembedded,
            embeddedCoveragePct = sleepSummary.embeddedCoveragePct,
            sleepOverdueHours = sleepOverdueHours,
            recommendedAction = action,
            estimatedDbKb = estKb,
        )
    }
}
