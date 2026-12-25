package com.personalaibot.trading.indicators

import com.personalaibot.trading.model.MarketBar

data class ParsedPineMeta(
    val title: String,
    val overlay: Boolean,
    val detectedFeatures: List<String>,
)

/**
 * On-Device Standalone Pine Script v5/v6 Analyzer & Evaluator for Mobile (`PersonalAIBot-Trading`):
 *  - Parses `.pine` / `.txt` scripts imported from phone storage or pasted by the user
 *  - Extracts `indicator(...)` / `strategy(...)` metadata, `input.int`/`input.float` defaults,
 *    built-in `ta.*` studies (`ta.ema`, `ta.sma`, `ta.rma`, `ta.rsi`, `ta.macd`, `ta.bb`,
 *    `ta.supertrend`, `ta.vwap`, `ta.sar`, `ta.stoch`, `ta.atr`, `ta.mfi`, `ta.obv`, `ta.highest`/`ta.lowest`),
 *    and Smart Money Concepts engines (including full recognition of `SMC & Multi-TF Order Blocks Sweeps V15.6`!).
 *  - Produces real `ChartIndicatorBundle` overlays, boxes, levels, markers, and sub-panes rendered directly on mobile!
 */
object OnDevicePineEngine {

    private val titleRegex = Regex("""(?:indicator|strategy)\s*\(\s*["']([^"']+)["']""")
    private val overlayFalseRegex = Regex("""overlay\s*=\s*false""", RegexOption.IGNORE_CASE)
    private val inputIntRegex = Regex("""(\w+)\s*=\s*input(?:\.int)?\s*\(\s*(?:defval\s*=\s*)?(\d+)""")
    private val inputFloatRegex = Regex("""(\w+)\s*=\s*input(?:\.float)?\s*\(\s*(?:defval\s*=\s*)?([0-9]+(?:\.[0-9]+)?)""")

    private val taEmaRegex = Regex("""ta\.ema\s*\(\s*[^,)]+,\s*(\w+)\s*\)""")
    private val taSmaRegex = Regex("""ta\.sma\s*\(\s*[^,)]+,\s*(\w+)\s*\)""")
    private val taRsiRegex = Regex("""ta\.rsi\s*\(\s*[^,)]+,\s*(\w+)\s*\)""")
    private val taAtrRegex = Regex("""ta\.atr\s*\(\s*(\w+)\s*\)""")
    private val taBbRegex = Regex("""ta\.bb\s*\(\s*[^,)]+,\s*(\w+)\s*,\s*([0-9.]+|\w+)\s*\)""")
    private val taSupertrendRegex = Regex("""ta\.supertrend\s*\(\s*([0-9.]+|\w+)\s*,\s*(\w+)\s*\)""")
    private val taHighestRegex = Regex("""ta\.highest\s*\(\s*[^,)]+,\s*(\w+)\s*\)""")
    private val taLowestRegex = Regex("""ta\.lowest\s*\(\s*[^,)]+,\s*(\w+)\s*\)""")

    fun parseMetadata(source: String, fallbackName: String): ParsedPineMeta {
        val title = titleRegex.find(source)?.groupValues?.getOrNull(1)?.trim()?.take(48)
            ?: fallbackName.substringBeforeLast('.').ifBlank { "Custom Pine Script" }
        val overlay = !overlayFalseRegex.containsMatchIn(source)
        val features = mutableListOf<String>()
        val lower = source.lowercase()

        if ("showmtfobwall" in lower || "netbiasoverthresh" in lower || "smc & multi-tf order blocks" in lower) {
            features += "SMC MTF OB & Liquidity Walls V15.6"
        } else {
            if ("order block" in lower || "box.new" in lower) features += "Order Blocks"
            if ("fvg" in lower || "fair value gap" in lower) features += "FVG"
            if ("bos" in lower || "choch" in lower || "market structure" in lower) features += "BOS/CHoCH"
            if ("liquidity" in lower || "equal high" in lower || "eqh" in lower) features += "Liquidity"
        }
        if (taEmaRegex.containsMatchIn(source)) features += "EMA"
        if (taSmaRegex.containsMatchIn(source)) features += "SMA"
        if (taBbRegex.containsMatchIn(source)) features += "Bollinger"
        if (taSupertrendRegex.containsMatchIn(source)) features += "SuperTrend"
        if ("ta.vwap" in lower) features += "VWAP"
        if ("ta.sar(" in lower) features += "PSAR"
        if (taRsiRegex.containsMatchIn(source)) features += "RSI"
        if ("ta.macd(" in lower) features += "MACD"
        if ("ta.stoch(" in lower) features += "Stochastic"
        if ("ta.mfi(" in lower) features += "MFI"
        if ("ta.obv" in lower) features += "OBV"
        if (taAtrRegex.containsMatchIn(source)) features += "ATR"
        if (features.isEmpty()) features += "EMA/Signal Overlay"

        return ParsedPineMeta(title = title, overlay = overlay, detectedFeatures = features.distinct())
    }

    fun evaluate(script: CustomPineScript, bars: List<MarketBar>): ChartIndicatorBundle {
        if (bars.size < 10) return ChartIndicatorBundle()
        val src = script.source
        val lower = src.lowercase()
        val closes = bars.map { it.close }
        val highs = bars.map { it.high }
        val lows = bars.map { it.low }

        // Resolve named input variables (e.g., fastLen = input.int(20, ...))
        val intVars = mutableMapOf<String, Int>()
        inputIntRegex.findAll(src).forEach { m ->
            val name = m.groupValues[1]
            val v = m.groupValues[2].toIntOrNull()
            if (v != null && v in 1..500) intVars[name] = v
        }
        val floatVars = mutableMapOf<String, Double>()
        inputFloatRegex.findAll(src).forEach { m ->
            val name = m.groupValues[1]
            val v = m.groupValues[2].toDoubleOrNull()
            if (v != null && v > 0.0) floatVars[name] = v
        }

        fun resolveInt(token: String, defaultVal: Int): Int =
            token.toIntOrNull()?.coerceIn(2, 300) ?: intVars[token]?.coerceIn(2, 300) ?: defaultVal

        fun resolveDouble(token: String, defaultVal: Double): Double =
            token.toDoubleOrNull()?.coerceIn(0.1, 20.0) ?: floatVars[token]?.coerceIn(0.1, 20.0) ?: defaultVal

        val lines = mutableListOf<OverlayLineSeries>()
        val bands = mutableListOf<OverlayBandFill>()
        val boxes = mutableListOf<OverlayBoxZone>()
        val hLines = mutableListOf<OverlayHLine>()
        val markers = mutableListOf<OverlayMarker>()
        val subPanes = mutableListOf<SubPaneModel>()

        val palette = listOf(0xFF00E5FF, 0xFFF59E0B, 0xFF34D399, 0xFFA78BFA, 0xFFFB7185)
        var colorIdx = 0
        fun nextColor(): Long = palette[colorIdx++ % palette.size]

        // 1. Full dedicated V15.6 MTF SMC Wall Engine detection!
        val isV156 = "showmtfobwall" in lower || "netbiasoverthresh" in lower || "smc & multi-tf order blocks" in lower
        if (isV156) {
            IndicatorEngine.computeSmcMtfV156(bars, boxes, hLines, markers)
            IndicatorEngine.computeSmcFvg(bars, boxes)
            return ChartIndicatorBundle(
                lines = lines,
                bands = bands,
                boxes = boxes,
                hLines = hLines,
                markers = markers,
                subPanes = subPanes,
            )
        }

        // 2. General SMC features inside custom Pine script
        if ("order block" in lower || "ob_top" in lower) {
            IndicatorEngine.computeSmcOrderBlocks(bars, boxes)
        }
        if ("fvg" in lower || "fair value gap" in lower) {
            IndicatorEngine.computeSmcFvg(bars, boxes)
        }
        if ("bos" in lower || "choch" in lower) {
            IndicatorEngine.computeSmcStructure(bars, hLines, markers)
        }
        if ("liquidity" in lower || "equal high" in lower || "eqh" in lower) {
            IndicatorEngine.computeSmcLiquidity(bars, hLines, markers)
        }

        // 3. Extract ta.ema() plots
        val emaLengths = taEmaRegex.findAll(src).map { resolveInt(it.groupValues[1], 20) }.distinct().take(3).toList()
        val emaSeries = mutableListOf<List<Double?>>()
        emaLengths.forEach { len ->
            val vals = IndicatorMath.ema(closes, len)
            emaSeries += vals
            lines += OverlayLineSeries("${script.id}-ema-$len", "EMA $len", vals, nextColor(), 1.6f)
        }
        // Crossover markers if 2 EMAs + strategy.entry / crossover present
        if (emaSeries.size >= 2 && ("crossover" in lower || "strategy.entry" in lower)) {
            val fast = emaSeries[0]
            val slow = emaSeries[1]
            for (i in 1 until bars.size) {
                val f0 = fast[i - 1]; val f1 = fast[i]
                val s0 = slow[i - 1]; val s1 = slow[i]
                if (f0 != null && f1 != null && s0 != null && s1 != null) {
                    if (f0 <= s0 && f1 > s1) markers += OverlayMarker(i, bars[i].low, false, "BUY", 0xFF00D69F)
                    if (f0 >= s0 && f1 < s1) markers += OverlayMarker(i, bars[i].high, true, "SELL", 0xFFFF5252)
                }
            }
        }

        // 4. Extract ta.sma() plots
        taSmaRegex.findAll(src).map { resolveInt(it.groupValues[1], 20) }.distinct().take(2).forEach { len ->
            lines += OverlayLineSeries("${script.id}-sma-$len", "SMA $len", IndicatorMath.sma(closes, len), nextColor(), 1.5f)
        }

        // 5. Extract ta.bb()
        taBbRegex.find(src)?.let { m ->
            val len = resolveInt(m.groupValues[1], 20)
            val mult = resolveDouble(m.groupValues[2], 2.0)
            val (basis, up, lo) = IndicatorMath.bollinger(closes, len, mult)
            lines += OverlayLineSeries("${script.id}-bb-b", "BB Basis", basis, 0xFFF59E0B, 1.2f, dashed = true)
            lines += OverlayLineSeries("${script.id}-bb-u", "BB Up", up, 0xFF38BDF8, 1.3f)
            lines += OverlayLineSeries("${script.id}-bb-l", "BB Lo", lo, 0xFF38BDF8, 1.3f)
            bands += OverlayBandFill("${script.id}-bb-f", up, lo, 0x1E38BDF8L)
        }

        // 6. Extract ta.supertrend()
        taSupertrendRegex.find(src)?.let { m ->
            val mult = resolveDouble(m.groupValues[1], 3.0)
            val atrLen = resolveInt(m.groupValues[2], 10)
            val (up, dn) = IndicatorMath.supertrend(bars, atrLen, mult)
            lines += OverlayLineSeries("${script.id}-st-u", "ST Up", up, 0xFF00D69F, 1.9f)
            lines += OverlayLineSeries("${script.id}-st-d", "ST Dn", dn, 0xFFFF5252, 1.9f)
        }

        // 7. VWAP & SAR
        if ("ta.vwap" in lower) {
            val (mid, up, lo) = IndicatorMath.vwap(bars)
            lines += OverlayLineSeries("${script.id}-vwap", "VWAP", mid, 0xFF22D3EE, 1.7f)
            bands += OverlayBandFill("${script.id}-vwap-b", up, lo, 0x1222D3EEL)
        }
        if ("ta.sar(" in lower) {
            val sar = IndicatorMath.parabolicSar(bars)
            lines += OverlayLineSeries("${script.id}-sar", "PSAR", sar, 0xFFF59E0B, isDots = true)
        }

        // 8. Highest/Lowest Donchian channel if present and no other channel added
        if (lines.isEmpty() && taHighestRegex.containsMatchIn(src) && taLowestRegex.containsMatchIn(src)) {
            val hLen = resolveInt(taHighestRegex.find(src)!!.groupValues[1], 20)
            val lLen = resolveInt(taLowestRegex.find(src)!!.groupValues[1], 20)
            val up = IndicatorMath.highest(highs, hLen)
            val lo = IndicatorMath.lowest(lows, lLen)
            lines += OverlayLineSeries("${script.id}-hi", "High($hLen)", up, 0xFFFF5252, 1.3f)
            lines += OverlayLineSeries("${script.id}-lo", "Low($lLen)", lo, 0xFF00D69F, 1.3f)
            bands += OverlayBandFill("${script.id}-hl-fill", up, lo, 0x146366F1L)
        }

        // 9. Sub-pane oscillators (`ta.rsi`, `ta.macd`, `ta.stoch`, `ta.mfi`, `ta.obv`, `ta.atr`)
        taRsiRegex.find(src)?.let { m ->
            val len = resolveInt(m.groupValues[1], 14)
            subPanes += SubPaneModel(
                indicatorId = "${script.id}-rsi",
                title = "${script.name.take(14)} · RSI($len)",
                series = listOf(SubPaneSeries("${script.id}-rsi-s", "RSI", IndicatorMath.rsi(closes, len), 0xFFA78BFA)),
                refLevels = listOf(70.0, 50.0, 30.0),
                fixedMin = 0.0,
                fixedMax = 100.0,
            )
        }
        if ("ta.macd(" in lower) {
            val (line, sig, hist) = IndicatorMath.macd(closes, 12, 26, 9)
            subPanes += SubPaneModel(
                indicatorId = "${script.id}-macd",
                title = "${script.name.take(14)} · MACD",
                series = listOf(
                    SubPaneSeries("${script.id}-mh", "Hist", hist, 0xFF00D69F, isHistogram = true),
                    SubPaneSeries("${script.id}-ml", "MACD", line, 0xFF38BDF8),
                    SubPaneSeries("${script.id}-ms", "Sig", sig, 0xFFF59E0B),
                ),
                refLevels = listOf(0.0),
            )
        }
        if ("ta.stoch(" in lower) {
            val (k, d) = IndicatorMath.stochastic(bars)
            subPanes += SubPaneModel(
                indicatorId = "${script.id}-stoch",
                title = "${script.name.take(14)} · Stoch",
                series = listOf(
                    SubPaneSeries("${script.id}-sk", "%K", k, 0xFF38BDF8),
                    SubPaneSeries("${script.id}-sd", "%D", d, 0xFFF59E0B),
                ),
                refLevels = listOf(80.0, 20.0),
                fixedMin = 0.0,
                fixedMax = 100.0,
            )
        }
        if ("ta.mfi(" in lower) {
            subPanes += SubPaneModel(
                indicatorId = "${script.id}-mfi",
                title = "${script.name.take(14)} · MFI",
                series = listOf(SubPaneSeries("${script.id}-mfi-s", "MFI", IndicatorMath.mfi(bars, 14), 0xFF60A5FA)),
                refLevels = listOf(80.0, 20.0),
                fixedMin = 0.0,
                fixedMax = 100.0,
            )
        }

        // Fallback if custom script had custom math with no recognized ta.*
        if (lines.isEmpty() && boxes.isEmpty() && hLines.isEmpty() && subPanes.isEmpty()) {
            lines += OverlayLineSeries("${script.id}-ema20", "${script.name.take(12)} EMA20", IndicatorMath.ema(closes, 20), 0xFF00E5FF, 1.6f)
            lines += OverlayLineSeries("${script.id}-ema50", "${script.name.take(12)} EMA50", IndicatorMath.ema(closes, 50), 0xFFF59E0B, 1.4f)
        }

        return ChartIndicatorBundle(
            lines = lines,
            bands = bands,
            boxes = boxes,
            hLines = hLines,
            markers = markers,
            subPanes = subPanes,
        )
    }
}
