package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.model.TradingUiState
import kotlin.math.abs
import kotlin.math.roundToInt

enum class DiagSeverity { OK, WARN, ALERT }

data class DiagnosticCheckRow(
    val id: String,
    val severity: DiagSeverity,
    val valueText: String,
)

data class MobileDiagnosticsSummary(
    val overallSeverity: DiagSeverity,
    val okChecks: Int,
    val totalChecks: Int,
    val apiKeyMasked: String,
    val embeddedCoveragePct: Int,
    val totalMemoryItems: Int,
    val tpmUtilizationPct: Int,
    val tpmUsed: Int,
    val tpmLimit: Int,
    val activeAlertsCount: Int,
    val triggeredAlertsCount: Int,
    val watchlistCount: Int,
    val pinnedWatchlistCount: Int,
    val openPositionsCount: Int,
    val customPineCount: Int,
    val onnxReady: Boolean,
    val onnxLabel: String,
    val vectorSpace: String,
    val killSwitchOn: Boolean,
    val items: List<DiagnosticCheckRow>,
)

/**
 * Pure KMP helper summarizing on-device system health, 5-Layer Memory storage,
 * ONNX embedder state, TPM governor budget, and masked API key status (never raw keys).
 */
object MobileDiagnosticsHelper {

    fun summarize(state: TradingUiState): MobileDiagnosticsSummary {
        val ms = state.memoryStats
        val core = ms.coreCount.coerceAtLeast(0)
        val working = ms.workingCount.coerceAtLeast(0)
        val archival = ms.archivalCount.coerceAtLeast(0)
        val embedded = ms.embeddedCount.coerceIn(0, archival)
        val gNodes = ms.graphNodesCount.coerceAtLeast(0)
        val gEdges = ms.graphEdgesCount.coerceAtLeast(0)
        val totalMemoryItems = core + working + archival + gNodes + gEdges
        val embeddedCoveragePct = if (archival > 0) {
            ((embedded.toDouble() / archival.toDouble()) * 100.0).roundToInt().coerceIn(0, 100)
        } else {
            0
        }

        val tpmLimit = state.liveSession.tpm.limitTpm.coerceAtLeast(0)
        val tpmUsed = state.liveSession.tpm.usedTpm.coerceAtLeast(0)
        val tpmUtilizationPct = if (tpmLimit > 0) {
            ((tpmUsed.toDouble() / tpmLimit.toDouble()) * 100.0).roundToInt().coerceIn(0, 100)
        } else {
            val rawPct = state.liveSession.tpm.utilizationPct
            if (rawPct.isFinite()) rawPct.roundToInt().coerceIn(0, 100) else 0
        }

        val hasKey = state.liveSession.hasApiKey
        val apiKeyMasked = if (hasKey) "KEY ••••" else "LOCAL"
        val vectorSpace = ms.activeVectorSpace.trim().ifBlank { "none" }
        val onnxLabel = when {
            state.onnxLoaded -> "768d READY"
            state.onnxDownloadProgress.isFinite() && state.onnxDownloadProgress in 0f..1f ->
                "DL ${(state.onnxDownloadProgress * 100f).roundToInt().coerceIn(0, 100)}%"
            else -> "OFFLINE"
        }

        val activeAlertsCount = state.alerts.count { it.active && !it.triggered }
        val triggeredAlertsCount = state.alerts.count { it.triggered }
        val watchlistCount = state.watchlist.size
        val pinnedWatchlistCount = state.watchlist.count { it.pinned }
        val openPositionsCount = state.positions.count { it.quantity.isFinite() && abs(it.quantity) > 1e-6 }
        val customPineCount = state.customPineScripts.size

        val safetySeverity = if (state.killSwitchOn) DiagSeverity.ALERT else DiagSeverity.OK
        val apiSeverity = if (hasKey) DiagSeverity.OK else DiagSeverity.WARN
        val tpmSeverity = when {
            tpmUtilizationPct >= 90 -> DiagSeverity.ALERT
            tpmUtilizationPct >= 75 -> DiagSeverity.WARN
            else -> DiagSeverity.OK
        }
        val onnxSeverity = if (state.onnxLoaded) DiagSeverity.OK else DiagSeverity.WARN
        val memorySeverity = if (archival > 0 && embeddedCoveragePct < 50) DiagSeverity.WARN else DiagSeverity.OK

        val items = listOf(
            DiagnosticCheckRow("safety", safetySeverity, if (state.killSwitchOn) "KILL" else "ARMED"),
            DiagnosticCheckRow("api", apiSeverity, apiKeyMasked),
            DiagnosticCheckRow("tpm", tpmSeverity, "$tpmUtilizationPct%"),
            DiagnosticCheckRow("onnx", onnxSeverity, if (state.onnxLoaded) "768d" else vectorSpace),
            DiagnosticCheckRow("memory", memorySeverity, "$totalMemoryItems"),
            DiagnosticCheckRow("storage", DiagSeverity.OK, "W:$watchlistCount · A:$activeAlertsCount · P:$openPositionsCount"),
        )

        val okChecks = items.count { it.severity == DiagSeverity.OK }
        val overallSeverity = when {
            items.any { it.severity == DiagSeverity.ALERT } -> DiagSeverity.ALERT
            items.any { it.severity == DiagSeverity.WARN } -> DiagSeverity.WARN
            else -> DiagSeverity.OK
        }

        return MobileDiagnosticsSummary(
            overallSeverity = overallSeverity,
            okChecks = okChecks,
            totalChecks = items.size,
            apiKeyMasked = apiKeyMasked,
            embeddedCoveragePct = embeddedCoveragePct,
            totalMemoryItems = totalMemoryItems,
            tpmUtilizationPct = tpmUtilizationPct,
            tpmUsed = tpmUsed,
            tpmLimit = tpmLimit,
            activeAlertsCount = activeAlertsCount,
            triggeredAlertsCount = triggeredAlertsCount,
            watchlistCount = watchlistCount,
            pinnedWatchlistCount = pinnedWatchlistCount,
            openPositionsCount = openPositionsCount,
            customPineCount = customPineCount,
            onnxReady = state.onnxLoaded,
            onnxLabel = onnxLabel,
            vectorSpace = vectorSpace,
            killSwitchOn = state.killSwitchOn,
            items = items,
        )
    }
}
