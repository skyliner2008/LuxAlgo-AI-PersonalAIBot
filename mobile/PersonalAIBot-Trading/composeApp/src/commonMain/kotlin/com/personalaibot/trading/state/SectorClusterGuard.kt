package com.personalaibot.trading.state

import kotlin.math.min

data class SectorClusterPosition(
    val cluster: String,
    val notionalUsd: Double,
)

data class SectorClusterInput(
    val equity: Double,
    val activeCluster: String,
    val existingPositions: List<SectorClusterPosition>,
    val candidateNotionalUsd: Double,
    val taperClusterPct: Double = QuantSectorClusterGuard.DEFAULT_TAPER_PCT,
    val blockClusterPct: Double = QuantSectorClusterGuard.DEFAULT_BLOCK_PCT,
    val taperScale: Double = QuantSectorClusterGuard.DEFAULT_TAPER_SCALE,
    val baseRiskMultiplier: Double = 1.0,
    val isReduceOnly: Boolean = false,
    val isStopExit: Boolean = false,
)

data class SectorClusterResult(
    val allowed: Boolean,
    val band: String,
    val reason: String?,
    val currentClusterPct: Double,
    val postClusterPct: Double,
    val scaleFactor: Double,
    val riskMultiplier: Double,
    val exemptedExit: Boolean,
)

/**
 * Correlation-Cluster & Sector-Concentration Guard.
 * Pure deterministic arithmetic — exact `<= 1e-6` parity with Web
 * `packages/llm-router/src/sector-cluster-guard.ts`.
 */
internal object QuantSectorClusterGuard {
    const val DEFAULT_TAPER_PCT = 40.0
    const val DEFAULT_BLOCK_PCT = 60.0
    const val DEFAULT_TAPER_SCALE = 0.5

    private val HIDDEN_CHARS_RE = Regex("[\\u0000-\\u001F\\u007F\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u206F\\uFEFF]+")

    fun evaluateSectorClusterGuard(input: SectorClusterInput): SectorClusterResult {
        val safeBase = if (input.baseRiskMultiplier.isFinite() && input.baseRiskMultiplier >= 0.0) {
            input.baseRiskMultiplier
        } else 1.0
        val safeTaperScale = if (input.taperScale.isFinite() && input.taperScale > 0.0) {
            min(1.0, input.taperScale)
        } else DEFAULT_TAPER_SCALE

        if (input.isReduceOnly || input.isStopExit) {
            return SectorClusterResult(
                allowed = true,
                band = "EXIT_EXEMPT",
                reason = null,
                currentClusterPct = 0.0,
                postClusterPct = 0.0,
                scaleFactor = 1.0,
                riskMultiplier = 1.0,
                exemptedExit = true,
            )
        }

        fun invalid() = SectorClusterResult(
            allowed = false,
            band = "INVALID_CLUSTER_INPUT",
            reason = "INVALID_CLUSTER_PARAMS",
            currentClusterPct = 0.0,
            postClusterPct = 0.0,
            scaleFactor = 0.0,
            riskMultiplier = 0.0,
            exemptedExit = false,
        )

        val active = HIDDEN_CHARS_RE.replace(input.activeCluster, "").trim().uppercase()
        if (
            active.isEmpty() ||
            !input.equity.isFinite() ||
            input.equity <= 0.0 ||
            !input.candidateNotionalUsd.isFinite() ||
            input.candidateNotionalUsd < 0.0 ||
            !input.taperClusterPct.isFinite() ||
            !input.blockClusterPct.isFinite() ||
            input.taperClusterPct < 0.0 ||
            input.blockClusterPct <= 0.0 ||
            input.taperClusterPct > input.blockClusterPct
        ) {
            return invalid()
        }

        var currentGrossUsd = 0.0
        for (pos in input.existingPositions) {
            val cluster = HIDDEN_CHARS_RE.replace(pos.cluster, "").trim().uppercase()
            if (cluster.isEmpty() || !pos.notionalUsd.isFinite() || pos.notionalUsd < 0.0) {
                return invalid()
            }
            if (cluster == active) {
                currentGrossUsd += pos.notionalUsd
            }
        }

        val postGrossUsd = currentGrossUsd + input.candidateNotionalUsd
        val currentClusterPct = (currentGrossUsd / input.equity) * 100.0
        val postClusterPct = (postGrossUsd / input.equity) * 100.0

        if (!currentClusterPct.isFinite() || !postClusterPct.isFinite()) {
            return invalid()
        }

        if (postClusterPct > input.blockClusterPct) {
            return SectorClusterResult(
                allowed = false,
                band = "CLUSTER_CAP_BLOCKED",
                reason = "CLUSTER_CAP_BLOCKED",
                currentClusterPct = currentClusterPct,
                postClusterPct = postClusterPct,
                scaleFactor = 0.0,
                riskMultiplier = 0.0,
                exemptedExit = false,
            )
        }

        if (postClusterPct > input.taperClusterPct) {
            return SectorClusterResult(
                allowed = true,
                band = "CLUSTER_CAP_TAPER_HALF",
                reason = "CLUSTER_CAP_TAPER",
                currentClusterPct = currentClusterPct,
                postClusterPct = postClusterPct,
                scaleFactor = safeTaperScale,
                riskMultiplier = safeBase * safeTaperScale,
                exemptedExit = false,
            )
        }

        return SectorClusterResult(
            allowed = true,
            band = "CLEAR_CLUSTER_BALANCE",
            reason = null,
            currentClusterPct = currentClusterPct,
            postClusterPct = postClusterPct,
            scaleFactor = 1.0,
            riskMultiplier = safeBase,
            exemptedExit = false,
        )
    }
}
