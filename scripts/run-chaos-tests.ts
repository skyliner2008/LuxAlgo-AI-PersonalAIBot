import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  DAILY_RPD_COOLDOWN_MS,
  DEFAULT_MAX_FUTURE_QUOTE_SKEW_MS,
  DEFAULT_MAX_HOLD_15M_MS,
  DEFAULT_MAX_HOLD_1D_MS,
  DEFAULT_MAX_HOLD_1H_MS,
  DEFAULT_MAX_HOLD_1M_MS,
  DEFAULT_MAX_HOLD_4H_MS,
  DEFAULT_OPEN_GAP_WINDOW_MINUTES,
  DEFAULT_REGIME_CONFIRM_BARS,
  INTRADAY_THROTTLE_RISK_MULTIPLIER,
  INTRADAY_THROTTLE_TRIGGER_RATIO,
  GeminiLiveSessionManager,
  LIVE_RECONNECT_MAX_ATTEMPTS,
  LIVE_RECONNECT_MAX_MS,
  LIVE_TOOL_CALL_TIMEOUT_MS,
  computeLiveReconnectDelayMs,
  MARKET_VIEW_HALF_LIFE_DAYS,
  MAX_OPEN_GAP_BPS_CRYPTO,
  MAX_OPEN_GAP_BPS_EQUITY,
  MAX_OPEN_GAP_BPS_FX,
  MAX_OPEN_GAP_BPS_METALS,
  MAX_SPREAD_BPS_CRYPTO,
  MAX_SPREAD_BPS_EQUITY,
  MAX_SPREAD_BPS_FX,
  MAX_SPREAD_BPS_METALS,
  MS_PER_UTC_DAY,
  RATE_LIMIT_COOLDOWN_MS,
  STALE_QUOTE_MAX_AGE_15M_MS,
  STALE_QUOTE_MAX_AGE_1H_MS,
  STALE_QUOTE_MAX_AGE_1M_MS,
  TIMEOUT_COOLDOWN_MS,
  TRANSIENT_SERVER_COOLDOWN_MS,
  applySlippageToFillPrice,
  classifyGeminiErrorCooldownMs,
  classifyWebTaskCascade,
  computeBidAskSpreadBps,
  computeDynamicStopUpdate,
  computeHalfKellyRiskCap,
  computeHtfBiasFromEmas,
  computeOpenGapBps,
  computeRecencyWeight,
  computeVolatilityScaleFactor,
  countConsecutiveLosses,
  earliestGeminiRetrySec,
  evaluateCircuitBreaker,
  evaluateDailyTradeCapAndProfitLock,
  evaluateForcedDeleverageWaterfall,
  evaluateAtrStopAndMinRrGuard,
  evaluateClusterNetDeltaGuard,
  evaluateIntradayHwmThrottle,
  evaluateMarginLiquidationGuard,
  evaluateOrderRateLimitAndIdempotency,
  evaluatePortfolioCorrelationGuard,
  evaluatePostLossRecoveryGuard,
  evaluatePreTradeAdmission,
  evaluatePyramidingScaleInGuard,
  evaluateQuantRegimeSignal,
  evaluateQuoteFreshnessGuard,
  evaluateSessionBlackoutGuard,
  evaluateSpreadAndGapGuard,
  evaluateTimeStopExit,
  evaluateTrailingDrawdownFloor,
  evaluateVolatilityLiquidityGuard,
  executeToolWithTimeout,
  extractBiasSignature,
  findSupersededMemoryIds,
  flushAudioBufferOnBargeIn,
  isFatalGeminiAuthError,
  isGeminiModelOnCooldown,
  isInFridayPreCloseWindow,
  normalizeLiveThinkingLevel,
  noteGeminiModelCooldown,
  pcm24kChunksToWavBase64,
  rankAgentMemories,
  resetGeminiModelCooldowns,
  resolveAssetSlippageBps,
  resolveBaselineAtrPct,
  resolveCorrelationCluster,
  resolveDefaultMaxHoldMs,
  resolveEffectiveLiveTransport,
  resolveMaxLeverage,
  resolveMaxOpenGapBps,
  resolveMaxQuoteAgeMs,
  resolveMaxSpreadBps,
  resolveRegimeSequenceWithHysteresis,
  runMultiRegimeReplayBenchmark,
  runWalkForwardValidation,
  sanitizeGeminiLiveModel,
  stepRegimeHysteresis,
  TpmBudgetGovernor,
} from "../packages/llm-router/src/index.js";
import { exportWorkspaceBackup, restoreWorkspaceBackup } from "../apps/terminal/server/backup.js";
import { runSafetyChaosSuite } from "../apps/terminal/server/chaos.js";
import { LuxAlgoKernel } from "../apps/terminal/server/kernel.js";
import {
  BREAKEVEN_RUNNER_BUFFER_BPS,
  MAX_SCALED_SLIPPAGE_BPS,
  PARTIAL_TP_FRACTION,
  computeBreakevenRunnerStop,
  computeCarryCostUsd,
  computePartialTp1Level,
  computeScaledSlippage,
  countCryptoFundingEvents,
  countOvernightRolloverUnits,
  createPersistentSimulator,
  evaluateOrderFillAndTif,
  evaluateQuantizedTrailingStop,
  normalizeOrderPrecision,
  resolveCarryAssetClass,
  roundPriceToTick,
  splitQuantityForPartialTp,
} from "../packages/engines/execution/src/persistent-simulator.js";

async function main(): Promise<void> {
  console.log("\n=== LuxAlgo-AI Milestone 4 — Automated Safety, Chaos & Backup Suite ===\n");

  const tempRoot = mkdtempSync(join(tmpdir(), "luxalgo-ai-e2e-"));
  const dataDir = join(tempRoot, "data");
  const strategiesDir = join(tempRoot, "strategies");

  let kernel: LuxAlgoKernel | null = null;
  try {
    kernel = new LuxAlgoKernel({
      rootDir: process.cwd(),
      dataDir,
      strategiesDir,
      defaultFeedMode: "synthetic-us",
      defaultSymbol: "NVDA",
      defaultTimeframe: "1m",
      startingEquity: 100_000,
    });

    // Seed a strategy, memory note, and fill so backup/restore round-trip is tested end-to-end
    kernel.pine.saveStrategy(
      "chaos-backup-test",
      '//@version=6\nstrategy("Chaos Test", overlay=true)\nplot(close)\n',
      false,
    );
    kernel.agents.addMemory({
      category: "playbook",
      symbol: "NVDA",
      content: "Never size above 1% risk when GEX is deeply negative.",
      source: "user",
    });

    const report = await runSafetyChaosSuite(kernel);

    // Extra Check 8: Full Backup Export -> Restore Round-Trip on a fresh kernel
    const exported = exportWorkspaceBackup(kernel);
    const dataDir2 = join(tempRoot, "data-restored");
    const stratDir2 = join(tempRoot, "strategies-restored");
    const kernel2 = new LuxAlgoKernel({
      rootDir: process.cwd(),
      dataDir: dataDir2,
      strategiesDir: stratDir2,
      defaultFeedMode: "synthetic-us",
      defaultSymbol: "NVDA",
      defaultTimeframe: "1m",
      startingEquity: 100_000,
    });
    let roundTripPassed = false;
    let roundTripDetail = "";
    try {
      const summary = restoreWorkspaceBackup(kernel2, exported, { replaceJournal: true });
      const restoredStrat = kernel2.pine.getStrategy("chaos-backup-test");
      const restoredMem = kernel2.agents.listMemory().find((m) => m.content.includes("GEX is deeply negative"));
      if (!restoredStrat || !restoredMem) {
        throw new Error("Restored kernel missing strategy or playbook memory");
      }
      roundTripPassed = true;
      roundTripDetail = `Restored ${summary.restoredStrategies} strategy, ${summary.restoredMemory} memory note(s), guardrails=${summary.guardrailsRestored}, risk=${summary.riskConfigRestored}.`;
    } catch (e) {
      roundTripDetail = e instanceof Error ? e.message : String(e);
    } finally {
      await kernel2.stop();
    }

    // Extra Check 9: Gemini Live Model Sanitizer, Transport Guardrails & 24kHz PCM->WAV
    let liveCompliancePassed = false;
    let liveComplianceDetail = "";
    try {
      const m38 = sanitizeGeminiLiveModel("gemini-3.8-live");
      const m4 = sanitizeGeminiLiveModel("gemini-4-live");
      const mDup = sanitizeGeminiLiveModel("gemini-live-duplex-1");
      if (m38.model !== "gemini-live-1" || !m38.substituted) throw new Error("gemini-3.8-live did not upgrade to gemini-live-1");
      if (m4.model !== "gemini-4-live" || resolveEffectiveLiveTransport("gemini-4-live", "live-interactions") !== "bidi-ws") {
        throw new Error("gemini-4-live must lock transport to bidi-ws");
      }
      if (
        mDup.model !== "gemini-live-duplex-1" ||
        resolveEffectiveLiveTransport("gemini-live-duplex-1", "bidi-ws") !== "live-interactions" ||
        normalizeLiveThinkingLevel("gemini-live-duplex-1", "minimal") !== "low"
      ) {
        throw new Error("gemini-live-duplex-1 transport/thinking guardrail failed");
      }
      const zeroLeading = Buffer.from([0, 0, 0, 0]).toString("base64");
      const audioSample = Buffer.from([12, 34, 56, 78, 90, 12]).toString("base64");
      const wavB64 = pcm24kChunksToWavBase64([zeroLeading, audioSample]);
      const wavBuf = wavB64 ? Buffer.from(wavB64, "base64") : null;
      if (!wavBuf || wavBuf.toString("ascii", 0, 4) !== "RIFF" || wavBuf.toString("ascii", 8, 12) !== "WAVE" || wavBuf.length !== 50) {
        throw new Error("PCM 24kHz -> WAV wrapper or leading-zero filter failed");
      }
      liveCompliancePassed = true;
      liveComplianceDetail = `gemini-3.8-live -> ${m38.model}, gemini-4-live -> bidi-ws, duplex minimal -> low, WAV header valid (${wavBuf.length}B).`;
    } catch (e) {
      liveComplianceDetail = e instanceof Error ? e.message : String(e);
    }

    // Extra Check 10: Free-Tier 65,000 TPM Sliding-Window Governor + Real-Time Pulse & 26 Tools
    let tpmGovPassed = false;
    let tpmGovDetail = "";
    try {
      const gov = new TpmBudgetGovernor(65_000);
      const t0 = 1_000_000;
      const c1 = gov.canSpend(20_000, t0);
      if (!c1.allowed || c1.compactMode) throw new Error("20K spend should be allowed in normal mode");
      gov.record(49_000, "request", t0); // > 75% soft limit (48,750)
      const sCompact = gov.getStatus(15, t0 + 1000);
      if (!sCompact.compactMode || sCompact.throttled || sCompact.recommendedPulseIntervalSec < 25) {
        throw new Error(`Expected compactMode + adaptive slowdown, got ${JSON.stringify(sCompact)}`);
      }
      const cBlock = gov.canSpend(12_000, t0 + 2000); // 49K + 12K = 61K > 58.5K hard limit
      if (cBlock.allowed || cBlock.waitMs <= 0) throw new Error("Hard 90% TPM ceiling did not block overflow");
      const sAfterWindow = gov.getStatus(15, t0 + 61_000);
      if (sAfterWindow.usedTpm !== 0 || sAfterWindow.throttled) throw new Error("Sliding window failed to expire after 60s");

      const pulse = await kernel.agents.runRealtimePulse({ symbol: "NVDA", trigger: "manual-pulse-readonly", lang: "th" });
      const toolCount = kernel.getTools().length;
      if (!pulse.id || toolCount < 26) throw new Error(`Expected >= 26 unified tools and valid pulse, got tools=${toolCount}`);
      tpmGovPassed = true;
      tpmGovDetail = `65K TPM compact@75% (${sCompact.recommendedPulseIntervalSec}s), hard-gate@90%, 60s expiry ok; pulse=${pulse.bias}(${pulse.confidence}%), tools=${toolCount}.`;
    } catch (e) {
      tpmGovDetail = e instanceof Error ? e.message : String(e);
    }

    // Extra Check 11: Multi-Regime 4-Agent Replay Benchmark (Chop/Spike Filter Verification)
    let regimeBenchPassed = false;
    let regimeBenchDetail = "";
    try {
      const bm = runMultiRegimeReplayBenchmark();
      if (!bm.trendKept) throw new Error(`Regime filter hurt trend capture: ${JSON.stringify(bm)}`);
      if (bm.filteredChopTrades >= bm.baselineChopTrades) {
        throw new Error(`Expected fewer chop/spike whipsaws, got ${bm.filteredChopTrades} vs ${bm.baselineChopTrades}`);
      }
      if (bm.filteredTotalPnl <= bm.baselineTotalPnl) {
        throw new Error(`Expected higher risk-adjusted net PnL, got ${bm.filteredTotalPnl} vs ${bm.baselineTotalPnl}`);
      }
      regimeBenchPassed = true;
      regimeBenchDetail = `chop/spike trades ${bm.baselineChopTrades}->${bm.filteredChopTrades}, chopPnL $${bm.baselineChopPnl}->$${bm.filteredChopPnl}, totalPnL $${bm.baselineTotalPnl}->$${bm.filteredTotalPnl}, maxDD $${bm.baselineMaxDd}->$${bm.filteredMaxDd}.`;
    } catch (e) {
      regimeBenchDetail = e instanceof Error ? e.message : String(e);
    }

    // Extra Check 12: Dynamic ATR Breakeven/Trailing-Stop & HTF Alignment Cross-Platform Parity
    let dynStopHtfPassed = false;
    let dynStopHtfDetail = "";
    try {
      const near = (a: number | null, b: number, label: string) => {
        if (a === null || Math.abs(a - b) > 1e-6) {
          throw new Error(`${label}: expected=${b} got=${a}`);
        }
      };
      const noMove = computeDynamicStopUpdate({ side: "long", entryPrice: 100, currentPrice: 101, currentStopLoss: 97, atrValue: 2 });
      const beLong = computeDynamicStopUpdate({ side: "long", entryPrice: 100, currentPrice: 102, currentStopLoss: 97, atrValue: 2 });
      const trLong = computeDynamicStopUpdate({ side: "long", entryPrice: 100, currentPrice: 104, currentStopLoss: beLong.nextStopLoss, atrValue: 2 });
      const pbLong = computeDynamicStopUpdate({ side: "long", entryPrice: 100, currentPrice: 103, currentStopLoss: trLong.nextStopLoss, atrValue: 2 });
      const beShort = computeDynamicStopUpdate({ side: "short", entryPrice: 100, currentPrice: 98, currentStopLoss: 103, atrValue: 2 });
      const trShort = computeDynamicStopUpdate({ side: "short", entryPrice: 100, currentPrice: 96, currentStopLoss: beShort.nextStopLoss, atrValue: 2 });
      const pbShort = computeDynamicStopUpdate({ side: "short", entryPrice: 100, currentPrice: 97.5, currentStopLoss: trShort.nextStopLoss, atrValue: 2 });
      if (noMove.mode !== "unchanged" || beLong.mode !== "breakeven" || trLong.mode !== "trailing" || pbLong.mode !== "unchanged") {
        throw new Error("Long dynamic stop state transition mismatch");
      }
      if (beShort.mode !== "breakeven" || trShort.mode !== "trailing" || pbShort.mode !== "unchanged") {
        throw new Error("Short dynamic stop state transition mismatch");
      }
      near(noMove.nextStopLoss, 97, "long unchanged");
      near(beLong.nextStopLoss, 100.08, "long breakeven");
      near(trLong.nextStopLoss, 101.6, "long trailing");
      near(pbLong.nextStopLoss, 101.6, "long pullback ratchet");
      near(beShort.nextStopLoss, 99.92, "short breakeven");
      near(trShort.nextStopLoss, 98.4, "short trailing");
      near(pbShort.nextStopLoss, 98.4, "short pullback ratchet");

      if (computeHtfBiasFromEmas(110, 105, 100) !== "long") throw new Error("HTF long mismatch");
      if (computeHtfBiasFromEmas(90, 95, 100) !== "short") throw new Error("HTF short mismatch");
      if (computeHtfBiasFromEmas(102, 105, 100) !== "neutral") throw new Error("HTF neutral mismatch");
      if (computeHtfBiasFromEmas(100, null, 100) !== null) throw new Error("HTF null guard mismatch");

      const base = evaluateQuantRegimeSignal({ pineAction: "buy", tvRating: "BUY", tvAdx: 28, whaleMatchesSymbol: false, bullWhales: 0, bearWhales: 0 });
      const aligned = evaluateQuantRegimeSignal({ pineAction: "buy", tvRating: "BUY", tvAdx: 28, whaleMatchesSymbol: false, bullWhales: 0, bearWhales: 0, htfBias: "long" });
      const opposed = evaluateQuantRegimeSignal({ pineAction: "buy", tvRating: "BUY", tvAdx: 28, whaleMatchesSymbol: false, bullWhales: 0, bearWhales: 0, htfBias: "short" });
      if (aligned.htfAlignment !== "aligned" || aligned.confidence !== base.confidence + 8) {
        throw new Error(`Expected aligned +8: base=${base.confidence} aligned=${aligned.confidence}`);
      }
      if (opposed.htfAlignment !== "opposed" || opposed.confidence !== base.confidence - 18 || opposed.confidence >= 60) {
        throw new Error(`Expected opposed -18 (<60): base=${base.confidence} opposed=${opposed.confidence}`);
      }

      dynStopHtfPassed = true;
      dynStopHtfDetail = `L:97->100.08->101.6(hold), S:103->99.92->98.4(hold), HTF conf ${base.confidence}%->${aligned.confidence}%(aligned)/${opposed.confidence}%(opposed,blocked<60%).`;
    } catch (e) {
      dynStopHtfDetail = e instanceof Error ? e.message : String(e);
    }

    // Extra Check 13: Walk-Forward OOS Validation & Drawdown/Consecutive-Loss Circuit-Breaker Parity
    let walkForwardPassed = false;
    let walkForwardDetail = "";
    try {
      if (countConsecutiveLosses([-10, -25, -5, 100, -50]) !== 3) throw new Error("countConsecutiveLosses mismatch");
      if (countConsecutiveLosses([-10, 0, -5]) !== 1) throw new Error("breakeven must break loss streak");
      const t0 = 1_704_067_200_000;
      const cbDaily = evaluateCircuitBreaker({ equity: 94_900, dailyStartEquity: 100_000, dailyLossLimitUsd: 5_000, consecutiveLosses: 4, lastLossAtMs: t0, nowMs: t0 + 60_000 });
      if (!cbDaily.blocked || cbDaily.reason !== "DAILY_LOSS_LIMIT") throw new Error("Daily loss must take priority");
      const cbHold = evaluateCircuitBreaker({ equity: 99_000, dailyStartEquity: 100_000, dailyLossLimitUsd: 5_000, consecutiveLosses: 3, lastLossAtMs: t0, nowMs: t0 + 10 * 60_000 });
      if (!cbHold.blocked || cbHold.reason !== "CONSECUTIVE_LOSS_COOLDOWN" || cbHold.cooldownRemainingMs !== 20 * 60_000) {
        throw new Error(`Cooldown mismatch: ${JSON.stringify(cbHold)}`);
      }
      const cbResumed = evaluateCircuitBreaker({ equity: 99_000, dailyStartEquity: 100_000, dailyLossLimitUsd: 5_000, consecutiveLosses: 3, lastLossAtMs: t0, nowMs: t0 + 30 * 60_000 });
      if (cbResumed.blocked) throw new Error("Cooldown must expire at 30m");

      const wf = runWalkForwardValidation();
      if (wf.folds.length !== 3) throw new Error(`Expected 3 folds, got ${wf.folds.length}`);
      if (wf.oosFilteredPnl < wf.oosBaselinePnl) {
        throw new Error(`OOS filtered PnL regressed: ${wf.oosFilteredPnl} < ${wf.oosBaselinePnl}`);
      }
      if (wf.oosFilteredMaxDd > wf.oosBaselineMaxDd + 1e-6) {
        throw new Error(`OOS maxDD regressed: ${wf.oosFilteredMaxDd} > ${wf.oosBaselineMaxDd}`);
      }
      if (wf.thresholdSpread > 10) {
        throw new Error(`Parameter instability: thresholds=${JSON.stringify(wf.selectedThresholds)}`);
      }
      walkForwardPassed = true;
      walkForwardDetail = `3-fold OOS PnL $${wf.oosBaselinePnl}->$${wf.oosFilteredPnl}, maxDD $${wf.oosBaselineMaxDd}->$${wf.oosFilteredMaxDd}, thr=${wf.selectedThresholds.join("/")}, cbTrips=${wf.totalBreakerTrips}.`;
    } catch (e) {
      walkForwardDetail = e instanceof Error ? e.message : String(e);
    }

    // Extra Check 14: Web Free-Tier Gemini Quota/RPD/429/503 Cooldown & Cascade Parity (TS == Kotlin)
    let geminiCascadePassed = false;
    let geminiCascadeDetail = "";
    try {
      if (classifyGeminiErrorCooldownMs("429 Rate limit exceeded (20 requests per day on Free Tier)") !== DAILY_RPD_COOLDOWN_MS) {
        throw new Error("Daily RPD cooldown mismatch");
      }
      if (classifyGeminiErrorCooldownMs("HTTP 429 RESOURCE_EXHAUSTED quota exceeded") !== RATE_LIMIT_COOLDOWN_MS) {
        throw new Error("429 cooldown mismatch");
      }
      if (classifyGeminiErrorCooldownMs("Request timed out after 14s") !== TIMEOUT_COOLDOWN_MS) {
        throw new Error("Timeout cooldown mismatch");
      }
      if (classifyGeminiErrorCooldownMs("HTTP 502 Bad Gateway") !== TRANSIENT_SERVER_COOLDOWN_MS) {
        throw new Error("502 cooldown mismatch");
      }
      if (classifyGeminiErrorCooldownMs("HTTP 401 API_KEY_INVALID") !== 0 || !isFatalGeminiAuthError("HTTP 403 permission_denied")) {
        throw new Error("Fatal auth guard mismatch");
      }
      const deepCascade = classifyWebTaskCascade("Analyze SMC order block and liquidity sweep 4-agent strategy");
      if (deepCascade[0] !== "gemini-3.5-flash-lite") {
        throw new Error(`Expected 500-RPD flash-lite first in deep cascade, got ${deepCascade[0]}`);
      }
      const now = 1_000_000;
      const cm = new Map<string, number>([
        ["gemini-3.5-flash-lite", now + 12_500],
        ["gemini-helium", now + 900_000],
      ]);
      const retrySec = earliestGeminiRetrySec(deepCascade, cm, now);
      if (retrySec !== 13) throw new Error(`Expected earliest retry 13s, got ${retrySec}`);
      geminiCascadePassed = true;
      geminiCascadeDetail = `RPD=15m 429=60s TO=45s 50x=30s deepFirst=${deepCascade[0]} retryHint=${retrySec}s.`;
    } catch (e) {
      geminiCascadeDetail = e instanceof Error ? e.message : String(e);
    }

    // Extra Check 15: Portfolio Correlation & Multi-Symbol Exposure Cap Parity (TS == Kotlin)
    let correlationGuardPassed = false;
    let correlationGuardDetail = "";
    try {
      const cBtc = resolveCorrelationCluster("BINANCE:BTCUSDT");
      const cEth = resolveCorrelationCluster("ETH-USD");
      const cXau = resolveCorrelationCluster("OANDA:XAUUSD");
      const cXag = resolveCorrelationCluster("XAGUSD");
      const cPtt = resolveCorrelationCluster("PTT.BK");
      const cSqqq = resolveCorrelationCluster("SQQQ");
      const cNvda = resolveCorrelationCluster("NASDAQ:NVDA");
      if (cBtc !== "CRYPTO_MAJOR" || cEth !== "CRYPTO_MAJOR") throw new Error(`Crypto cluster mismatch: ${cBtc}/${cEth}`);
      if (cXau !== "METALS" || cXag !== "METALS") throw new Error(`Metals cluster mismatch: ${cXau}/${cXag}`);
      if (cPtt !== "THAI_SET") throw new Error(`Thai SET cluster mismatch: ${cPtt}`);
      if (cSqqq === cNvda) throw new Error("Inverse ETF SQQQ must not cluster with NVDA");

      const cryptoStack = evaluatePortfolioCorrelationGuard({
        equity: 100_000,
        symbol: "ETHUSDT",
        side: "long",
        proposedNotionalUsd: 20_000,
        positions: [{ symbol: "BTCUSDT", side: "long", notionalUsd: 20_000 }],
      });
      if (cryptoStack.allowed || cryptoStack.reason !== "CORRELATED_EXPOSURE_CAP") {
        throw new Error(`Expected CORRELATED_EXPOSURE_CAP for BTC+ETH $40K: ${JSON.stringify(cryptoStack)}`);
      }
      const metalConflict = evaluatePortfolioCorrelationGuard({
        equity: 100_000,
        symbol: "XAGUSD",
        side: "long",
        proposedNotionalUsd: 10_000,
        positions: [{ symbol: "XAUUSD", side: "long", notionalUsd: 10_000 }],
      });
      if (metalConflict.allowed || metalConflict.reason !== "CORRELATED_CLUSTER_CONFLICT") {
        throw new Error(`Expected CORRELATED_CLUSTER_CONFLICT for XAU+XAG: ${JSON.stringify(metalConflict)}`);
      }
      const cryptoHedge = evaluatePortfolioCorrelationGuard({
        equity: 100_000,
        symbol: "ETHUSDT",
        side: "short",
        proposedNotionalUsd: 15_000,
        positions: [{ symbol: "BTCUSDT", side: "long", notionalUsd: 15_000 }],
      });
      if (!cryptoHedge.allowed || Math.abs(cryptoHedge.projectedGrossExposureUsd - 30_000) > 1e-6) {
        throw new Error(`Opposite-side hedge should be allowed: ${JSON.stringify(cryptoHedge)}`);
      }
      const grossCap = evaluatePortfolioCorrelationGuard({
        equity: 100_000,
        symbol: "KO",
        side: "long",
        proposedNotionalUsd: 20_000,
        positions: [
          { symbol: "BTCUSDT", side: "long", notionalUsd: 30_000 },
          { symbol: "XAUUSD", side: "long", notionalUsd: 30_000 },
          { symbol: "JNJ", side: "long", notionalUsd: 25_000 },
        ],
      });
      if (grossCap.allowed || grossCap.reason !== "PORTFOLIO_GROSS_EXPOSURE_CAP") {
        throw new Error(`Expected PORTFOLIO_GROSS_EXPOSURE_CAP ($105K>$100K): ${JSON.stringify(grossCap)}`);
      }
      const uncorrelatedOk = evaluatePortfolioCorrelationGuard({
        equity: 100_000,
        symbol: "SQQQ",
        side: "long",
        proposedNotionalUsd: 15_000,
        positions: [{ symbol: "NVDA", side: "long", notionalUsd: 20_000 }],
      });
      if (!uncorrelatedOk.allowed || Math.abs(uncorrelatedOk.projectedGrossExposureUsd - 35_000) > 1e-6) {
        throw new Error(`Uncorrelated/inverse SQQQ should be allowed: ${JSON.stringify(uncorrelatedOk)}`);
      }
      correlationGuardPassed = true;
      correlationGuardDetail = `crypto=$40K->${cryptoStack.reason} metals=$20K->${metalConflict.reason} hedge=$30K->ok gross=$105K->${grossCap.reason} sqqq=ok.`;
    } catch (e) {
      correlationGuardDetail = e instanceof Error ? e.message : String(e);
    }

    // Extra Check 16: Volatility-Scaled Sizing & Asset-Class Liquidity Slippage Parity (TS == Kotlin)
    let volSlippagePassed = false;
    let volSlippageDetail = "";
    try {
      if (resolveAssetSlippageBps("BINANCE:BTCUSDT") !== 3.0) throw new Error("BTC slippage != 3bp");
      if (resolveAssetSlippageBps("OANDA:XAUUSD") !== 2.5) throw new Error("XAU slippage != 2.5bp");
      if (resolveAssetSlippageBps("EUR/USD") !== 1.0) throw new Error("EURUSD slippage != 1bp");
      if (resolveAssetSlippageBps("NVDA") !== 2.0) throw new Error("NVDA slippage != 2bp");
      const buyBtc = applySlippageToFillPrice(50_000, "buy", 3.0);
      const sellBtc = applySlippageToFillPrice(50_000, "sell", 3.0);
      const buyXau = applySlippageToFillPrice(2_000, "buy", 2.5);
      const sellEur = applySlippageToFillPrice(1.1, "sell", 1.0);
      const buyNvda = applySlippageToFillPrice(100, "buy", 2.0);
      if (Math.abs(buyBtc - 50_015) > 1e-6 || Math.abs(sellBtc - 49_985) > 1e-6) throw new Error("BTC slip price mismatch");
      if (Math.abs(buyXau - 2_000.5) > 1e-6 || Math.abs(sellEur - 1.09989) > 1e-6 || Math.abs(buyNvda - 100.02) > 1e-6) {
        throw new Error(`Slippage golden mismatch: xau=${buyXau} eur=${sellEur} nvda=${buyNvda}`);
      }
      const sNormal = computeVolatilityScaleFactor({ atrPct: 2.4, baselineAtrPct: resolveBaselineAtrPct("NVDA") });
      const sHigh = computeVolatilityScaleFactor({ atrPct: 9.0, baselineAtrPct: resolveBaselineAtrPct("BTCUSDT") });
      const sExtreme = computeVolatilityScaleFactor({ atrPct: 25.0, baselineAtrPct: resolveBaselineAtrPct("NVDA") });
      if (Math.abs(sNormal - 1.0) > 1e-6 || Math.abs(sHigh - 0.5) > 1e-6 || Math.abs(sExtreme - 0.25) > 1e-6) {
        throw new Error(`Vol scale mismatch: normal=${sNormal} high=${sHigh} extreme=${sExtreme}`);
      }
      volSlippagePassed = true;
      volSlippageDetail = `bps=3/2.5/1/2 buyBTC=${buyBtc} sellEUR=${sellEur.toFixed(5)} scale=1.0->0.5->0.25(floor).`;
    } catch (e) {
      volSlippageDetail = e instanceof Error ? e.message : String(e);
    }

    // Extra Check 17: 5-Layer Memory Recency Weighting & Contradiction-Supersede Parity (TS == Kotlin)
    let memoryPolicyPassed = false;
    let memoryPolicyDetail = "";
    try {
      const nowMs = 1_700_000_000_000;
      const dayMs = 86_400_000;
      const w0 = computeRecencyWeight(nowMs, nowMs, MARKET_VIEW_HALF_LIFE_DAYS, false);
      const w7 = computeRecencyWeight(nowMs - 7 * dayMs, nowMs, MARKET_VIEW_HALF_LIFE_DAYS, false);
      const w14 = computeRecencyWeight(nowMs - 14 * dayMs, nowMs, MARKET_VIEW_HALF_LIFE_DAYS, false);
      const wCore = computeRecencyWeight(nowMs - 60 * dayMs, nowMs, MARKET_VIEW_HALF_LIFE_DAYS, true);
      if (
        Math.abs(w0 - 1.0) > 1e-6 ||
        Math.abs(w7 - 0.5) > 1e-6 ||
        Math.abs(w14 - 0.25) > 1e-6 ||
        Math.abs(wCore - 1.0) > 1e-6
      ) {
        throw new Error(`Recency decay mismatch: w0=${w0} w7=${w7} w14=${w14} wCore=${wCore}`);
      }
      const sigLong = extractBiasSignature("BTCUSDT 15m LONG breakout bias");
      const sigThShort = extractBiasSignature("ทอง 15m ขาลงหลุดแนวรับ");
      const sigMixed = extractBiasSignature("Wait for long above 100 or short below 90 on BTCUSDT 15m");
      const sigNegated = extractBiasSignature("Avoid shorting BTCUSDT 15m into strong momentum");
      if (
        sigLong?.key !== "BTCUSDT|15m" ||
        sigLong.bias !== "LONG" ||
        sigThShort?.key !== "XAUUSD|15m" ||
        sigThShort.bias !== "SHORT" ||
        sigMixed !== null ||
        sigNegated !== null
      ) {
        throw new Error(`Bias signature mismatch: ${JSON.stringify({ sigLong, sigThShort, sigMixed, sigNegated })}`);
      }
      const existing = [
        { id: "m-playbook", createdAt: new Date(nowMs - 30 * dayMs).toISOString(), category: "playbook" as const, symbol: "BTCUSDT", content: "BTCUSDT 15m SHORT rule in playbook stays protected", source: "coach" as const },
        { id: "m-old-short", createdAt: new Date(nowMs - 14 * dayMs).toISOString(), category: "regime" as const, symbol: "BTCUSDT", content: "BTCUSDT 15m SHORT bias under EMA200", source: "coach" as const },
        { id: "m-other-tf", createdAt: new Date(nowMs - 2 * dayMs).toISOString(), category: "regime" as const, symbol: "BTCUSDT", content: "BTCUSDT 4h SHORT macro bias", source: "coach" as const },
        { id: "m-other-sym", createdAt: new Date(nowMs - 1 * dayMs).toISOString(), category: "reflection" as const, symbol: "XAUUSD", content: "XAUUSD 15m SHORT rejection", source: "coach" as const },
      ];
      const superseded = findSupersededMemoryIds(
        { category: "regime", symbol: "BTCUSDT", content: "BINANCE:BTCUSDT 15m LONG momentum flipped" },
        existing,
      );
      if (superseded.length !== 1 || superseded[0] !== "m-old-short") {
        throw new Error(`Expected only m-old-short superseded, got: ${JSON.stringify(superseded)}`);
      }
      const ranked = rankAgentMemories(
        [
          existing[0]!,
          existing[1]!,
          { id: "m-fresh", createdAt: new Date(nowMs - 3_600_000).toISOString(), category: "regime" as const, symbol: "BTCUSDT", content: "BTCUSDT 15m LONG fresh shift", source: "coach" as const },
        ],
        { symbol: "BTCUSDT", nowMs, limit: 3 },
      );
      if (ranked[0]?.note.id !== "m-playbook" || ranked[1]?.note.id !== "m-fresh" || ranked[2]?.note.id !== "m-old-short") {
        throw new Error(`Unexpected ranking order: ${JSON.stringify(ranked.map((r) => ({ id: r.note.id, s: r.score })))}`);
      }
      memoryPolicyPassed = true;
      memoryPolicyDetail = `decay=1.0/0.5/0.25 core=1.0 supersede=[${superseded.join(",")}] rank=${ranked.map((r) => r.note.id).join(">")}.`;
    } catch (e) {
      memoryPolicyDetail = e instanceof Error ? e.message : String(e);
    }

    // Extra Check 18: End-to-End 4-Asset Strategy Replay Parity Suite (BTC / XAU / EURUSD / AAPL)
    let multiAssetReplayPassed = false;
    let multiAssetReplayDetail = "";
    try {
      const assets = [
        { raw: "BINANCE:BTCUSDT", side: "buy" as const, entry: 50_000, expBps: 3.0, expFill: 50_015.0, atrPct: 9.0, expScale: 0.5, ema: [50_000, 49_500, 48_000] as const, expHtf: "long" },
        { raw: "OANDA:XAUUSD", side: "sell" as const, entry: 2_600, expBps: 2.5, expFill: 2_599.35, atrPct: 1.5, expScale: 1.0, ema: [2_600, 2_620, 2_650] as const, expHtf: "short" },
        { raw: "EUR/USD", side: "buy" as const, entry: 1.08, expBps: 1.0, expFill: 1.080108, atrPct: 0.6, expScale: 1.0, ema: [1.08, 1.082, 1.085] as const, expHtf: "short" },
        { raw: "AAPL", side: "buy" as const, entry: 220, expBps: 2.0, expFill: 220.044, atrPct: 12.0, expScale: 0.25, ema: [220, 218, 221] as const, expHtf: "neutral" },
      ];
      for (const a of assets) {
        const bps = resolveAssetSlippageBps(a.raw);
        const fill = applySlippageToFillPrice(a.entry, a.side, bps);
        const scale = computeVolatilityScaleFactor({ atrPct: a.atrPct, baselineAtrPct: resolveBaselineAtrPct(a.raw) });
        const htf = computeHtfBiasFromEmas(a.ema[0], a.ema[1], a.ema[2]);
        if (Math.abs(bps - a.expBps) > 1e-6 || Math.abs(fill - a.expFill) > 1e-6 || Math.abs(scale - a.expScale) > 1e-6 || htf !== a.expHtf) {
          throw new Error(`Asset ${a.raw} parity mismatch: bps=${bps} fill=${fill} scale=${scale} htf=${htf}`);
        }
      }
      // Regime + HTF alignment + chop dampening
      const btcAligned = evaluateQuantRegimeSignal({ pineAction: "buy", tvRating: "BUY", tvRsi: 55, tvAdx: 28, htfBias: "long", whaleMatchesSymbol: false, bullWhales: 0, bearWhales: 0 }, true);
      const eurOpposed = evaluateQuantRegimeSignal({ pineAction: "buy", tvRating: "NEUTRAL", tvRsi: 55, tvAdx: 24, htfBias: "short", whaleMatchesSymbol: false, bullWhales: 0, bearWhales: 0 }, true);
      const chopBars = Array.from({ length: 30 }, (_, i) => ({ time: 1_700_000_000 + i * 60, open: 220, high: 221, low: 219, close: i % 2 === 0 ? 220.4 : 219.6, volume: 100 }));
      const aaplChop = evaluateQuantRegimeSignal({ pineAction: "buy", tvRating: "NEUTRAL", tvRsi: 50, tvAdx: 12, htfBias: "neutral", whaleMatchesSymbol: false, bullWhales: 0, bearWhales: 0, bars: chopBars }, true);
      if (btcAligned.htfAlignment !== "aligned" || btcAligned.confidence < 75 || eurOpposed.htfAlignment !== "opposed" || eurOpposed.confidence >= 60 || !aaplChop.chopDampened) {
        throw new Error(`Regime parity failed: btc=${btcAligned.confidence} eur=${eurOpposed.confidence} aaplChop=${aaplChop.chopDampened}`);
      }
      // Dynamic ATR breakeven / trailing / monotonic hold across BTC, XAU, EURUSD
      const btcBe = computeDynamicStopUpdate({ side: "long", entryPrice: 50_015, currentPrice: 51_115, currentStopLoss: 48_500, atrValue: 1_000 });
      const btcTrail = computeDynamicStopUpdate({ side: "long", entryPrice: 50_015, currentPrice: 52_515, currentStopLoss: btcBe.nextStopLoss, atrValue: 1_000 });
      const btcHold = computeDynamicStopUpdate({ side: "long", entryPrice: 50_015, currentPrice: 51_800, currentStopLoss: btcTrail.nextStopLoss, atrValue: 1_000 });
      const xauBe = computeDynamicStopUpdate({ side: "short", entryPrice: 2_599.35, currentPrice: 2_577.35, currentStopLoss: 2_640, atrValue: 20 });
      const xauTrail = computeDynamicStopUpdate({ side: "short", entryPrice: 2_599.35, currentPrice: 2_549.35, currentStopLoss: xauBe.nextStopLoss, atrValue: 20 });
      const xauHold = computeDynamicStopUpdate({ side: "short", entryPrice: 2_599.35, currentPrice: 2_560, currentStopLoss: xauTrail.nextStopLoss, atrValue: 20 });
      const eurTrail = computeDynamicStopUpdate({ side: "long", entryPrice: 1.080108, currentPrice: 1.090108, currentStopLoss: 1.074, atrValue: 0.005 });
      if (
        btcBe.mode !== "breakeven" || Math.abs((btcBe.nextStopLoss ?? 0) - 50_055.012) > 1e-6 ||
        btcTrail.mode !== "trailing" || Math.abs((btcTrail.nextStopLoss ?? 0) - 51_315.0) > 1e-6 ||
        btcHold.mode !== "unchanged" || Math.abs((btcHold.nextStopLoss ?? 0) - 51_315.0) > 1e-6 ||
        xauBe.mode !== "breakeven" || Math.abs((xauBe.nextStopLoss ?? 0) - 2_597.27052) > 1e-6 ||
        xauTrail.mode !== "trailing" || Math.abs((xauTrail.nextStopLoss ?? 0) - 2_573.35) > 1e-6 ||
        xauHold.mode !== "unchanged" || Math.abs((xauHold.nextStopLoss ?? 0) - 2_573.35) > 1e-6 ||
        eurTrail.mode !== "trailing" || Math.abs((eurTrail.nextStopLoss ?? 0) - 1.084108) > 1e-6
      ) {
        throw new Error(`Dynamic stop parity mismatch`);
      }
      // Portfolio correlation cap & gross exposure guard
      const openBook = [
        { symbol: "BTCUSDT", side: "long" as const, notionalUsd: 25_000 },
        { symbol: "XAUUSD", side: "short" as const, notionalUsd: 20_000 },
        { symbol: "EURUSD", side: "long" as const, notionalUsd: 15_000 },
        { symbol: "AAPL", side: "long" as const, notionalUsd: 25_000 },
      ];
      const ethBlk = evaluatePortfolioCorrelationGuard({ equity: 100_000, symbol: "ETHUSDT", side: "long", proposedNotionalUsd: 10_000, positions: openBook });
      const msftBlk = evaluatePortfolioCorrelationGuard({ equity: 100_000, symbol: "MSFT", side: "long", proposedNotionalUsd: 20_000, positions: openBook });
      const xauHedge = evaluatePortfolioCorrelationGuard({ equity: 100_000, symbol: "XAUUSD", side: "long", proposedNotionalUsd: 10_000, positions: openBook });
      if (ethBlk.reason !== "CORRELATED_CLUSTER_CONFLICT" || msftBlk.reason !== "PORTFOLIO_GROSS_EXPOSURE_CAP" || !xauHedge.allowed) {
        throw new Error(`Correlation cap mismatch: eth=${ethBlk.reason} msft=${msftBlk.reason} xau=${xauHedge.allowed}`);
      }
      // Circuit breaker & consecutive-loss cooldown
      const streak = countConsecutiveLosses([-400, -350, -500, 900]);
      const cbCool = evaluateCircuitBreaker({ equity: 98_750, dailyStartEquity: 100_000, consecutiveLosses: streak, lastLossAtMs: 1_000_000, nowMs: 1_600_000 });
      const cbClear = evaluateCircuitBreaker({ equity: 98_750, dailyStartEquity: 100_000, consecutiveLosses: streak, lastLossAtMs: 1_000_000, nowMs: 3_100_000 });
      const cbDaily = evaluateCircuitBreaker({ equity: 94_900, dailyStartEquity: 100_000, consecutiveLosses: 0 });
      if (streak !== 3 || !cbCool.blocked || cbCool.cooldownRemainingMs !== 1_200_000 || cbClear.blocked || cbDaily.reason !== "DAILY_LOSS_LIMIT") {
        throw new Error(`Circuit breaker mismatch: streak=${streak} cool=${cbCool.cooldownRemainingMs} clear=${cbClear.blocked} daily=${cbDaily.reason}`);
      }
      // Real SQLite PersistentSimulator 4-asset OCO lifecycle: zero NaN, zero dust, zero orphaned legs
      const replaySim = createPersistentSimulator({
        id: "replay-sim",
        dbPath: join(tempRoot, "replay-sim.db"),
        startingEquity: 100_000,
        defaultFillPrice: 100,
        currency: "USD",
        enableLiquiditySlippage: true,
      });
      try {
        await replaySim.placeOrder({ clientOrderId: "r-btc", symbol: "BTCUSDT", side: "buy", type: "market", quantity: 0.2, referencePrice: 50_000, bracket: { takeProfitPrice: 52_000, stopLossPrice: 48_500 } });
        await replaySim.placeOrder({ clientOrderId: "r-xau", symbol: "XAUUSD", side: "sell", type: "market", quantity: 5, referencePrice: 2_600, bracket: { takeProfitPrice: 2_540, stopLossPrice: 2_630 } });
        await replaySim.placeOrder({ clientOrderId: "r-eur", symbol: "EURUSD", side: "buy", type: "market", quantity: 10_000, referencePrice: 1.08, bracket: { takeProfitPrice: 1.09, stopLossPrice: 1.074 } });
        await replaySim.placeOrder({ clientOrderId: "r-aapl", symbol: "AAPL", side: "buy", type: "market", quantity: 40, referencePrice: 220, bracket: { takeProfitPrice: 228, stopLossPrice: 214 } });
        replaySim.updatePrice("BTCUSDT", 52_100);
        replaySim.updatePrice("XAUUSD", 2_635);
        replaySim.updatePrice("EURUSD", 1.091);
        replaySim.updatePrice("AAPL", 229);
        const remPos = await replaySim.getPositions();
        const remOpen = await replaySim.listOrders({ status: "open" });
        const eq = await replaySim.getEquity();
        if (remPos.length !== 0 || remOpen.length !== 0 || !Number.isFinite(eq.equity) || !Number.isFinite(eq.cash)) {
          throw new Error(`Replay OCO cleanup failed: pos=${remPos.length} openOrders=${remOpen.length} eq=${eq.equity}`);
        }
        multiAssetReplayPassed = true;
        multiAssetReplayDetail = `4/4 assets (BTC/XAU/EURUSD/AAPL) <=1e-6 parity, pos=0 openLegs=0 dust=0 eq=$${eq.equity.toFixed(2)}.`;
      } finally {
        replaySim.closeDb();
      }
    } catch (e) {
      multiAssetReplayDetail = e instanceof Error ? e.message : String(e);
    }

    // Extra Check 19: Partial Take-Profit (TP1 50%) & Breakeven (+8bp) Runner Parity (TS == Kotlin)
    let partialTpPassed = false;
    let partialTpDetail = "";
    try {
      const btcTp1 = computePartialTp1Level("buy", 50_000, 54_000, PARTIAL_TP_FRACTION);
      const btcBe = computeBreakevenRunnerStop("buy", 50_000, BREAKEVEN_RUNNER_BUFFER_BPS);
      const xauTp1 = computePartialTp1Level("sell", 2_600, 2_520, PARTIAL_TP_FRACTION);
      const xauBe = computeBreakevenRunnerStop("sell", 2_600, BREAKEVEN_RUNNER_BUFFER_BPS);
      const [q1, q2] = splitQuantityForPartialTp(0.33333333, PARTIAL_TP_FRACTION);
      if (
        Math.abs(btcTp1 - 52_000) > 1e-6 ||
        Math.abs(btcBe - 50_040) > 1e-6 ||
        Math.abs(xauTp1 - 2_560) > 1e-6 ||
        Math.abs(xauBe - 2_597.92) > 1e-6 ||
        Math.abs(q1 + q2 - 0.33333333) > 1e-8
      ) {
        throw new Error(`Partial TP math mismatch: btc=${btcTp1}/${btcBe} xau=${xauTp1}/${xauBe} split=${q1}+${q2}`);
      }
      const pSim = createPersistentSimulator({
        id: "partial-tp-sim",
        dbPath: join(tempRoot, "partial-tp-sim.db"),
        startingEquity: 100_000,
        defaultFillPrice: 100,
        currency: "USD",
        enablePartialTp1Runner: true,
      });
      try {
        // Case 1: BTC long TP1 -> SL ratchets to +8bp BE & resizes 0.5 -> TP2 closes flat
        await pSim.placeOrder({ clientOrderId: "pt-btc", symbol: "BTCUSDT", side: "buy", type: "market", quantity: 1.0, referencePrice: 50_000, bracket: { takeProfitPrice: 54_000, stopLossPrice: 48_000 } });
        pSim.updatePrice("BTCUSDT", 52_050);
        const btcPosMid = (await pSim.getPositions()).find((p) => p.symbol === "BTCUSDT");
        const btcSlMid = (await pSim.listOrders({ status: "open" })).find((o) => o.clientOrderId === "pt-btc:sl");
        if (!btcPosMid || Math.abs(btcPosMid.quantity - 0.5) > 1e-6 || !btcSlMid || Math.abs(btcSlMid.quantity - 0.5) > 1e-6 || Math.abs((btcSlMid.stopPrice ?? 0) - 50_040) > 1e-6) {
          throw new Error(`BTC TP1 mid-state mismatch: pos=${JSON.stringify(btcPosMid)} sl=${JSON.stringify(btcSlMid)}`);
        }
        pSim.updatePrice("BTCUSDT", 54_050);
        // Case 2: XAU short TP1 -> BE stop hit cancels TP2 cleanly
        await pSim.placeOrder({ clientOrderId: "pt-xau", symbol: "XAUUSD", side: "sell", type: "market", quantity: 10, referencePrice: 2_600, bracket: { takeProfitPrice: 2_520, stopLossPrice: 2_640 } });
        pSim.updatePrice("XAUUSD", 2_559);
        const xauSlMid = (await pSim.listOrders({ status: "open" })).find((o) => o.clientOrderId === "pt-xau:sl");
        if (!xauSlMid || Math.abs(xauSlMid.quantity - 5) > 1e-6 || Math.abs((xauSlMid.stopPrice ?? 0) - 2_597.92) > 1e-6) {
          throw new Error(`XAU TP1 BE stop mismatch: ${JSON.stringify(xauSlMid)}`);
        }
        pSim.updatePrice("XAUUSD", 2_598);
        // Case 3: EURUSD long Initial SL before TP1 cancels both TP1 and TP2 cleanly
        await pSim.placeOrder({ clientOrderId: "pt-eur", symbol: "EURUSD", side: "buy", type: "market", quantity: 10_000, referencePrice: 1.08, bracket: { takeProfitPrice: 1.10, stopLossPrice: 1.07 } });
        pSim.updatePrice("EURUSD", 1.069);

        const endPos = await pSim.getPositions();
        const endOpen = await pSim.listOrders({ status: "open" });
        const eq = await pSim.getEquity();
        if (endPos.length !== 0 || endOpen.length !== 0 || !Number.isFinite(eq.equity)) {
          throw new Error(`Partial TP cleanup failed: pos=${endPos.length} open=${endOpen.length} eq=${eq.equity}`);
        }
        partialTpPassed = true;
        partialTpDetail = `BTC tp1=52000 be=50040->TP2, XAU tp1=2560 be=2597.92->BE, EUR SL->cancelBoth pos=0 open=0 eq=$${eq.equity.toFixed(2)}.`;
      } finally {
        pSim.closeDb();
      }
    } catch (e) {
      partialTpDetail = e instanceof Error ? e.message : String(e);
    }

    // Extra Check 20: Gemini Live 10s Tool-Call Timeout & Barge-In Buffer Flush Parity (TS == Kotlin)
    let liveHardeningPassed = false;
    let liveHardeningDetail = "";
    try {
      if (LIVE_TOOL_CALL_TIMEOUT_MS !== 10_000) {
        throw new Error(`Expected LIVE_TOOL_CALL_TIMEOUT_MS=10000, got ${LIVE_TOOL_CALL_TIMEOUT_MS}`);
      }
      const okRes = await executeToolWithTimeout("market_get_snapshot", async () => ({ price: 50_000 }), 200);
      const timeoutRes = await executeToolWithTimeout(
        "pine_run_strategy",
        () => new Promise((resolve) => setTimeout(() => resolve({ late: true }), 200)),
        40,
      );
      const errRes = await executeToolWithTimeout("whale_summary", async () => {
        throw new Error("boom");
      }, 200);
      const audioQueue = ["chunk1", "chunk2", "chunk3", "chunk4"];
      const dropped = flushAudioBufferOnBargeIn(audioQueue);
      const toErr = timeoutRes.result as { ok?: boolean; error?: string; tool?: string; timeoutMs?: number };
      const exErr = errRes.result as { ok?: boolean; error?: string; message?: string };
      if (
        !okRes.ok || okRes.timedOut ||
        timeoutRes.ok || !timeoutRes.timedOut || toErr.error !== "tool_timeout" || toErr.tool !== "pine_run_strategy" ||
        errRes.ok || errRes.timedOut || exErr.error !== "tool_error" || exErr.message !== "boom" ||
        dropped !== 4 || audioQueue.length !== 0
      ) {
        throw new Error(`Live hardening mismatch: ${JSON.stringify({ okRes, timeoutRes, errRes, dropped, len: audioQueue.length })}`);
      }
      liveHardeningPassed = true;
      liveHardeningDetail = `timeoutCap=${LIVE_TOOL_CALL_TIMEOUT_MS}ms ok=pass slow=tool_timeout(40ms) err=tool_error bargeInFlush=${dropped}->0.`;
    } catch (e) {
      liveHardeningDetail = e instanceof Error ? e.message : String(e);
    }

    // Extra Check 21: Market-Open Gap & Low-Liquidity Spread-Cap Guard Parity (TS == Kotlin)
    let spreadGapPassed = false;
    let spreadGapDetail = "";
    try {
      const approx = (a: number | null, b: number, tol = 1e-6) => a !== null && Math.abs(a - b) <= tol;
      const btcWide = evaluateSpreadAndGapGuard({ symbol: "BTCUSDT", bid: 49_900, ask: 50_050 });
      const btcExact = evaluateSpreadAndGapGuard({ symbol: "BTCUSDT", spreadBps: 25.0 });
      const fxWide = evaluateSpreadAndGapGuard({ symbol: "EURUSD", bid: 1.08, ask: 1.0818 });
      const xauWide = evaluateSpreadAndGapGuard({ symbol: "OANDA:XAUUSD", bid: 2_600, ask: 2_604.2 });
      const crossed = evaluateSpreadAndGapGuard({ symbol: "BTCUSDT", bid: 50_100, ask: 50_000 });
      const negSpread = evaluateSpreadAndGapGuard({ symbol: "BTCUSDT", spreadBps: -1 });
      const aaplGap = evaluateSpreadAndGapGuard({
        symbol: "AAPL",
        bid: 223.4,
        ask: 223.6,
        prevClose: 220.0,
        openPrice: 223.5,
        minutesSinceOpen: 5,
      });
      const aaplSettled = evaluateSpreadAndGapGuard({
        symbol: "AAPL",
        bid: 223.4,
        ask: 223.6,
        prevClose: 220.0,
        openPrice: 223.5,
        minutesSinceOpen: 20,
      });
      const expectedBtcSpread = (150 / 49_975) * 10_000;
      const expectedFxSpread = (0.0018 / 1.0809) * 10_000;
      const expectedXauSpread = (4.2 / 2_602.1) * 10_000;
      const expectedAaplGap = (3.5 / 220.0) * 10_000;
      if (
        resolveMaxSpreadBps("BTCUSDT") !== MAX_SPREAD_BPS_CRYPTO ||
        resolveMaxSpreadBps("EURUSD") !== MAX_SPREAD_BPS_FX ||
        resolveMaxSpreadBps("OANDA:XAUUSD") !== MAX_SPREAD_BPS_METALS ||
        resolveMaxSpreadBps("AAPL") !== MAX_SPREAD_BPS_EQUITY ||
        resolveMaxOpenGapBps("BTCUSDT") !== MAX_OPEN_GAP_BPS_CRYPTO ||
        resolveMaxOpenGapBps("EURUSD") !== MAX_OPEN_GAP_BPS_FX ||
        resolveMaxOpenGapBps("OANDA:XAUUSD") !== MAX_OPEN_GAP_BPS_METALS ||
        resolveMaxOpenGapBps("AAPL") !== MAX_OPEN_GAP_BPS_EQUITY ||
        DEFAULT_OPEN_GAP_WINDOW_MINUTES !== 15 ||
        computeBidAskSpreadBps(50_100, 50_000) !== null ||
        !approx(computeOpenGapBps(220.0, 223.5), expectedAaplGap) ||
        btcWide.allowed || btcWide.reason !== "EXCESSIVE_SPREAD_CAP" || !approx(btcWide.spreadBps, expectedBtcSpread) ||
        !btcExact.allowed || btcExact.reason !== null ||
        fxWide.allowed || fxWide.reason !== "EXCESSIVE_SPREAD_CAP" || !approx(fxWide.spreadBps, expectedFxSpread) ||
        xauWide.allowed || xauWide.reason !== "EXCESSIVE_SPREAD_CAP" || !approx(xauWide.spreadBps, expectedXauSpread) ||
        crossed.allowed || crossed.reason !== "INVALID_QUOTE_SPREAD" ||
        negSpread.allowed || negSpread.reason !== "INVALID_QUOTE_SPREAD" ||
        aaplGap.allowed || aaplGap.reason !== "MARKET_OPEN_GAP_WIDENING" || !approx(aaplGap.openGapBps, expectedAaplGap) ||
        !aaplSettled.allowed || aaplSettled.inOpenGapWindow
      ) {
        throw new Error(`Spread/gap guard mismatch: ${JSON.stringify({ btcWide, fxWide, xauWide, crossed, aaplGap, aaplSettled })}`);
      }
      spreadGapPassed = true;
      spreadGapDetail = `caps=25/15/15/20bp btc=${expectedBtcSpread.toFixed(2)}bp->cap fx=${expectedFxSpread.toFixed(2)}bp->cap xau=${expectedXauSpread.toFixed(2)}bp->cap aaplGap=${expectedAaplGap.toFixed(2)}bp(5m->blk,20m->ok) crossed=blk.`;
    } catch (e) {
      spreadGapDetail = e instanceof Error ? e.message : String(e);
    }

    // Extra Check 22: Intraday HWM Drawdown Throttling & Daily Recovery Guard Parity (TS == Kotlin)
    let hwmThrottlePassed = false;
    let hwmThrottleDetail = "";
    try {
      const approx = (a: number, b: number, tol = 1e-6) => Math.abs(a - b) <= tol;
      const day0Start = Date.UTC(2026, 11, 27, 0, 0, 0);
      const day0Mid = day0Start + 6 * 3_600_000;
      const day1Open = day0Start + MS_PER_UTC_DAY;
      const rally = evaluateIntradayHwmThrottle({
        equity: 102_000,
        intradayHighWaterMark: 100_000,
        dailyLossLimitUsd: 5_000,
        baseRiskPerTradePct: 1.0,
        sessionStartMs: day0Start,
        nowMs: day0Mid,
      });
      const below50 = evaluateIntradayHwmThrottle({
        equity: 99_600,
        intradayHighWaterMark: 102_000,
        dailyLossLimitUsd: 5_000,
        baseRiskPerTradePct: 1.0,
        sessionStartMs: day0Start,
        nowMs: day0Mid,
      });
      const at50 = evaluateIntradayHwmThrottle({
        equity: 99_500,
        intradayHighWaterMark: 102_000,
        dailyLossLimitUsd: 5_000,
        baseRiskPerTradePct: 1.0,
        sessionStartMs: day0Start,
        nowMs: day0Mid,
      });
      const at100 = evaluateIntradayHwmThrottle({
        equity: 97_000,
        intradayHighWaterMark: 102_000,
        dailyLossLimitUsd: 5_000,
        baseRiskPerTradePct: 1.0,
        sessionStartMs: day0Start,
        nowMs: day0Mid,
      });
      const nextUtc = evaluateIntradayHwmThrottle({
        equity: 99_500,
        intradayHighWaterMark: 102_000,
        dailyLossLimitUsd: 5_000,
        baseRiskPerTradePct: 1.0,
        sessionStartMs: day0Start,
        nowMs: day1Open,
      });
      if (
        INTRADAY_THROTTLE_TRIGGER_RATIO !== 0.5 ||
        INTRADAY_THROTTLE_RISK_MULTIPLIER !== 0.5 ||
        rally.mode !== "normal" || !approx(rally.effectiveIntradayHwm, 102_000) || !approx(rally.riskMultiplier, 1.0) ||
        below50.mode !== "normal" || !approx(below50.drawdownPctOfDailyLimit, 48.0) || !approx(below50.effectiveRiskPerTradePct, 1.0) ||
        at50.mode !== "throttled" || !at50.throttled || at50.locked || !approx(at50.intradayDrawdownUsd, 2_500) || !approx(at50.riskMultiplier, 0.5) || !approx(at50.effectiveRiskPerTradePct, 0.5) ||
        at100.mode !== "locked" || !at100.locked || !approx(at100.riskMultiplier, 0.0) || !approx(at100.effectiveRiskPerTradePct, 0.0) ||
        !nextUtc.sessionReset || nextUtc.mode !== "normal" || !approx(nextUtc.effectiveIntradayHwm, 99_500) || !approx(nextUtc.intradayDrawdownUsd, 0) || !approx(nextUtc.riskMultiplier, 1.0)
      ) {
        throw new Error(`HWM throttle mismatch: ${JSON.stringify({ rally, below50, at50, at100, nextUtc })}`);
      }
      hwmThrottlePassed = true;
      hwmThrottleDetail = `hwm=102k 48%->1.0x 50%->0.5x(0.5%) 100%->0.0x(locked) nextUTC->reset(99.5k,1.0x).`;
    } catch (e) {
      hwmThrottleDetail = e instanceof Error ? e.message : String(e);
    }

    // Extra Check 23: Cross-Platform Stale-Quote Freshness Reject Guard Parity (TS == Kotlin)
    let quoteFreshPassed = false;
    let quoteFreshDetail = "";
    try {
      const now = 1_798_329_600_000;
      const ok1m = evaluateQuoteFreshnessGuard({ timeframe: "1m", quoteTimestampMs: now - 90_000, nowMs: now });
      const stale1m = evaluateQuoteFreshnessGuard({ timeframe: "1m", quoteTimestampMs: now - 90_001, nowMs: now });
      const ok15m = evaluateQuoteFreshnessGuard({ timeframe: "15m", quoteTimestampMs: now - 300_000, nowMs: now });
      const stale15m = evaluateQuoteFreshnessGuard({ timeframe: "15m", quoteTimestampMs: now - 300_001, nowMs: now });
      const ok1h = evaluateQuoteFreshnessGuard({ timeframe: "1h", quoteTimestampMs: now - 900_000, nowMs: now });
      const stale1h = evaluateQuoteFreshnessGuard({ timeframe: "1h", quoteTimestampMs: now - 900_001, nowMs: now });
      const missingTs = evaluateQuoteFreshnessGuard({ timeframe: "1m", quoteTimestampMs: null, nowMs: now });
      const futureSkew = evaluateQuoteFreshnessGuard({ timeframe: "1m", quoteTimestampMs: now + 35_000, nowMs: now });
      if (
        resolveMaxQuoteAgeMs("1m") !== STALE_QUOTE_MAX_AGE_1M_MS ||
        resolveMaxQuoteAgeMs("15m") !== STALE_QUOTE_MAX_AGE_15M_MS ||
        resolveMaxQuoteAgeMs("1h") !== STALE_QUOTE_MAX_AGE_1H_MS ||
        DEFAULT_MAX_FUTURE_QUOTE_SKEW_MS !== 30_000 ||
        !ok1m.allowed || stale1m.allowed || stale1m.reason !== "STALE_QUOTE_REJECTED" ||
        !ok15m.allowed || stale15m.allowed || stale15m.reason !== "STALE_QUOTE_REJECTED" ||
        !ok1h.allowed || stale1h.allowed || stale1h.reason !== "STALE_QUOTE_REJECTED" ||
        missingTs.allowed || missingTs.reason !== "MISSING_QUOTE_TIMESTAMP" ||
        futureSkew.allowed || futureSkew.reason !== "FUTURE_QUOTE_CLOCK_SKEW"
      ) {
        throw new Error(`Quote freshness mismatch: ${JSON.stringify({ ok1m, stale1m, ok15m, stale15m, ok1h, stale1h, missingTs, futureSkew })}`);
      }
      quoteFreshPassed = true;
      quoteFreshDetail = `bounds=1m:90s/15m:5m/1h:15m exact=ok +1ms=STALE missing=blk future35s=SKEW.`;
    } catch (e) {
      quoteFreshDetail = e instanceof Error ? e.message : String(e);
    }

    // Extra Check 24: Cross-Platform Max-Hold-Time / Time-Stop Auto-Exit Parity (TS == Kotlin)
    let timeStopPassed = false;
    let timeStopDetail = "";
    try {
      const opened = 1_798_329_600_000;
      const maxHold = DEFAULT_MAX_HOLD_15M_MS;
      const disabled = evaluateTimeStopExit({ openedAtMs: opened, nowMs: opened + maxHold + 1000, maxHoldMs: null });
      const before = evaluateTimeStopExit({ openedAtMs: opened, nowMs: opened + maxHold - 1, maxHoldMs: maxHold });
      const exact = evaluateTimeStopExit({ openedAtMs: opened, nowMs: opened + maxHold, maxHoldMs: maxHold });
      const exempt = evaluateTimeStopExit({
        openedAtMs: opened,
        nowMs: opened + maxHold + 60_000,
        maxHoldMs: maxHold,
        unrealizedR: 0.5,
        minProgressR: 0.5,
      });
      const stagnant = evaluateTimeStopExit({
        openedAtMs: opened,
        nowMs: opened + maxHold + 60_000,
        maxHoldMs: maxHold,
        unrealizedR: 0.2,
        minProgressR: 0.5,
      });
      if (
        resolveDefaultMaxHoldMs("1m") !== DEFAULT_MAX_HOLD_1M_MS ||
        resolveDefaultMaxHoldMs("15m") !== DEFAULT_MAX_HOLD_15M_MS ||
        resolveDefaultMaxHoldMs("1h") !== DEFAULT_MAX_HOLD_1H_MS ||
        resolveDefaultMaxHoldMs("4h") !== DEFAULT_MAX_HOLD_4H_MS ||
        resolveDefaultMaxHoldMs("1d") !== DEFAULT_MAX_HOLD_1D_MS ||
        disabled.shouldExit || disabled.reason !== null ||
        before.shouldExit || before.remainingMs !== 1 ||
        !exact.shouldExit || exact.reason !== "TIME_STOP_EXPIRED" || exact.remainingMs !== 0 ||
        exempt.shouldExit || !exempt.progressExempt || exempt.reason !== null ||
        !stagnant.shouldExit || stagnant.reason !== "TIME_STOP_EXPIRED"
      ) {
        throw new Error(`Time-stop parity mismatch: ${JSON.stringify({ disabled, before, exact, exempt, stagnant })}`);
      }
      timeStopPassed = true;
      timeStopDetail = `bounds=1m:30m/15m:4h/1h:24h/4h:96h/1d:14d -1ms=hold exact=TIME_STOP 0.5R=exempt 0.2R=exit.`;
    } catch (e) {
      timeStopDetail = e instanceof Error ? e.message : String(e);
    }

    // Extra Check 25: Cross-Platform Funding-Rate & Overnight-Swap Carry Cost Parity (TS == Kotlin)
    let carryPassed = false;
    let carryDetail = "";
    try {
      const fFrom = Date.UTC(2026, 11, 22, 23, 59, 0);
      const fTo = Date.UTC(2026, 11, 23, 16, 0, 0);
      const btcLong = computeCarryCostUsd({ symbol: "BTCUSDT", side: "buy", notionalUsd: 100_000, fromMs: fFrom, toMs: fTo });
      const btcShort = computeCarryCostUsd({ symbol: "BTCUSDT", side: "sell", notionalUsd: 100_000, fromMs: fFrom, toMs: fTo });
      const tueFrom = Date.UTC(2026, 11, 22, 21, 59, 0);
      const tueTo = Date.UTC(2026, 11, 22, 22, 0, 0);
      const wedFrom = Date.UTC(2026, 11, 23, 21, 59, 0);
      const wedTo = Date.UTC(2026, 11, 23, 22, 0, 0);
      const fxTue = computeCarryCostUsd({ symbol: "EURUSD", side: "buy", notionalUsd: 100_000, fromMs: tueFrom, toMs: tueTo });
      const fxWed = computeCarryCostUsd({ symbol: "EURUSD", side: "buy", notionalUsd: 100_000, fromMs: wedFrom, toMs: wedTo });
      const xauWed = computeCarryCostUsd({ symbol: "OANDA:XAUUSD", side: "buy", notionalUsd: 100_000, fromMs: wedFrom, toMs: wedTo });
      const aapl = computeCarryCostUsd({ symbol: "AAPL", side: "buy", notionalUsd: 100_000, fromMs: fFrom, toMs: wedTo });
      const weekUnits = countOvernightRolloverUnits(tueFrom, tueFrom + 7 * 86_400_000);
      if (
        resolveCarryAssetClass("BTCUSDT") !== "crypto" ||
        resolveCarryAssetClass("OANDA:XAUUSD") !== "metals" ||
        resolveCarryAssetClass("EURUSD") !== "fx" ||
        resolveCarryAssetClass("AAPL") !== "equity" ||
        countCryptoFundingEvents(fFrom, fTo) !== 3 ||
        Math.abs(btcLong.signedCashDeltaUsd - -30.0) > 1e-6 ||
        Math.abs(btcShort.signedCashDeltaUsd - 30.0) > 1e-6 ||
        fxTue.carryUnits !== 1 || Math.abs(fxTue.carryCostUsd - 6.0) > 1e-6 ||
        fxWed.carryUnits !== 3 || Math.abs(fxWed.carryCostUsd - 18.0) > 1e-6 ||
        xauWed.carryUnits !== 3 || Math.abs(xauWed.carryCostUsd - 24.0) > 1e-6 ||
        Math.abs(aapl.carryCostUsd) > 1e-6 ||
        weekUnits !== 9
      ) {
        throw new Error(`Carry math mismatch: ${JSON.stringify({ btcLong, btcShort, fxTue, fxWed, xauWed, aapl, weekUnits })}`);
      }
      const carryDb = join(tempRoot, "carry-sim.db");
      const simA = createPersistentSimulator({ id: "carry", dbPath: carryDb, startingEquity: 100_000, defaultFillPrice: 50_000, currency: "USD", enableCarryCosts: true });
      simA.updatePrice("BTCUSDT", 50_000);
      await simA.placeOrder({ symbol: "BTCUSDT", side: "buy", quantity: 2, type: "market", clientOrderId: "carry-buy-1", referencePrice: 50_000 });
      const delta = simA.applyCarryCosts(fTo, fFrom);
      const eqA = await simA.getEquity();
      simA.closeDb();

      const simB = createPersistentSimulator({ id: "carry", dbPath: carryDb, startingEquity: 100_000, defaultFillPrice: 50_000, currency: "USD", enableCarryCosts: true });
      const idemDelta = simB.applyCarryCosts(fTo, fFrom);
      const eqB = await simB.getEquity();
      const accruedB = simB.getCarryAccruedUsd();
      simB.closeDb();
      if (
        Math.abs(delta - -30.0) > 1e-6 ||
        Math.abs(idemDelta) > 1e-6 ||
        Math.abs(accruedB - 30.0) > 1e-6 ||
        Math.abs(eqA.equity - 99_970.0) > 1e-2 ||
        Math.abs(eqB.equity - 99_970.0) > 1e-2
      ) {
        throw new Error(`Carry persistence mismatch: delta=${delta} idem=${idemDelta} accrued=${accruedB} eqA=${eqA.equity} eqB=${eqB.equity}`);
      }
      carryPassed = true;
      carryDetail = `btc3x8h=L:-$30/S:+$30 fxTue=$6 fxWed3x=$18 xauWed3x=$24 wk=9u eq=$${eqB.equity.toFixed(2)}(reloadIdem=ok).`;
    } catch (e) {
      carryDetail = e instanceof Error ? e.message : String(e);
    }

    // Extra Check 26: Cross-Platform Regime-Transition Hysteresis & Anti-Whipsaw Confirmation (TS == Kotlin)
    let hysteresisPassed = false;
    let hysteresisDetail = "";
    try {
      const seq = [
        "trending",
        "choppy_range",
        "trending",
        "choppy_range",
        "choppy_range",
        "trending",
        "choppy_range",
        "trending",
        "volatility_spike",
        "trending",
        "trending",
      ] as const;
      const res = resolveRegimeSequenceWithHysteresis(seq, DEFAULT_REGIME_CONFIRM_BARS);
      const expected = [
        "trending",
        "trending",
        "trending",
        "trending",
        "choppy_range",
        "choppy_range",
        "choppy_range",
        "choppy_range",
        "volatility_spike",
        "volatility_spike",
        "trending",
      ];
      const oneBar = stepRegimeHysteresis({
        confirmedRegime: "trending",
        candidateRegime: "trending",
        candidateStreak: 0,
        observedRegime: "choppy_range",
        confirmBars: 2,
      });
      if (
        DEFAULT_REGIME_CONFIRM_BARS !== 2 ||
        res.transitionsCount !== 3 ||
        res.whipsawSuppressedCount !== 5 ||
        res.finalRegime !== "trending" ||
        JSON.stringify(res.regimes) !== JSON.stringify(expected) ||
        oneBar.transitioned ||
        !oneBar.whipsawSuppressed ||
        oneBar.candidateStreak !== 1
      ) {
        throw new Error(`Hysteresis mismatch: ${JSON.stringify({ res, oneBar })}`);
      }
      hysteresisPassed = true;
      hysteresisDetail = `confirm=2bars transitions=3 suppressed=5 spikeImmediate=ok aftershockGuard=ok final=trending.`;
    } catch (e) {
      hysteresisDetail = e instanceof Error ? e.message : String(e);
    }

    // Extra Check 27: Cross-Platform Asset-Class Tick-Size, Lot-Step & Min-Notional Precision Guard (TS == Kotlin)
    let precisionPassed = false;
    let precisionDetail = "";
    try {
      const btc = normalizeOrderPrecision("BTCUSDT", 0.12349, 50_000.126);
      const btcMin = normalizeOrderPrecision("BTCUSDT", 0.00015, 50_000.0);
      const btcZero = normalizeOrderPrecision("BTCUSDT", 0.00009, 50_000.0);
      const btcExact = normalizeOrderPrecision("BTCUSDT", 0.0003, 50_000.0);
      const fxHalfUp = roundPriceToTick("EURUSD", 1.098765);
      const fx = normalizeOrderPrecision("EURUSD", 259.9, 1.098764);
      const fxZero = normalizeOrderPrecision("EURUSD", 99.0, 1.1);
      const xau = normalizeOrderPrecision("OANDA:XAUUSD", 1.999, 2_543.785);
      const aapl = normalizeOrderPrecision("AAPL", 4.75, 190.124);
      const aaplZero = normalizeOrderPrecision("AAPL", 0.9, 190.0);
      const aaplMin = normalizeOrderPrecision("AAPL", 1.0, 9.99);
      const near = (a: number, b: number) => Math.abs(a - b) <= 1e-6;
      if (
        !btc.allowed ||
        !near(btc.roundedPrice, 50_000.13) ||
        !near(btc.roundedQuantity, 0.1234) ||
        !near(btc.notionalUsd, 6_170.016042) ||
        btcMin.allowed || btcMin.reason !== "MIN_NOTIONAL_VIOLATION" || !near(btcMin.notionalUsd, 5.0) ||
        btcZero.allowed || btcZero.reason !== "LOT_STEP_BELOW_MIN" ||
        !btcExact.allowed || !near(btcExact.roundedQuantity, 0.0003) ||
        !near(fxHalfUp, 1.09877) ||
        !fx.allowed || !near(fx.roundedQuantity, 200) || !near(fx.roundedPrice, 1.09876) || !near(fx.notionalUsd, 219.752) ||
        fxZero.allowed || fxZero.reason !== "LOT_STEP_BELOW_MIN" ||
        !xau.allowed || !near(xau.roundedQuantity, 1.99) || !near(xau.roundedPrice, 2_543.79) || !near(xau.notionalUsd, 5_062.1421) ||
        !aapl.allowed || !near(aapl.roundedQuantity, 4) || !near(aapl.roundedPrice, 190.12) || !near(aapl.notionalUsd, 760.48) ||
        aaplZero.allowed || aaplZero.reason !== "LOT_STEP_BELOW_MIN" ||
        aaplMin.allowed || aaplMin.reason !== "MIN_NOTIONAL_VIOLATION"
      ) {
        throw new Error(`Precision vector mismatch: ${JSON.stringify({ btc, btcMin, btcExact, fxHalfUp, fx, xau, aapl })}`);
      }
      const precDb = join(tempRoot, "precision-sim.db");
      const precSim = createPersistentSimulator({
        id: "prec-sim",
        dbPath: precDb,
        startingEquity: 100_000,
        defaultFillPrice: 100,
        currency: "USD",
        enableInstrumentPrecision: true,
      });
      try {
        let lotRejected = false;
        let minRejected = false;
        try {
          await precSim.placeOrder({
            clientOrderId: "prec-lot",
            symbol: "AAPL",
            side: "buy",
            type: "market",
            quantity: 0.9,
            referencePrice: 190,
            timeInForce: "gtc",
          });
        } catch (err) {
          lotRejected = err instanceof Error && err.message.includes("LOT_STEP_BELOW_MIN");
        }
        try {
          await precSim.placeOrder({
            clientOrderId: "prec-min",
            symbol: "BTCUSDT",
            side: "buy",
            type: "market",
            quantity: 0.0001,
            referencePrice: 50_000,
            timeInForce: "gtc",
          });
        } catch (err) {
          minRejected = err instanceof Error && err.message.includes("MIN_NOTIONAL_VIOLATION");
        }
        const xauOrd = await precSim.placeOrder({
          clientOrderId: "prec-xau",
          symbol: "OANDA:XAUUSD",
          side: "buy",
          type: "market",
          quantity: 1.999,
          referencePrice: 2_543.785,
          timeInForce: "gtc",
        });
        if (!lotRejected || !minRejected || !near(xauOrd.filledQuantity, 1.99) || !near(xauOrd.filledAvgPrice ?? 0, 2_543.79)) {
          throw new Error(`Simulator precision guard mismatch: ${JSON.stringify({ lotRejected, minRejected, xauOrd })}`);
        }
      } finally {
        precSim.closeDb();
      }
      precisionPassed = true;
      precisionDetail = `btc=0.1234@50000.13 fx=200@1.09876 xau=1.99@2543.79 aapl=4@190.12 halfUp=1.09877 rejects=ok(min/lot).`;
    } catch (e) {
      precisionDetail = e instanceof Error ? e.message : String(e);
    }

    // Extra Check 28: Cross-Platform Margin-Call & Liquidation-Buffer Pre-Trade Guard (TS == Kotlin)
    let marginPassed = false;
    let marginDetail = "";
    try {
      const near = (a: number, b: number) => Math.abs(a - b) <= 1e-6;
      const openBook = [
        { symbol: "BTCUSDT", notionalUsd: 30_000 },
        { symbol: "OANDA:XAUUSD", notionalUsd: 25_000 },
      ];
      const ok = evaluateMarginLiquidationGuard({
        equity: 25_000,
        symbol: "EURUSD",
        proposedNotionalUsd: 50_000,
        positions: openBook,
      });
      const noFree = evaluateMarginLiquidationGuard({
        equity: 18_000,
        symbol: "AAPL",
        proposedNotionalUsd: 10_000,
        positions: openBook,
      });
      const marginCall = evaluateMarginLiquidationGuard({
        equity: 7_500,
        symbol: "EURUSD",
        proposedNotionalUsd: 1_000,
        positions: openBook,
      });
      const levCap = evaluateMarginLiquidationGuard({
        equity: 50_000,
        symbol: "BTCUSDT",
        proposedNotionalUsd: 10_000,
        positions: [],
        requestedLeverage: 5,
      });
      const exactFit = evaluateMarginLiquidationGuard({
        equity: 20_000,
        symbol: "AAPL",
        proposedNotionalUsd: 40_000,
        positions: [],
      });
      if (
        !near(resolveMaxLeverage("BTCUSDT"), 3) ||
        !near(resolveMaxLeverage("OANDA:XAUUSD"), 5) ||
        !near(resolveMaxLeverage("EURUSD"), 10) ||
        !near(resolveMaxLeverage("AAPL"), 2) ||
        !ok.allowed ||
        !near(ok.usedInitialMarginUsd, 15_000) ||
        !near(ok.requiredInitialMarginUsd, 5_000) ||
        !near(ok.projectedInitialMarginUsd, 20_000) ||
        !near(ok.projectedMaintenanceMarginUsd, 10_000) ||
        !near(ok.freeMarginUsd, 10_000) ||
        !near(ok.projectedFreeMarginUsd, 5_000) ||
        !near(ok.liquidationBufferPct, 60) ||
        !near(ok.projectedMarginLevelPct ?? 0, 125) ||
        noFree.allowed || noFree.reason !== "INSUFFICIENT_FREE_MARGIN" || !near(noFree.projectedFreeMarginUsd, -2_000) ||
        marginCall.allowed || marginCall.reason !== "MARGIN_CALL_ACTIVE" ||
        levCap.allowed || levCap.reason !== "LEVERAGE_CAP_EXCEEDED" ||
        !exactFit.allowed || !near(exactFit.projectedFreeMarginUsd, 0) || !near(exactFit.liquidationBufferPct, 50)
      ) {
        throw new Error(`Margin guard mismatch: ${JSON.stringify({ ok, noFree, marginCall, levCap, exactFit })}`);
      }
      marginPassed = true;
      marginDetail = `caps=3/5/10/2x maint=50% free=$5K buf=60% lvl=125% rejects=ok(free/call/lev).`;
    } catch (e) {
      marginDetail = e instanceof Error ? e.message : String(e);
    }

    // Extra Check 29: End-to-End 3-Session Decision Pipeline & 5-Layer Memory Replay Audit (TS == Kotlin)
    let e2eReplayPassed = false;
    let e2eReplayDetail = "";
    try {
      const near = (a: number, b: number) => Math.abs(a - b) <= 1e-6;
      const s1Start = 1_797_976_740_000; // 2026-12-22T21:59:00Z (Tue)
      const s1After = 1_797_983_940_000; // 2026-12-22T23:59:00Z
      const s2Start = 1_798_041_600_000; // 2026-12-23T16:00:00Z (Wed)
      const s2Mid = 1_798_063_200_000;   // 2026-12-23T22:00:00Z (Wed rollover)
      const s3NextDay = 1_798_128_000_000; // 2026-12-24T16:00:00Z (Thu reset)
      const dayMs = 86_400_000;

      // Session 1: stale-quote + spread + hysteresis + precision + margin
      const stale = evaluateQuoteFreshnessGuard({
        timeframe: "15m",
        quoteTimestampMs: s1Start - 301_000,
        nowMs: s1Start,
      });
      const spread = evaluateSpreadAndGapGuard({
        symbol: "BTCUSDT",
        bid: 49_900,
        ask: 50_050,
      });
      const hyst = resolveRegimeSequenceWithHysteresis(
        ["trending", "choppy_range", "trending", "volatility_spike", "trending", "trending"],
        2,
      );
      const prec = normalizeOrderPrecision("BTCUSDT", 0.20009, 50_000.126);
      const margin = evaluateMarginLiquidationGuard({
        equity: 100_000,
        symbol: "BTCUSDT",
        proposedNotionalUsd: prec.notionalUsd,
        positions: [],
      });

      // Session 2: carry + time-stop + intraday HWM throttle
      const btcCarry = computeCarryCostUsd({
        symbol: "BTCUSDT",
        side: "buy",
        notionalUsd: 10_000,
        fromMs: s1After,
        toMs: s2Start,
      });
      const xauCarry = computeCarryCostUsd({
        symbol: "OANDA:XAUUSD",
        side: "buy",
        notionalUsd: 10_000,
        fromMs: s1Start,
        toMs: s2Mid,
      });
      const tsExit = evaluateTimeStopExit({
        openedAtMs: s1Start,
        nowMs: s1Start + 18_000_000,
        maxHoldMs: resolveDefaultMaxHoldMs("15m"),
        unrealizedR: 0.2,
        minProgressR: 0.5,
      });
      const tsRunner = evaluateTimeStopExit({
        openedAtMs: s1Start,
        nowMs: s1Start + 18_000_000,
        maxHoldMs: resolveDefaultMaxHoldMs("15m"),
        unrealizedR: 1.2,
        minProgressR: 0.5,
      });
      const hwmThrottled = evaluateIntradayHwmThrottle({
        equity: 97_400,
        intradayHighWaterMark: 100_000,
        dailyLossLimitUsd: 5_000,
        baseRiskPerTradePct: 1.0,
        sessionStartMs: s2Start,
        nowMs: s2Start + 3_600_000,
      });

      // Session 3: UTC reset + 5-layer memory recency/supersede
      const hwmReset = evaluateIntradayHwmThrottle({
        equity: 97_400,
        intradayHighWaterMark: 100_000,
        dailyLossLimitUsd: 5_000,
        baseRiskPerTradePct: 1.0,
        sessionStartMs: s2Start,
        nowMs: s3NextDay,
      });
      const wFresh = computeRecencyWeight(s3NextDay - 3_600_000, s3NextDay, MARKET_VIEW_HALF_LIFE_DAYS, false);
      const wOld = computeRecencyWeight(s3NextDay - 14 * dayMs, s3NextDay, MARKET_VIEW_HALF_LIFE_DAYS, false);
      const wCore = computeRecencyWeight(s3NextDay - 30 * dayMs, s3NextDay, MARKET_VIEW_HALF_LIFE_DAYS, true);
      const memNotes = [
        { id: "m-core", createdAt: new Date(s3NextDay - 30 * dayMs).toISOString(), category: "playbook" as const, symbol: "BTCUSDT", content: "BTCUSDT 15m SHORT rule stays protected", source: "coach" as const },
        { id: "m-old", createdAt: new Date(s3NextDay - 14 * dayMs).toISOString(), category: "regime" as const, symbol: "BTCUSDT", content: "BTCUSDT 15m SHORT bias under EMA200", source: "coach" as const },
        { id: "m-fresh", createdAt: new Date(s3NextDay - 3_600_000).toISOString(), category: "regime" as const, symbol: "BTCUSDT", content: "BTCUSDT 15m LONG fresh breakout", source: "coach" as const },
        { id: "m-4h", createdAt: new Date(s3NextDay - 2 * dayMs).toISOString(), category: "regime" as const, symbol: "BTCUSDT", content: "BTCUSDT 4h SHORT macro bias", source: "coach" as const },
      ];
      const superseded = findSupersededMemoryIds(
        { category: "regime", symbol: "BINANCE:BTCUSDT", content: "BINANCE:BTCUSDT 15m LONG momentum flipped" },
        memNotes,
      );
      const ranked = rankAgentMemories(memNotes, { symbol: "BTCUSDT", nowMs: s3NextDay, limit: 4 });

      if (
        stale.allowed || stale.reason !== "STALE_QUOTE_REJECTED" ||
        spread.allowed || spread.reason !== "EXCESSIVE_SPREAD_CAP" ||
        hyst.transitionsCount !== 2 || hyst.whipsawSuppressedCount !== 2 || hyst.finalRegime !== "trending" ||
        !prec.allowed || !near(prec.roundedQuantity, 0.2) || !near(prec.roundedPrice, 50_000.13) ||
        !margin.allowed || !near(margin.projectedFreeMarginUsd, 96_666.658) ||
        !near(btcCarry.signedCashDeltaUsd + xauCarry.signedCashDeltaUsd, -6.2) ||
        !tsExit.shouldExit || tsExit.reason !== "TIME_STOP_EXPIRED" ||
        tsRunner.shouldExit || !tsRunner.progressExempt ||
        hwmThrottled.mode !== "throttled" || !near(hwmThrottled.riskMultiplier, 0.5) ||
        !hwmReset.sessionReset || hwmReset.mode !== "normal" || !near(hwmReset.riskMultiplier, 1.0) ||
        !near(wFresh, 0.9958826) || !near(wOld, 0.25) || !near(wCore, 1.0) ||
        JSON.stringify(superseded) !== JSON.stringify(["m-old"]) ||
        ranked[0]?.note.id !== "m-core" || ranked[1]?.note.id !== "m-fresh"
      ) {
        throw new Error(`E2E replay mismatch: ${JSON.stringify({ stale, spread, hyst, prec, margin, btcCarry, xauCarry, tsExit, tsRunner, hwmThrottled, hwmReset, wFresh, superseded, top2: ranked.slice(0, 2).map((r) => r.note.id) })}`);
      }
      e2eReplayPassed = true;
      e2eReplayDetail = `3-session parity<=1e-6: stale+spread=rej hyst=2/2 carry=-$6.20 timeStop=ok/exempt hwm=0.5x->1.0x mem=core>fresh(sup=[m-old]).`;
    } catch (e) {
      e2eReplayDetail = e instanceof Error ? e.message : String(e);
    }

    // Extra Check 30: Cross-Platform Trailing-Stop Activation & Step-Increment Quantization (TS == Kotlin)
    let trailQuantPassed = false;
    let trailQuantDetail = "";
    try {
      const near = (a: number, b: number) => Math.abs(a - b) <= 1e-6;
      const preAct = evaluateQuantizedTrailingStop({ side: "buy", entryPrice: 50_000, highWaterPrice: 50_000, currentPrice: 50_450, currentStopPrice: 49_500, trailDistance: 400, activationDistance: 500, minStepIncrement: 100, tickSize: 0.01 });
      const moved = evaluateQuantizedTrailingStop({ side: "buy", entryPrice: 50_000, highWaterPrice: preAct.nextHighWaterPrice, currentPrice: 50_550, currentStopPrice: preAct.nextStopPrice, trailDistance: 400, activationDistance: 500, minStepIncrement: 100, tickSize: 0.01 });
      const subStep = evaluateQuantizedTrailingStop({ side: "buy", entryPrice: 50_000, highWaterPrice: moved.nextHighWaterPrice, currentPrice: 50_599, currentStopPrice: moved.nextStopPrice, trailDistance: 400, activationDistance: 500, minStepIncrement: 100, tickSize: 0.01 });
      const pullback = evaluateQuantizedTrailingStop({ side: "buy", entryPrice: 50_000, highWaterPrice: subStep.nextHighWaterPrice, currentPrice: 50_300, currentStopPrice: subStep.nextStopPrice, trailDistance: 400, activationDistance: 500, minStepIncrement: 100, tickSize: 0.01 });
      const shPre = evaluateQuantizedTrailingStop({ side: "sell", entryPrice: 2_500, highWaterPrice: 2_500, currentPrice: 2_485, currentStopPrice: 2_520, trailDistance: 15, activationDistance: 20, minStepIncrement: 5, tickSize: 0.01 });
      const shMove = evaluateQuantizedTrailingStop({ side: "sell", entryPrice: 2_500, highWaterPrice: shPre.nextHighWaterPrice, currentPrice: 2_478, currentStopPrice: shPre.nextStopPrice, trailDistance: 15, activationDistance: 20, minStepIncrement: 5, tickSize: 0.01 });
      const shSub = evaluateQuantizedTrailingStop({ side: "sell", entryPrice: 2_500, highWaterPrice: shMove.nextHighWaterPrice, currentPrice: 2_476, currentStopPrice: shMove.nextStopPrice, trailDistance: 15, activationDistance: 20, minStepIncrement: 5, tickSize: 0.01 });
      const shRev = evaluateQuantizedTrailingStop({ side: "sell", entryPrice: 2_500, highWaterPrice: shSub.nextHighWaterPrice, currentPrice: 2_496, currentStopPrice: shSub.nextStopPrice, trailDistance: 15, activationDistance: 20, minStepIncrement: 5, tickSize: 0.01 });
      const fx = evaluateQuantizedTrailingStop({ side: "buy", entryPrice: 1.1, highWaterPrice: 1.1, currentPrice: 1.1014, currentStopPrice: 1.098, trailDistance: 0.001, activationDistance: 0.001, minStepIncrement: 0.00025, tickSize: 0.00001 });
      if (
        preAct.activated || preAct.updated || !near(preAct.nextStopPrice, 49_500) ||
        !moved.activated || !moved.updated || moved.quantizedStepsMoved !== 6 || !near(moved.nextStopPrice, 50_100) ||
        subStep.updated || !near(subStep.nextStopPrice, 50_100) ||
        pullback.updated || !near(pullback.nextHighWaterPrice, 50_599) || !near(pullback.nextStopPrice, 50_100) ||
        shPre.activated || !shMove.updated || shMove.quantizedStepsMoved !== 5 || !near(shMove.nextStopPrice, 2_495) ||
        shSub.updated || shRev.updated || !near(shRev.nextHighWaterPrice, 2_476) || !near(shRev.nextStopPrice, 2_495) ||
        !fx.updated || fx.quantizedStepsMoved !== 9 || !near(fx.nextStopPrice, 1.10025)
      ) {
        throw new Error(`Trailing quantization mismatch: ${JSON.stringify({ preAct, moved, subStep, shMove, shSub, fx })}`);
      }
      trailQuantPassed = true;
      trailQuantDetail = `btcLong=49500->50100(6steps,noSubThrash) xauShort=2520->2495(5steps) fx=1.10025(9steps).`;
    } catch (e) {
      trailQuantDetail = e instanceof Error ? e.message : String(e);
    }

    // Extra Check 31: Cross-Platform Order Rate-Limit & Duplicate-Intent Idempotency Guard (TS == Kotlin)
    let rateLimitPassed = false;
    let rateLimitDetail = "";
    try {
      const t0 = 1_700_000_000_000;
      const history = [
        { symbol: "BTCUSDT", side: "buy", price: 50_000, timestampMs: t0 },
        { symbol: "BTCUSDT", side: "buy", price: 50_100, timestampMs: t0 + 10_000 },
        { symbol: "BTCUSDT", side: "buy", price: 50_200, timestampMs: t0 + 20_000, clientIntentId: "intent-abc" },
      ];
      const dupPrice = evaluateOrderRateLimitAndIdempotency({ symbol: "BTCUSDT", side: "buy", price: 50_200, nowMs: t0 + 30_000, recentIntents: history });
      const dupId = evaluateOrderRateLimitAndIdempotency({ symbol: "BTCUSDT", side: "sell", price: 49_000, nowMs: t0 + 25_000, recentIntents: history, clientIntentId: "intent-abc" });
      const burst = evaluateOrderRateLimitAndIdempotency({ symbol: "BINANCE:BTCUSDT", side: "buy", price: 50_500, nowMs: t0 + 40_000, recentIntents: history });
      const otherSym = evaluateOrderRateLimitAndIdempotency({ symbol: "ETHUSDT", side: "buy", price: 3_000, nowMs: t0 + 40_000, recentIntents: history });
      const rolled = evaluateOrderRateLimitAndIdempotency({ symbol: "BTCUSDT", side: "buy", price: 50_500, nowMs: t0 + 60_000, recentIntents: history });
      const afterDedupe = evaluateOrderRateLimitAndIdempotency({
        symbol: "BTCUSDT",
        side: "buy",
        price: 50_200,
        nowMs: t0 + 35_000,
        recentIntents: [
          { symbol: "BTCUSDT", side: "buy", price: 50_000, timestampMs: t0 },
          { symbol: "BTCUSDT", side: "buy", price: 50_200, timestampMs: t0 + 20_000 },
        ],
      });
      if (
        dupPrice.allowed || dupPrice.reason !== "DUPLICATE_ORDER_INTENT" || dupPrice.retryAfterMs !== 5_000 ||
        dupId.allowed || dupId.reason !== "DUPLICATE_CLIENT_INTENT_ID" || dupId.retryAfterMs !== 10_000 ||
        burst.allowed || burst.reason !== "ORDER_RATE_LIMIT_EXCEEDED" || burst.symbolOrdersInWindow !== 3 || burst.retryAfterMs !== 20_000 ||
        !otherSym.allowed || otherSym.symbolOrdersInWindow !== 0 ||
        !rolled.allowed || rolled.symbolOrdersInWindow !== 2 ||
        !afterDedupe.allowed
      ) {
        throw new Error(`Order rate-limit mismatch: ${JSON.stringify({ dupPrice, dupId, burst, otherSym, rolled, afterDedupe })}`);
      }
      rateLimitPassed = true;
      rateLimitDetail = `burst=3/60s(prefixSafe) dedupe=15s(id+price) eth=isolated rollover=ok.`;
    } catch (e) {
      rateLimitDetail = e instanceof Error ? e.message : String(e);
    }

    // Extra Check 32: Cross-Platform News-Blackout (±15m) & FX Rollover (21:55-22:05 UTC) Guard (TS == Kotlin)
    let blackoutPassed = false;
    let blackoutDetail = "";
    try {
      const fomcMs = 1_798_048_800_000; // 2026-12-23T18:00:00Z
      const events = [fomcMs];
      const exactStart = evaluateSessionBlackoutGuard({ symbol: "BTCUSDT", nowMs: fomcMs - 900_000, newsEventTimestampsMs: events });
      const beforeStart = evaluateSessionBlackoutGuard({ symbol: "BTCUSDT", nowMs: fomcMs - 900_001, newsEventTimestampsMs: events });
      const insideAfter = evaluateSessionBlackoutGuard({ symbol: "BTCUSDT", nowMs: fomcMs + 300_000, newsEventTimestampsMs: events });
      const reduceExempt = evaluateSessionBlackoutGuard({ symbol: "BTCUSDT", nowMs: fomcMs + 300_000, newsEventTimestampsMs: events, isReduceOnly: true });
      const afterEnd = evaluateSessionBlackoutGuard({ symbol: "BTCUSDT", nowMs: fomcMs + 900_001, newsEventTimestampsMs: events });
      const fxRollMs = 1_798_063_080_000; // 2026-12-23T21:58:00Z
      const fxBlocked = evaluateSessionBlackoutGuard({ symbol: "EURUSD", nowMs: fxRollMs });
      const btc247 = evaluateSessionBlackoutGuard({ symbol: "BTCUSDT", nowMs: fxRollMs });
      const fxReduce = evaluateSessionBlackoutGuard({ symbol: "EURUSD", nowMs: fxRollMs, isReduceOnly: true });
      const fxAfter = evaluateSessionBlackoutGuard({ symbol: "EURUSD", nowMs: 1_798_063_501_000 });
      if (
        exactStart.allowed || exactStart.reason !== "NEWS_BLACKOUT_WINDOW" || exactStart.remainingBlackoutMs !== 1_800_000 ||
        !beforeStart.allowed ||
        insideAfter.allowed || insideAfter.remainingBlackoutMs !== 600_000 ||
        !reduceExempt.allowed || !reduceExempt.exemptedReduceOnly || !reduceExempt.inNewsBlackout ||
        !afterEnd.allowed ||
        fxBlocked.allowed || fxBlocked.reason !== "FX_ROLLOVER_BLACKOUT" || fxBlocked.remainingBlackoutMs !== 420_000 ||
        !btc247.allowed ||
        !fxReduce.allowed || !fxReduce.exemptedReduceOnly || !fxReduce.inFxRollover ||
        !fxAfter.allowed
      ) {
        throw new Error(`Session blackout mismatch: ${JSON.stringify({ exactStart, insideAfter, reduceExempt, fxBlocked, btc247, fxAfter })}`);
      }
      blackoutPassed = true;
      blackoutDetail = `news=+-15m(rem=1800s/600s) fxRoll=21:55-22:05Z(rem=420s) btc247=ok reduceOnly=exempt.`;
    } catch (e) {
      blackoutDetail = e instanceof Error ? e.message : String(e);
    }

    // Check 33: Dynamic ATR Stop-Floor / Cap & Min Net R:R Gate Parity (TS == Kotlin)
    let atrStopRrPassed = false;
    let atrStopRrDetail = "";
    try {
      const tightCrypto = evaluateAtrStopAndMinRrGuard({
        symbol: "BINANCE:BTCUSDT", side: "long",
        entryPrice: 50_000, stopLossPrice: 49_900, takeProfitPrice: 51_000,
      });
      const clampedCrypto = evaluateAtrStopAndMinRrGuard({
        symbol: "BTCUSDT", side: "buy",
        entryPrice: 50_000, stopLossPrice: 49_900, takeProfitPrice: 51_000,
        autoClampStop: true,
      });
      const tightFx = evaluateAtrStopAndMinRrGuard({
        symbol: "EURUSD", side: "short",
        entryPrice: 1.10, stopLossPrice: 1.10055, takeProfitPrice: 1.0978,
      });
      const feeEatenFx = evaluateAtrStopAndMinRrGuard({
        symbol: "FX:EURUSD", side: "short",
        entryPrice: 1.10, stopLossPrice: 1.1022, takeProfitPrice: 1.0956,
      });
      const wideReject = evaluateAtrStopAndMinRrGuard({
        symbol: "BTCUSDT", side: "long",
        entryPrice: 50_000, stopLossPrice: 47_000, takeProfitPrice: 60_000,
      });
      const wideClamp = evaluateAtrStopAndMinRrGuard({
        symbol: "BTCUSDT", side: "long",
        entryPrice: 50_000, stopLossPrice: 47_000, takeProfitPrice: 60_000,
        autoClampStop: true,
      });
      const atrWide = evaluateAtrStopAndMinRrGuard({
        symbol: "BTCUSDT", side: "long",
        entryPrice: 50_000, stopLossPrice: 49_500, takeProfitPrice: 52_000,
        atrValue: 500, atrMultiplier: 1.5, autoClampStop: true,
      });
      const badGeom = evaluateAtrStopAndMinRrGuard({
        symbol: "BTCUSDT", side: "long",
        entryPrice: 50_000, stopLossPrice: 50_100, takeProfitPrice: 52_000,
      });
      if (
        tightCrypto.allowed || tightCrypto.reason !== "STOP_BELOW_FLOOR" || Math.abs(tightCrypto.minStopPct - 0.25) > 1e-6 ||
        !clampedCrypto.allowed || !clampedCrypto.clamped || Math.abs(clampedCrypto.effectiveStopPrice - 49_875) > 1e-6 ||
        Math.abs(clampedCrypto.netRr - 1.86 / 0.39) > 1e-6 ||
        tightFx.allowed || tightFx.reason !== "STOP_BELOW_FLOOR" || Math.abs(tightFx.minStopPct - 0.10) > 1e-6 ||
        feeEatenFx.allowed || feeEatenFx.reason !== "RR_BELOW_MIN_NET" || Math.abs(feeEatenFx.grossRr - 2.0) > 1e-6 ||
        Math.abs(feeEatenFx.netRr - 1.0) > 1e-6 ||
        wideReject.allowed || wideReject.reason !== "STOP_ABOVE_CAP" ||
        !wideClamp.allowed || !wideClamp.clamped || Math.abs(wideClamp.effectiveStopPrice - 47_500) > 1e-6 ||
        Math.abs(wideClamp.netRr - 19.86 / 5.14) > 1e-6 ||
        !atrWide.allowed || !atrWide.clamped || Math.abs(atrWide.effectiveStopPct - 1.5) > 1e-6 ||
        Math.abs(atrWide.netRr - 3.86 / 1.64) > 1e-6 ||
        badGeom.allowed || badGeom.reason !== "INVALID_ORDER_GEOMETRY"
      ) {
        throw new Error(`ATR stop/R:R mismatch: ${JSON.stringify({ tightCrypto, clampedCrypto, feeEatenFx, wideClamp, atrWide, badGeom })}`);
      }
      atrStopRrPassed = true;
      atrStopRrDetail = `floors=0.25%/0.10% cap=5% fxNetRR=2.0->1.0(blocked<1.5) atrExpand=1.0->1.5% netRr=${atrWide.netRr.toFixed(4)}.`;
    } catch (e) {
      atrStopRrDetail = e instanceof Error ? e.message : String(e);
    }

    // Check 34: Live Engine Reconnect Backoff (1s->30s), Orphan-Timer & TPM Refund Lifecycle Audit
    let liveLifecyclePassed = false;
    let liveLifecycleDetail = "";
    try {
      const delays = [0, 1, 2, 3, 4, 5, 6].map((i) => computeLiveReconnectDelayMs(i, { randomValue: 0.5 }));
      const expected = [1_000, 2_000, 4_000, 8_000, 16_000, 30_000, 30_000];
      const jitterLow = computeLiveReconnectDelayMs(2, { randomValue: 0.0 });
      const jitterHigh = computeLiveReconnectDelayMs(2, { randomValue: 1.0 });
      const capHigh = computeLiveReconnectDelayMs(10, { randomValue: 1.0 });
      if (
        delays.some((d, idx) => d !== expected[idx]) ||
        jitterLow !== 3_200 || jitterHigh !== 4_800 ||
        capHigh !== LIVE_RECONNECT_MAX_MS || LIVE_RECONNECT_MAX_ATTEMPTS !== 5
      ) {
        throw new Error(`Reconnect backoff mismatch: ${JSON.stringify({ delays, jitterLow, jitterHigh, capHigh })}`);
      }
      const mgr = new GeminiLiveSessionManager({ getTools: () => [] });
      const turnRes = await mgr.runLiveTurn({
        settings: {
          provider: "gemini-live",
          geminiApiKey: "",
          liveModel: "gemini-live-1",
          liveTransport: "live-interactions",
          liveVoice: "Fola",
          liveThinkingLevel: "minimal",
          liveOutputMode: "text+audio",
          liveTpmLimit: 65_000,
          realtimePulseEnabled: false,
          realtimePulseIntervalSec: 15,
        } as Parameters<GeminiLiveSessionManager["runLiveTurn"]>[0]["settings"],
        systemInstruction: "Audit",
        prompt: "Ping BTCUSDT",
        tools: [],
      });
      const tpmAfterFail = mgr.tpm.getStatus(15);
      const lcAfterFail = mgr.getLifecycleState();
      const epochBefore = lcAfterFail.sessionEpoch;
      await mgr.disconnect();
      const lcAfterDisc = mgr.getLifecycleState();
      if (
        turnRes.providerUsed !== "local-quant" ||
        tpmAfterFail.usedTpm !== 0 ||
        lcAfterFail.hasReconnectTimer || lcAfterFail.hasPendingTurnTimers ||
        lcAfterDisc.sessionEpoch <= epochBefore ||
        lcAfterDisc.hasReconnectTimer || lcAfterDisc.hasPendingTurnTimers ||
        lcAfterDisc.connected || lcAfterDisc.connecting || lcAfterDisc.reconnectAttempts !== 0
      ) {
        throw new Error(`Live lifecycle mismatch: ${JSON.stringify({ turnRes: turnRes.providerUsed, usedTpm: tpmAfterFail.usedTpm, lcAfterFail, lcAfterDisc })}`);
      }
      liveLifecyclePassed = true;
      liveLifecycleDetail = `backoff=1s->2s->4s->8s->16s->30s(cap) jitter=3200..4800ms maxAtt=5 failTpmRefund=0 timers=0 epochBump=ok.`;
    } catch (e) {
      liveLifecycleDetail = e instanceof Error ? e.message : String(e);
    }

    // Check 35: Daily Max-Trades (12/UTC day) & Profit-Target Lockout (+3%) Parity (TS == Kotlin)
    let dailyLockPassed = false;
    let dailyLockDetail = "";
    try {
      const dayStart = 20_000 * 86_400_000;
      const prevDayEnd = dayStart - 1_000;
      const nowMs = dayStart + 3_600_000;
      const elevenToday = [...Array.from({ length: 11 }, (_, i) => dayStart + i * 60_000), prevDayEnd - 5_000, prevDayEnd];
      const okEleven = evaluateDailyTradeCapAndProfitLock({ equity: 101_000, dailyStartEquity: 100_000, dailyTradeTimestampsMs: elevenToday, nowMs });
      const twelveToday = [...elevenToday, dayStart + 11 * 60_000];
      const capHit = evaluateDailyTradeCapAndProfitLock({ equity: 101_000, dailyStartEquity: 100_000, dailyTradeTimestampsMs: twelveToday, nowMs });
      const capReduce = evaluateDailyTradeCapAndProfitLock({ equity: 101_000, dailyStartEquity: 100_000, dailyTradeTimestampsMs: twelveToday, nowMs, isReduceOnly: true });
      const profitLock = evaluateDailyTradeCapAndProfitLock({ equity: 103_000, dailyStartEquity: 100_000, dailyTradeTimestampsMs: [nowMs - 60_000], nowMs });
      const profitOptOut = evaluateDailyTradeCapAndProfitLock({ equity: 103_000, dailyStartEquity: 100_000, dailyTradeTimestampsMs: [nowMs - 60_000], nowMs, profitTargetPct: null });
      const profitReduce = evaluateDailyTradeCapAndProfitLock({ equity: 103_000, dailyStartEquity: 100_000, dailyTradeTimestampsMs: [nowMs - 60_000], nowMs, isReduceOnly: true });
      const nextDay = evaluateDailyTradeCapAndProfitLock({ equity: 100_000, dailyStartEquity: 100_000, dailyTradeTimestampsMs: twelveToday, nowMs: dayStart + 86_400_000 + 1_000 });
      if (
        !okEleven.allowed || okEleven.tradesToday !== 11 || okEleven.remainingTrades !== 1 || okEleven.utcDayIndex !== 20_000 || Math.abs(okEleven.dailyReturnPct - 1.0) > 1e-6 ||
        capHit.allowed || capHit.reason !== "DAILY_MAX_TRADES_REACHED" || capHit.remainingTrades !== 0 ||
        !capReduce.allowed || !capReduce.exemptedReduceOnly ||
        profitLock.allowed || profitLock.reason !== "DAILY_PROFIT_TARGET_LOCKED" || Math.abs(profitLock.dailyReturnPct - 3.0) > 1e-6 ||
        !profitOptOut.allowed || !profitReduce.allowed || !profitReduce.exemptedReduceOnly ||
        !nextDay.allowed || nextDay.tradesToday !== 0 || nextDay.remainingTrades !== 12 || nextDay.utcDayIndex !== 20_001
      ) {
        throw new Error(`Daily activity lock mismatch: ${JSON.stringify({ okEleven, capHit, profitLock, nextDay })}`);
      }
      dailyLockPassed = true;
      dailyLockDetail = `cap=12/UTC(11->ok,12->lock,reduceOnly=exempt) profit=+3%(lock,optOut=ok) utcRollover=0/12.`;
    } catch (e) {
      dailyLockDetail = e instanceof Error ? e.message : String(e);
    }

    // Check 36: Bounded Half-Kelly Adaptive Risk-Sizing Cap Parity (TS == Kotlin)
    let kellyPassed = false;
    let kellyDetail = "";
    try {
      const lowSample = computeHalfKellyRiskCap({ winRate: 0.55, avgWinR: 2.0, avgLossR: 1.0, sampleSize: 19 });
      const negExp = computeHalfKellyRiskCap({ winRate: 0.35, avgWinR: 1.5, avgLossR: 1.0, sampleSize: 30 });
      const mid = computeHalfKellyRiskCap({ winRate: 0.42, avgWinR: 1.5, avgLossR: 1.0, sampleSize: 40 });
      const floorHit = computeHalfKellyRiskCap({ winRate: 0.502, avgWinR: 1.0, avgLossR: 1.0, sampleSize: 25 });
      const ceilHit = computeHalfKellyRiskCap({ winRate: 0.60, avgWinR: 2.0, avgLossR: 1.0, sampleSize: 50 });
      const invalid = computeHalfKellyRiskCap({ winRate: Number.NaN, avgWinR: 1.5, avgLossR: 1.0, sampleSize: 30 });
      if (
        lowSample.mode !== "FALLBACK_LOW_SAMPLE" || !lowSample.usedFallback || Math.abs(lowSample.effectiveRiskPct - 0.75) > 1e-6 ||
        negExp.mode !== "FALLBACK_NEGATIVE_EXPECTANCY" || !negExp.usedFallback || Math.abs(negExp.effectiveRiskPct - 0.75) > 1e-6 ||
        mid.mode !== "HALF_KELLY" || mid.usedFallback || mid.clampedToFloor || mid.clampedToCeiling || Math.abs(mid.effectiveRiskPct - 1.6666666667) > 1e-6 ||
        floorHit.mode !== "HALF_KELLY" || !floorHit.clampedToFloor || Math.abs(floorHit.effectiveRiskPct - 0.25) > 1e-6 ||
        ceilHit.mode !== "HALF_KELLY" || !ceilHit.clampedToCeiling || Math.abs(ceilHit.effectiveRiskPct - 2.0) > 1e-6 ||
        invalid.mode !== "FALLBACK_INVALID_STATS" || Math.abs(invalid.effectiveRiskPct - 0.75) > 1e-6
      ) {
        throw new Error(`Half-Kelly mismatch: ${JSON.stringify({ lowSample, negExp, mid, floorHit, ceilHit, invalid })}`);
      }
      kellyPassed = true;
      kellyDetail = `lowN=19->0.75% negExp->0.75% mid=${mid.effectiveRiskPct.toFixed(4)}% floor=0.25% ceil=2.00%.`;
    } catch (e) {
      kellyDetail = e instanceof Error ? e.message : String(e);
    }

    // Check 37: Unified 9-Stage Pre-Trade Order-Admission Pipeline Parity (TS == Kotlin)
    let admissionPassed = false;
    let admissionDetail = "";
    try {
      const admNow = 20_000 * 86_400_000 + 3_600_000;
      const baseAdm = {
        symbol: "BTCUSDT",
        side: "long" as const,
        timeframe: "15m",
        entryPrice: 50_000,
        stopLossPrice: 49_500,
        takeProfitPrice: 52_000,
        proposedNotionalUsd: 10_000,
        equity: 100_000,
        dailyStartEquity: 100_000,
        intradayHighWaterMark: 100_000,
        dailyLossLimitUsd: 5_000,
        baseRiskPerTradePct: 1.0,
        sessionStartMs: 20_000 * 86_400_000,
        nowMs: admNow,
        quoteTimestampMs: admNow - 5_000,
        spreadBps: 5.0,
      };
      const clean = evaluatePreTradeAdmission(baseAdm);
      const throttled = evaluatePreTradeAdmission({ ...baseAdm, equity: 97_400 });
      const newsSc = evaluatePreTradeAdmission({ ...baseAdm, newsEventTimestampsMs: [admNow], quoteTimestampMs: admNow - 999_999, spreadBps: 999 });
      const reduceExit = evaluatePreTradeAdmission({ ...baseAdm, newsEventTimestampsMs: [admNow], quoteTimestampMs: admNow - 999_999, stopLossPrice: 49_990, isReduceOnly: true });
      const stopFail = evaluatePreTradeAdmission({ ...baseAdm, stopLossPrice: 49_900 });
      const marginFail = evaluatePreTradeAdmission({ ...baseAdm, requestedLeverage: 10.0 });
      const corrFail = evaluatePreTradeAdmission({ ...baseAdm, positions: [{ symbol: "ETHUSDT", side: "long", notionalUsd: 20_000 }] });
      if (
        !clean.allowed || clean.evaluatedStages.length !== 9 || Math.abs(clean.netRr - 3.86 / 1.14) > 1e-6 ||
        !throttled.allowed || Math.abs(throttled.effectiveRiskMultiplier - 0.5) > 1e-6 || Math.abs(throttled.effectiveRiskPerTradePct - 0.5) > 1e-6 ||
        newsSc.allowed || newsSc.rejectedStage !== "SESSION_BLACKOUT" || newsSc.evaluatedStages.length !== 1 ||
        !reduceExit.allowed || !reduceExit.exemptedReduceOnly || reduceExit.evaluatedStages.length !== 2 ||
        stopFail.allowed || stopFail.rejectedStage !== "ATR_STOP_RR" || stopFail.reason !== "STOP_BELOW_FLOOR" || stopFail.evaluatedStages.length !== 6 ||
        marginFail.allowed || marginFail.rejectedStage !== "MARGIN_LIQUIDATION" || marginFail.reason !== "LEVERAGE_CAP_EXCEEDED" || marginFail.evaluatedStages.length !== 7 ||
        corrFail.allowed || corrFail.rejectedStage !== "CORRELATION_EXPOSURE" || corrFail.reason !== "CORRELATED_CLUSTER_CONFLICT" || corrFail.evaluatedStages.length !== 8
      ) {
        throw new Error(`Order admission mismatch: ${JSON.stringify({ clean, throttled, newsSc, reduceExit, stopFail, marginFail, corrFail })}`);
      }
      admissionPassed = true;
      admissionDetail = `stages=9/9 hwmThrottle=0.5x priority=blackout(1)->stop(6)->margin(7)->corr(8) reduceOnly=exempt netRr=${clean.netRr.toFixed(4)}.`;
    } catch (e) {
      admissionDetail = e instanceof Error ? e.message : String(e);
    }

    // Check 38: Post-Loss Streak Cooldown & Recovery Sizing Ramp Parity (TS == Kotlin)
    let recoveryPassed = false;
    let recoveryDetail = "";
    try {
      const recDay = 20_000 * 86_400_000;
      const prevDay = [
        { closedAtMs: recDay - 600_000, netPnlUsd: -100 },
        { closedAtMs: recDay - 300_000, netPnlUsd: -100 },
        { closedAtMs: recDay - 60_000, netPnlUsd: -100 },
      ];
      const utcReset = evaluatePostLossRecoveryGuard({ trades: prevDay, nowMs: recDay + 60_000 });
      const t1 = recDay + 600_000;
      const t2 = recDay + 900_000;
      const t3 = recDay + 1_200_000;
      const tBe = recDay + 1_260_000;
      const threeLosses = [
        { closedAtMs: t3, netPnlUsd: -120 },
        { closedAtMs: t1, netPnlUsd: -80 },
        { closedAtMs: tBe, netPnlUsd: 0 },
        { closedAtMs: t2, netPnlUsd: -90 },
      ];
      const inCd = evaluatePostLossRecoveryGuard({ trades: threeLosses, nowMs: t3 + 600_000 });
      const reduceEx = evaluatePostLossRecoveryGuard({ trades: threeLosses, nowMs: t3 + 600_000, isReduceOnly: true });
      const ramp = evaluatePostLossRecoveryGuard({ trades: threeLosses, nowMs: t3 + 1_800_000 });
      const recovered = evaluatePostLossRecoveryGuard({
        trades: [...threeLosses, { closedAtMs: t3 + 1_900_000, netPnlUsd: 150 }],
        nowMs: t3 + 2_000_000,
      });
      if (
        !utcReset.allowed || utcReset.mode !== "NORMAL" || utcReset.consecutiveLosses !== 0 || Math.abs(utcReset.riskMultiplier - 1.0) > 1e-6 ||
        inCd.allowed || inCd.reason !== "POST_LOSS_STREAK_COOLDOWN" || inCd.mode !== "COOLDOWN" || inCd.consecutiveLosses !== 3 || inCd.cooldownRemainingMs !== 1_200_000 || Math.abs(inCd.riskMultiplier) > 1e-6 ||
        !reduceEx.allowed || reduceEx.mode !== "REDUCE_ONLY_EXEMPT" || !reduceEx.exemptedReduceOnly || !reduceEx.inCooldown ||
        !ramp.allowed || ramp.mode !== "RECOVERY_RAMP" || ramp.inCooldown || !ramp.inRecoveryRamp || Math.abs(ramp.riskMultiplier - 0.5) > 1e-6 ||
        !recovered.allowed || recovered.mode !== "NORMAL" || recovered.consecutiveLosses !== 0 || recovered.inRecoveryRamp || Math.abs(recovered.riskMultiplier - 1.0) > 1e-6
      ) {
        throw new Error(`Post-loss recovery mismatch: ${JSON.stringify({ utcReset, inCd, reduceEx, ramp, recovered })}`);
      }
      recoveryPassed = true;
      recoveryDetail = `streak=3->30m(rem=1200s) reduceOnly=exempt ramp=0.5x winReset=1.0x utcReset=0/NORMAL.`;
    } catch (e) {
      recoveryDetail = e instanceof Error ? e.message : String(e);
    }

    // Check 39: Volatility-Spike Risk Taper (>2x->0.70x, >3x->0.45x) & Bar Participation Cap (<=5%) Parity
    let volLiqPassed = false;
    let volLiqDetail = "";
    try {
      const bNorm = evaluateVolatilityLiquidityGuard({ symbol: "BTCUSDT", proposedNotionalUsd: 10_000, atrPct: 3.6, rollingBarNotionalUsd: 500_000 });
      const bElev = evaluateVolatilityLiquidityGuard({ symbol: "BTCUSDT", proposedNotionalUsd: 10_000, atrPct: 4.5, rollingBarNotionalUsd: 500_000 });
      const bExt = evaluateVolatilityLiquidityGuard({ symbol: "BTCUSDT", proposedNotionalUsd: 10_000, atrPct: 6.3, rollingBarNotionalUsd: 500_000 });
      const bCap = evaluateVolatilityLiquidityGuard({ symbol: "BTCUSDT", proposedNotionalUsd: 20_000, atrPct: 1.8, rollingBarNotionalUsd: 200_000 });
      const bClamp = evaluateVolatilityLiquidityGuard({ symbol: "BTCUSDT", proposedNotionalUsd: 20_000, atrPct: 1.8, rollingBarNotionalUsd: 200_000, autoClampNotional: true });
      const bRed = evaluateVolatilityLiquidityGuard({ symbol: "BTCUSDT", proposedNotionalUsd: 20_000, atrPct: 6.3, rollingBarNotionalUsd: 200_000, isReduceOnly: true });
      if (
        !bNorm.allowed || bNorm.volatilityRegime !== "NORMAL" || Math.abs(bNorm.volatilityMultiplier - 1.0) > 1e-6 ||
        !bElev.allowed || bElev.volatilityRegime !== "ELEVATED_VOLATILITY" || Math.abs(bElev.volatilityMultiplier - 0.7) > 1e-6 || Math.abs(bElev.finalNotionalUsd - 7_000) > 1e-6 ||
        !bExt.allowed || bExt.volatilityRegime !== "EXTREME_VOLATILITY" || Math.abs(bExt.volatilityMultiplier - 0.45) > 1e-6 || Math.abs(bExt.finalNotionalUsd - 4_500) > 1e-6 ||
        bCap.allowed || bCap.reason !== "BAR_PARTICIPATION_CAP_EXCEEDED" || Math.abs((bCap.barParticipationPct ?? -1) - 10.0) > 1e-6 ||
        !bClamp.allowed || !bClamp.clampedToLiquidityCap || Math.abs(bClamp.finalNotionalUsd - 10_000) > 1e-6 ||
        !bRed.allowed || !bRed.exemptedReduceOnly || Math.abs(bRed.finalNotionalUsd - 20_000) > 1e-6
      ) {
        throw new Error(`Volatility/liquidity mismatch: ${JSON.stringify({ bNorm, bElev, bExt, bCap, bClamp, bRed })}`);
      }
      volLiqPassed = true;
      volLiqDetail = `2.0x=1.00x 2.5x=0.70x($7K) 3.5x=0.45x($4.5K) barCap=5%(10%->block,clamp=$10K) reduceOnly=exempt.`;
    } catch (e) {
      volLiqDetail = e instanceof Error ? e.message : String(e);
    }

    // Check 40: End-to-End 2-Day UTC Decision-Pipeline Replay Audit (TS == Kotlin <= 1e-6)
    let pipelineReplayPassed = false;
    let pipelineReplayDetail = "";
    try {
      const day0 = 20_000 * 86_400_000;
      const tOpen = day0 + 10 * 3_600_000;
      const expNetRr = 3.86 / 1.14;
      const kelly = computeHalfKellyRiskCap({ winRate: 0.45, avgWinR: 2.0, avgLossR: 1.0, sampleSize: 30 });
      const baseIn = {
        symbol: "BTCUSDT",
        side: "long" as const,
        timeframe: "15m",
        entryPrice: 50_000,
        stopLossPrice: 49_500,
        takeProfitPrice: 52_000,
        proposedNotionalUsd: 10_000,
        equity: 100_000,
        dailyStartEquity: 100_000,
        intradayHighWaterMark: 100_000,
        dailyLossLimitUsd: 5_000,
        baseRiskPerTradePct: kelly.effectiveRiskPct,
        sessionStartMs: day0,
        nowMs: tOpen,
        quoteTimestampMs: tOpen - 5_000,
        spreadBps: 4.0,
      };
      const cleanAdm = evaluatePreTradeAdmission(baseIn);
      const losses = [
        { closedAtMs: tOpen, netPnlUsd: -100 },
        { closedAtMs: tOpen + 600_000, netPnlUsd: -100 },
        { closedAtMs: tOpen + 1_200_000, netPnlUsd: -100 },
      ];
      const cd = evaluatePostLossRecoveryGuard({ trades: losses, nowMs: tOpen + 1_800_000 });
      const cdExit = evaluatePostLossRecoveryGuard({ trades: losses, nowMs: tOpen + 1_800_000, isReduceOnly: true });
      const ramp = evaluatePostLossRecoveryGuard({ trades: losses, nowMs: tOpen + 3_000_000 });
      const compAdm = evaluatePreTradeAdmission({
        ...baseIn,
        equity: 97_400,
        baseRiskPerTradePct: kelly.effectiveRiskPct * ramp.riskMultiplier,
        nowMs: tOpen + 3_000_000,
        quoteTimestampMs: tOpen + 2_995_000,
      });
      const volOk = evaluateVolatilityLiquidityGuard({ symbol: "BTCUSDT", proposedNotionalUsd: 10_000, atrPct: 4.5, rollingBarNotionalUsd: 200_000 });
      const volBlock = evaluateVolatilityLiquidityGuard({ symbol: "BTCUSDT", proposedNotionalUsd: 20_000, atrPct: 4.5, rollingBarNotionalUsd: 200_000 });
      const volClamp = evaluateVolatilityLiquidityGuard({ symbol: "BTCUSDT", proposedNotionalUsd: 20_000, atrPct: 4.5, rollingBarNotionalUsd: 200_000, autoClampNotional: true });
      const tAft = day0 + 15 * 3_600_000;
      const twelveToday = Array.from({ length: 12 }, (_, i) => day0 + 3_600_000 + i * 60_000);
      const capBlock = evaluatePreTradeAdmission({ ...baseIn, nowMs: tAft, quoteTimestampMs: tAft - 5_000, dailyTradeTimestampsMs: twelveToday });
      const profBlock = evaluatePreTradeAdmission({ ...baseIn, equity: 103_000, intradayHighWaterMark: 103_000, nowMs: tAft, quoteTimestampMs: tAft - 5_000, dailyTradeTimestampsMs: [tOpen] });
      const profExit = evaluatePreTradeAdmission({ ...baseIn, equity: 103_000, intradayHighWaterMark: 103_000, nowMs: tAft, quoteTimestampMs: tAft - 5_000, dailyTradeTimestampsMs: [tOpen], isReduceOnly: true });
      const day1 = day0 + 86_400_000 + 1_000;
      const recReset = evaluatePostLossRecoveryGuard({ trades: losses, nowMs: day1 });
      const nextAdm = evaluatePreTradeAdmission({ ...baseIn, equity: 103_000, dailyStartEquity: 103_000, intradayHighWaterMark: 103_000, sessionStartMs: day0, nowMs: day1, quoteTimestampMs: day1 - 2_000, dailyTradeTimestampsMs: twelveToday });

      if (
        !kelly.clampedToCeiling || Math.abs(kelly.effectiveRiskPct - 2.0) > 1e-6 ||
        !cleanAdm.allowed || cleanAdm.evaluatedStages.length !== 9 || Math.abs(cleanAdm.effectiveRiskPerTradePct - 2.0) > 1e-6 || Math.abs(cleanAdm.netRr - expNetRr) > 1e-6 ||
        cd.allowed || cd.reason !== "POST_LOSS_STREAK_COOLDOWN" || cd.cooldownRemainingMs !== 1_200_000 ||
        !cdExit.allowed || !cdExit.exemptedReduceOnly ||
        !ramp.allowed || ramp.mode !== "RECOVERY_RAMP" || Math.abs(ramp.riskMultiplier - 0.5) > 1e-6 ||
        !compAdm.allowed || Math.abs(compAdm.effectiveRiskMultiplier - 0.5) > 1e-6 || Math.abs(compAdm.effectiveRiskPerTradePct - 0.5) > 1e-6 ||
        !volOk.allowed || Math.abs(volOk.finalNotionalUsd - 7_000) > 1e-6 || Math.abs((volOk.barParticipationPct ?? -1) - 3.5) > 1e-6 ||
        volBlock.allowed || volBlock.reason !== "BAR_PARTICIPATION_CAP_EXCEEDED" ||
        !volClamp.allowed || Math.abs(volClamp.finalNotionalUsd - 10_000) > 1e-6 ||
        capBlock.allowed || capBlock.rejectedStage !== "DAILY_ACTIVITY_LOCK" || capBlock.reason !== "DAILY_MAX_TRADES_REACHED" || capBlock.evaluatedStages.length !== 2 ||
        profBlock.allowed || profBlock.rejectedStage !== "DAILY_ACTIVITY_LOCK" || profBlock.reason !== "DAILY_PROFIT_TARGET_LOCKED" ||
        !profExit.allowed || !profExit.exemptedReduceOnly ||
        !recReset.allowed || recReset.mode !== "NORMAL" || recReset.consecutiveLosses !== 0 || Math.abs(recReset.riskMultiplier - 1.0) > 1e-6 ||
        !nextAdm.allowed || nextAdm.evaluatedStages.length !== 9 || Math.abs(nextAdm.effectiveRiskPerTradePct - 2.0) > 1e-6 || Math.abs(nextAdm.netRr - expNetRr) > 1e-6
      ) {
        throw new Error(`2-day replay mismatch: ${JSON.stringify({ kelly, cleanAdm, cd, ramp, compAdm, volOk, volBlock, volClamp, capBlock, profBlock, recReset, nextAdm })}`);
      }
      pipelineReplayPassed = true;
      pipelineReplayDetail = `2d-UTC kelly=2.0%->9/9(rr=${cleanAdm.netRr.toFixed(4)}) 3L+HWM=0.5% vol=0.7x/clamp=$10K cap=12/prof=+3% rollover=NORMAL/9/9.`;
    } catch (e) {
      pipelineReplayDetail = e instanceof Error ? e.message : String(e);
    }

    // Check 41: Cross-Platform Friday Pre-Close Weekend-Gap Guard (20:45-22:00 UTC) Parity (TS == Kotlin)
    let fridayGapPassed = false;
    let fridayGapDetail = "";
    try {
      const thuNightMs = 1_797_541_200_000;      // 2026-12-17T21:00:00Z (Thu)
      const friBeforeMs = 1_797_626_699_999;     // 2026-12-18T20:44:59.999Z (Fri)
      const friStartMs = 1_797_626_700_000;      // 2026-12-18T20:45:00.000Z (Fri)
      const friMidMs = 1_797_627_600_000;        // 2026-12-18T21:00:00.000Z (Fri)
      const friOverlapMs = 1_797_631_080_000;    // 2026-12-18T21:58:00.000Z (Fri)
      const friEndMs = 1_797_631_200_000;        // 2026-12-18T22:00:00.000Z (Fri)
      const friAfterMs = 1_797_631_200_001;      // 2026-12-18T22:00:00.001Z (Fri)
      const thuFx = evaluateSessionBlackoutGuard({ symbol: "EURUSD", nowMs: thuNightMs });
      const beforeFx = evaluateSessionBlackoutGuard({ symbol: "EURUSD", nowMs: friBeforeMs });
      const fxStart = evaluateSessionBlackoutGuard({ symbol: "EURUSD", nowMs: friStartMs });
      const goldStart = evaluateSessionBlackoutGuard({ symbol: "XAUUSD", nowMs: friStartMs });
      const eqStart = evaluateSessionBlackoutGuard({ symbol: "AAPL", nowMs: friStartMs });
      const btcFri = evaluateSessionBlackoutGuard({ symbol: "BTCUSDT", nowMs: friMidMs });
      const goldReduce = evaluateSessionBlackoutGuard({ symbol: "XAUUSD", nowMs: friMidMs, isReduceOnly: true });
      const fxOverlap = evaluateSessionBlackoutGuard({ symbol: "EURUSD", nowMs: friOverlapMs });
      const goldOverlap = evaluateSessionBlackoutGuard({ symbol: "XAUUSD", nowMs: friOverlapMs });
      const goldEnd = evaluateSessionBlackoutGuard({ symbol: "XAUUSD", nowMs: friEndMs });
      const goldAfter = evaluateSessionBlackoutGuard({ symbol: "XAUUSD", nowMs: friAfterMs });
      const fxAfter = evaluateSessionBlackoutGuard({ symbol: "EURUSD", nowMs: friAfterMs });
      const admGold = evaluatePreTradeAdmission({
        symbol: "XAUUSD",
        side: "long",
        timeframe: "15m",
        entryPrice: 2_600,
        stopLossPrice: 2_580,
        takeProfitPrice: 2_660,
        proposedNotionalUsd: 10_000,
        equity: 100_000,
        dailyStartEquity: 100_000,
        intradayHighWaterMark: 100_000,
        baseRiskPerTradePct: 1.0,
        sessionStartMs: friMidMs - 3_600_000,
        nowMs: friMidMs,
        quoteTimestampMs: friMidMs - 1_000,
      });
      if (
        isInFridayPreCloseWindow(thuNightMs) || isInFridayPreCloseWindow(friBeforeMs) ||
        !isInFridayPreCloseWindow(friStartMs) || !isInFridayPreCloseWindow(friEndMs) || isInFridayPreCloseWindow(friAfterMs) ||
        !thuFx.allowed || thuFx.inFridayPreClose ||
        !beforeFx.allowed || beforeFx.inFridayPreClose ||
        fxStart.allowed || fxStart.reason !== "FRIDAY_WEEKEND_GAP_GUARD" || !fxStart.inFridayPreClose || fxStart.remainingBlackoutMs !== 4_500_000 ||
        goldStart.allowed || goldStart.reason !== "FRIDAY_WEEKEND_GAP_GUARD" || goldStart.assetClass !== "metals" || goldStart.remainingBlackoutMs !== 4_500_000 ||
        eqStart.allowed || eqStart.reason !== "FRIDAY_WEEKEND_GAP_GUARD" || eqStart.assetClass !== "equity" || eqStart.remainingBlackoutMs !== 4_500_000 ||
        !btcFri.allowed || btcFri.inFridayPreClose ||
        !goldReduce.allowed || !goldReduce.exemptedReduceOnly || !goldReduce.inFridayPreClose ||
        fxOverlap.allowed || fxOverlap.reason !== "FX_ROLLOVER_BLACKOUT" || !fxOverlap.inFxRollover || !fxOverlap.inFridayPreClose || fxOverlap.remainingBlackoutMs !== 420_000 ||
        goldOverlap.allowed || goldOverlap.reason !== "FRIDAY_WEEKEND_GAP_GUARD" || goldOverlap.remainingBlackoutMs !== 120_000 ||
        goldEnd.allowed || goldEnd.reason !== "FRIDAY_WEEKEND_GAP_GUARD" || goldEnd.remainingBlackoutMs !== 0 ||
        !goldAfter.allowed || goldAfter.inFridayPreClose ||
        fxAfter.allowed || fxAfter.reason !== "FX_ROLLOVER_BLACKOUT" ||
        admGold.allowed || admGold.rejectedStage !== "SESSION_BLACKOUT" || admGold.reason !== "FRIDAY_WEEKEND_GAP_GUARD"
      ) {
        throw new Error(`Friday gap guard mismatch: ${JSON.stringify({ fxStart, goldStart, eqStart, btcFri, goldReduce, fxOverlap, goldOverlap, goldEnd, fxAfter, admGold })}`);
      }
      fridayGapPassed = true;
      fridayGapDetail = `fri=20:45-22:00Z(fx/metals/eq rem=4500s) fxOverlap21:58=ROLLOVER(420s) btc247=ok reduceOnly=exempt adm=SESSION_BLACKOUT.`;
    } catch (e) {
      fridayGapDetail = e instanceof Error ? e.message : String(e);
    }

    // Check 42: Cross-Platform Spread & Liquidity-Scaled Slippage Escalation (<=50bp cap) Parity (TS == Kotlin)
    let scaledSlipPassed = false;
    let scaledSlipDetail = "";
    try {
      const baseBtc = computeScaledSlippage({ symbol: "BINANCE:BTCUSDT" });
      const tightBtc = computeScaledSlippage({ symbol: "BTCUSDT", spreadBps: 1.5 });
      const wideBtc = computeScaledSlippage({ symbol: "BTCUSDT", price: 50_000, side: "buy", spreadBps: 9.0 });
      const goldLiq = computeScaledSlippage({
        symbol: "OANDA:XAUUSD",
        price: 2_000,
        side: "sell",
        spreadBps: 5.0,
        orderNotionalUsd: 10_000,
        rollingBarNotionalUsd: 200_000,
      });
      const eurCapped = computeScaledSlippage({
        symbol: "EUR/USD",
        price: 1.1,
        side: "buy",
        spreadBps: 80.0,
        orderNotionalUsd: 40_000,
        rollingBarNotionalUsd: 100_000,
      });
      const badEq = computeScaledSlippage({ symbol: "AAPL", spreadBps: Number.NaN, orderNotionalUsd: -500 });
      if (
        Math.abs(baseBtc.effectiveSlippageBps - 3.0) > 1e-6 || baseBtc.capped ||
        Math.abs(tightBtc.spreadMultiple - 0.5) > 1e-6 || Math.abs(tightBtc.effectiveSlippageBps - 3.0) > 1e-6 ||
        Math.abs(wideBtc.spreadMultiple - 3.0) > 1e-6 || Math.abs(wideBtc.effectiveSlippageBps - 6.0) > 1e-6 ||
        Math.abs((wideBtc.adjustedFillPrice ?? 0) - 50_030.0) > 1e-6 ||
        Math.abs(goldLiq.spreadMultiple - 2.0) > 1e-6 || Math.abs(goldLiq.spreadEscalationBps - 1.25) > 1e-6 ||
        Math.abs(goldLiq.participationRatio - 0.05) > 1e-6 || Math.abs(goldLiq.liquidityImpactBps - 5.0) > 1e-6 ||
        Math.abs(goldLiq.effectiveSlippageBps - 8.75) > 1e-6 || Math.abs((goldLiq.adjustedFillPrice ?? 0) - 1_998.25) > 1e-6 ||
        !eurCapped.capped || Math.abs(eurCapped.rawTotalSlippageBps - 80.5) > 1e-6 ||
        Math.abs(eurCapped.effectiveSlippageBps - MAX_SCALED_SLIPPAGE_BPS) > 1e-6 ||
        Math.abs((eurCapped.adjustedFillPrice ?? 0) - 1.1055) > 1e-6 ||
        Math.abs(badEq.effectiveSlippageBps - 2.0) > 1e-6 || badEq.capped
      ) {
        throw new Error(`Scaled slippage mismatch: ${JSON.stringify({ baseBtc, tightBtc, wideBtc, goldLiq, eurCapped, badEq })}`);
      }
      scaledSlipPassed = true;
      scaledSlipDetail = `btc(3x)=6.0bp($50030) xau(2x+5%)=8.75bp($1998.25) eur(80.5->cap=50bp,$1.1055) tight=floor(3bp).`;
    } catch (e) {
      scaledSlipDetail = e instanceof Error ? e.message : String(e);
    }

    // Check 43: Cross-Platform Directional Net-Delta & Correlated-Cluster Exposure Cap Parity (TS == Kotlin)
    let clusterDeltaPassed = false;
    let clusterDeltaDetail = "";
    try {
      const cryptoPositions = [
        { symbol: "BTCUSDT", side: "long" as const, notionalUsd: 20_000 },
        { symbol: "ETHUSDT", side: "long" as const, notionalUsd: 10_000 },
      ];
      const cryptoBlock = evaluateClusterNetDeltaGuard({ equity: 100_000, symbol: "SOLUSDT", side: "long", proposedNotionalUsd: 10_000, positions: cryptoPositions });
      const cryptoHedge = evaluateClusterNetDeltaGuard({ equity: 100_000, symbol: "SOLUSDT", side: "short", proposedNotionalUsd: 10_000, positions: cryptoPositions });
      const cryptoReduce = evaluateClusterNetDeltaGuard({ equity: 100_000, symbol: "SOLUSDT", side: "long", proposedNotionalUsd: 10_000, positions: cryptoPositions, isReduceOnly: true });

      const fxPositions = [{ symbol: "EURUSD", side: "long" as const, notionalUsd: 20_000 }];
      const fxBlock = evaluateClusterNetDeltaGuard({ equity: 100_000, symbol: "USDJPY", side: "short", proposedNotionalUsd: 15_000, positions: fxPositions });
      const fxOffset = evaluateClusterNetDeltaGuard({ equity: 100_000, symbol: "USDJPY", side: "long", proposedNotionalUsd: 15_000, positions: fxPositions });

      const overCapDerisk = evaluateClusterNetDeltaGuard({
        equity: 100_000,
        symbol: "ETHUSDT",
        side: "short",
        proposedNotionalUsd: 5_000,
        positions: [{ symbol: "BTCUSDT", side: "long", notionalUsd: 45_000 }],
      });
      if (
        cryptoBlock.allowed || cryptoBlock.reason !== "CLUSTER_NET_DELTA_CAP_EXCEEDED" ||
        cryptoBlock.deltaCluster !== "CRYPTO_BETA" || Math.abs(cryptoBlock.projectedNetDeltaUsd - 40_000) > 1e-6 ||
        Math.abs(cryptoBlock.headroomUsd - 5_000) > 1e-6 ||
        !cryptoHedge.allowed || !cryptoHedge.isRiskReducing || Math.abs(cryptoHedge.projectedNetDeltaUsd - 20_000) > 1e-6 ||
        !cryptoReduce.allowed || !cryptoReduce.exemptedReduceOnly ||
        fxBlock.allowed || fxBlock.deltaCluster !== "FX_USD" || Math.abs(fxBlock.projectedNetDeltaUsd + 35_000) > 1e-6 ||
        !fxOffset.allowed || !fxOffset.isRiskReducing || Math.abs(fxOffset.projectedNetDeltaUsd + 5_000) > 1e-6 ||
        !overCapDerisk.allowed || !overCapDerisk.isRiskReducing || Math.abs(overCapDerisk.projectedNetDeltaUsd - 40_000) > 1e-6
      ) {
        throw new Error(`Cluster net-delta mismatch: ${JSON.stringify({ cryptoBlock, cryptoHedge, fxBlock, fxOffset, overCapDerisk })}`);
      }
      clusterDeltaPassed = true;
      clusterDeltaDetail = `crypto=+$40K>35%(block,hr=$5K,hedge=+$20K) fxUsd=-$35K>30%(EUR+USDJPY,off=-$5K) derisk=ok reduceOnly=exempt.`;
    } catch (e) {
      clusterDeltaDetail = e instanceof Error ? e.message : String(e);
    }

    // Check 44: Cross-Platform Friday Microstructure, Slippage (<=50bp) & Cluster-Delta Replay Audit (TS == Kotlin)
    let microReplayPassed = false;
    let microReplayDetail = "";
    try {
      const friStart = 1_797_626_700_000;   // 2026-12-18T20:45:00.000Z (Fri)
      const friOverlap = 1_797_631_080_000; // 2026-12-18T21:58:00.000Z (Fri)
      const friAfter = 1_797_631_200_001;   // 2026-12-18T22:00:00.001Z (Fri)
      const baseGold = {
        symbol: "XAUUSD",
        side: "long" as const,
        timeframe: "15m",
        entryPrice: 2_600,
        stopLossPrice: 2_574,
        takeProfitPrice: 2_678,
        proposedNotionalUsd: 10_000,
        equity: 100_000,
        dailyStartEquity: 100_000,
        intradayHighWaterMark: 100_000,
        baseRiskPerTradePct: 1.0,
        sessionStartMs: friStart - 3_600_000,
        nowMs: friStart,
        quoteTimestampMs: friStart - 1_000,
      };
      // 1. Fri 20:45Z: Gold entry blocked at Stage 1; EURUSD reduceOnly exit exempted
      const goldFriBlock = evaluatePreTradeAdmission(baseGold);
      const eurFriExit = evaluatePreTradeAdmission({ ...baseGold, symbol: "EURUSD", entryPrice: 1.1, stopLossPrice: 1.09, takeProfitPrice: 1.13, isReduceOnly: true });
      // 2. Fri 21:58Z overlap: FX reports longer rollover window (22:05Z); BTC 24/7 hits CRYPTO_BETA cap -> resizes to $5K -> scaled slippage
      const fxOverlapAdm = evaluatePreTradeAdmission({ ...baseGold, symbol: "EURUSD", entryPrice: 1.1, stopLossPrice: 1.09, takeProfitPrice: 1.13, nowMs: friOverlap, quoteTimestampMs: friOverlap - 1_000 });
      const cryptoPositions = [
        { symbol: "BTCUSDT", side: "long" as const, notionalUsd: 20_000 },
        { symbol: "ETHUSDT", side: "long" as const, notionalUsd: 10_000 },
      ];
      const btcDeltaBlock = evaluateClusterNetDeltaGuard({ equity: 100_000, symbol: "SOLUSDT", side: "long", proposedNotionalUsd: 10_000, positions: cryptoPositions });
      const btcDeltaFit = evaluateClusterNetDeltaGuard({ equity: 100_000, symbol: "SOLUSDT", side: "long", proposedNotionalUsd: btcDeltaBlock.headroomUsd, positions: cryptoPositions });
      const btcSlip = computeScaledSlippage({ symbol: "BTCUSDT", price: 50_000, side: "buy", spreadBps: 12.0, orderNotionalUsd: btcDeltaBlock.headroomUsd, rollingBarNotionalUsd: 100_000 });
      const btcStressCap = computeScaledSlippage({ symbol: "BTCUSDT", price: 50_000, side: "buy", spreadBps: 90.0, orderNotionalUsd: 40_000, rollingBarNotionalUsd: 100_000 });
      // 3. Post-close FX-USD unified net-delta check + Gold 9/9 admission reopen
      const fxPositions = [{ symbol: "EURUSD", side: "long" as const, notionalUsd: 20_000 }];
      const fxUsdBlock = evaluateClusterNetDeltaGuard({ equity: 100_000, symbol: "USDJPY", side: "short", proposedNotionalUsd: 15_000, positions: fxPositions });
      const fxUsdHedge = evaluateClusterNetDeltaGuard({ equity: 100_000, symbol: "USDJPY", side: "long", proposedNotionalUsd: 10_000, positions: fxPositions });
      const goldPostAdm = evaluatePreTradeAdmission({ ...baseGold, nowMs: friAfter, quoteTimestampMs: friAfter - 1_000 });
      const expectedGoldNetRr = 2.87 / 1.13;
      if (
        goldFriBlock.allowed || goldFriBlock.rejectedStage !== "SESSION_BLACKOUT" || goldFriBlock.reason !== "FRIDAY_WEEKEND_GAP_GUARD" ||
        !eurFriExit.allowed || !eurFriExit.exemptedReduceOnly ||
        fxOverlapAdm.allowed || fxOverlapAdm.rejectedStage !== "SESSION_BLACKOUT" || fxOverlapAdm.reason !== "FX_ROLLOVER_BLACKOUT" ||
        btcDeltaBlock.allowed || Math.abs(btcDeltaBlock.headroomUsd - 5_000) > 1e-6 ||
        !btcDeltaFit.allowed || Math.abs(btcDeltaFit.projectedNetDeltaUsd - 35_000) > 1e-6 ||
        Math.abs(btcSlip.effectiveSlippageBps - 12.5) > 1e-6 || Math.abs((btcSlip.adjustedFillPrice ?? 0) - 50_062.5) > 1e-6 ||
        !btcStressCap.capped || Math.abs(btcStressCap.rawTotalSlippageBps - 86.5) > 1e-6 ||
        Math.abs(btcStressCap.effectiveSlippageBps - MAX_SCALED_SLIPPAGE_BPS) > 1e-6 || Math.abs((btcStressCap.adjustedFillPrice ?? 0) - 50_250.0) > 1e-6 ||
        fxUsdBlock.allowed || fxUsdBlock.deltaCluster !== "FX_USD" || Math.abs(fxUsdBlock.projectedNetDeltaUsd + 35_000) > 1e-6 ||
        !fxUsdHedge.allowed || !fxUsdHedge.isRiskReducing || Math.abs(fxUsdHedge.projectedNetDeltaUsd + 10_000) > 1e-6 ||
        !goldPostAdm.allowed || goldPostAdm.evaluatedStages.length !== 9 || Math.abs(goldPostAdm.netRr - expectedGoldNetRr) > 1e-6
      ) {
        throw new Error(`Microstructure replay mismatch: ${JSON.stringify({ goldFriBlock, fxOverlapAdm, btcDeltaBlock, btcSlip, btcStressCap, fxUsdBlock, fxUsdHedge, goldPostAdm })}`);
      }
      microReplayPassed = true;
      microReplayDetail = `fri=GAP->ROLLOVER btcFit=$5K(12.5bp,$50062.5) cap=86.5->50bp($50250) fxUsd=-$35K->-$10K goldReopen=9/9(rr=${goldPostAdm.netRr.toFixed(4)}).`;
    } catch (e) {
      microReplayDetail = e instanceof Error ? e.message : String(e);
    }

    // Check 45: Cross-Platform Partial-Fill & Limit/Stop Time-In-Force (GTC/IOC/FOK) Parity (TS == Kotlin)
    let tifPassed = false;
    let tifDetail = "";
    try {
      const gapImprove = evaluateOrderFillAndTif({ side: "buy", orderType: "limit", timeInForce: "GTC", requestedQty: 10, limitPrice: 100, barOpen: 99, barHigh: 102, barLow: 98, availableLiquidityQty: 10 });
      const gtcPart = evaluateOrderFillAndTif({ side: "buy", orderType: "limit", timeInForce: "GTC", requestedQty: 10, limitPrice: 100, barOpen: 101, barHigh: 103, barLow: 99, availableLiquidityQty: 4 });
      const iocPart = evaluateOrderFillAndTif({ side: "buy", orderType: "limit", timeInForce: "IOC", requestedQty: 10, limitPrice: 100, barOpen: 101, barHigh: 103, barLow: 99, availableLiquidityQty: 4 });
      const fokReject = evaluateOrderFillAndTif({ side: "buy", orderType: "limit", timeInForce: "FOK", requestedQty: 10, limitPrice: 100, barOpen: 101, barHigh: 103, barLow: 99, availableLiquidityQty: 4 });
      const missGtc = evaluateOrderFillAndTif({ side: "sell", orderType: "limit", timeInForce: "GTC", requestedQty: 10, limitPrice: 105, barOpen: 100, barHigh: 104, barLow: 99 });
      const missIoc = evaluateOrderFillAndTif({ side: "sell", orderType: "limit", timeInForce: "IOC", requestedQty: 10, limitPrice: 105, barOpen: 100, barHigh: 104, barLow: 99 });
      const missFok = evaluateOrderFillAndTif({ side: "sell", orderType: "limit", timeInForce: "FOK", requestedQty: 10, limitPrice: 105, barOpen: 100, barHigh: 104, barLow: 99 });
      const stopGap = evaluateOrderFillAndTif({ side: "sell", orderType: "stop", timeInForce: "IOC", requestedQty: 5, limitPrice: 95, barOpen: 92, barHigh: 96, barLow: 90, availableLiquidityQty: 10 });
      const badOrder = evaluateOrderFillAndTif({ side: "buy", orderType: "limit", timeInForce: "GTC", requestedQty: -1, limitPrice: 100, barOpen: 100, barHigh: 101, barLow: 99 });
      if (
        gapImprove.status !== "FILLED" || Math.abs((gapImprove.fillPrice ?? 0) - 99) > 1e-6 || gapImprove.filledQty !== 10 ||
        gtcPart.status !== "PARTIAL_RESTING" || gtcPart.filledQty !== 4 || gtcPart.restingQty !== 6 || gtcPart.canceledQty !== 0 || Math.abs(gtcPart.fillRatio - 0.4) > 1e-6 ||
        iocPart.status !== "PARTIAL_CANCELED" || iocPart.filledQty !== 4 || iocPart.restingQty !== 0 || iocPart.canceledQty !== 6 ||
        fokReject.status !== "REJECTED_FOK" || fokReject.filledQty !== 0 || fokReject.canceledQty !== 10 || fokReject.fillPrice !== null ||
        missGtc.status !== "UNFILLED_RESTING" || missGtc.restingQty !== 10 ||
        missIoc.status !== "UNFILLED_CANCELED" || missIoc.canceledQty !== 10 ||
        missFok.status !== "REJECTED_FOK" || missFok.canceledQty !== 10 ||
        stopGap.status !== "FILLED" || Math.abs((stopGap.fillPrice ?? 0) - 92) > 1e-6 ||
        badOrder.status !== "INVALID_ORDER"
      ) {
        throw new Error(`Order fill/TIF mismatch: ${JSON.stringify({ gapImprove, gtcPart, iocPart, fokReject, missGtc, missIoc, missFok, stopGap, badOrder })}`);
      }
      tifPassed = true;
      tifDetail = `gapBuy=99 GTC=4/6rest IOC=4/6cxl FOK=0/10rej stopGap=92 bad=INVALID.`;
    } catch (e) {
      tifDetail = e instanceof Error ? e.message : String(e);
    }

    // Check 46: Cross-Platform Margin-Maintenance Auto-Deleverage & Forced-Liquidation Waterfall Parity (TS == Kotlin)
    let deleveragePassed = false;
    let deleverageDetail = "";
    try {
      const positions = [
        { id: "p1", symbol: "BTCUSDT", side: "long" as const, notionalUsd: 30_000, unrealizedPnlUsd: -1_200 },
        { id: "p2", symbol: "AAPL", side: "long" as const, notionalUsd: 20_000, unrealizedPnlUsd: -400 },
        { id: "p3", symbol: "EURUSD", side: "short" as const, notionalUsd: 20_000, unrealizedPnlUsd: 100 },
      ];
      const healthy = evaluateForcedDeleverageWaterfall({ equity: 18_000, positions });
      const warning = evaluateForcedDeleverageWaterfall({ equity: 13_000, positions });
      const oneStep = evaluateForcedDeleverageWaterfall({ equity: 9_000, positions });
      const twoStep = evaluateForcedDeleverageWaterfall({ equity: 5_000, positions });
      const fullLiq = evaluateForcedDeleverageWaterfall({ equity: 500, positions });
      const tied = evaluateForcedDeleverageWaterfall({
        equity: 1_000,
        positions: [
          { id: "small", symbol: "EURUSD", side: "long", notionalUsd: 20_000, unrealizedPnlUsd: 0 },
          { id: "big", symbol: "AAPL", side: "long", notionalUsd: 20_000, unrealizedPnlUsd: 0 },
        ],
      });
      if (
        healthy.status !== "HEALTHY" || healthy.actions.length !== 0 ||
        warning.status !== "MARGIN_CALL_WARNING" || warning.actions.length !== 0 ||
        oneStep.status !== "DELEVERAGE_REQUIRED" || oneStep.actions.map((a) => a.positionId).join(",") !== "p1" ||
        oneStep.remainingPositionsCount !== 2 || Math.abs((oneStep.postDeleverageMarginRatioPct ?? 0) - 75.0) > 1e-6 ||
        twoStep.status !== "DELEVERAGE_REQUIRED" || twoStep.actions.map((a) => a.positionId).join(",") !== "p1,p2" ||
        twoStep.remainingPositionsCount !== 1 || Math.abs((twoStep.postDeleverageMarginRatioPct ?? 0) - 250.0) > 1e-6 ||
        fullLiq.status !== "FULL_LIQUIDATION" || fullLiq.remainingPositionsCount !== 0 || fullLiq.postDeleverageMarginRatioPct !== null ||
        tied.actions[0]?.positionId !== "big" || tied.actions[0]?.reason !== "HIGHEST_MARGIN_RELEASE"
      ) {
        throw new Error(`Forced deleverage mismatch: ${JSON.stringify({ healthy, warning, oneStep, twoStep, fullLiq, tied })}`);
      }
      deleveragePassed = true;
      deleverageDetail = `healthy=$18K warn=$13K 1step=[p1]->75% 2step=[p1,p2]->250%(p3kept) full=$500 tie=big.`;
    } catch (e) {
      deleverageDetail = e instanceof Error ? e.message : String(e);
    }

    // Check 47: Web Gemini Live 65K TPM Sliding-Window, Reconcile, Model-Cascade & Timer-Leak Stress Audit
    let tpmCascadePassed = false;
    let tpmCascadeDetail = "";
    try {
      const t0 = 1_800_000_000_000;
      const gov = new TpmBudgetGovernor(65_000);
      let admitted = 0;
      let firstCompactAt = -1;
      let firstBlockedAt = -1;
      let blockWaitMs = 0;
      for (let i = 0; i < 62; i++) {
        const now = t0 + i * 200;
        const chk = gov.canSpend(1_000, now);
        if (chk.compactMode && firstCompactAt === -1) firstCompactAt = i;
        if (!chk.allowed) {
          if (firstBlockedAt === -1) {
            firstBlockedAt = i;
            blockWaitMs = chk.waitMs;
          }
          continue;
        }
        gov.record(1_000, "request", now);
        admitted += 1;
      }
      const satStatus = gov.getStatus(15, t0 + 12_400);
      const midRoll = gov.getStatus(15, t0 + 62_000); // first 11 requests (at t0..t0+2000) expired
      const fullRoll = gov.getStatus(15, t0 + 75_000);

      // Overlapping turn reconcile: Turn A reserves 2000, Turn B reserves 500, Turn A settles at 400
      const ovGov = new TpmBudgetGovernor(65_000);
      ovGov.record(2_000, "request", t0);
      ovGov.record(500, "request", t0 + 100);
      const afterOv = ovGov.reconcile(2_000, 400, t0 + 200);
      const afterNeg = ovGov.reconcile(500, -500, t0 + 300);

      // Model-cascade cooldown skipping & auto-recovery
      resetGeminiModelCooldowns();
      const deep = classifyWebTaskCascade("Run 360 SMC order block strategy analysis with FVG & liquidity sweep");
      noteGeminiModelCooldown("gemini-3.5-flash-lite", "HTTP 429 rate_limit", t0);
      noteGeminiModelCooldown("gemini-3.1-flash-lite", "HTTP 503 overloaded", t0);
      noteGeminiModelCooldown("gemini-helium", "Quota exceeded per day (RPD)", t0);
      noteGeminiModelCooldown("gemini-4-hydrogen", "Request timed out", t0);
      const authCd = noteGeminiModelCooldown("gemma-4-31b-it", "HTTP 401 API_KEY_INVALID", t0);
      const availAt10s = deep.filter((m) => isGeminiModelOnCooldown(m, t0 + 10_000) === null);
      const retryAt10s = earliestGeminiRetrySec(deep, undefined, t0 + 10_000);
      const at30sFlash31 = isGeminiModelOnCooldown("gemini-3.1-flash-lite", t0 + 30_001);
      const at30sFlash35 = isGeminiModelOnCooldown("gemini-3.5-flash-lite", t0 + 30_001);
      const at60sFlash35 = isGeminiModelOnCooldown("gemini-3.5-flash-lite", t0 + 60_001);
      const at60sHyd = isGeminiModelOnCooldown("gemini-4-hydrogen", t0 + 60_001);
      const at60sHelium = isGeminiModelOnCooldown("gemini-helium", t0 + 60_001);
      const at15mHelium = isGeminiModelOnCooldown("gemini-helium", t0 + DAILY_RPD_COOLDOWN_MS + 1);
      resetGeminiModelCooldowns();

      // Zero orphaned timers across tool timeouts & GeminiLiveSessionManager disconnect
      const activeResFn = (process as NodeJS.Process & { getActiveResourcesInfo?: () => string[] }).getActiveResourcesInfo;
      const countTimers = () => (activeResFn ? activeResFn.call(process).filter((r) => r === "Timeout").length : 0);
      const timersBefore = countTimers();
      for (let i = 0; i < 20; i++) {
        const fast = await executeToolWithTimeout("qa_fast", async () => i, 5_000);
        if (!fast.ok || fast.result !== i) throw new Error(`Fast tool failed on iteration ${i}`);
      }
      const boom = await executeToolWithTimeout("qa_boom", async () => { throw new Error("boom"); }, 5_000);
      const slow = await executeToolWithTimeout("qa_slow", () => new Promise(() => {}), 25);
      const timersAfter = countTimers();
      const liveMgr = new GeminiLiveSessionManager({ tpmLimit: 65_000, getTools: () => [] });
      await liveMgr.disconnect();
      const lc = liveMgr.getLifecycleState();

      if (
        admitted !== 58 || firstCompactAt !== 48 || firstBlockedAt !== 58 || blockWaitMs <= 0 ||
        !satStatus.compactMode || satStatus.usedTpm !== 58_000 ||
        midRoll.usedTpm >= satStatus.usedTpm || midRoll.usedTpm !== 47_000 ||
        fullRoll.usedTpm !== 0 || fullRoll.throttled || fullRoll.compactMode || fullRoll.remainingTpm !== 65_000 || fullRoll.requestsLastMin !== 0 ||
        afterOv.usedTpm !== 900 || afterOv.requestsLastMin !== 2 || afterOv.totalTokensLifetime !== 900 ||
        afterNeg.usedTpm !== 400 ||
        deep.length !== 6 || authCd !== 0 ||
        availAt10s.join(",") !== "gemma-4-31b-it,gemma-4-26b-a4b-it" ||
        retryAt10s !== 20 ||
        at30sFlash31 !== null || at30sFlash35 === null ||
        at60sFlash35 !== null || at60sHyd !== null || at60sHelium === null || at15mHelium !== null ||
        boom.ok || boom.timedOut || !slow.timedOut ||
        timersAfter > timersBefore ||
        lc.hasReconnectTimer || lc.hasPendingTurnTimers || lc.connected || lc.connecting || lc.sessionEpoch !== 1
      ) {
        throw new Error(
          `TPM/cascade stress mismatch: ${JSON.stringify({
            admitted, firstCompactAt, firstBlockedAt, blockWaitMs,
            satUsed: satStatus.usedTpm, midUsed: midRoll.usedTpm, fullUsed: fullRoll.usedTpm,
            afterOv: afterOv.usedTpm, afterNeg: afterNeg.usedTpm,
            availAt10s, retryAt10s, authCd, timersBefore, timersAfter, lc,
          })}`,
        );
      }
      tpmCascadePassed = true;
      tpmCascadeDetail = `admit=58/62(compact@48,wait=${blockWaitMs}ms) roll=58K->47K->0 ovRec=900(neg=400) cascade=6->2(retry=${retryAt10s}s,30/60/15m=ok) timers=${timersBefore}->${timersAfter}(liveClean=ok).`;
    } catch (e) {
      resetGeminiModelCooldowns();
      tpmCascadeDetail = e instanceof Error ? e.message : String(e);
    }

    // Check 48: Cross-Platform Trailing-Equity HWM Floor (trailing-locks-at-initial / static-initial) Parity (TS == Kotlin)
    let trailingDdPassed = false;
    let trailingDdDetail = "";
    try {
      const day0 = 20_000 * MS_PER_UTC_DAY;
      const day1 = day0 + MS_PER_UTC_DAY + 60_000;
      const staticRes = evaluateTrailingDrawdownFloor({
        mode: "static-initial",
        initialBalance: 100_000,
        maxLossAmount: 10_000,
        dailyLossLimitUsd: 5_000,
        equity: 115_000,
        dailyStartEquity: 100_000,
        sessionStartMs: day0,
        nowMs: day0 + 3_600_000,
      });
      const lockStep = evaluateTrailingDrawdownFloor({
        mode: "trailing-locks-at-initial",
        initialBalance: 100_000,
        maxLossAmount: 10_000,
        dailyLossLimitUsd: 5_000,
        equity: 112_000,
        dailyStartEquity: 100_000,
        sessionStartMs: day0,
        nowMs: day0 + 3_600_000,
        lockOffsetAmount: 100,
      });
      const lockPullback = evaluateTrailingDrawdownFloor({
        mode: "trailing-locks-at-initial",
        initialBalance: 100_000,
        maxLossAmount: 10_000,
        dailyLossLimitUsd: 5_000,
        equity: 100_100,
        priorPeakEquity: lockStep.peakEquity,
        priorMaxFloor: lockStep.maxFloor,
        dailyStartEquity: 105_100,
        sessionStartMs: day0,
        nowMs: day0 + 7_200_000,
        lockOffsetAmount: 100,
      });
      const maxHigher = evaluateTrailingDrawdownFloor({
        mode: "trailing-intraday-unrealized",
        initialBalance: 100_000,
        maxLossAmount: 10_000,
        dailyLossLimitUsd: 5_000,
        equity: 101_000,
        priorPeakEquity: 114_000,
        priorMaxFloor: 104_000,
        dailyStartEquity: 108_000,
        sessionStartMs: day0,
        nowMs: day0 + 7_200_000,
      });
      const eodHold = evaluateTrailingDrawdownFloor({
        mode: "trailing-realized-eod",
        initialBalance: 100_000,
        maxLossAmount: 10_000,
        dailyLossLimitUsd: 5_000,
        equity: 111_000,
        priorPeakEquity: 100_000,
        dailyStartEquity: 100_000,
        sessionStartMs: day0,
        nowMs: day0 + 3_600_000,
        eodLocksAtInitial: true,
      });
      const eodRoll = evaluateTrailingDrawdownFloor({
        mode: "trailing-realized-eod",
        initialBalance: 100_000,
        maxLossAmount: 10_000,
        dailyLossLimitUsd: 5_000,
        equity: 109_000,
        priorPeakEquity: eodHold.peakEquity,
        priorMaxFloor: eodHold.maxFloor,
        dailyStartEquity: 100_000,
        priorDayCloseEquity: 111_000,
        sessionStartMs: day0,
        nowMs: day1,
        eodLocksAtInitial: true,
      });
      if (
        Math.abs(staticRes.maxFloor - 90_000) > 1e-6 || Math.abs(staticRes.peakEquity - 100_000) > 1e-6 || staticRes.lockCap !== null || staticRes.floorLocked || Math.abs(staticRes.headroomUsd - 20_000) > 1e-6 ||
        Math.abs(lockStep.peakEquity - 112_000) > 1e-6 || Math.abs(lockStep.maxFloor - 100_100) > 1e-6 || !lockStep.floorLocked || Math.abs(lockStep.headroomUsd - 11_900) > 1e-6 ||
        !lockPullback.breached || !lockPullback.dailyBreached || !lockPullback.maxBreached || lockPullback.breachReason !== "daily-loss" || lockPullback.allowNewEntries || !lockPullback.allowReduceOnly ||
        !maxHigher.breached || maxHigher.breachReason !== "max-loss" || maxHigher.lockCap !== null || maxHigher.floorLocked ||
        Math.abs(eodHold.maxFloor - 90_000) > 1e-6 || eodHold.dayResetOccurred || eodHold.floorLocked ||
        !eodRoll.dayResetOccurred || Math.abs(eodRoll.peakEquity - 111_000) > 1e-6 || Math.abs(eodRoll.maxFloor - 100_000) > 1e-6 || !eodRoll.floorLocked || Math.abs((eodRoll.dailyFloor ?? 0) - 106_000) > 1e-6 || Math.abs(eodRoll.headroomUsd - 3_000) > 1e-6 || eodRoll.nextSessionStartMs !== day0 + MS_PER_UTC_DAY
      ) {
        throw new Error(`Trailing-DD mismatch: ${JSON.stringify({ staticRes, lockStep, lockPullback, maxHigher, eodHold, eodRoll })}`);
      }
      trailingDdPassed = true;
      trailingDdDetail = `static=$90K lock=$100.1K(locked) tieDaily=daily-loss tieMax=max-loss eodHold=$90K->roll=$100K(hr=$3K).`;
    } catch (e) {
      trailingDdDetail = e instanceof Error ? e.message : String(e);
    }

    // Check 49: Cross-Platform TIF Partial-Fill, Forced-Deleverage & Post-Deleverage Cluster-Delta Replay Audit (TS == Kotlin)
    let tifDelevReplayPassed = false;
    let tifDelevReplayDetail = "";
    try {
      // Stage A: TIF routing (FOK reject, IOC partial cancel, GTC partial rest)
      const fokRej = evaluateOrderFillAndTif({
        side: "buy", orderType: "limit", timeInForce: "FOK", requestedQty: 0.6, limitPrice: 50_000,
        barOpen: 50_500, barHigh: 50_800, barLow: 49_800, availableLiquidityQty: 0.4,
      });
      const iocPart = evaluateOrderFillAndTif({
        side: "buy", orderType: "limit", timeInForce: "IOC", requestedQty: 0.6, limitPrice: 50_000,
        barOpen: 50_500, barHigh: 50_800, barLow: 49_800, availableLiquidityQty: 0.4,
      });
      const gtcPart = evaluateOrderFillAndTif({
        side: "buy", orderType: "limit", timeInForce: "GTC", requestedQty: 10, limitPrice: 3_000,
        barOpen: 3_050, barHigh: 3_100, barLow: 2_990, availableLiquidityQty: 6,
      });
      const preFillNotionalBtc = iocPart.filledQty * (iocPart.fillPrice ?? 0);
      const preFillNotionalEth = gtcPart.filledQty * (gtcPart.fillPrice ?? 0);
      const fillClusterBlock = evaluateClusterNetDeltaGuard({
        equity: 100_000, symbol: "SOLUSDT", side: "long", proposedNotionalUsd: 5_000,
        positions: [
          { symbol: "BTCUSDT", side: "long", notionalUsd: preFillNotionalBtc },
          { symbol: "ETHUSDT", side: "long", notionalUsd: preFillNotionalEth },
        ],
      });

      // Stage B: Severe drawdown triggers forced-deleverage waterfall (closes p1 BTCUSDT largest loss first)
      const book = [
        { id: "p1", symbol: "BTCUSDT", side: "long" as const, notionalUsd: 24_000, unrealizedPnlUsd: -1_800 },
        { id: "p2", symbol: "ETHUSDT", side: "long" as const, notionalUsd: 18_000, unrealizedPnlUsd: -600 },
        { id: "p3", symbol: "EURUSD", side: "short" as const, notionalUsd: 20_000, unrealizedPnlUsd: 150 },
      ];
      const delev = evaluateForcedDeleverageWaterfall({ equity: 7_000, positions: book });
      const ddOpen = evaluateTrailingDrawdownFloor({
        mode: "trailing-locks-at-initial", initialBalance: 20_000, maxLossAmount: 14_000, dailyLossLimitUsd: 14_000,
        equity: 7_000, dailyStartEquity: 20_000,
      });
      const ddBreach = evaluateTrailingDrawdownFloor({
        mode: "trailing-locks-at-initial", initialBalance: 20_000, maxLossAmount: 14_000, dailyLossLimitUsd: 14_000,
        equity: 5_900, dailyStartEquity: 20_000,
      });

      // Stage C: Post-deleverage cluster-delta rebalancing (p1 removed -> p2 ETH $18K + p3 EURUSD short $20K survive)
      const surviving = [
        { symbol: "ETHUSDT", side: "long" as const, notionalUsd: 18_000 },
        { symbol: "EURUSD", side: "short" as const, notionalUsd: 20_000 },
      ];
      const preDelevSolBlock = evaluateClusterNetDeltaGuard({
        equity: 60_000, symbol: "SOLUSDT", side: "long", proposedNotionalUsd: 3_000,
        positions: book.map((p) => ({ symbol: p.symbol, side: p.side, notionalUsd: p.notionalUsd })),
      });
      const postDelevSolFit = evaluateClusterNetDeltaGuard({
        equity: 60_000, symbol: "SOLUSDT", side: "long", proposedNotionalUsd: 3_000, positions: surviving,
      });
      const postDelevSolOver = evaluateClusterNetDeltaGuard({
        equity: 60_000, symbol: "SOLUSDT", side: "long", proposedNotionalUsd: 4_000, positions: surviving,
      });
      const postDelevEthHedge = evaluateClusterNetDeltaGuard({
        equity: 60_000, symbol: "ETHUSDT", side: "short", proposedNotionalUsd: 5_000, positions: surviving,
      });
      const fxDeRisk = evaluateClusterNetDeltaGuard({
        equity: 60_000, symbol: "USDJPY", side: "short", proposedNotionalUsd: 5_000, positions: surviving,
      });

      if (
        fokRej.status !== "REJECTED_FOK" || fokRej.filledQty !== 0 || Math.abs(fokRej.canceledQty - 0.6) > 1e-6 || fokRej.fillPrice !== null ||
        iocPart.status !== "PARTIAL_CANCELED" || Math.abs(iocPart.filledQty - 0.4) > 1e-6 || Math.abs(iocPart.canceledQty - 0.2) > 1e-6 || Math.abs(preFillNotionalBtc - 20_000) > 1e-6 ||
        gtcPart.status !== "PARTIAL_RESTING" || Math.abs(gtcPart.filledQty - 6) > 1e-6 || Math.abs(gtcPart.restingQty - 4) > 1e-6 || Math.abs(preFillNotionalEth - 18_000) > 1e-6 ||
        fillClusterBlock.allowed || Math.abs(fillClusterBlock.projectedNetDeltaUsd - 43_000) > 1e-6 ||
        delev.status !== "DELEVERAGE_REQUIRED" || delev.actions.map((a) => a.positionId).join(",") !== "p1" ||
        delev.remainingPositionsCount !== 2 || Math.abs((delev.postDeleverageMarginRatioPct ?? 0) - 87.5) > 1e-6 ||
        ddOpen.breached || !ddOpen.allowNewEntries || Math.abs(ddOpen.headroomUsd - 1_000) > 1e-6 ||
        !ddBreach.breached || ddBreach.allowNewEntries || !ddBreach.allowReduceOnly ||
        preDelevSolBlock.allowed || Math.abs(preDelevSolBlock.headroomUsd) > 1e-6 ||
        !postDelevSolFit.allowed || Math.abs(postDelevSolFit.projectedNetDeltaUsd - 21_000) > 1e-6 ||
        postDelevSolOver.allowed || Math.abs(postDelevSolOver.headroomUsd - 3_000) > 1e-6 ||
        !postDelevEthHedge.allowed || !postDelevEthHedge.isRiskReducing || Math.abs(postDelevEthHedge.projectedNetDeltaUsd - 13_000) > 1e-6 ||
        !fxDeRisk.allowed || !fxDeRisk.isRiskReducing || fxDeRisk.deltaCluster !== "FX_USD" || Math.abs(fxDeRisk.projectedNetDeltaUsd - 15_000) > 1e-6
      ) {
        throw new Error(`TIF/deleverage replay mismatch: ${JSON.stringify({ fokRej, iocPart, gtcPart, delev, ddOpen, ddBreach, preDelevSolBlock, postDelevSolFit, postDelevSolOver, postDelevEthHedge, fxDeRisk })}`);
      }
      tifDelevReplayPassed = true;
      tifDelevReplayDetail = `TIF=FOK(rej)/IOC(0.4=$20K)/GTC(6/4rest=$18K) delev=[p1]->87.5% dd=$1K->breach rebal=SOL$3K(ok)/$4K(blk) fxUsd=+$20K->+$15K.`;
    } catch (e) {
      tifDelevReplayDetail = e instanceof Error ? e.message : String(e);
    }

    // Check 50 (MILESTONE 50/50!): Cross-Platform Anti-Martingale Pyramiding & Winner-Scale-In Guard Parity (TS == Kotlin)
    let pyramidPassed = false;
    let pyramidDetail = "";
    try {
      const fresh = evaluatePyramidingScaleInGuard({
        orderSide: "buy", positionSide: null, entryPrice: 0, currentPrice: 0, initialStopPrice: 0, currentStopPrice: 0,
        baseNotionalUsd: 0, proposedAddNotionalUsd: 10_000,
      });
      const hedge = evaluatePyramidingScaleInGuard({
        orderSide: "sell", positionSide: "long", entryPrice: 100, currentPrice: 95, initialStopPrice: 95, currentStopPrice: 95,
        baseNotionalUsd: 10_000, proposedAddNotionalUsd: 5_000,
      });
      const loser = evaluatePyramidingScaleInGuard({
        orderSide: "long", positionSide: "long", entryPrice: 100, currentPrice: 98, initialStopPrice: 95, currentStopPrice: 95,
        baseNotionalUsd: 10_000, proposedAddNotionalUsd: 2_000,
      });
      const premature = evaluatePyramidingScaleInGuard({
        orderSide: "long", positionSide: "long", entryPrice: 100, currentPrice: 103, initialStopPrice: 95, currentStopPrice: 100,
        baseNotionalUsd: 10_000, proposedAddNotionalUsd: 2_000,
      });
      const unprot = evaluatePyramidingScaleInGuard({
        orderSide: "long", positionSide: "long", entryPrice: 100, currentPrice: 106, initialStopPrice: 95, currentStopPrice: 99,
        baseNotionalUsd: 10_000, proposedAddNotionalUsd: 5_000,
      });
      const oversized = evaluatePyramidingScaleInGuard({
        orderSide: "long", positionSide: "long", entryPrice: 100, currentPrice: 106, initialStopPrice: 95, currentStopPrice: 100,
        baseNotionalUsd: 10_000, proposedAddNotionalUsd: 6_000,
      });
      const leg1 = evaluatePyramidingScaleInGuard({
        orderSide: "long", positionSide: "long", entryPrice: 100, currentPrice: 106, initialStopPrice: 95, currentStopPrice: 100,
        baseNotionalUsd: 10_000, proposedAddNotionalUsd: 5_000, existingScaleInLegs: 0,
      });
      const leg2Short = evaluatePyramidingScaleInGuard({
        orderSide: "short", positionSide: "short", entryPrice: 100, currentPrice: 90, initialStopPrice: 105, currentStopPrice: 98,
        baseNotionalUsd: 10_000, proposedAddNotionalUsd: 2_500, existingScaleInLegs: 1,
      });
      const leg3Cap = evaluatePyramidingScaleInGuard({
        orderSide: "short", positionSide: "short", entryPrice: 100, currentPrice: 90, initialStopPrice: 105, currentStopPrice: 98,
        baseNotionalUsd: 10_000, proposedAddNotionalUsd: 1_000, existingScaleInLegs: 2,
      });
      if (
        !fresh.allowed || fresh.isScaleIn ||
        !hedge.allowed || hedge.isScaleIn ||
        loser.allowed || loser.reason !== "ANTI_MARTINGALE_LOSING_POSITION" ||
        premature.allowed || premature.reason !== "MIN_PYRAMID_GAIN_R_NOT_MET" || Math.abs(premature.unrealizedR - 0.6) > 1e-6 ||
        unprot.allowed || unprot.reason !== "BREAKEVEN_STOP_REQUIRED" ||
        oversized.allowed || oversized.reason !== "PYRAMID_SIZE_CAP_EXCEEDED" || Math.abs(oversized.maxAddNotionalUsd - 5_000) > 1e-6 || Math.abs(oversized.recommendedAddNotionalUsd - 5_000) > 1e-6 ||
        !leg1.allowed || !leg1.isScaleIn || leg1.nextScaleInLeg !== 1 || Math.abs(leg1.unrealizedR - 1.2) > 1e-6 || Math.abs(leg1.maxAddNotionalUsd - 5_000) > 1e-6 ||
        !leg2Short.allowed || leg2Short.nextScaleInLeg !== 2 || !leg2Short.stopProtectedAtBreakeven || Math.abs(leg2Short.maxAddNotionalUsd - 2_500) > 1e-6 ||
        leg3Cap.allowed || leg3Cap.reason !== "MAX_PYRAMID_LEGS_REACHED"
      ) {
        throw new Error(`Pyramiding guard mismatch: ${JSON.stringify({ fresh, hedge, loser, premature, unprot, oversized, leg1, leg2Short, leg3Cap })}`);
      }
      pyramidPassed = true;
      pyramidDetail = `fresh/hedge=ok loser=blk +0.6R=blk noBE=blk cap=$6K->$5K leg1=1.2R($5K) leg2S=$2.5K leg3=MAX.`;
    } catch (e) {
      pyramidDetail = e instanceof Error ? e.message : String(e);
    }

    const allChecks = [
      ...report.checks,
      {
        id: "backup-restore-roundtrip",
        name: "Backup Export -> Fresh Kernel Restore Round-Trip",
        passed: roundTripPassed,
        durationMs: 0,
        detail: roundTripDetail,
      },
      {
        id: "gemini-live-compliance",
        name: "Gemini Live Model Sanitizer, Transport & 24kHz WAV Audio Guardrails",
        passed: liveCompliancePassed,
        durationMs: 0,
        detail: liveComplianceDetail,
      },
      {
        id: "gemini-live-65k-tpm-governor",
        name: "Free-Tier 65,000 TPM Sliding-Window Governor & Real-Time Pulse",
        passed: tpmGovPassed,
        durationMs: 0,
        detail: tpmGovDetail,
      },
      {
        id: "multi-regime-4agent-benchmark",
        name: "Multi-Regime 4-Agent Replay Benchmark & Chop Filter Guard",
        passed: regimeBenchPassed,
        durationMs: 0,
        detail: regimeBenchDetail,
      },
      {
        id: "dynamic-atr-stop-htf-parity",
        name: "Dynamic ATR Breakeven/Trailing-Stop & HTF Alignment Parity (TS == Kotlin)",
        passed: dynStopHtfPassed,
        durationMs: 0,
        detail: dynStopHtfDetail,
      },
      {
        id: "walk-forward-oos-and-circuit-breaker",
        name: "Walk-Forward 3-Fold OOS Validation & Circuit-Breaker Parity (TS == Kotlin)",
        passed: walkForwardPassed,
        durationMs: 0,
        detail: walkForwardDetail,
      },
      {
        id: "gemini-free-tier-failover-cooldown",
        name: "Web Gemini Free-Tier RPD/429/503 Cooldown & Cascade Parity (TS == Kotlin)",
        passed: geminiCascadePassed,
        durationMs: 0,
        detail: geminiCascadeDetail,
      },
      {
        id: "portfolio-correlation-exposure-cap",
        name: "Portfolio Correlation & Multi-Symbol Exposure Cap Parity (TS == Kotlin)",
        passed: correlationGuardPassed,
        durationMs: 0,
        detail: correlationGuardDetail,
      },
      {
        id: "volatility-sizing-liquidity-slippage",
        name: "Volatility-Scaled Sizing & Liquidity-Aware Slippage Parity (TS == Kotlin)",
        passed: volSlippagePassed,
        durationMs: 0,
        detail: volSlippageDetail,
      },
      {
        id: "memory-recency-contradiction-supersede",
        name: "5-Layer Memory Recency Weighting & Contradiction-Supersede Parity (TS == Kotlin)",
        passed: memoryPolicyPassed,
        durationMs: 0,
        detail: memoryPolicyDetail,
      },
      {
        id: "multi-asset-replay-parity",
        name: "End-to-End 4-Asset Strategy Replay Parity Suite (BTC/XAU/EURUSD/AAPL)",
        passed: multiAssetReplayPassed,
        durationMs: 0,
        detail: multiAssetReplayDetail,
      },
      {
        id: "partial-tp1-breakeven-runner",
        name: "Partial Take-Profit (TP1 50%) & Breakeven (+8bp) Runner Parity (TS == Kotlin)",
        passed: partialTpPassed,
        durationMs: 0,
        detail: partialTpDetail,
      },
      {
        id: "gemini-live-tool-timeout-barge-in",
        name: "Gemini Live 10s Tool Timeout & Barge-In Buffer Flush Parity (TS == Kotlin)",
        passed: liveHardeningPassed,
        durationMs: 0,
        detail: liveHardeningDetail,
      },
      {
        id: "spread-cap-open-gap-guard",
        name: "Market-Open Gap & Low-Liquidity Spread-Cap Guard Parity (TS == Kotlin)",
        passed: spreadGapPassed,
        durationMs: 0,
        detail: spreadGapDetail,
      },
      {
        id: "intraday-hwm-throttle-guard",
        name: "Intraday HWM Drawdown Throttling & Daily Recovery Parity (TS == Kotlin)",
        passed: hwmThrottlePassed,
        durationMs: 0,
        detail: hwmThrottleDetail,
      },
      {
        id: "stale-quote-freshness-guard",
        name: "Stale-Quote Freshness Reject Guard Parity (TS == Kotlin)",
        passed: quoteFreshPassed,
        durationMs: 0,
        detail: quoteFreshDetail,
      },
      {
        id: "time-stop-exit-guard",
        name: "Max-Hold-Time / Time-Stop Auto-Exit Parity (TS == Kotlin)",
        passed: timeStopPassed,
        durationMs: 0,
        detail: timeStopDetail,
      },
      {
        id: "funding-swap-carry-model",
        name: "Funding-Rate & Overnight-Swap Carry Cost Parity (TS == Kotlin)",
        passed: carryPassed,
        durationMs: 0,
        detail: carryDetail,
      },
      {
        id: "regime-transition-hysteresis",
        name: "Regime-Transition 2-Bar Hysteresis & Anti-Whipsaw Parity (TS == Kotlin)",
        passed: hysteresisPassed,
        durationMs: 0,
        detail: hysteresisDetail,
      },
      {
        id: "instrument-precision-guard",
        name: "Asset-Class Tick-Size, Lot-Step & Min-Notional Precision Guard (TS == Kotlin)",
        passed: precisionPassed,
        durationMs: 0,
        detail: precisionDetail,
      },
      {
        id: "margin-liquidation-guard",
        name: "Margin-Call & Liquidation-Buffer Pre-Trade Guard (TS == Kotlin)",
        passed: marginPassed,
        durationMs: 0,
        detail: marginDetail,
      },
      {
        id: "e2e-decision-memory-replay",
        name: "End-to-End 3-Session Decision Pipeline & 5-Layer Memory Replay (TS == Kotlin)",
        passed: e2eReplayPassed,
        durationMs: 0,
        detail: e2eReplayDetail,
      },
      {
        id: "trailing-stop-quantization",
        name: "Trailing-Stop Activation & Step-Increment Quantization Parity (TS == Kotlin)",
        passed: trailQuantPassed,
        durationMs: 0,
        detail: trailQuantDetail,
      },
      {
        id: "order-rate-limit-idempotency",
        name: "Order Rate-Limit (3/60s) & Duplicate-Intent Idempotency (15s) Parity (TS == Kotlin)",
        passed: rateLimitPassed,
        durationMs: 0,
        detail: rateLimitDetail,
      },
      {
        id: "session-blackout-rollover-guard",
        name: "News-Blackout (±15m) & FX Rollover (21:55-22:05 UTC) Guard (TS == Kotlin)",
        passed: blackoutPassed,
        durationMs: 0,
        detail: blackoutDetail,
      },
      {
        id: "atr-stop-floor-cap-min-rr",
        name: "Dynamic ATR Stop-Floor/Cap & Min Net R:R Gate Parity (TS == Kotlin)",
        passed: atrStopRrPassed,
        durationMs: 0,
        detail: atrStopRrDetail,
      },
      {
        id: "live-engine-reconnect-lifecycle",
        name: "Gemini Live Reconnect Backoff (1s->30s), Orphan-Timer & TPM Refund Audit",
        passed: liveLifecyclePassed,
        durationMs: 0,
        detail: liveLifecycleDetail,
      },
      {
        id: "daily-trade-cap-profit-lock",
        name: "Daily Max-Trades (12/UTC) & Profit-Target Lockout (+3%) Parity (TS == Kotlin)",
        passed: dailyLockPassed,
        durationMs: 0,
        detail: dailyLockDetail,
      },
      {
        id: "half-kelly-adaptive-risk-cap",
        name: "Bounded Half-Kelly Adaptive Risk-Sizing Cap Parity (TS == Kotlin)",
        passed: kellyPassed,
        durationMs: 0,
        detail: kellyDetail,
      },
      {
        id: "unified-pre-trade-admission",
        name: "Unified 9-Stage Pre-Trade Order-Admission Pipeline Parity (TS == Kotlin)",
        passed: admissionPassed,
        durationMs: 0,
        detail: admissionDetail,
      },
      {
        id: "post-loss-recovery-guard",
        name: "Post-Loss Streak Cooldown (3L/30m) & Recovery Ramp (0.5x) Parity (TS == Kotlin)",
        passed: recoveryPassed,
        durationMs: 0,
        detail: recoveryDetail,
      },
      {
        id: "volatility-liquidity-guard",
        name: "Volatility-Spike Taper (>2x/0.7x, >3x/0.45x) & Bar Participation Cap (<=5%) Parity (TS == Kotlin)",
        passed: volLiqPassed,
        durationMs: 0,
        detail: volLiqDetail,
      },
      {
        id: "decision-pipeline-2day-replay",
        name: "End-to-End 2-Day UTC 9-Stage Admission, Half-Kelly & Recovery Replay Audit (TS == Kotlin)",
        passed: pipelineReplayPassed,
        durationMs: 0,
        detail: pipelineReplayDetail,
      },
      {
        id: "friday-weekend-gap-guard",
        name: "Friday Pre-Close Weekend-Gap Guard (20:45-22:00 UTC) Parity (TS == Kotlin)",
        passed: fridayGapPassed,
        durationMs: 0,
        detail: fridayGapDetail,
      },
      {
        id: "spread-liquidity-scaled-slippage",
        name: "Spread & Liquidity-Scaled Slippage Escalation (<=50bp Cap) Parity (TS == Kotlin)",
        passed: scaledSlipPassed,
        durationMs: 0,
        detail: scaledSlipDetail,
      },
      {
        id: "cluster-net-delta-cap",
        name: "Directional Net-Delta & Correlated-Cluster Exposure Cap Parity (TS == Kotlin)",
        passed: clusterDeltaPassed,
        durationMs: 0,
        detail: clusterDeltaDetail,
      },
      {
        id: "microstructure-weekend-replay",
        name: "Friday Microstructure, Slippage (<=50bp) & Cluster-Delta Replay Audit (TS == Kotlin)",
        passed: microReplayPassed,
        durationMs: 0,
        detail: microReplayDetail,
      },
      {
        id: "order-partial-fill-tif",
        name: "Partial-Fill & Limit/Stop Time-In-Force (GTC/IOC/FOK) Parity (TS == Kotlin)",
        passed: tifPassed,
        durationMs: 0,
        detail: tifDetail,
      },
      {
        id: "forced-deleverage-waterfall",
        name: "Margin-Maintenance Auto-Deleverage & Forced-Liquidation Waterfall Parity (TS == Kotlin)",
        passed: deleveragePassed,
        durationMs: 0,
        detail: deleverageDetail,
      },
      {
        id: "tpm-cascade-stress-timer-audit",
        name: "Gemini Live 65K TPM Sliding-Window, Reconcile, Model-Cascade & Timer-Leak Stress Audit",
        passed: tpmCascadePassed,
        durationMs: 0,
        detail: tpmCascadeDetail,
      },
      {
        id: "trailing-dd-hwm-floor-parity",
        name: "Trailing-Equity HWM Floor (trailing-locks-at-initial / static-initial) Parity (TS == Kotlin)",
        passed: trailingDdPassed,
        durationMs: 0,
        detail: trailingDdDetail,
      },
      {
        id: "tif-deleverage-rebalance-replay",
        name: "TIF Partial-Fill, Forced-Deleverage & Post-Deleverage Cluster-Delta Replay Audit (TS == Kotlin)",
        passed: tifDelevReplayPassed,
        durationMs: 0,
        detail: tifDelevReplayDetail,
      },
      {
        id: "anti-martingale-pyramiding-guard",
        name: "Anti-Martingale Pyramiding & Winner-Scale-In Guard Parity (TS == Kotlin)",
        passed: pyramidPassed,
        durationMs: 0,
        detail: pyramidDetail,
      },
    ];

    for (const check of allChecks) {
      const icon = check.passed ? "PASS" : "FAIL";
      console.log(`[${icon}] ${check.name} (${check.durationMs}ms)`);
      console.log(`       ${check.detail}`);
    }

    const passed = allChecks.filter((c) => c.passed).length;
    console.log(`\nSummary: ${passed}/${allChecks.length} checks passed.\n`);
    if (passed !== allChecks.length) {
      process.exitCode = 1;
    }
  } finally {
    if (kernel) {
      await kernel.stop();
    }
    try {
      rmSync(tempRoot, { recursive: true, force: true });
    } catch {
      // ignore Windows cleanup race
    }
  }
}

void main();
