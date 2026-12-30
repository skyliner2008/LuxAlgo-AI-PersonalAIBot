import { join, resolve } from "node:path";
import { LIVE_TRADING_ACKNOWLEDGEMENT } from "@luxalgo-ai/engine-execution";
import { checkpointSqliteWal, type FeedMode, type NodeSqliteDatabase, type Timeframe } from "@luxalgo-ai/shared";
import type { KernelConfig, LuxAlgoKernel } from "./kernel.js";

/**
 * Pure config resolver, global-state snapshot builder, and idempotent shutdown helper
 * extracted from `apps/terminal/server/kernel.ts` (Wave 123, Cycle 681) — zero API/behavior drift.
 */
export async function buildKernelGlobalState(kernel: LuxAlgoKernel, onKillSwitchSync: (on: boolean) => void) {
  const marketState = kernel.market.getState();
  const [bars, executionSnapshot] = await Promise.all([
    kernel.market.getBars(marketState.activeSymbol, marketState.activeTimeframe, 250),
    kernel.execution.getSnapshot(),
  ]);
  onKillSwitchSync(executionSnapshot.status.killSwitch.on);
  const riskHud = kernel.risk.syncEquity(executionSnapshot.equity.equity);
  const journalOverview = kernel.journal.getOverview();

  return {
    app: {
      name: "LuxAlgo-AI Terminal",
      version: "1.0.0",
      milestone: 4,
      autonomyMode: kernel.getAutonomyMode(),
    },
    market: {
      ...marketState,
      symbols: kernel.market.listSymbols(),
      ticks: kernel.market.getAllTicks(),
      bars,
    },
    pine: {
      liveScannerEnabled: kernel.pine.isLiveScannerEnabled(),
      strategies: kernel.pine.listStrategies(),
      lastResult: kernel.pine.getLastResult(),
    },
    execution: {
      ...executionSnapshot,
      signals: kernel.execution.listSignals(30),
      brokers: kernel.execution.listBrokerCatalog(),
      liveAcknowledgementSentence: LIVE_TRADING_ACKNOWLEDGEMENT,
    },
    risk: {
      hud: riskHud,
      config: kernel.risk.getConfig(),
    },
    journal: journalOverview,
    intel: {
      edgeStats: kernel.edgeStats.getStatus(),
      whale: kernel.whale.getStatus(),
    },
    agents: {
      settings: kernel.agents.getSettings(true),
      runs: kernel.agents.listRuns().slice(0, 15),
      memory: kernel.agents.listMemory(),
      chat: kernel.agents.getChatHistory(),
      toolCount: kernel.getTools().length,
      liveStatus: kernel.agents.getLiveStatus(),
      liveInsights: kernel.agents.listLiveInsights().slice(0, 15),
    },
    decisionMarks: kernel.getDecisionMarks(marketState.activeSymbol),
    alerts: kernel.listAlerts(),
  };
}

export async function shutdownKernelEngines(kernel: LuxAlgoKernel, metaDb: NodeSqliteDatabase): Promise<void> {
  let firstErr: unknown = null;
  const runSafe = async (fn: () => unknown | Promise<unknown>) => {
    try {
      await fn();
    } catch (err) {
      if (firstErr === null) firstErr = err;
    }
  };
  await runSafe(() => kernel.market.stop());
  await runSafe(() => kernel.whale.stop());
  await runSafe(() => kernel.edgeStats.close());
  await runSafe(() => kernel.trackers.close());
  await runSafe(() => kernel.execution.close());
  await runSafe(() => kernel.journal.close());
  await runSafe(() => kernel.agents.close());
  await runSafe(() => checkpointSqliteWal(metaDb, "TRUNCATE"));
  await runSafe(() => metaDb.close());
  if (firstErr !== null) throw firstErr;
}

export function resolveDefaultKernelConfig(): KernelConfig {
  const rootDir = resolve(import.meta.dirname, "../../..");
  const dataDir = process.env.LUXALGO_AI_DATA_DIR
    ? resolve(rootDir, process.env.LUXALGO_AI_DATA_DIR)
    : join(rootDir, "data");
  const defaultFeedMode: FeedMode =
    process.env.DEFAULT_FEED_MODE === "synthetic-us"
      ? "synthetic-us"
      : process.env.DEFAULT_FEED_MODE === "tradingview"
        ? "tradingview"
        : "crypto-live";
  const defaultSymbol =
    process.env.DEFAULT_SYMBOL ??
    (defaultFeedMode === "crypto-live" ? "BTCUSDT" : defaultFeedMode === "tradingview" ? "NASDAQ:NVDA" : "NVDA");
  const defaultTimeframe = (process.env.DEFAULT_TIMEFRAME as Timeframe | undefined) ?? "1m";
  const startingEquity = Number(process.env.SIM_STARTING_EQUITY ?? 100_000) || 100_000;

  return {
    rootDir,
    dataDir,
    strategiesDir: join(rootDir, "strategies"),
    defaultFeedMode,
    defaultSymbol,
    defaultTimeframe,
    startingEquity,
  };
}
