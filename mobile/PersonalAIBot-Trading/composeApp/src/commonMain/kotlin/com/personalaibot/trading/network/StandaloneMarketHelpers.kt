package com.personalaibot.trading.network

import com.personalaibot.trading.model.MarketBar
import kotlin.math.roundToInt

/**
 * Pure bar sanitization & timeframe aggregation helpers shared by Binance/Yahoo feeds
 * and unit-tested directly in `commonTest`.
 * Extracted from [StandaloneMarketClient] (Wave 88, Cycle 503).
 */
data class BarContinuityGap(
    val fromTime: Long,
    val toTime: Long,
    val missingBars: Int,
    val deltaMs: Long,
)

data class BarContinuityReport(
    val totalBars: Int,
    val expectedIntervalMs: Long,
    val gapCount: Int,
    val totalMissingBars: Int,
    val maxGapBars: Int,
    val continuityRatio: Double,
    val gaps: List<BarContinuityGap>,
)

object MarketBarNormalizer {
    private const val MAX_EPOCH_MS = 8_640_000_000_000_000L

    fun sanitize(bars: List<MarketBar>): List<MarketBar> {
        if (bars.isEmpty()) return emptyList()
        val byTime = linkedMapOf<Long, MarketBar>()
        for (b in bars) {
            if (
                b.time <= 0L ||
                b.time > MAX_EPOCH_MS ||
                !b.open.isFinite() ||
                !b.high.isFinite() ||
                !b.low.isFinite() ||
                !b.close.isFinite() ||
                b.open <= 0.0 ||
                b.high <= 0.0 ||
                b.low <= 0.0 ||
                b.close <= 0.0 ||
                b.high < b.low
            ) {
                continue
            }
            byTime[b.time] = MarketBar(
                time = b.time,
                open = b.open,
                high = maxOf(b.high, b.open, b.close),
                low = minOf(b.low, b.open, b.close),
                close = b.close,
                volume = if (b.volume.isFinite() && b.volume > 0.0) b.volume else 0.0,
            )
        }
        return byTime.values.sortedBy { it.time }
    }

    fun aggregateToTimeframe(bars: List<MarketBar>, bucketMs: Long): List<MarketBar> {
        val clean = sanitize(bars)
        if (clean.isEmpty() || bucketMs <= 0L) return clean
        val grouped = linkedMapOf<Long, MutableList<MarketBar>>()
        for (b in clean) {
            val bucketTime = (b.time / bucketMs) * bucketMs
            grouped.getOrPut(bucketTime) { mutableListOf() }.add(b)
        }
        return grouped.entries
            .sortedBy { it.key }
            .map { (bucketTime, group) ->
                val first = group.first()
                var high = first.high
                var low = first.low
                var rawVol = 0.0
                for (g in group) {
                    if (g.high > high) high = g.high
                    if (g.low < low) low = g.low
                    rawVol += g.volume
                }
                MarketBar(
                    time = bucketTime,
                    open = first.open,
                    high = high,
                    low = low,
                    close = group.last().close,
                    volume = if (rawVol.isFinite() && rawVol > 0.0) rawVol else 0.0,
                )
            }
    }

    /**
     * Cross-source history stitch helper for pagination & failover:
     * sanitizes both slices, deduplicates by timestamp (preferring [existing] live bars
     * over [older] backfilled bars), returns strictly ascending monotonic order, and
     * caps at [maxBars] keeping the most recent candles.
     */
    fun stitchOlderBars(
        existing: List<MarketBar>,
        older: List<MarketBar>,
        maxBars: Int = 3_000,
    ): List<MarketBar> {
        val cleanOlder = sanitize(older)
        val cleanExisting = sanitize(existing)
        if (cleanOlder.isEmpty() && cleanExisting.isEmpty()) return emptyList()
        val merged = linkedMapOf<Long, MarketBar>()
        for (bar in cleanOlder) merged[bar.time] = bar
        for (bar in cleanExisting) merged[bar.time] = bar // prefer newer/existing on collision
        val sorted = merged.values.sortedBy { it.time }
        return if (maxBars > 0 && sorted.size > maxBars) sorted.takeLast(maxBars) else sorted
    }

    /**
     * Pure non-mutating Multi-TF bar continuity & gap-detection audit helper
     * (exact parity with Web `detectMarketBarGaps`).
     */
    fun detectBarGaps(
        bars: List<MarketBar>,
        expectedIntervalMs: Long,
        maxGapMultiplier: Double = 1.5,
        maxGapsReturned: Int = 20,
    ): BarContinuityReport {
        val clean = sanitize(bars)
        if (clean.size <= 1 || expectedIntervalMs <= 0L) {
            return BarContinuityReport(
                totalBars = clean.size,
                expectedIntervalMs = maxOf(0L, expectedIntervalMs),
                gapCount = 0,
                totalMissingBars = 0,
                maxGapBars = 0,
                continuityRatio = 1.0,
                gaps = emptyList(),
            )
        }
        val safeMult = if (maxGapMultiplier.isFinite()) maxOf(1.01, maxGapMultiplier) else 1.5
        val safeMaxGaps = maxOf(0, maxGapsReturned)
        val threshold = expectedIntervalMs * safeMult
        var gapCount = 0
        var totalMissingBars = 0L
        var maxGapBars = 0
        val gaps = mutableListOf<BarContinuityGap>()
        for (i in 1 until clean.size) {
            val prev = clean[i - 1]
            val curr = clean[i]
            val deltaMs = curr.time - prev.time
            if (deltaMs.toDouble() > threshold) {
                val rawRatio = (deltaMs.toDouble() / expectedIntervalMs.toDouble()) - 1.0
                val missingBars = if (rawRatio.isFinite()) rawRatio.coerceIn(1.0, 1_000_000.0).roundToInt() else 1
                gapCount++
                totalMissingBars += missingBars.toLong()
                if (missingBars > maxGapBars) maxGapBars = missingBars
                if (gaps.size < safeMaxGaps) {
                    gaps += BarContinuityGap(
                        fromTime = prev.time,
                        toTime = curr.time,
                        missingBars = missingBars,
                        deltaMs = deltaMs,
                    )
                }
            }
        }
        val cappedTotalMissing = totalMissingBars.coerceAtMost(Int.MAX_VALUE.toLong()).toInt()
        val denom = clean.size.toLong() + totalMissingBars
        val ratio = if (denom > 0L) ((clean.size.toDouble() / denom.toDouble()) * 10_000.0).roundToInt() / 10_000.0 else 1.0
        return BarContinuityReport(
            totalBars = clean.size,
            expectedIntervalMs = expectedIntervalMs,
            gapCount = gapCount,
            totalMissingBars = cappedTotalMissing,
            maxGapBars = maxGapBars,
            continuityRatio = ratio,
            gaps = gaps,
        )
    }

    const val MAX_BAR_DEPTH = 3_000

    internal val HIDDEN_TF_CHARS_RE = Regex("[\\u200B-\\u200F\\u202A-\\u202E\\u2060-\\u206F\\uFEFF]")

    fun timeframeToIntervalMs(timeframe: String): Long = when (HIDDEN_TF_CHARS_RE.replace(timeframe, "").trim().lowercase()) {
        "1m" -> 60_000L
        "3m" -> 3 * 60_000L
        "5m" -> 5 * 60_000L
        "15m" -> 15 * 60_000L
        "30m" -> 30 * 60_000L
        "1h" -> 60 * 60_000L
        "2h" -> 2 * 60 * 60_000L
        "4h" -> 4 * 60 * 60_000L
        "1d" -> 24 * 60 * 60_000L
        "1w" -> 7 * 24 * 60 * 60_000L
        else -> 15 * 60_000L
    }

    /**
     * Non-mutating depth guard + Multi-TF continuity audit for live provider failover.
     * Sanitizes invalid records, caps depth to `[1, MAX_BAR_DEPTH]` keeping newest candles,
     * and returns the exact gap report without altering live prices.
     */
    fun auditBarSeries(
        bars: List<MarketBar>,
        timeframe: String,
        maxDepth: Int = MAX_BAR_DEPTH,
    ): Pair<List<MarketBar>, BarContinuityReport> {
        val safeCap = maxDepth.coerceIn(1, MAX_BAR_DEPTH)
        val clean = sanitize(bars)
        val bounded = if (clean.size > safeCap) clean.takeLast(safeCap) else clean
        val report = detectBarGaps(bounded, timeframeToIntervalMs(timeframe))
        return bounded to report
    }
}

/**
 * Pure Gemini Free-Tier model sanitization, task-tier classification, and routing cascades
 * extracted from [StandaloneMarketClient] (Wave 88, Cycle 503).
 */
internal object GeminiRoutingConfig {
    val CASCADE_PULSE_SIMPLE = listOf(
        "gemini-3.5-flash-lite", // 15 RPM · 250K TPM · 500 RPD
        "gemini-3.1-flash-lite", // 15 RPM · 250K TPM · 500 RPD
        "gemini-4-live",         //  ∞ RPM ·  65K TPM ·   ∞ RPD
        "gemma-4-31b-it",        // 30 RPM ·  16K TPM · 14.4K RPD
        "gemma-4-26b-a4b-it",    // 30 RPM ·  16K TPM · 14.4K RPD
    )

    val CASCADE_LIVE_STANDARD = listOf(
        "gemini-4-live",         //  ∞ RPM ·  65K TPM ·   ∞ RPD (Primary Unlimited Live)
        "gemini-3.5-flash-lite", // 15 RPM · 250K TPM · 500 RPD
        "gemini-3.1-flash-lite", // 15 RPM · 250K TPM · 500 RPD
        "gemma-4-31b-it",        // 30 RPM ·  16K TPM · 14.4K RPD
        "gemma-4-26b-a4b-it",    // 30 RPM ·  16K TPM · 14.4K RPD
        "gemini-helium",         //  5 RPM · 250K TPM ·  20 RPD
        "gemini-4-hydrogen",     //  5 RPM · 250K TPM ·  20 RPD
        "gemini-live-1",         //  5 RPM ·  65K TPM ·  20 RPD (Last Resort Live)
    )

    val CASCADE_DEEP_QUANT = listOf(
        "gemini-3.5-flash-lite", // 15 RPM · 250K TPM · 500 RPD (Fast & zero 503 congestion)
        "gemini-3.1-flash-lite", // 15 RPM · 250K TPM · 500 RPD
        "gemini-4-live",         //  ∞ RPM ·  65K TPM ·   ∞ RPD
        "gemini-helium",         //  5 RPM · 250K TPM ·  20 RPD
        "gemini-4-hydrogen",     //  5 RPM · 250K TPM ·  20 RPD
        "gemma-4-31b-it",        // 30 RPM ·  16K TPM · 14.4K RPD
        "gemma-4-26b-a4b-it",    // 30 RPM ·  16K TPM · 14.4K RPD
        "gemini-live-1",         //  5 RPM ·  65K TPM ·  20 RPD (Last Resort Live)
    )

    fun sanitizeLiveModel(raw: String): String = when (MarketBarNormalizer.HIDDEN_TF_CHARS_RE.replace(raw, "").trim()) {
        "gemini-4-live" -> "gemini-4-live"
        "gemini-live-1" -> "gemini-live-1"
        "gemini-3.5-flash-lite" -> "gemini-3.5-flash-lite"
        "gemini-3.1-flash-lite" -> "gemini-3.1-flash-lite"
        "gemini-helium" -> "gemini-helium"
        "gemini-4-hydrogen" -> "gemini-4-hydrogen"
        "gemma-4-31b-it" -> "gemma-4-31b-it"
        "gemma-4-26b-a4b-it" -> "gemma-4-26b-a4b-it"
        else -> "gemini-4-live"
    }

    fun isLiveWsModel(model: String): Boolean = model == "gemini-4-live" || model == "gemini-live-1"

    fun classifyTaskTier(
        prompt: String,
        isPulse: Boolean = false,
        isConsolidation: Boolean = false,
    ): StandaloneMarketClient.GeminiTaskTier {
        if (isPulse) return StandaloneMarketClient.GeminiTaskTier.PULSE_SIMPLE
        if (isConsolidation) return StandaloneMarketClient.GeminiTaskTier.DEEP_QUANT
        val p = prompt.trim()
        val lower = p.lowercase()
        val deepKeywords = listOf(
            "360", "smc", "order block", "fvg", "liquidity", "แผนเทรด", "กลยุทธ์", "วิเคราะห์เชิงปริมาณ",
            "ict", "entry", "stop loss", "take profit", "4-agent", "โครงสร้าง", "สภาพคล่อง", "sleep",
        )
        if (deepKeywords.any { lower.contains(it) } || p.length >= 140) {
            return StandaloneMarketClient.GeminiTaskTier.DEEP_QUANT
        }
        if (p.length <= 24) return StandaloneMarketClient.GeminiTaskTier.PULSE_SIMPLE
        return StandaloneMarketClient.GeminiTaskTier.LIVE_STANDARD
    }

    private val CRYPTO_USD_SET = setOf("BTCUSD", "ETHUSD", "SOLUSD", "BNBUSD", "XRPUSD", "BTC-USD", "ETH-USD", "SOL-USD")

    private val WS_RE = Regex("\\s+")

    fun normalizeCanonicalSymbol(raw: String): String {
        val clean = MarketBarNormalizer.HIDDEN_TF_CHARS_RE.replace(raw, "")
            .trim()
            .uppercase()
            .replace(WS_RE, "")
            .trimStart(':')
        if (clean.isEmpty()) return ""
        val colonIdx = clean.indexOf(':')
        return if (colonIdx > 0) {
            "${clean.substring(0, colonIdx)}:${clean.substring(colonIdx + 1).replace("/", "")}"
        } else {
            clean.replace("/", "")
        }
    }

    fun isCryptoSymbol(upper: String, bare: String = upper.substringAfter(":")): Boolean {
        val normUpper = normalizeCanonicalSymbol(upper)
        val normBare = normalizeCanonicalSymbol(bare).replace("-", "")
        return normUpper.startsWith("BINANCE:") || normBare.endsWith("USDT") || normBare in CRYPTO_USD_SET
    }

    fun toBinanceSymbol(bare: String): String =
        normalizeCanonicalSymbol(bare).replace("-", "").let {
            if (it.isEmpty()) "" else if (it.endsWith("USDT")) it else if (it.endsWith("USD")) "${it}T" else "${it}USDT"
        }
}
