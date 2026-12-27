package com.personalaibot.trading.indicators

import com.personalaibot.trading.model.MarketBar
import kotlin.math.max
import kotlin.math.min

/**
 * Full LuxAlgo Library & Verified On-Device Technical Indicator Engine (24 native studies + Custom `.pine` scripts).
 */
object IndicatorEngine {

    val catalog: List<IndicatorDefinition> = listOf(
        // ── TREND / OVERLAYS (11) ──
        IndicatorDefinition(
            id = "ema-20-50",
            name = "EMA 20 / 50 Ribbon",
            shortName = "EMA 20/50",
            category = IndicatorCategory.TREND,
            placement = IndicatorPlacement.OVERLAY,
            descriptionTh = "เส้นค่าเฉลี่ยเคลื่อนที่แบบเอ็กซ์โปเนนเชียล 20 และ 50 แท่ง วัดแนวโน้มระยะสั้น-กลาง",
            descriptionEn = "Exponential Moving Averages (20 & 50) for dynamic trend & crossover detection",
            descriptionZh = "20 与 50 周期指数移动平均线，识别动态趋势与金叉/死叉",
            descriptionVi = "Đường trung bình động hàm mũ (20 & 50) theo dõi xu hướng và điểm giao cắt",
            descriptionId = "Exponential Moving Average (20 & 50) untuk deteksi tren dinamis & crossover",
            accentHex = 0xFF38BDF8,
        ),
        IndicatorDefinition(
            id = "ema-200",
            name = "EMA 200 Institutional",
            shortName = "EMA 200",
            category = IndicatorCategory.TREND,
            placement = IndicatorPlacement.OVERLAY,
            descriptionTh = "เส้น EMA 200 มาตรฐานสถาบัน สำหรับแยกเทรนด์หลักขาขึ้นและขาลง",
            descriptionEn = "Institutional 200-period EMA baseline separating bull & bear regimes",
            descriptionZh = "机构级 200 周期 EMA 基准线，区分牛熊主趋势",
            descriptionVi = "Đường EMA 200 chuẩn tổ chức phân tách xu hướng tăng và giảm dài hạn",
            descriptionId = "Garis dasar EMA 200 institusional pemisah rezim bull dan bear",
            accentHex = 0xFFEAB308,
        ),
        IndicatorDefinition(
            id = "sma-50-200",
            name = "SMA 50 / 200 Golden Cross",
            shortName = "SMA 50/200",
            category = IndicatorCategory.TREND,
            placement = IndicatorPlacement.OVERLAY,
            descriptionTh = "เส้น SMA 50 และ 200 ตรวจจับ Golden Cross / Death Cross",
            descriptionEn = "Classic Simple Moving Averages (50 & 200) for Golden/Death Cross",
            descriptionZh = "经典 50 与 200 周期简单移动平均线，捕捉黄金交叉/死亡交叉",
            descriptionVi = "Đường SMA 50 & 200 cổ điển phát hiện Golden Cross / Death Cross",
            descriptionId = "Simple Moving Average klasik (50 & 200) untuk Golden/Death Cross",
            accentHex = 0xFFF97316,
        ),
        IndicatorDefinition(
            id = "bollinger-bands",
            name = "Bollinger Bands (20, 2)",
            shortName = "BB(20,2)",
            category = IndicatorCategory.TREND,
            placement = IndicatorPlacement.OVERLAY,
            descriptionTh = "กรอบความผันผวน SMA 20 ± 2 ส่วนเบี่ยงเบนมาตรฐาน พร้อมแรเงา",
            descriptionEn = "20-period SMA ± 2.0 population StdDev volatility envelope",
            descriptionZh = "20 周期 SMA ± 2 倍标准差布林波动通道及阴影填充",
            descriptionVi = "Dải biến động SMA 20 ± 2 độ lệch chuẩn kèm vùng tô mờ",
            descriptionId = "Amplop volatilitas SMA 20 ± 2 simpangan baku dengan arsiran",
            accentHex = 0xFF3B82F6,
        ),
        IndicatorDefinition(
            id = "supertrend",
            name = "SuperTrend (10, 3.0)",
            shortName = "SuperTrend",
            category = IndicatorCategory.TREND,
            placement = IndicatorPlacement.OVERLAY,
            descriptionTh = "เส้น Trailing Stop ตามความผันผวน Wilder ATR เปลี่ยนสีตามทิศทางเทรนด์",
            descriptionEn = "ATR-based ratcheting trailing stop with instant bull/bear flips",
            descriptionZh = "基于 Wilder ATR 的动态追踪止损线，实时切换多空方向",
            descriptionVi = "Đường Trailing Stop theo Wilder ATR tự đổi màu khi đảo chiều xu hướng",
            descriptionId = "Trailing stop dinamis berbasis Wilder ATR dengan sinyal flip bull/bear",
            accentHex = 0xFF10B981,
        ),
        IndicatorDefinition(
            id = "vwap",
            name = "VWAP + ±1σ Bands",
            shortName = "VWAP",
            category = IndicatorCategory.TREND,
            placement = IndicatorPlacement.OVERLAY,
            descriptionTh = "ราคาเฉลี่ยถ่วงน้ำหนักด้วยวอลุ่มรายเซสชัน พร้อมกรอบ ±1σ",
            descriptionEn = "Session-anchored Volume Weighted Average Price with ±1σ bands",
            descriptionZh = "按交易时段锚定的成交量加权平均价及 ±1σ 通道",
            descriptionVi = "Giá trung bình gia quyền khối lượng theo phiên kèm dải ±1σ",
            descriptionId = "Harga rata-rata tertimbang volume per sesi dengan pita ±1σ",
            accentHex = 0xFF22D3EE,
        ),
        IndicatorDefinition(
            id = "parabolic-sar",
            name = "Parabolic SAR",
            shortName = "PSAR",
            category = IndicatorCategory.TREND,
            placement = IndicatorPlacement.OVERLAY,
            descriptionTh = "จุดกลับตัว Stop and Reverse (0.02 / 0.2) แบบ 2-bar clamp มาตรฐาน Vela",
            descriptionEn = "Stop-and-Reverse dots with Vela's canonical 2-bar clamp",
            descriptionZh = "抛物线转向点（0.02 / 0.2），采用 Vela 标准 2 根 K 线钳位",
            descriptionVi = "Điểm đảo chiều Stop and Reverse (0.02 / 0.2) chuẩn kẹp 2 nến Vela",
            descriptionId = "Titik Stop-and-Reverse (0.02 / 0.2) dengan clamp 2-bar standar Vela",
            accentHex = 0xFFF59E0B,
        ),
        IndicatorDefinition(
            id = "donchian",
            name = "Donchian Channels (20)",
            shortName = "DC(20)",
            category = IndicatorCategory.TREND,
            placement = IndicatorPlacement.OVERLAY,
            descriptionTh = "กรอบราคาสูงสุด-ต่ำสุดย้อนหลัง 20 แท่ง สำหรับกลยุทธ์ Breakout",
            descriptionEn = "20-bar highest-high / lowest-low breakout channel with midline",
            descriptionZh = "20 根 K 线高低突破通道及中轨，适用于突破策略",
            descriptionVi = "Kênh phá vỡ đỉnh/đáy cao nhất-thấp nhất 20 nến kèm đường giữa",
            descriptionId = "Kanal breakout tertinggi/terendah 20 bar lengkap dengan garis tengah",
            accentHex = 0xFF6366F1,
        ),
        IndicatorDefinition(
            id = "keltner",
            name = "Keltner Channels (20, 2)",
            shortName = "KC(20,2)",
            category = IndicatorCategory.TREND,
            placement = IndicatorPlacement.OVERLAY,
            descriptionTh = "กรอบ EMA 20 ± 2×ATR(10) สำหรับตรวจจับ Squeeze คู่ Bollinger Bands",
            descriptionEn = "EMA 20 ± 2×Wilder ATR(10) channel for volatility squeeze reads",
            descriptionZh = "EMA 20 ± 2×ATR(10) 肯特纳通道，配合布林带识别挤压突破",
            descriptionVi = "Kênh EMA 20 ± 2×ATR(10) nhận diện nén biến động cùng Bollinger Bands",
            descriptionId = "Kanal EMA 20 ± 2×Wilder ATR(10) untuk pembacaan volatility squeeze",
            accentHex = 0xFFA855F7,
        ),
        IndicatorDefinition(
            id = "ichimoku",
            name = "Ichimoku Cloud (9, 26, 52)",
            shortName = "Ichimoku",
            category = IndicatorCategory.TREND,
            placement = IndicatorPlacement.OVERLAY,
            descriptionTh = "เมฆอิชิโมกุ Tenkan / Kijun / Kumo Cloud มองแนวรับ-ต้านและเทรนด์ครบในชุดเดียว",
            descriptionEn = "Tenkan-sen, Kijun-sen, and shaded Senkou A/B Kumo Cloud",
            descriptionZh = "一目均衡表转换线、基准线与 Senkou A/B 云带",
            descriptionVi = "Mây Ichimoku gồm Tenkan, Kijun và vùng mây Kumo xác định hỗ trợ/kháng cự",
            descriptionId = "Awan Ichimoku Tenkan, Kijun, dan Kumo Senkou A/B dalam satu indikator",
            accentHex = 0xFF14B8A6,
        ),
        IndicatorDefinition(
            id = "pivot-points",
            name = "Pivot Points Standard",
            shortName = "Pivots",
            category = IndicatorCategory.TREND,
            placement = IndicatorPlacement.OVERLAY,
            descriptionTh = "แนวรับ-แนวต้าน Floor Pivot (P, R1, R2, S1, S2) จากเซสชันก่อนหน้า",
            descriptionEn = "Traditional floor pivot levels (P, R1/R2, S1/S2) from prior session",
            descriptionZh = "基于上一时段计算的经典枢轴点支撑阻力位（P, R1/R2, S1/S2）",
            descriptionVi = "Mức hỗ trợ/kháng cự Pivot truyền thống (P, R1/R2, S1/S2) từ phiên trước",
            descriptionId = "Level pivot lantai tradisional (P, R1/R2, S1/S2) dari sesi sebelumnya",
            accentHex = 0xFFFBBF24,
        ),

        // ── SMC & ICT (7 — including User's V15.6!) ──
        IndicatorDefinition(
            id = "smc-mtf-ob-v156",
            name = "SMC & MTF OB Sweeps V15.6",
            shortName = "SMC V15.6",
            category = IndicatorCategory.SMC,
            placement = IndicatorPlacement.OVERLAY,
            descriptionTh = "อินดิเคเตอร์ Multi-TF 🧱 OB Wall + 🧲 Liquidity Wall + WSS/APS + ⭐4+ & 🎯 Break Magnet (© skyliner_jojo)",
            descriptionEn = "Multi-TF 🧱 OB Walls, 🧲 Liquidity Walls, WSS/APS NetBias, ⭐4+ ⚠ & 🎯 Break Magnet",
            descriptionZh = "多周期 🧱 OB 墙、🧲 流动性墙、WSS/APS 净偏向、⭐4+ 警示与 🎯 突破磁力位",
            descriptionVi = "Đa khung thời gian 🧱 OB Wall, 🧲 Liquidity Wall, WSS/APS, ⭐4+ & 🎯 Break Magnet",
            descriptionId = "Multi-TF 🧱 Dinding OB, 🧲 Likuiditas, WSS/APS NetBias, ⭐4+ & 🎯 Break Magnet",
            accentHex = 0xFF00E5FF,
        ),
        IndicatorDefinition(
            id = "smc-structure",
            name = "SMC Market Structure (BOS/CHoCH)",
            shortName = "BOS/CHoCH",
            category = IndicatorCategory.SMC,
            placement = IndicatorPlacement.OVERLAY,
            descriptionTh = "ตรวจจับการทำลายโครงสร้าง BOS และจุดเปลี่ยนเทรนด์ CHoCH พร้อม Strong/Weak High-Low",
            descriptionEn = "Automatic Break of Structure (BOS), Change of Character (CHoCH) & Swing H/L",
            descriptionZh = "自动识别结构突破（BOS）、特征变化（CHoCH）及强弱高低点",
            descriptionVi = "Tự động phát hiện phá vỡ cấu trúc (BOS), đổi tính chất (CHoCH) & đỉnh/đáy",
            descriptionId = "Deteksi otomatis Break of Structure (BOS), CHoCH & Swing High/Low",
            accentHex = 0xFF00D69F,
        ),
        IndicatorDefinition(
            id = "smc-order-blocks",
            name = "SMC Order Blocks (Bull/Bear)",
            shortName = "Order Blocks",
            category = IndicatorCategory.SMC,
            placement = IndicatorPlacement.OVERLAY,
            descriptionTh = "กล่องโซน Order Block ที่ยังไม่ถูก Mitigation (กรองด้วย ATR Displacement ≥ 1.2×)",
            descriptionEn = "Unmitigated institutional Bull/Bear Order Block boxes (ATR-filtered)",
            descriptionZh = "未回补机构级看涨/看跌订单块区域（经 ATR ≥ 1.2× 过滤）",
            descriptionVi = "Vùng Order Block tổ chức chưa lấp đầy (lọc biến động ATR ≥ 1.2×)",
            descriptionId = "Zona Order Block institusional bull/bear belum termitigasi (filter ATR)",
            accentHex = 0xFF10B981,
        ),
        IndicatorDefinition(
            id = "smc-fvg",
            name = "Fair Value Gaps (FVG / Imbalance)",
            shortName = "FVG",
            category = IndicatorCategory.SMC,
            placement = IndicatorPlacement.OVERLAY,
            descriptionTh = "ตรวจจับช่องว่างราคา 3 แท่ง (Imbalance) ที่ยังไม่ถูกปิด",
            descriptionEn = "3-candle unmitigated Bullish & Bearish Fair Value Gap zones",
            descriptionZh = "三根 K 线未回补的看涨/看跌公允价值缺口（FVG 失衡区）",
            descriptionVi = "Phát hiện vùng mất cân bằng 3 nến (FVG) tăng/giảm chưa được lấp",
            descriptionId = "Zona Fair Value Gap (FVG) 3-candle bullish & bearish belum tertutup",
            accentHex = 0xFF8B5CF6,
        ),
        IndicatorDefinition(
            id = "smc-liquidity",
            name = "Liquidity Sweeps & EQH/EQL",
            shortName = "EQH/EQL",
            category = IndicatorCategory.SMC,
            placement = IndicatorPlacement.OVERLAY,
            descriptionTh = "เส้นสภาพคล่อง Equal Highs/Lows แบบ 1-bar fractal rejection pivot และจุด Sweep",
            descriptionEn = "1-bar fractal Equal Highs/Lows & resting stop-hunt liquidity walls",
            descriptionZh = "单根 K 线分形等高/等低点（EQH/EQL）流动性池与扫损位置",
            descriptionVi = "Đường thanh khoản Equal Highs/Lows phân hình 1 nến và điểm quét Sweep",
            descriptionId = "Garis likuiditas Equal Highs/Lows fractal 1-bar dan titik sapuan Sweep",
            accentHex = 0xFFF43F5E,
        ),
        IndicatorDefinition(
            id = "smc-pd-zones",
            name = "Premium / Discount Zones",
            shortName = "P/D Zones",
            category = IndicatorCategory.SMC,
            placement = IndicatorPlacement.OVERLAY,
            descriptionTh = "แบ่งโซนแพง (Premium) · สมดุล 50% (EQ) · โซนถูก (Discount) ของช่วงสวิงล่าสุด",
            descriptionEn = "Shaded Premium, Equilibrium (50%) & Discount dealing range",
            descriptionZh = "最近波段溢价区（Premium）、50% 均衡位（EQ）与折价区（Discount）",
            descriptionVi = "Phân vùng Đắt (Premium), Cân bằng 50% (EQ) và Rẻ (Discount) của nhịp giá",
            descriptionId = "Rentang area Premium, Equilibrium (50%), dan Discount dari swing terbaru",
            accentHex = 0xFFEC4899,
        ),
        IndicatorDefinition(
            id = "pa-patterns",
            name = "Price Action & Sweeps",
            shortName = "PA/Sweep",
            category = IndicatorCategory.SMC,
            placement = IndicatorPlacement.OVERLAY,
            descriptionTh = "ตรวจจับแท่งเทียนกลับตัว Engulfing, Pin-Bar และ Liquidity Sweep แบบปฏิเสธไส้",
            descriptionEn = "Engulfing, Pin-Bar rejection & swing Liquidity Sweep wick-reversal signals",
            descriptionZh = "识别吞没形态（Engulfing）、Pin-Bar 长影线拒绝与流动性扫损（Sweep）信号",
            descriptionVi = "Phát hiện nến nhấn chìm Engulfing, Pin-Bar từ chối giá & quét thanh khoản Sweep",
            descriptionId = "Deteksi sinyal reversal Engulfing, Pin-Bar rejection & sapuan Liquidity Sweep",
            accentHex = 0xFFF59E0B,
        ),

        // ── MOMENTUM / OSCILLATORS SUB-PANES (5) ──
        IndicatorDefinition(
            id = "rsi-14",
            name = "RSI (14) — Wilder",
            shortName = "RSI(14)",
            category = IndicatorCategory.MOMENTUM,
            placement = IndicatorPlacement.SUBPANE,
            descriptionTh = "ดัชนีกำลังสัมพัทธ์แบบ Wilder RMA พร้อมเส้น Overbought 70 / Oversold 30",
            descriptionEn = "Wilder-smoothed Relative Strength Index with 70/50/30 levels",
            descriptionZh = "Wilder 平滑相对强弱指数，标注 70/50/30 超买超卖阈值",
            descriptionVi = "Chỉ số sức mạnh tương đối Wilder RMA với ngưỡng 70 / 50 / 30",
            descriptionId = "Relative Strength Index metode Wilder RMA dengan level 70/50/30",
            accentHex = 0xFFA78BFA,
        ),
        IndicatorDefinition(
            id = "macd",
            name = "MACD (12, 26, 9)",
            shortName = "MACD",
            category = IndicatorCategory.MOMENTUM,
            placement = IndicatorPlacement.SUBPANE,
            descriptionTh = "เส้น MACD, Signal และ Histogram 4 สีวัดแรงส่งโมเมนตัม",
            descriptionEn = "12/26/9 MACD line, Signal line & 4-state momentum histogram",
            descriptionZh = "12/26/9 MACD 线、信号线及四态动能柱状图",
            descriptionVi = "Đường MACD 12/26/9, Signal và biểu đồ động lượng 4 trạng thái màu",
            descriptionId = "Garis MACD 12/26/9, Signal, dan histogram momentum 4 warna",
            accentHex = 0xFF38BDF8,
        ),
        IndicatorDefinition(
            id = "stochastic",
            name = "Stochastic (14, 3, 3)",
            shortName = "Stoch",
            category = IndicatorCategory.MOMENTUM,
            placement = IndicatorPlacement.SUBPANE,
            descriptionTh = "Slow Stochastic %K / %D พร้อมโซน 80 / 20 ตรวจจับจังหวะกลับตัว",
            descriptionEn = "Slow Stochastic %K & %D lines with 80/20 threshold levels",
            descriptionZh = "慢速随机指标 %K / %D 线及 80/20 反转阈值区",
            descriptionVi = "Chỉ báo Stochastic chậm %K / %D kèm vùng quá mua/quá bán 80/20",
            descriptionId = "Garis Slow Stochastic %K & %D dengan level batas jenuh 80/20",
            accentHex = 0xFFF59E0B,
        ),
        IndicatorDefinition(
            id = "atr-14",
            name = "ATR (14) Volatility",
            shortName = "ATR(14)",
            category = IndicatorCategory.MOMENTUM,
            placement = IndicatorPlacement.SUBPANE,
            descriptionTh = "ค่าเฉลี่ยช่วงแกว่งจริงแบบ Wilder สำหรับตั้ง Stop Loss และวัดความผันผวน",
            descriptionEn = "Wilder Average True Range volatility readout for stop sizing",
            descriptionZh = "Wilder 平均真实波幅（ATR），用于衡量波动率与止损间距",
            descriptionVi = "Biên độ dao động thực trung bình Wilder ATR hỗ trợ đặt Stop Loss",
            descriptionId = "Average True Range Wilder untuk mengukur volatilitas & ukuran Stop Loss",
            accentHex = 0xFFFB7185,
        ),
        IndicatorDefinition(
            id = "adx-14",
            name = "ADX (14) +DI / −DI",
            shortName = "ADX(14)",
            category = IndicatorCategory.MOMENTUM,
            placement = IndicatorPlacement.SUBPANE,
            descriptionTh = "วัดความแรงเทรนด์ ADX พร้อมเส้น +DI / −DI และเส้นเกณฑ์ 25",
            descriptionEn = "Wilder ADX trend strength with +DI, −DI and key 25 threshold",
            descriptionZh = "Wilder ADX 趋势强度指标，含 +DI / −DI 线与 25 关键阈值",
            descriptionVi = "Đo độ mạnh xu hướng ADX kèm đường +DI / −DI và mốc tham chiếu 25",
            descriptionId = "Kekuatan tren Wilder ADX lengkap dengan +DI, −DI, dan ambang batas 25",
            accentHex = 0xFF34D399,
        ),

        // ── VOLUME & ORDERFLOW (4) ──
        IndicatorDefinition(
            id = "volume",
            name = "Volume Histogram + MA(20)",
            shortName = "Vol",
            category = IndicatorCategory.VOLUME,
            placement = IndicatorPlacement.SUBPANE,
            descriptionTh = "แท่งปริมาณการซื้อขายแยกสีเขียว/แดง พร้อมเส้นค่าเฉลี่ย SMA 20",
            descriptionEn = "Directional volume bars with 20-bar Simple Moving Average",
            descriptionZh = "多空配色成交量柱状图及 20 周期均量线",
            descriptionVi = "Cột khối lượng giao dịch xanh/đỏ kèm đường trung bình SMA 20",
            descriptionId = "Batang volume hijau/merah searah harga dengan rata-rata SMA 20",
            accentHex = 0xFF2DD4BF,
        ),
        IndicatorDefinition(
            id = "vpvr",
            name = "Volume Profile Visible Range (VPVR)",
            shortName = "VPVR",
            category = IndicatorCategory.VOLUME,
            placement = IndicatorPlacement.OVERLAY,
            descriptionTh = "กราฟวอลุ่มตามระดับราคาด้านขวาของกราฟ พร้อมเส้น Point of Control (POC)",
            descriptionEn = "Horizontal visible-range volume profile with Point of Control (POC)",
            descriptionZh = "可视范围成交量分布图及控制点（POC）价位线",
            descriptionVi = "Biểu đồ phân bố khối lượng theo mức giá kèm đường Point of Control (POC)",
            descriptionId = "Profil volume rentang terlihat horizontal beserta garis Point of Control (POC)",
            accentHex = 0xFF06B6D4,
        ),
        IndicatorDefinition(
            id = "mfi-14",
            name = "Money Flow Index (14)",
            shortName = "MFI(14)",
            category = IndicatorCategory.VOLUME,
            placement = IndicatorPlacement.SUBPANE,
            descriptionTh = "RSI ถ่วงน้ำหนักด้วยวอลุ่ม (Volume-Weighted RSI) พร้อมเส้น 80/20",
            descriptionEn = "Volume-weighted RSI measuring buying/selling money flow (80/20)",
            descriptionZh = "成交量加权 RSI 资金流量指标，标注 80/20 阈值",
            descriptionVi = "Chỉ số dòng tiền RSI gia quyền khối lượng với ngưỡng 80/20",
            descriptionId = "Indeks arus uang berbasis RSI tertimbang volume dengan level 80/20",
            accentHex = 0xFF60A5FA,
        ),
        IndicatorDefinition(
            id = "obv",
            name = "On-Balance Volume (OBV)",
            shortName = "OBV",
            category = IndicatorCategory.VOLUME,
            placement = IndicatorPlacement.SUBPANE,
            descriptionTh = "วอลุ่มสะสมแยกทิศทางปิดแท่ง สำหรับจับ Divergence สะสม/กระจายของรายใหญ่",
            descriptionEn = "Cumulative directional volume flow for accumulation/distribution reads",
            descriptionZh = "能量潮累计成交量指标，捕捉主力吸筹/派发背离",
            descriptionVi = "Khối lượng cân bằng tích lũy phát hiện phân kỳ gom/phân phối",
            descriptionId = "Arus volume kumulatif terarah untuk membaca divergensi akumulasi/distribusi",
            accentHex = 0xFF818CF8,
        ),
    ) + VelaClassicCatalog.definitions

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
        for (s in customPineScripts) {
            if (s.id in activeIds) {
                scriptsHash = 31 * scriptsHash + s.id.hashCode()
                scriptsHash = 31 * scriptsHash + s.source.hashCode()
                scriptsHash = 31 * scriptsHash + s.overlay.hashCode()
            }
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
