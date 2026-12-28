/**
 * Extracted AlertsE2E & BackupE2E isolated SQLite audits (Wave 73, Cycle 427)
 * so `scripts/loop-engineering-qa.ts` drops cleanly below 900 lines.
 */
import { join } from "node:path";
import { createApiApp } from "../../apps/terminal/server/api.js";
import { LuxAlgoKernel } from "../../apps/terminal/server/kernel.js";
import { buildBackupFilename, parseAndInspectBackup } from "../../apps/terminal/web/src/workspaceBackup.js";

type ApiApp = ReturnType<typeof createApiApp>;
type AppJsonFn = <T = Record<string, unknown>>(path: string, init?: RequestInit) => Promise<T>;

export async function runAlertsE2eAudit(
  tempKernel: LuxAlgoKernel,
  qaApp: ApiApp,
  appJson: AppJsonFn,
  tempRoot: string,
): Promise<string> {
  const badCreate = await qaApp.request("/alerts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ symbol: "BTCUSDT", targetPrice: -50, condition: "above" }),
  });
  if (badCreate.status !== 400) {
    throw new Error(`Expected HTTP 400 for negative targetPrice, got ${badCreate.status}`);
  }
  const missingPatch = await qaApp.request("/alerts/non-existent-id", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ active: false }),
  });
  if (missingPatch.status !== 404) {
    throw new Error(`Expected HTTP 404 for missing alert PATCH, got ${missingPatch.status}`);
  }

  const aboveRes = await appJson<{ ok: boolean; alert: { id: string; symbol: string; targetPrice: number; condition: string; active: boolean; triggered: boolean } }>("/alerts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ symbol: "btcusdt", targetPrice: 51_000, condition: "above", note: "Breakout watch" }),
  });
  const belowRes = await appJson<{ ok: boolean; alert: { id: string; active: boolean; triggered: boolean } }>("/alerts", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ symbol: "EURUSD", targetPrice: 1.055, condition: "below", note: "FX support" }),
  });
  if (!aboveRes.ok || aboveRes.alert.symbol !== "BTCUSDT" || !belowRes.ok) {
    throw new Error(`Unexpected create alert response: ${JSON.stringify({ aboveRes, belowRes })}`);
  }

  const triggeredEvents: Array<{ id: string; triggeredPrice: number | null }> = [];
  const off = tempKernel!.bus.on("alertTriggered", (evt) => {
    triggeredEvents.push({ id: evt.id, triggeredPrice: evt.triggeredPrice });
  });
  try {
    tempKernel!.bus.emit("tick", {
      symbol: "BTCUSDT",
      timeframe: "15m",
      price: 51_250,
      time: Date.now(),
      change24hPct: 2.5,
      bar: { time: Date.now(), open: 50_900, high: 51_300, low: 50_850, close: 51_250, volume: 10 },
      source: "qa-synthetic",
    });
  } finally {
    off();
  }
  if (triggeredEvents.length !== 1 || triggeredEvents[0]!.id !== aboveRes.alert.id || triggeredEvents[0]!.triggeredPrice !== 51_250) {
    throw new Error(`Expected exactly 1 alertTriggered event for BTCUSDT, got ${JSON.stringify(triggeredEvents)}`);
  }

  // Verify SQLite persistence across fresh LuxAlgoKernel reload pointing to the exact same dataDir
  const reloadKernel = new LuxAlgoKernel({
    rootDir: process.cwd(),
    dataDir: join(tempRoot, "data"),
    strategiesDir: join(tempRoot, "strategies"),
    defaultFeedMode: "synthetic-us",
    defaultSymbol: "BTCUSDT",
    defaultTimeframe: "15m",
    startingEquity: 100_000,
  });
  try {
    const reloaded = reloadKernel.listAlerts();
    const rAbove = reloaded.find((a) => a.id === aboveRes.alert.id);
    const rBelow = reloaded.find((a) => a.id === belowRes.alert.id);
    if (!rAbove || !rAbove.triggered || rAbove.active || rAbove.triggeredPrice !== 51_250) {
      throw new Error(`Reloaded ABOVE alert state mismatch: ${JSON.stringify(rAbove)}`);
    }
    if (!rBelow || rBelow.triggered || !rBelow.active || rBelow.targetPrice !== 1.055) {
      throw new Error(`Reloaded BELOW alert state mismatch: ${JSON.stringify(rBelow)}`);
    }
  } finally {
    await reloadKernel.stop();
  }

  // Re-arm triggered alert via PATCH, then delete both cleanly
  const rearmed = await appJson<{ ok: boolean; alert: { active: boolean; triggered: boolean; triggeredAt: string | null } }>(
    `/alerts/${encodeURIComponent(aboveRes.alert.id)}`,
    {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ active: true, reset: true }),
    },
  );
  if (!rearmed.ok || !rearmed.alert.active || rearmed.alert.triggered || rearmed.alert.triggeredAt !== null) {
    throw new Error(`Failed to re-arm alert: ${JSON.stringify(rearmed)}`);
  }

  await appJson(`/alerts/${encodeURIComponent(aboveRes.alert.id)}`, { method: "DELETE" });
  await appJson(`/alerts/${encodeURIComponent(belowRes.alert.id)}`, { method: "DELETE" });
  const finalList = await appJson<{ alerts: unknown[] }>("/alerts");
  if (finalList.alerts.length !== 0) {
    throw new Error(`Expected 0 alerts after delete, got ${finalList.alerts.length}`);
  }
  return "badCreate=HTTP400 missing=HTTP404 tickTriggered=51250 sqliteReload=ok rearm=ok deleted=2";
}

export async function runBackupE2eAudit(
  tempKernel: LuxAlgoKernel,
  qaApp: ApiApp,
  tempRoot: string,
): Promise<string> {
  tempKernel!.pine.saveStrategy("qa-backup-strat", "//@version=6\nindicator('QA')\nplot(close)", true);
  tempKernel!.agents.addMemory({ category: "playbook", symbol: "BTCUSDT", content: "QA backup playbook note", source: "user" });
  tempKernel!.createAlert({ symbol: "BTCUSDT", targetPrice: 60000, condition: "above", note: "QA active alert" });
  const pausedAlert = tempKernel!.createAlert({ symbol: "EURUSD", targetPrice: 1.055, condition: "below", note: "QA paused alert" });
  tempKernel!.updateAlert(pausedAlert.id, { active: false });

  const expRes = await qaApp.request("/system/backup");
  if (expRes.status !== 200) throw new Error(`Expected HTTP 200 from /system/backup, got ${expRes.status}`);
  const expJson = (await expRes.json()) as { ok: boolean; backup: Record<string, unknown> };

  const inspectedWrapped = parseAndInspectBackup(expJson);
  if (
    !inspectedWrapped.ok ||
    inspectedWrapped.strategiesCount < 1 ||
    inspectedWrapped.memoryCount < 1 ||
    inspectedWrapped.alertsCount !== 2
  ) {
    throw new Error(`Unexpected backup inspection: ${JSON.stringify(inspectedWrapped)}`);
  }
  if (!buildBackupFilename(inspectedWrapped.exportedAt).endsWith(".json")) {
    throw new Error("Unexpected backup filename format");
  }

  const leakedFake = "AIza" + "SyFakeTestKey0123456789012345";
  const leakCheck = parseAndInspectBackup({
    ...expJson.backup,
    agentMemory: [{ category: "playbook", content: `leak ${leakedFake}` }],
  });
  if (leakCheck.ok || leakCheck.secretFindings.length === 0) {
    throw new Error("Expected secret-leak guard to block leaked Google API key pattern");
  }
  const badSchema = parseAndInspectBackup({ schema: "unknown-v0", secretsRedacted: true });
  const noFlag = parseAndInspectBackup({ ...expJson.backup, secretsRedacted: false });
  if (badSchema.ok || noFlag.ok) {
    throw new Error("Expected invalid schema and missing secretsRedacted flag to be blocked");
  }

  const badRestore = await qaApp.request("/system/restore", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ backup: { foo: "bar" } }),
  });
  const leakRestore = await qaApp.request("/system/restore", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      backup: { ...expJson.backup, agentMemory: [{ category: "playbook", content: leakedFake }] },
    }),
  });
  if (badRestore.status !== 400 || leakRestore.status !== 400) {
    throw new Error(`Expected HTTP 400 on bad/leaked restore, got bad=${badRestore.status} leak=${leakRestore.status}`);
  }

  const restoreKernel = new LuxAlgoKernel({
    rootDir: process.cwd(),
    dataDir: join(tempRoot, "data-backup-restore"),
    strategiesDir: join(tempRoot, "strategies-backup-restore"),
    defaultFeedMode: "synthetic-us",
    defaultSymbol: "BTCUSDT",
    defaultTimeframe: "15m",
    startingEquity: 100_000,
  });
  try {
    const restoreApp = createApiApp(restoreKernel);
    const r1 = await restoreApp.request("/system/restore", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ backup: expJson.backup, replaceJournal: false }),
    });
    if (r1.status !== 200) throw new Error(`Expected HTTP 200 restoring valid backup, got ${r1.status}`);
    const s1 = (await r1.json()) as {
      ok: boolean;
      summary: { restoredStrategies: number; restoredMemory: number; restoredAlerts: number };
    };
    const restoredAlerts = restoreKernel.listAlerts();
    const activeCount = restoredAlerts.filter((a) => a.active).length;
    const pausedCount = restoredAlerts.filter((a) => !a.active).length;
    if (
      !s1.ok ||
      s1.summary.restoredStrategies < 1 ||
      s1.summary.restoredMemory < 1 ||
      s1.summary.restoredAlerts !== 2 ||
      activeCount !== 1 ||
      pausedCount !== 1
    ) {
      throw new Error(`Unexpected restore summary/alerts: ${JSON.stringify({ s1, restoredAlerts })}`);
    }
    // Re-restore must deduplicate alerts cleanly
    const r2 = await restoreApp.request("/system/restore", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ backup: expJson.backup, replaceJournal: false }),
    });
    const s2 = (await r2.json()) as { summary: { restoredAlerts: number } };
    if (s2.summary.restoredAlerts !== 0) {
      throw new Error(`Expected 0 duplicate alerts on re-restore, got ${s2.summary.restoredAlerts}`);
    }
  } finally {
    await restoreKernel.stop();
  }
  return "wrapped=ok counts=ok secretGuard=ok badSchema=HTTP400 leakServer=HTTP400 alertsRoundTrip=2(1active,1paused) dedupe=ok";
}
