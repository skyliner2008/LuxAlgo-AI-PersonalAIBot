/**
 * Isolated `LuxAlgoKernel` SQLite WAL checkpointing, rapid-restart persistence
 * (autonomy mode, price alerts, execution, journal), idempotent `stop()`, and
 * zero leaked interval-timer audit (`[KernelRestart]`, Cycle 389).
 */
import { existsSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LuxAlgoKernel, type KernelConfig } from "../../apps/terminal/server/kernel.js";

function countActiveTimeouts(): number {
  const fn = (process as NodeJS.Process & { getActiveResourcesInfo?: () => string[] }).getActiveResourcesInfo;
  return fn ? fn.call(process).filter((r) => r === "Timeout").length : 0;
}

export async function runKernelRestartIntegrityAudit(): Promise<string> {
  const tmpDir = mkdtempSync(join(tmpdir(), "luxalgo-kernel-restart-"));
  const cfg: KernelConfig = {
    rootDir: process.cwd(),
    dataDir: join(tmpDir, "data"),
    strategiesDir: join(tmpDir, "strategies"),
    defaultFeedMode: "synthetic-us",
    defaultSymbol: "AAPL",
    defaultTimeframe: "1m",
    startingEquity: 100_000,
  };

  let active: LuxAlgoKernel | null = null;
  try {
    const timersBefore = countActiveTimeouts();

    // Boot 1: persist autonomy mode, price alert, and round-trip trade -> idempotent double stop()
    const k1 = new LuxAlgoKernel(cfg);
    active = k1;
    if (!k1.hasActiveWalTimer()) throw new Error("WAL checkpoint timer not armed on boot 1");

    k1.setAutonomyMode("paused");
    const createdAlert = k1.createAlert({ symbol: "BTCUSDT", targetPrice: 98_500, condition: "above", note: "restart-check" });
    const openRes = await k1.placeOrderWithRiskGate({
      action: "buy",
      symbol: "BTCUSDT",
      quantity: 0.1,
      price: 90_000,
      source: "kernel-restart-audit",
    });
    const closeRes = await k1.placeOrderWithRiskGate({
      action: "close",
      symbol: "BTCUSDT",
      quantity: 0.1,
      price: 91_000,
      source: "kernel-restart-audit",
    });
    if (!openRes.riskCheck.approved || !closeRes.riskCheck.approved) {
      throw new Error(`Boot 1 trade rejected: open=${openRes.riskCheck.reason} close=${closeRes.riskCheck.reason}`);
    }
    const snap1 = await k1.execution.getSnapshot();
    const journal1 = k1.journal.getOverview();
    await k1.stop();
    await k1.stop(); // Must remain strictly idempotent
    active = null;
    if (k1.hasActiveWalTimer()) throw new Error("WAL timer still active after stop()");

    // Boot 2: verify full state persistence & trigger alert across restart
    const k2 = new LuxAlgoKernel(cfg);
    active = k2;
    const mode2 = k2.getAutonomyMode();
    const alerts2 = k2.listAlerts();
    const snap2 = await k2.execution.getSnapshot();
    const journal2 = k2.journal.getOverview();
    const alert2 = alerts2.find((a) => a.id === createdAlert.id);
    if (
      mode2 !== "paused" ||
      !alert2 || alert2.targetPrice !== 98_500 || alert2.note !== "restart-check" || alert2.triggered ||
      Math.abs(snap2.equity.equity - snap1.equity.equity) > 1e-6 ||
      journal2.metrics.closedTrades !== journal1.metrics.closedTrades ||
      journal2.metrics.closedTrades < 1
    ) {
      throw new Error(
        `Boot 2 restore mismatch: mode=${mode2} alert=${Boolean(alert2)} eq=${snap1.equity.equity}->${snap2.equity.equity} trades=${journal1.metrics.closedTrades}->${journal2.metrics.closedTrades}`,
      );
    }

    const fired = k2.evaluatePriceAlerts("BTCUSDT", 99_000);
    if (fired.length !== 1 || !fired[0]?.triggered || fired[0]?.triggeredPrice !== 99_000) {
      throw new Error(`Alert trigger failed on boot 2: fired=${fired.length}`);
    }
    await k2.stop();
    active = null;

    // Boot 3: verify triggered alert persisted, WAL truncated cleanly, and zero leaked timers
    const k3 = new LuxAlgoKernel(cfg);
    active = k3;
    const alert3 = k3.listAlerts().find((a) => a.id === createdAlert.id);
    if (!alert3 || !alert3.triggered || alert3.triggeredPrice !== 99_000) {
      throw new Error(`Triggered alert lost after boot 3: ${JSON.stringify(alert3)}`);
    }
    await k3.stop();
    active = null;

    const walPath = join(cfg.dataDir, "terminal-meta.db-wal");
    const walBytes = existsSync(walPath) ? statSync(walPath).size : 0;
    const timersAfter = countActiveTimeouts();
    if (walBytes !== 0 || timersAfter > timersBefore) {
      throw new Error(`Post-stop hygiene failed: walBytes=${walBytes} timers=${timersBefore}->${timersAfter}`);
    }
    return `restarts=3/3 dblStop=ok alert=trig@$99K eq=$${snap2.equity.equity.toFixed(2)} trades=${journal2.metrics.closedTrades} wal=${walBytes}B timers=${timersBefore}->${timersAfter}`;
  } finally {
    if (active) {
      await active.stop().catch(() => {});
    }
    try {
      rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      // ignore Windows cleanup race
    }
  }
}
