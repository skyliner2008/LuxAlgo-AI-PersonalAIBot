# LuxAlgo-AI Continuous Loop Engineering Backlog

> **Mission:** Continuously audit, test, debug, optimize, and elevate BOTH the **Web Super-App** (`http://127.0.0.1:4000/`) and the **Standalone Mobile KMP App** (`mobile/PersonalAIBot-Trading`, deployed via `--user 0` on Galaxy S22 Ultra `R5CT42YEMMM` when connected).

## Engineering Rules (Every Cycle)
1. **Git Safety First:** Verify clean git state (`git status`) before editing. After a verified green build + QA pass, commit with `loop(cycle-N): <concise summary>`. If any verification gate fails and cannot be repaired within 2 attempts, run `git checkout -- .` (revert cleanly) and record the blocker in `docs/LOOP_LOG.md`.
2. **Scope Discipline (1–2 High-Impact Upgrades per Cycle):** Pick the highest-priority unchecked item below (or a freshly discovered bug from QA/logcat/browser). Fix it thoroughly, add/expand tests, and verify end-to-end.
3. **Hard Safety Guardrails:**
   - NEVER touch live broker credentials, real-money accounts, or `git push`. Test strictly on Paper/Simulator mode.
   - NEVER expose raw `GEMINI_API_KEY` in logs, commits, or backups.
   - Android installs MUST ALWAYS use `adb -s R5CT42YEMMM install -r --user 0` and verify `User 95: installed=false` (prevents Samsung Dual Messenger clone icons).
   - If Galaxy S22 Ultra is disconnected, skip ADB steps cleanly and still run Gradle `:composeApp:testDebugUnitTest :composeApp:assembleDebug`.
4. **Self-Replenishing Backlog:** Whenever you discover new bugs, UI friction, missing unit tests, or high-value trader features during a cycle, append them below under the right priority tier!

---

## Priority Queue

### P0 — Stability, Correctness & Automated Test Coverage
- [x] **Mobile Paper Trading & Quant Confluence Unit Tests (Cycle 9):** Extracted pure `QuantPaperEngine.kt` (using canonical Vela `IndicatorMath.atr`/`macd`, exact single-fee round-trip accounting reconciling `journal.netPnl == equity - initialCapital`, immediate `riskHud` sync, and `approvePendingProposal()` rejection guard) + added 5 comprehensive `commonTest` cases in `AutoBotConfluenceAndSimulatorTest.kt`. Also fixed WebRTC `/api/agents/live/token` 65s 429 hang (`maxRetries: 0` + auto-fallback to `gemini-live-duplex-1` + HTTP 429 status + quota-safe `qa:loop`).
- [ ] **Web App 4-Agent & Guardrail E2E Tests in `loop-engineering-qa.ts`:** Add automated verification for Web App `POST /api/agents/run-cycle` risk-sizing compliance, duplicate-position prevention, and zero-dust Journal verification after open+close round-trip.
- [ ] **Multi-Timeframe & Symbol Switch Stress Audit (Web + Mobile):** Verify switching across `BTCUSDT`, `OANDA:XAUUSD`, `EURUSD`, `AAPL`, `SET:PTT` on `1m / 5m / 15m / 1h / 4h / 1d` causes zero stale bars, zero NaN indicator outputs, and zero console/logcat warnings.

### P1 — Trading Intelligence, Charting & PineTS Elevations
- [ ] **Mobile Chart — Interactive Horizontal Price-Alert Line & Quick Alert-From-Chart:** Draw active `PriceAlertItem` horizontal dashed lines directly on `VelaCandlestickChart.kt` with target labels so traders visually see where their alerts sit relative to candles and SMC zones.
- [ ] **Mobile Chart — Live Paper Position Entry / TP / SL Lines on Chart:** Render open paper `PositionItem` Entry (cyan solid), Take Profit (green dashed), and Stop Loss (red dashed) price lines + live P&L tag directly on `VelaCandlestickChart.kt` (matching Web App Vela chart parity!).
- [ ] **Web App PineTS Studio — Script Diagnostics & Execution Telemetry Bar:** Show compilation time, bar evaluation count, plot/box/line/label/table counts, and clear syntax error line numbers right below the PineTS editor in `TerminalTab.tsx`.
- [ ] **Mobile Auto-Bot — Closed Trade History Ledger & Win/Loss Review:** Persist the last 50 closed paper trades (`ClosedTradeRecord`) in `LocalPrefs` and display them in Menu → Journal & Risk dialog alongside Edge Score, Win Rate, Profit Factor, and Max Drawdown.

### P2 — UX Polish, Complete 5-Language i18n & AI Live Experience
- [ ] **Mobile 5-Language i18n Audit (`th / en / zh / vi / id`):** Eliminate remaining hardcoded Thai strings in `IndicatorLibraryDialog.kt`, `MenuScreen.kt`, `QuantAiScreen.kt`, `AlertsScreen.kt`, and `WatchlistScreen.kt` so switching to English, Chinese, Vietnamese, or Indonesian is 100% native across every dialog.
- [ ] **Web App Live System Diagnostics Modal / Header Pill:** Surface `/api/system/diagnostics` (9-engine green/amber health status + Gemini Live 65K TPM gauge + 26 MCP tools status) as a compact clickable health pill in the Web App header.
- [ ] **Mobile Watchlist — Pull-to-Refresh & Live Bid/Ask Spread / Session Badge:** Add crisp refresh indicator + market session status (`24/7 CRYPTO`, `FOREX OPEN`, `US MARKET`, `SET`) on Watchlist rows.
- [ ] **Web App Chart — Pine Signal Marker De-Cluttering:** Prevent overlapping `Long`/`Short` Pine strategy labels on `1m` charts in `VelaChartView.tsx` by keeping only the most recent non-overlapping strategy entries/exits or condensing label text.

### P3 — Performance, Code Health & Architecture
- [ ] **Web App Bundle Chunk Splitting:** Configure Vite `manualChunks` in `apps/terminal/vite.config.ts` to split `@luxalgo/vela`, React/Lucide, and tabs so the main JS chunk drops below the 500 kB Vite warning threshold.
- [ ] **Mobile Chart Canvas Allocation Optimization:** Audit `VelaCandlestickChart.kt` `Canvas` draw pass to minimize per-frame `Path`/`List` allocations for buttery 120Hz scrolling on Galaxy S22 Ultra.
- [ ] **Upstream 9-Repo Sync Check:** Run `pnpm check-upstream` periodically to detect new commits/features in the 9 LuxAlgo upstream repositories and log upgrade candidates in `docs/LOOP_BACKLOG.md`.
