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
- [x] **Web App 4-Agent & Guardrail E2E Tests in `loop-engineering-qa.ts` (Cycle 10):** Added read-only live guardrail schema & zero-dust Journal audit plus 3 isolated `createApiApp` E2E tests (`POST /agents/run-cycle` risk-sizing compliance under `$5K` cap, duplicate-position stacking guard, and open+close round-trip zero-dust Journal + zero leftover OCO legs + `$4` tiny-cap clean block). Fixed real bug in `packages/llm-router/src/orchestrator.ts` where Stage 2 Risk Officer read non-existent `execSnap.status.guardrails.maxPositionSize` (always falling back to `$20K`) instead of top-level `execSnap.guardrails.maxPositionSize` (`{ notional, quantity }`) / `unlimitedPositionSize`, switched sizing rounding to floor-down with explicit `proposedQty <= 0` block, and exposed sizing audit fields on Stage 2 `data`.
- [x] **Multi-Timeframe & Symbol Switch Stress Audit (Web + Mobile) (Cycle 11):** Probed `BTCUSDT`, `OANDA:XAUUSD`, `EURUSD`, `AAPL`, `SET:PTT` × `1m / 5m / 15m / 1h / 4h / 1d`. Fixed Web `MarketFeedHub` shorthand leak (`EURUSD` fell through to synthetic `$95.58` / `$44.97` equity instead of `FX:EURUSD` `~1.07`), capped synthetic `1d` volatility at `2.2%/bar` (preventing `AAPL 1d` `-80%` collapse), upgraded `barCache` with per-TF freshness TTL & requested-`limit` expansion, added `sanitizeMarketBars` (strips NaN/negative/inverted/dup/unsorted bars), added `selectionSeqRef` stale-response guard in `App.tsx`, gated `VelaChartView` Pine overlays & OHLC HUD on both `symbol` AND `timeframe` with 5dp forex formatting. Fixed Mobile `StandaloneMarketClient.kt` Yahoo `4h` returning un-aggregated `1h` bars via pure `MarketBarNormalizer` (`sanitize` + `aggregateToTimeframe`), added `barLoadSeq` race guard & non-finite/loadingBars tick guard in `TradingStore.kt`. Added `[MarketStress]` 5×6 matrix test in `loop-engineering-qa.ts` and `MultiTimeframeSwitchStressTest.kt` (3 tests).

### P1 — Trading Intelligence, Charting & PineTS Elevations
- [ ] **Mobile Chart — Interactive Horizontal Price-Alert Line & Quick Alert-From-Chart:** Draw active `PriceAlertItem` horizontal dashed lines directly on `VelaCandlestickChart.kt` with target labels so traders visually see where their alerts sit relative to candles and SMC zones.
- [ ] **Mobile Chart — Live Paper Position Entry / TP / SL Lines on Chart:** Render open paper `PositionItem` Entry (cyan solid), Take Profit (green dashed), and Stop Loss (red dashed) price lines + live P&L tag directly on `VelaCandlestickChart.kt` (matching Web App Vela chart parity!).
- [ ] **Web App PineTS Studio — Script Diagnostics & Execution Telemetry Bar:** Show compilation time, bar evaluation count, plot/box/line/label/table counts, and clear syntax error line numbers right below the PineTS editor in `TerminalTab.tsx`.
- [ ] **Mobile Auto-Bot — Closed Trade History Ledger & Win/Loss Review:** Persist the last 50 closed paper trades (`ClosedTradeRecord`) in `LocalPrefs` and display them in Menu → Journal & Risk dialog alongside Edge Score, Win Rate, Profit Factor, and Max Drawdown.
- [ ] **Live Server Reload & Legacy Stacked BTCUSDT Paper Position Hygiene (discovered Cycle 10):** Live `127.0.0.1:4000` still runs the pre-Cycle-10 process (`tsx server/index.ts --prod`, no hot-reload) and carries 1 pre-Cycle-8 stacked paper position (`BTCUSDT 1.5179`, ~$74.8K > `$50K` notional cap). Restart server cleanly when convenient so the Cycle 10 Risk Officer fix is active live, and flatten/reset simulator if clean slate is desired.

### P2 — UX Polish, Complete 5-Language i18n & AI Live Experience
- [ ] **Mobile 5-Language i18n Audit (`th / en / zh / vi / id`):** Eliminate remaining hardcoded Thai strings in `IndicatorLibraryDialog.kt`, `MenuScreen.kt`, `QuantAiScreen.kt`, `AlertsScreen.kt`, and `WatchlistScreen.kt` so switching to English, Chinese, Vietnamese, or Indonesian is 100% native across every dialog.
- [ ] **Web App Live System Diagnostics Modal / Header Pill:** Surface `/api/system/diagnostics` (9-engine green/amber health status + Gemini Live 65K TPM gauge + 26 MCP tools status) as a compact clickable health pill in the Web App header.
- [ ] **Mobile Watchlist — Pull-to-Refresh & Live Bid/Ask Spread / Session Badge:** Add crisp refresh indicator + market session status (`24/7 CRYPTO`, `FOREX OPEN`, `US MARKET`, `SET`) on Watchlist rows.
- [ ] **Web App Chart — Pine Signal Marker De-Cluttering:** Prevent overlapping `Long`/`Short` Pine strategy labels on `1m` charts in `VelaChartView.tsx` by keeping only the most recent non-overlapping strategy entries/exits or condensing label text.
- [ ] **QA Harness Field-Name Parity (`barsEvaluated` & `estimate`) (discovered Cycle 10):** `scripts/loop-engineering-qa.ts` currently logs `result.barsCount` (`bars=0`) for `/api/pine/run` and `result.rate` (`rate=n/a`) for `/api/intel/edge/preset`; align assertions with `barsEvaluated` and `estimate` (and validate `barsEvaluated > 0` and finite `estimate`).
- [ ] **Web App `TerminalTab` Live-Tick & Pine Run Cross-TF Verification (discovered Cycle 11):** Live `127.0.0.1:4000` still serves pre-Cycle-10/11 backend (`EURUSD` shorthand returns `$95` until restart). After restart, confirm `EURUSD` resolves to `FX:EURUSD` (`~1.07`) live and PineTS re-run on `1m/5m/15m/1h/4h/1d` updates `timeframe` atomically.

### P3 — Performance, Code Health & Architecture
- [ ] **Web App Bundle Chunk Splitting:** Configure Vite `manualChunks` in `apps/terminal/vite.config.ts` to split `@luxalgo/vela`, React/Lucide, and tabs so the main JS chunk drops below the 500 kB Vite warning threshold.
- [ ] **Mobile Chart Canvas Allocation Optimization:** Audit `VelaCandlestickChart.kt` `Canvas` draw pass to minimize per-frame `Path`/`List` allocations for buttery 120Hz scrolling on Galaxy S22 Ultra.
- [ ] **Upstream 9-Repo Sync Check:** Run `pnpm check-upstream` periodically to detect new commits/features in the 9 LuxAlgo upstream repositories and log upgrade candidates in `docs/LOOP_BACKLOG.md`.
