package com.personalaibot.trading.indicators

import com.personalaibot.trading.model.MarketBar
import kotlin.math.max
import kotlin.math.min

/**
 * Full LuxAlgo Library & Verified On-Device Technical Indicator Engine (24 native studies + Custom `.pine` scripts).
 */
object IndicatorEngine {

    val catalog: List<IndicatorDefinition> = BuiltInIndicatorCatalog.definitions + VelaClassicCatalog.definitions

    data class IndicatorCacheKey(
        val symbol: String,
        val timeframe: String,
        val barCount: Int,
        val firstBarTime: Long,
        val lastBarTime: Long,
        val lastBarClose: Double,
        val lastBarHigh: Double,
        val lastBarLow: Double,
        val lastBarVolume: Double,
        val activeIdsKey: String,
        val customScriptsHash: Int,
    )

    data class IndicatorCacheStats(
        val size: Int,
        val hits: Long,
        val misses: Long,
    )

    private const val MAX_BUNDLE_CACHE_ENTRIES = 12
    private val bundleCache = mutableListOf<Pair<IndicatorCacheKey, ChartIndicatorBundle>>()
    private var bundleCacheHits: Long = 0L
    private var bundleCacheMisses: Long = 0L

    fun buildCacheKey(
        symbol: String,
        timeframe: String,
        bars: List<MarketBar>,
        activeIds: Set<String>,
        customPineScripts: List<CustomPineScript> = emptyList(),
    ): IndicatorCacheKey {
        val first = bars.firstOrNull()
        val last = bars.lastOrNull()
        val sortedIds = if (activeIds.isEmpty()) "" else activeIds.sorted().joinToString(",")
        var scriptsHash = 1
        val activeScripts = customPineScripts.filter { it.id in activeIds }.sortedBy { it.id }
        for (s in activeScripts) {
            scriptsHash = 31 * scriptsHash + s.id.hashCode()
            scriptsHash = 31 * scriptsHash + s.source.hashCode()
            scriptsHash = 31 * scriptsHash + s.overlay.hashCode()
        }
        return IndicatorCacheKey(
            symbol = symbol.trim().uppercase(),
            timeframe = timeframe.trim().lowercase(),
            barCount = bars.size,
            firstBarTime = first?.time ?: 0L,
            lastBarTime = last?.time ?: 0L,
            lastBarClose = last?.close ?: 0.0,
            lastBarHigh = last?.high ?: 0.0,
            lastBarLow = last?.low ?: 0.0,
            lastBarVolume = last?.volume ?: 0.0,
            activeIdsKey = sortedIds,
            customScriptsHash = scriptsHash,
        )
    }

    /**
     * Pure KMP LRU-memoized wrapper around `computeBundle`.
     * Prevents recomputing heavy overlays (SMC V15.6, Ichimoku, VPVR, Bollinger) across
     * pan/zoom/crosshair gestures, screen navigation, and recent symbol/timeframe switches.
     */
    fun computeBundleCached(
        symbol: String,
        timeframe: String,
        bars: List<MarketBar>,
        activeIds: Set<String>,
        customPineScripts: List<CustomPineScript> = emptyList(),
    ): ChartIndicatorBundle {
        if (bars.size < 5 || activeIds.isEmpty()) return ChartIndicatorBundle()
        val key = buildCacheKey(symbol, timeframe, bars, activeIds, customPineScripts)
        val hitIdx = bundleCache.indexOfFirst { it.first == key }
        if (hitIdx >= 0) {
            bundleCacheHits += 1L
            val entry = bundleCache.removeAt(hitIdx)
            bundleCache.add(entry)
            return entry.second
        }
        bundleCacheMisses += 1L
        val computed = computeBundle(bars, activeIds, customPineScripts)
        bundleCache.add(key to computed)
        if (bundleCache.size > MAX_BUNDLE_CACHE_ENTRIES) {
            bundleCache.removeAt(0)
        }
        return computed
    }

    fun clearBundleCache() {
        bundleCache.clear()
        bundleCacheHits = 0L
        bundleCacheMisses = 0L
    }

    fun bundleCacheStats(): IndicatorCacheStats = IndicatorCacheStats(
        size = bundleCache.size,
        hits = bundleCacheHits,
        misses = bundleCacheMisses,
    )

    private fun sanitizeBarsForIndicators(rawBars: List<MarketBar>): List<MarketBar> {
        var needsClean = false
        for (i in rawBars.indices) {
            val b = rawBars[i]
            if (
                !b.open.isFinite() ||
                !b.high.isFinite() ||
                !b.low.isFinite() ||
                !b.close.isFinite() ||
                !b.volume.isFinite() ||
                b.high < b.low ||
                b.volume < 0.0
            ) {
                needsClean = true
                break
            }
        }
        if (!needsClean) return rawBars

        val firstFiniteClose = rawBars.firstOrNull { it.close.isFinite() }?.close
            ?: rawBars.firstOrNull { it.open.isFinite() }?.open
            ?: return emptyList()
        var lastClose = firstFiniteClose
        val out = ArrayList<MarketBar>(rawBars.size)
        for (i in rawBars.indices) {
            val b = rawBars[i]
            val c = if (b.close.isFinite()) b.close else lastClose
            val o = if (b.open.isFinite()) b.open else c
            val rawH = if (b.high.isFinite()) b.high else max(o, c)
            val rawL = if (b.low.isFinite()) b.low else min(o, c)
            val h = max(max(o, c), max(rawH, rawL))
            val l = min(min(o, c), min(rawH, rawL))
            val v = if (b.volume.isFinite() && b.volume >= 0.0) b.volume else 0.0
            lastClose = c
            out.add(MarketBar(time = b.time, open = o, high = h, low = l, close = c, volume = v))
        }
        return out
    }

    fun computeBundle(
        rawBars: List<MarketBar>,
        activeIds: Set<String>,
        customPineScripts: List<CustomPineScript> = emptyList(),
    ): ChartIndicatorBundle {
        if (rawBars.size < 5 || activeIds.isEmpty()) return ChartIndicatorBundle()
        val bars = sanitizeBarsForIndicators(rawBars)
        if (bars.size < 5) return ChartIndicatorBundle()

        val n = bars.size
        val closes = ArrayList<Double>(n)
        val highs = ArrayList<Double>(n)
        val lows = ArrayList<Double>(n)
        for (i in 0 until n) {
            val b = bars[i]
            closes.add(b.close)
            highs.add(b.high)
            lows.add(b.low)
        }

        val lines = mutableListOf<OverlayLineSeries>()
        val bands = mutableListOf<OverlayBandFill>()
        val boxes = mutableListOf<OverlayBoxZone>()
        val hLines = mutableListOf<OverlayHLine>()
        val markers = mutableListOf<OverlayMarker>()
        var vpvrBuckets: List<VpvrBucket> = emptyList()
        val subPanes = mutableListOf<SubPaneModel>()
        val legend = mutableListOf<Pair<String, Long>>()

        if ("ema-20-50" in activeIds) {
            lines += OverlayLineSeries("ema20", "EMA 20", IndicatorMath.ema(closes, 20), 0xFF38BDF8, 1.6f)
            lines += OverlayLineSeries("ema50", "EMA 50", IndicatorMath.ema(closes, 50), 0xFFF59E0B, 1.5f)
            legend += "EMA 20/50" to 0xFF38BDF8
        }
        if ("ema-200" in activeIds) {
            lines += OverlayLineSeries("ema200", "EMA 200", IndicatorMath.ema(closes, min(200, max(20, bars.size - 1))), 0xFFEAB308, 1.9f)
            legend += "EMA 200" to 0xFFEAB308
        }
        if ("sma-50-200" in activeIds) {
            lines += OverlayLineSeries("sma50", "SMA 50", IndicatorMath.sma(closes, 50), 0xFFF97316, 1.5f)
            lines += OverlayLineSeries("sma200", "SMA 200", IndicatorMath.sma(closes, min(200, max(20, bars.size - 1))), 0xFFEC4899, 1.6f)
            legend += "SMA 50/200" to 0xFFF97316
        }
        if ("bollinger-bands" in activeIds) {
            val (basis, up, lo) = IndicatorMath.bollinger(closes, 20, 2.0)
            lines += OverlayLineSeries("bb-basis", "BB Basis", basis, 0xFFF59E0B, 1.2f, dashed = true)
            lines += OverlayLineSeries("bb-up", "BB Upper", up, 0xFF3B82F6, 1.3f)
            lines += OverlayLineSeries("bb-lo", "BB Lower", lo, 0xFF3B82F6, 1.3f)
            bands += OverlayBandFill("bb-fill", up, lo, 0x1F3B82F6L)
            legend += "BB(20,2)" to 0xFF3B82F6
        }
        if ("supertrend" in activeIds) {
            val (up, dn) = IndicatorMath.supertrend(bars, 10, 3.0)
            lines += OverlayLineSeries("st-up", "ST Bull", up, 0xFF00D69F, 2.0f)
            lines += OverlayLineSeries("st-dn", "ST Bear", dn, 0xFFFF5252, 2.0f)
            legend += "SuperTrend" to 0xFF00D69F
        }
        if ("vwap" in activeIds) {
            val (mid, up, lo) = IndicatorMath.vwap(bars)
            lines += OverlayLineSeries("vwap-mid", "VWAP", mid, 0xFF22D3EE, 1.8f)
            lines += OverlayLineSeries("vwap-up", "VWAP +1σ", up, 0x88FF5252, 1.0f, dashed = true)
            lines += OverlayLineSeries("vwap-lo", "VWAP -1σ", lo, 0x8800D69F, 1.0f, dashed = true)
            bands += OverlayBandFill("vwap-fill", up, lo, 0x1422D3EEL)
            legend += "VWAP" to 0xFF22D3EE
        }
        if ("parabolic-sar" in activeIds) {
            val sar = IndicatorMath.parabolicSar(bars, 0.02, 0.02, 0.2)
            val cols = sar.mapIndexed { i, v ->
                if (v == null) null else if (v < bars[i].close) 0xFF00D69F else 0xFFFF5252
            }
            lines += OverlayLineSeries("psar", "PSAR", sar, 0xFFF59E0B, isDots = true, perBarColors = cols)
            legend += "PSAR" to 0xFFF59E0B
        }
        if ("donchian" in activeIds) {
            val up = IndicatorMath.highest(highs, 20)
            val lo = IndicatorMath.lowest(lows, 20)
            val mid = List(bars.size) { i ->
                val u = up[i]; val l = lo[i]
                if (u != null && l != null) (u + l) / 2.0 else null
            }
            lines += OverlayLineSeries("dc-up", "DC Upper", up, 0xFFFF5252, 1.3f)
            lines += OverlayLineSeries("dc-mid", "DC Mid", mid, 0xFF94A3B8, 1.0f, dashed = true)
            lines += OverlayLineSeries("dc-lo", "DC Lower", lo, 0xFF00D69F, 1.3f)
            bands += OverlayBandFill("dc-fill", up, lo, 0x146366F1L)
            legend += "DC(20)" to 0xFF6366F1
        }
        if ("keltner" in activeIds) {
            val basis = IndicatorMath.ema(closes, 20)
            val a = IndicatorMath.atr(bars, 10)
            val up = List(bars.size) { i ->
                val b = basis[i]; val r = a[i]
                if (b != null && r != null) b + 2.0 * r else null
            }
            val lo = List(bars.size) { i ->
                val b = basis[i]; val r = a[i]
                if (b != null && r != null) b - 2.0 * r else null
            }
            lines += OverlayLineSeries("kc-basis", "KC Basis", basis, 0xFFA855F7, 1.2f, dashed = true)
            lines += OverlayLineSeries("kc-up", "KC Upper", up, 0xFFC084FC, 1.3f)
            lines += OverlayLineSeries("kc-lo", "KC Lower", lo, 0xFFC084FC, 1.3f)
            bands += OverlayBandFill("kc-fill", up, lo, 0x16A855F7L)
            legend += "KC(20,2)" to 0xFFA855F7
        }
        if ("ichimoku" in activeIds) {
            val h9 = IndicatorMath.highest(highs, 9)
            val l9 = IndicatorMath.lowest(lows, 9)
            val tenkan = List(bars.size) { i -> if (h9[i] != null && l9[i] != null) (h9[i]!! + l9[i]!!) / 2.0 else null }
            val h26 = IndicatorMath.highest(highs, 26)
            val l26 = IndicatorMath.lowest(lows, 26)
            val kijun = List(bars.size) { i -> if (h26[i] != null && l26[i] != null) (h26[i]!! + l26[i]!!) / 2.0 else null }
            val h52 = IndicatorMath.highest(highs, 52)
            val l52 = IndicatorMath.lowest(lows, 52)
            val spanA = List(bars.size) { i -> if (tenkan[i] != null && kijun[i] != null) (tenkan[i]!! + kijun[i]!!) / 2.0 else null }
            val spanB = List(bars.size) { i -> if (h52[i] != null && l52[i] != null) (h52[i]!! + l52[i]!!) / 2.0 else null }
            lines += OverlayLineSeries("ichi-tenkan", "Tenkan", tenkan, 0xFF38BDF8, 1.3f)
            lines += OverlayLineSeries("ichi-kijun", "Kijun", kijun, 0xFFF43F5E, 1.4f)
            lines += OverlayLineSeries("ichi-a", "Span A", spanA, 0x9910B981, 1.0f)
            lines += OverlayLineSeries("ichi-b", "Span B", spanB, 0x99F43F5E, 1.0f)
            bands += OverlayBandFill("ichi-kumo", spanA, spanB, 0x2410B981L, bearFillHex = 0x24F43F5EL)
            legend += "Ichimoku" to 0xFF14B8A6
        }
        if ("pivot-points" in activeIds) {
            computePivotPoints(bars, hLines)
            legend += "Pivots" to 0xFFFBBF24
        }
        if ("vpvr" in activeIds) {
            vpvrBuckets = computeVpvr(bars, 24)
            legend += "VPVR" to 0xFF06B6D4
        }

        // ── SMC & ICT OVERLAYS ──
        if ("smc-structure" in activeIds) {
            computeSmcStructure(bars, hLines, markers)
            legend += "BOS/CHoCH" to 0xFF00D69F
        }
        if ("smc-order-blocks" in activeIds) {
            computeSmcOrderBlocks(bars, boxes)
            legend += "Order Blocks" to 0xFF10B981
        }
        if ("smc-fvg" in activeIds) {
            computeSmcFvg(bars, boxes)
            legend += "FVG" to 0xFF8B5CF6
        }
        if ("smc-liquidity" in activeIds) {
            computeSmcLiquidity(bars, hLines, markers)
            legend += "EQH/EQL" to 0xFFF43F5E
        }
        if ("smc-pd-zones" in activeIds) {
            computeSmcPremiumDiscount(bars, boxes, hLines)
            legend += "P/D Zones" to 0xFFEC4899
        }
        if ("smc-mtf-ob-v156" in activeIds) {
            computeSmcMtfV156(bars, boxes, hLines, markers)
            legend += "SMC V15.6" to 0xFF00E5FF
        }
        if ("pa-patterns" in activeIds) {
            computePriceActionPatterns(bars, markers)
            legend += "PA/Sweep" to 0xFFF59E0B
        }

        // ── SUB-PANES (OSCILLATORS & VOLUME) ──
        if ("volume" in activeIds) {
            val volVals = bars.map { it.volume }
            val volSma = IndicatorMath.sma(volVals, 20)
            val volCols = bars.map { if (it.close >= it.open) 0xAA00D69F else 0xAAFF5252 }
            subPanes += SubPaneModel(
                indicatorId = "volume",
                title = "Volume (SMA 20)",
                series = listOf(
                    SubPaneSeries("vol-bars", "Vol", volVals, 0xFF2DD4BF, isHistogram = true, perBarColors = volCols),
                    SubPaneSeries("vol-ma", "MA 20", volSma, 0xFFF59E0B, strokeWidthDp = 1.2f),
                ),
                fixedMin = 0.0,
            )
            legend += "Vol" to 0xFF2DD4BF
        }
        if ("rsi-14" in activeIds) {
            val r = IndicatorMath.rsi(closes, 14)
            subPanes += SubPaneModel(
                indicatorId = "rsi-14",
                title = "RSI (14)",
                series = listOf(SubPaneSeries("rsi", "RSI", r, 0xFFA78BFA, strokeWidthDp = 1.7f)),
                refLevels = listOf(70.0, 50.0, 30.0),
                fixedMin = 0.0,
                fixedMax = 100.0,
            )
            legend += "RSI(14)" to 0xFFA78BFA
        }
        if ("macd" in activeIds) {
            val (line, sig, hist) = IndicatorMath.macd(closes, 12, 26, 9)
            val histCols = hist.mapIndexed { i, v ->
                if (v == null) null
                else {
                    val prev = if (i > 0) hist[i - 1] ?: 0.0 else 0.0
                    when {
                        v >= 0.0 && v >= prev -> 0xDD00D69F
                        v >= 0.0 -> 0x7700D69FL
                        v < prev -> 0xDDFF5252L
                        else -> 0x77FF5252L
                    }
                }
            }
            subPanes += SubPaneModel(
                indicatorId = "macd",
                title = "MACD (12, 26, 9)",
                series = listOf(
                    SubPaneSeries("macd-hist", "Hist", hist, 0xFF00D69F, isHistogram = true, perBarColors = histCols),
                    SubPaneSeries("macd-line", "MACD", line, 0xFF38BDF8, strokeWidthDp = 1.5f),
                    SubPaneSeries("macd-sig", "Signal", sig, 0xFFF59E0B, strokeWidthDp = 1.3f),
                ),
                refLevels = listOf(0.0),
            )
            legend += "MACD" to 0xFF38BDF8
        }
        if ("stochastic" in activeIds) {
            val (k, d) = IndicatorMath.stochastic(bars, 14, 3, 3)
            subPanes += SubPaneModel(
                indicatorId = "stochastic",
                title = "Stoch (14, 3, 3)",
                series = listOf(
                    SubPaneSeries("stoch-k", "%K", k, 0xFF38BDF8, strokeWidthDp = 1.5f),
                    SubPaneSeries("stoch-d", "%D", d, 0xFFF59E0B, strokeWidthDp = 1.3f),
                ),
                refLevels = listOf(80.0, 20.0),
                fixedMin = 0.0,
                fixedMax = 100.0,
            )
            legend += "Stoch" to 0xFFF59E0B
        }
        if ("atr-14" in activeIds) {
            val a = IndicatorMath.atr(bars, 14)
            subPanes += SubPaneModel(
                indicatorId = "atr-14",
                title = "ATR (14)",
                series = listOf(SubPaneSeries("atr", "ATR", a, 0xFFFB7185, strokeWidthDp = 1.6f)),
            )
            legend += "ATR(14)" to 0xFFFB7185
        }
        if ("adx-14" in activeIds) {
            val (adxLine, plusDi, minusDi) = IndicatorMath.adx(bars, 14, 14)
            subPanes += SubPaneModel(
                indicatorId = "adx-14",
                title = "ADX (14) +DI / −DI",
                series = listOf(
                    SubPaneSeries("adx-plus", "+DI", plusDi, 0xAA00D69F, strokeWidthDp = 1.2f),
                    SubPaneSeries("adx-minus", "-DI", minusDi, 0xAAFF5252, strokeWidthDp = 1.2f),
                    SubPaneSeries("adx-main", "ADX", adxLine, 0xFFE2E8F0, strokeWidthDp = 1.8f),
                ),
                refLevels = listOf(25.0),
                fixedMin = 0.0,
                fixedMax = 100.0,
            )
            legend += "ADX(14)" to 0xFF34D399
        }
        if ("mfi-14" in activeIds) {
            val m = IndicatorMath.mfi(bars, 14)
            subPanes += SubPaneModel(
                indicatorId = "mfi-14",
                title = "MFI (14)",
                series = listOf(SubPaneSeries("mfi", "MFI", m, 0xFF60A5FA, strokeWidthDp = 1.6f)),
                refLevels = listOf(80.0, 20.0),
                fixedMin = 0.0,
                fixedMax = 100.0,
            )
            legend += "MFI(14)" to 0xFF60A5FA
        }
        if ("obv" in activeIds) {
            val o = IndicatorMath.obv(bars)
            subPanes += SubPaneModel(
                indicatorId = "obv",
                title = "OBV",
                series = listOf(SubPaneSeries("obv", "OBV", o, 0xFF818CF8, strokeWidthDp = 1.6f)),
            )
            legend += "OBV" to 0xFF818CF8
        }

        // ── FULL VELA CLASSIC INDICATOR LIBRARY (+93 VERIFIED STUDIES -> 120 TOTAL) ──
        VelaClassicCatalog.computeInto(
            bars = bars,
            activeIds = activeIds,
            lines = lines,
            bands = bands,
            markers = markers,
            subPanes = subPanes,
            legend = legend,
        )

        // ── CUSTOM IMPORTED PINE SCRIPTS (.pine) ──
        for (script in customPineScripts) {
            if (script.id in activeIds) {
                val pineOut = OnDevicePineEngine.evaluate(script, bars)
                lines += pineOut.lines
                bands += pineOut.bands
                boxes += pineOut.boxes
                hLines += pineOut.hLines
                markers += pineOut.markers
                subPanes += pineOut.subPanes
                legend += (script.name.take(16) to 0xFF00E5FF)
            }
        }

        return ChartIndicatorBundle(
            lines = lines,
            bands = bands,
            boxes = boxes,
            hLines = hLines,
            markers = markers,
            vpvrBuckets = vpvrBuckets,
            subPanes = subPanes,
            legendChips = legend,
        )
    }

    private fun computePivotPoints(bars: List<MarketBar>, out: MutableList<OverlayHLine>) =
        SmcIndicatorEngine.computePivotPoints(bars, out)
    private fun computeVpvr(bars: List<MarketBar>, rowCount: Int): List<VpvrBucket> =
        SmcIndicatorEngine.computeVpvr(bars, rowCount)
    internal fun computeSmcStructure(bars: List<MarketBar>, hLines: MutableList<OverlayHLine>, markers: MutableList<OverlayMarker>) =
        SmcIndicatorEngine.computeSmcStructure(bars, hLines, markers)
    internal fun computeSmcOrderBlocks(bars: List<MarketBar>, boxes: MutableList<OverlayBoxZone>) =
        SmcIndicatorEngine.computeSmcOrderBlocks(bars, boxes)
    internal fun computeSmcFvg(bars: List<MarketBar>, boxes: MutableList<OverlayBoxZone>) =
        SmcIndicatorEngine.computeSmcFvg(bars, boxes)
    internal fun computeSmcLiquidity(bars: List<MarketBar>, hLines: MutableList<OverlayHLine>, markers: MutableList<OverlayMarker>) =
        SmcIndicatorEngine.computeSmcLiquidity(bars, hLines, markers)
    private fun computeSmcPremiumDiscount(bars: List<MarketBar>, boxes: MutableList<OverlayBoxZone>, hLines: MutableList<OverlayHLine>) =
        SmcIndicatorEngine.computeSmcPremiumDiscount(bars, boxes, hLines)
    internal fun computeSmcMtfV156(bars: List<MarketBar>, boxes: MutableList<OverlayBoxZone>, hLines: MutableList<OverlayHLine>, markers: MutableList<OverlayMarker>) =
        SmcIndicatorEngine.computeSmcMtfV156(bars, boxes, hLines, markers)
    internal fun computePriceActionPatterns(bars: List<MarketBar>, markers: MutableList<OverlayMarker>, lookbackSwing: Int = 10, maxMarkers: Int = 24) =
        SmcIndicatorEngine.computePriceActionPatterns(bars, markers, lookbackSwing, maxMarkers)
}
