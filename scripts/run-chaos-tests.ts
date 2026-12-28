import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { exportWorkspaceBackup, restoreWorkspaceBackup } from "../apps/terminal/server/backup.js";
import { runSafetyChaosSuite } from "../apps/terminal/server/chaos.js";
import { LuxAlgoKernel } from "../apps/terminal/server/kernel.js";
import { runAdmissionAndLifecycleChecks } from "./chaos/admission-lifecycle-checks.js";
import { runCoreAiAndLiveChecks } from "./chaos/core-ai-live-checks.js";
import { runGuardParityChecks } from "./chaos/guard-parity-checks.js";
import { runReplayAndGuardParityChecks } from "./chaos/replay-checks.js";
import { runWave66ParityChecks } from "./chaos/wave66-checks.js";
import { runWave67ParityChecks } from "./chaos/wave67-checks.js";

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

    const coreAiLiveChecks = await runCoreAiAndLiveChecks(tempRoot, kernel);
    const guardParityChecks = await runGuardParityChecks(tempRoot);
    const admissionLifecycleChecks = await runAdmissionAndLifecycleChecks();
    const replayChecks = await runReplayAndGuardParityChecks();
    const wave66Checks = await runWave66ParityChecks();
    const wave67Checks = await runWave67ParityChecks();

    const allChecks = [
      ...report.checks,
      {
        id: "backup-restore-roundtrip",
        name: "Backup Export -> Fresh Kernel Restore Round-Trip",
        passed: roundTripPassed,
        durationMs: 0,
        detail: roundTripDetail,
      },
      ...coreAiLiveChecks,
      ...guardParityChecks,
      ...admissionLifecycleChecks,
      ...replayChecks,
      ...wave66Checks,
      ...wave67Checks,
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
