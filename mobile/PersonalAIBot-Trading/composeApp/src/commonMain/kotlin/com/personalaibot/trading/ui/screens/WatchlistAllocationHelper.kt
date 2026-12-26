package com.personalaibot.trading.ui.screens

import com.personalaibot.trading.i18n.AppLang
import com.personalaibot.trading.model.PositionItem
import com.personalaibot.trading.model.WatchlistItem
import kotlin.math.abs
import kotlin.math.round

enum class AllocationBucket {
    CRYPTO,
    FX,
    METALS,
    US,
}

enum class AllocationSourceMode {
    POSITIONS,
    PINNED,
    EMPTY,
}

data class AllocationSlice(
    val bucket: AllocationBucket,
    val count: Int,
    val notionalUsd: Double,
    val sharePct: Double,
)

data class AllocationSummary(
    val mode: AllocationSourceMode,
    val totalCount: Int,
    val totalNotionalUsd: Double,
    val slices: List<AllocationSlice>,
    val dominantBucket: AllocationBucket?,
    val dominantSharePct: Double,
    val isConcentrated: Boolean,
)

/**
 * Pure KMP asset-class exposure summary across live open positions (notional-weighted)
 * with fallback to pinned watchlist symbols (count-weighted). Flags >=60% concentration.
 * Zero new fields added to `Strings`.
 */
object WatchlistAllocationHelper {
    const val CONCENTRATION_WARN_PCT: Double = 60.0

    private val FX_CODES = setOf("EUR", "USD", "GBP", "JPY", "AUD", "CAD", "CHF", "NZD", "SGD", "HKD")

    fun classifyBucket(
        symbol: String,
        exchange: String = "",
        assetClass: String = "",
        feedMode: String = "",
    ): AllocationBucket {
        val sym = symbol.trim().uppercase()
        val bare = if (sym.contains(':')) sym.substringAfterLast(':').trim() else sym
        val exch = exchange.trim().uppercase()
        val cls = assetClass.trim().lowercase()
        val feed = feedMode.trim().lowercase()

        if (
            cls in setOf("metal", "metals", "commodity", "commodities") ||
            exch == "COMEX" ||
            bare.startsWith("XAU") ||
            bare.startsWith("XAG") ||
            bare.startsWith("XPT") ||
            bare.startsWith("XPD") ||
            bare == "GOLD" ||
            bare == "SILVER"
        ) {
            return AllocationBucket.METALS
        }
        if (
            cls == "crypto" ||
            feed == "crypto" ||
            exch == "BINANCE" ||
            bare.endsWith("USDT") ||
            bare.endsWith("USDC") ||
            bare.endsWith("BUSD") ||
            bare in setOf("BTC", "ETH", "SOL", "BNB", "XRP", "DOGE")
        ) {
            return AllocationBucket.CRYPTO
        }
        if (
            cls in setOf("forex", "fx") ||
            exch in setOf("OANDA", "FX", "FX_IDC", "FOREXCOM") ||
            sym.startsWith("FX:") ||
            sym.startsWith("OANDA:") ||
            (bare.length == 6 && bare.substring(0, 3) in FX_CODES && bare.substring(3, 6) in FX_CODES)
        ) {
            return AllocationBucket.FX
        }
        return AllocationBucket.US
    }

    fun summarize(
        positions: List<PositionItem>,
        watchlist: List<WatchlistItem>,
        concentrationWarnPct: Double = CONCENTRATION_WARN_PCT,
    ): AllocationSummary {
        val threshold = if (concentrationWarnPct.isFinite() && concentrationWarnPct in 1.0..100.0) {
            concentrationWarnPct
        } else {
            CONCENTRATION_WARN_PCT
        }

        val wlByBare = HashMap<String, WatchlistItem>()
        for (item in watchlist) {
            val bare = item.symbol.trim().uppercase().substringAfterLast(':')
            if (bare.isNotEmpty() && !wlByBare.containsKey(bare)) {
                wlByBare[bare] = item
            }
        }

        // 1. Live non-dust open positions (notional-weighted)
        val livePositions = positions.mapNotNull { pos ->
            val qty = abs(pos.quantity)
            if (!qty.isFinite() || qty <= 1e-6) return@mapNotNull null
            val px = when {
                pos.currentPrice.isFinite() && pos.currentPrice > 0.0 -> pos.currentPrice
                pos.averageEntryPrice.isFinite() && pos.averageEntryPrice > 0.0 -> pos.averageEntryPrice
                else -> return@mapNotNull null
            }
            val notional = qty * px
            if (!notional.isFinite() || notional <= 0.0) return@mapNotNull null
            val bare = pos.symbol.trim().uppercase().substringAfterLast(':')
            val meta = wlByBare[bare]
            val bucket = classifyBucket(
                symbol = pos.symbol,
                exchange = meta?.exchange.orEmpty(),
                assetClass = meta?.assetClass.orEmpty(),
                feedMode = meta?.feedMode.orEmpty(),
            )
            bucket to notional
        }

        if (livePositions.isNotEmpty()) {
            val totalNotional = livePositions.sumOf { it.second }
            val counts = HashMap<AllocationBucket, Int>()
            val notionals = HashMap<AllocationBucket, Double>()
            for ((bucket, notional) in livePositions) {
                counts[bucket] = (counts[bucket] ?: 0) + 1
                notionals[bucket] = (notionals[bucket] ?: 0.0) + notional
            }
            val slices = notionals.entries.map { (bucket, notional) ->
                AllocationSlice(
                    bucket = bucket,
                    count = counts[bucket] ?: 0,
                    notionalUsd = notional,
                    sharePct = if (totalNotional > 0.0) (notional / totalNotional) * 100.0 else 0.0,
                )
            }.sortedWith(compareByDescending<AllocationSlice> { it.notionalUsd }.thenBy { it.bucket.ordinal })
            val dom = slices.first()
            return AllocationSummary(
                mode = AllocationSourceMode.POSITIONS,
                totalCount = livePositions.size,
                totalNotionalUsd = totalNotional,
                slices = slices,
                dominantBucket = dom.bucket,
                dominantSharePct = dom.sharePct,
                isConcentrated = dom.sharePct >= threshold,
            )
        }

        // 2. Fallback: pinned watchlist symbols (count-weighted)
        val pinned = watchlist.filter { it.pinned }
        if (pinned.isNotEmpty()) {
            val counts = HashMap<AllocationBucket, Int>()
            for (item in pinned) {
                val bucket = classifyBucket(
                    symbol = item.symbol,
                    exchange = item.exchange,
                    assetClass = item.assetClass,
                    feedMode = item.feedMode,
                )
                counts[bucket] = (counts[bucket] ?: 0) + 1
            }
            val total = pinned.size.toDouble()
            val slices = counts.entries.map { (bucket, count) ->
                AllocationSlice(
                    bucket = bucket,
                    count = count,
                    notionalUsd = 0.0,
                    sharePct = (count / total) * 100.0,
                )
            }.sortedWith(compareByDescending<AllocationSlice> { it.count }.thenBy { it.bucket.ordinal })
            val dom = slices.first()
            return AllocationSummary(
                mode = AllocationSourceMode.PINNED,
                totalCount = pinned.size,
                totalNotionalUsd = 0.0,
                slices = slices,
                dominantBucket = dom.bucket,
                dominantSharePct = dom.sharePct,
                isConcentrated = pinned.size >= 2 && dom.sharePct >= threshold,
            )
        }

        return AllocationSummary(
            mode = AllocationSourceMode.EMPTY,
            totalCount = 0,
            totalNotionalUsd = 0.0,
            slices = emptyList(),
            dominantBucket = null,
            dominantSharePct = 0.0,
            isConcentrated = false,
        )
    }

    fun bucketShortLabel(bucket: AllocationBucket, lang: AppLang): String = when (bucket) {
        AllocationBucket.CRYPTO -> when (lang) {
            AppLang.TH -> "คริปโต"
            AppLang.EN -> "Crypto"
            AppLang.ZH -> "加密"
            AppLang.VI -> "Crypto"
            AppLang.ID -> "Kripto"
        }
        AllocationBucket.FX -> "FX"
        AllocationBucket.METALS -> when (lang) {
            AppLang.TH -> "ทอง/โลหะ"
            AppLang.EN -> "Metals"
            AppLang.ZH -> "贵金属"
            AppLang.VI -> "Kim loại"
            AppLang.ID -> "Logam"
        }
        AllocationBucket.US -> when (lang) {
            AppLang.TH -> "หุ้นสหรัฐ"
            AppLang.EN -> "US"
            AppLang.ZH -> "美股"
            AppLang.VI -> "Cổ phiếu"
            AppLang.ID -> "Saham"
        }
    }

    fun headerLabel(summary: AllocationSummary, lang: AppLang): String = when (summary.mode) {
        AllocationSourceMode.POSITIONS -> when (lang) {
            AppLang.TH -> "สัดส่วนพอร์ต"
            AppLang.EN -> "Exposure"
            AppLang.ZH -> "仓位分布"
            AppLang.VI -> "Tỷ trọng"
            AppLang.ID -> "Eksposur"
        }
        AllocationSourceMode.PINNED -> when (lang) {
            AppLang.TH -> "ที่ปักหมุด"
            AppLang.EN -> "Pinned Mix"
            AppLang.ZH -> "置顶分布"
            AppLang.VI -> "Ghim"
            AppLang.ID -> "Sematkan"
        }
        AllocationSourceMode.EMPTY -> ""
    }

    fun concentrationBadge(lang: AppLang): String = when (lang) {
        AppLang.TH -> "กระจุก ≥60%"
        AppLang.EN -> "HIGH ≥60%"
        AppLang.ZH -> "集中 ≥60%"
        AppLang.VI -> "CAO ≥60%"
        AppLang.ID -> "TINGGI ≥60%"
    }

    fun chipLabel(slice: AllocationSlice, lang: AppLang): String {
        val pct = round(slice.sharePct.coerceIn(0.0, 100.0)).toInt()
        return "${bucketShortLabel(slice.bucket, lang)} $pct%"
    }
}
