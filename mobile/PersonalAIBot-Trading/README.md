# PersonalAIBot-Trading (100% Standalone Kotlin 2.0 KMP)

Standalone mobile trading & AI terminal built with **Kotlin 2.0.21 Multiplatform (KMP)** and **Compose Multiplatform 1.7.3** (Android + iOS shared UI, chart, quant engine, and market feeds) — **zero PC server required!**

## Standalone Capabilities
- **Direct On-Device Market Feeds:** Live quotes & OHLCV candles straight from **Binance Public API** (Crypto), **TradingView Public Scanner** (US Stocks, Thailand SET, Forex, Gold, Crypto search + live TA ratings), and **Yahoo Finance Chart API** (Forex, Gold, US & Thai SET candles).
- **Watchlist CRUD (Persisted Locally):** Live search across global markets with instant `+ Add / ✓` toggles, custom ticker addition, Edit/Long-Press delete mode, saved to `SharedPreferences` (Android) / `NSUserDefaults` (iOS).
- **Interactive Vela-Style Chart:**
  - 2-finger pinch-to-zoom & 1-finger pan
  - **Vertical drag on right price axis** to stretch/compress candle height (+ double-tap / `Auto` reset)
  - **Horizontal drag on bottom time axis** to zoom candle width/spacing (+ double-tap reset)
  - **10 Timeframes:** `1m`, `3m`, `5m`, `15m`, `30m`, `1h`, `2h`, `4h`, `1d`, `1w`
  - **6 Chart / Candle Types:** Candles, Hollow Candles, Heikin Ashi, OHLC Bars, Line, Area
- **Direct On-Device Gemini Live (`v1beta`) & Local Quant:** Connect directly from your phone to **`gemini-live-1`** or **`gemini-4-live`** with a built-in **Free-Tier `65,000 TPM` Governor**, or run 100% offline with On-Device Local Quant (EMA 20/50, RSI 14, Support/Resistance, SMC BOS, 4-Agent Pipeline, Paper Portfolio + OCO Brackets, Prop Risk Gate, Journal Edge Score).

## Build Android APK
```powershell
cd mobile/PersonalAIBot-Trading
.\gradlew.bat :composeApp:assembleDebug
```
Output APK: `composeApp/build/outputs/apk/debug/composeApp-debug.apk`
