package com.personalaibot.trading.state

import com.personalaibot.trading.model.TradingUiState
import kotlin.math.abs

/**
 * Pure portfolio, cluster, churn, and baseline-ATR telemetry builders extracted from
 * `AutoBotLiveAdmissionHelper.kt` (Wave 125, Cycle 691) — keeps both modules `< 360` lines
 * with zero API/behavior drift (`39` stages frozen, zero new `Strings`).
 */
internal object AutoBotLiveTelemetryBuilder {
    private val ZERO_WIDTH_BIDI_RE = Regex("[\\u0000-\\u001F\\u007F\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u206F\\uFEFF]")

    internal fun cleanToken(raw: String): String = ZERO_WIDTH_BIDI_RE.replace(raw, "").trim()

    private fun normalizeSide(raw: String, quantity: Double = 0.0): String {
        val clean = cleanToken(raw)
        return when {
            clean.equals("short", ignoreCase = true) -> "short"
            clean.equals("long", ignoreCase = true) -> "long"
            quantity.isFinite() && quantity < 0.0 -> "short"
            else -> "long"
        }
    }

    fun classifyCluster(rawSym: String): String {
        val u = cleanToken(rawSym).uppercase()
        if (u.isEmpty()) return "US_EQUITY"
        return when {
            u.endsWith("USDT") || u.contains("BTC") || u.contains("ETH") || u.contains("SOL") -> "CRYPTO_MAJOR"
            u.contains("XAU") || u.contains("XAG") || u.contains("GOLD") || u.contains("SILVER") -> "METALS"
            u.contains("EUR") || u.contains("GBP") || u.contains("JPY") || u.contains("AUD") ||
                u.contains("CAD") || u.contains("CHF") || u.contains("NZD") || u.startsWith("FX:") -> "FX_G10"
            else -> "US_EQUITY"
        }
    }

    fun resolveBeta(cluster: String): Double = when (cluster) {
        "CRYPTO_MAJOR" -> 1.6
        "METALS" -> 0.6
        "FX_G10" -> 0.4
        else -> 1.0
    }.takeIf { it.isFinite() && it > 0.0 } ?: 1.0

    fun buildChurnEntries(cur: TradingUiState, safeNowMs: Long): List<OrderChurnEntry> = buildList {
        for (t in cur.journal.recentClosedTrades) {
            val sym = cleanToken(t.symbol)
            if (sym.isEmpty()) continue
            val ts = t.openedAtMs.takeIf { it > 0L && it <= safeNowMs }
                ?: t.closedAtMs.takeIf { it > 0L && it <= safeNowMs }
                ?: continue
            add(OrderChurnEntry(symbol = sym, timestampMs = ts.toDouble()))
        }
        for (p in cur.positions) {
            if (!p.quantity.isFinite() || abs(p.quantity) <= 1e-6) continue
            val sym = cleanToken(p.symbol)
            if (sym.isEmpty()) continue
            val ts = p.openedAtMs.takeIf { it > 0L && it <= safeNowMs } ?: continue
            add(OrderChurnEntry(symbol = sym, timestampMs = ts.toDouble()))
        }
    }

    fun buildOpenHoldRecords(cur: TradingUiState, safeNowMs: Long): List<OpenPositionHoldRecord> =
        cur.positions.mapNotNull { p ->
            if (!p.quantity.isFinite() || abs(p.quantity) <= 1e-6) return@mapNotNull null
            val sym = cleanToken(p.symbol)
            if (sym.isEmpty()) return@mapNotNull null
            val ts = p.openedAtMs.takeIf { it > 0L && it <= safeNowMs } ?: return@mapNotNull null
            OpenPositionHoldRecord(symbol = sym, side = normalizeSide(p.side, p.quantity), openedAtMs = ts.toDouble())
        }

    fun buildSectorPositions(cur: TradingUiState): List<SectorClusterPosition> =
        cur.positions.mapNotNull { p ->
            if (!p.quantity.isFinite() || abs(p.quantity) <= 1e-6) return@mapNotNull null
            val sym = cleanToken(p.symbol)
            if (sym.isEmpty()) return@mapNotNull null
            val rawNotional = abs(p.marketValue)
            if (!rawNotional.isFinite() || rawNotional <= 0.0) null
            else SectorClusterPosition(cluster = classifyCluster(sym), notionalUsd = rawNotional)
        }

    fun buildBetaPositions(cur: TradingUiState): List<DirectionalBetaPosition> =
        cur.positions.mapNotNull { p ->
            if (!p.quantity.isFinite() || abs(p.quantity) <= 1e-6) return@mapNotNull null
            val sym = cleanToken(p.symbol)
            if (sym.isEmpty()) return@mapNotNull null
            val rawNotional = abs(p.marketValue)
            if (!rawNotional.isFinite() || rawNotional <= 0.0) return@mapNotNull null
            DirectionalBetaPosition(notionalUsd = rawNotional, side = normalizeSide(p.side, p.quantity), beta = resolveBeta(classifyCluster(sym)))
        }

    fun buildExposurePositions(cur: TradingUiState): List<PortfolioExposurePosition> =
        cur.positions.mapNotNull {
            if (!it.quantity.isFinite() || abs(it.quantity) <= 1e-6) null
            else {
                val sym = cleanToken(it.symbol)
                if (sym.isEmpty()) null
                else {
                    val nv = abs(it.marketValue)
                    if (!nv.isFinite() || nv <= 0.0) null
                    else PortfolioExposurePosition(
                        symbol = sym,
                        side = normalizeSide(it.side, it.quantity),
                        notionalUsd = nv,
                    )
                }
            }
        }

    fun buildBaselineAtrs(cur: TradingUiState): List<Double> = buildList {
        if (cur.bars.size >= 4) {
            val endExclusive = cur.bars.size - 1
            val startIdx = maxOf(1, endExclusive - 14)
            for (i in startIdx until endExclusive) {
                val prevC = cur.bars[i - 1].close
                val b = cur.bars[i]
                if (prevC.isFinite() && prevC > 0.0 && b.high.isFinite() && b.low.isFinite() && b.high > 0.0 && b.low > 0.0 && b.high >= b.low) {
                    val tr = maxOf(b.high - b.low, abs(b.high - prevC), abs(b.low - prevC))
                    if (tr.isFinite() && tr > 0.0) add(tr)
                }
            }
        }
    }

    fun sumGrossNotionalUsd(cur: TradingUiState): Double = cur.positions.fold(0.0) { acc, p ->
        if (!p.quantity.isFinite() || abs(p.quantity) <= 1e-6 || cleanToken(p.symbol).isEmpty()) acc
        else {
            val mv = abs(p.marketValue).takeIf { it.isFinite() && it > 0.0 } ?: 0.0
            val next = acc + mv
            if (next.isFinite()) next else Double.MAX_VALUE
        }
    }
}
