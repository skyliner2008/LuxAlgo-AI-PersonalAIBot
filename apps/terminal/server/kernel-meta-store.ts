import { randomUUID } from "node:crypto";
import type {
  AgentDecisionMark,
  AutonomyMode,
  NodeSqliteDatabase,
  PriceAlert,
  PriceAlertCondition,
} from "@luxalgo-ai/shared";

export interface KernelMetaSnapshot {
  autonomyMode: AutonomyMode;
  decisionMarks: AgentDecisionMark[];
  priceAlerts: PriceAlert[];
}

export function initAndLoadKernelMeta(metaDb: NodeSqliteDatabase): KernelMetaSnapshot {
  metaDb.exec(`
    CREATE TABLE IF NOT EXISTS kv (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS decision_marks (
      id TEXT PRIMARY KEY,
      time INTEGER NOT NULL,
      symbol TEXT NOT NULL,
      price REAL NOT NULL,
      action TEXT NOT NULL,
      title TEXT NOT NULL,
      summary TEXT NOT NULL,
      source TEXT NOT NULL,
      signal_id TEXT
    );
    CREATE INDEX IF NOT EXISTS idx_marks_time ON decision_marks(time DESC);
    CREATE TABLE IF NOT EXISTS price_alerts (
      id TEXT PRIMARY KEY,
      symbol TEXT NOT NULL,
      target_price REAL NOT NULL,
      condition TEXT NOT NULL CHECK(condition IN ('above', 'below')),
      note TEXT NOT NULL DEFAULT '',
      active INTEGER NOT NULL DEFAULT 1,
      triggered INTEGER NOT NULL DEFAULT 0,
      triggered_at TEXT,
      triggered_price REAL,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_price_alerts_active ON price_alerts(active, triggered, symbol);
  `);

  let autonomyMode: AutonomyMode = "co-pilot";
  const savedMode = metaDb.prepare("SELECT value FROM kv WHERE key = ?").get<{ value: string }>("autonomyMode");
  if (savedMode?.value === "full-auto" || savedMode?.value === "co-pilot" || savedMode?.value === "paused") {
    autonomyMode = savedMode.value;
  }

  const decisionMarks: AgentDecisionMark[] = [];
  const savedMarks = metaDb
    .prepare("SELECT * FROM decision_marks ORDER BY time DESC LIMIT 120")
    .all<{
      id: string;
      time: number;
      symbol: string;
      price: number;
      action: AgentDecisionMark["action"];
      title: string;
      summary: string;
      source: AgentDecisionMark["source"];
      signal_id: string | null;
    }>();

  for (const row of savedMarks.reverse()) {
    decisionMarks.push({
      id: row.id,
      time: row.time,
      symbol: row.symbol,
      price: row.price,
      action: row.action,
      title: row.title,
      summary: row.summary,
      source: row.source,
      ...(row.signal_id ? { signalId: row.signal_id } : {}),
    });
  }

  const priceAlerts: PriceAlert[] = [];
  const savedAlerts = metaDb
    .prepare("SELECT * FROM price_alerts ORDER BY created_at DESC LIMIT 200")
    .all<{
      id: string;
      symbol: string;
      target_price: number;
      condition: PriceAlertCondition;
      note: string;
      active: number;
      triggered: number;
      triggered_at: string | null;
      triggered_price: number | null;
      created_at: string;
    }>();

  for (const row of savedAlerts) {
    priceAlerts.push({
      id: row.id,
      symbol: row.symbol,
      targetPrice: row.target_price,
      condition: row.condition,
      note: row.note,
      active: Boolean(row.active),
      triggered: Boolean(row.triggered),
      triggeredAt: row.triggered_at,
      triggeredPrice: row.triggered_price,
      createdAt: row.created_at,
    });
  }

  return { autonomyMode, decisionMarks, priceAlerts };
}

export function persistDecisionMark(
  metaDb: NodeSqliteDatabase,
  decisionMarks: AgentDecisionMark[],
  mark: AgentDecisionMark,
): void {
  decisionMarks.push(mark);
  if (decisionMarks.length > 200) {
    decisionMarks.shift();
  }
  metaDb
    .prepare(
      `INSERT OR REPLACE INTO decision_marks (id, time, symbol, price, action, title, summary, source, signal_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      mark.id,
      mark.time,
      mark.symbol,
      mark.price,
      mark.action,
      mark.title,
      mark.summary,
      mark.source,
      mark.signalId ?? null,
    );
}

export function persistAutonomyMode(metaDb: NodeSqliteDatabase, mode: AutonomyMode): void {
  metaDb
    .prepare("INSERT INTO kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
    .run("autonomyMode", mode);
}

export function createKernelAlert(
  metaDb: NodeSqliteDatabase,
  priceAlerts: PriceAlert[],
  input: { symbol: string; targetPrice: number; condition: PriceAlertCondition; note?: string },
): PriceAlert {
  const symbol = typeof input.symbol === "string" ? input.symbol.trim().toUpperCase() : "";
  if (!symbol || symbol.length > 40) {
    throw new Error("symbol must be a non-empty string (<= 40 chars)");
  }
  const targetPrice = Number(input.targetPrice);
  if (!Number.isFinite(targetPrice) || targetPrice <= 0) {
    throw new Error("targetPrice must be a positive finite number");
  }
  if (input.condition !== "above" && input.condition !== "below") {
    throw new Error("condition must be 'above' or 'below'");
  }
  const note = typeof input.note === "string" ? input.note.trim().slice(0, 200) : "";
  const alert: PriceAlert = {
    id: randomUUID(),
    symbol,
    targetPrice,
    condition: input.condition,
    note,
    active: true,
    triggered: false,
    triggeredAt: null,
    triggeredPrice: null,
    createdAt: new Date().toISOString(),
  };
  metaDb
    .prepare(
      `INSERT INTO price_alerts (id, symbol, target_price, condition, note, active, triggered, triggered_at, triggered_price, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(alert.id, alert.symbol, alert.targetPrice, alert.condition, alert.note, 1, 0, null, null, alert.createdAt);
  priceAlerts.unshift(alert);
  return { ...alert };
}

export function updateKernelAlert(
  metaDb: NodeSqliteDatabase,
  priceAlerts: PriceAlert[],
  id: string,
  patch: { active?: boolean; targetPrice?: number; condition?: PriceAlertCondition; note?: string; reset?: boolean },
): PriceAlert | null {
  const alert = priceAlerts.find((a) => a.id === id);
  if (!alert) return null;

  if (patch.targetPrice !== undefined) {
    const targetPrice = Number(patch.targetPrice);
    if (!Number.isFinite(targetPrice) || targetPrice <= 0) {
      throw new Error("targetPrice must be a positive finite number");
    }
    alert.targetPrice = targetPrice;
  }
  if (patch.condition !== undefined) {
    if (patch.condition !== "above" && patch.condition !== "below") {
      throw new Error("condition must be 'above' or 'below'");
    }
    alert.condition = patch.condition;
  }
  if (patch.note !== undefined) {
    alert.note = typeof patch.note === "string" ? patch.note.trim().slice(0, 200) : "";
  }
  if (patch.reset || (patch.active === true && alert.triggered)) {
    alert.triggered = false;
    alert.triggeredAt = null;
    alert.triggeredPrice = null;
    alert.active = patch.active ?? true;
  } else if (patch.active !== undefined) {
    alert.active = Boolean(patch.active);
  }

  metaDb
    .prepare(
      `UPDATE price_alerts
       SET target_price = ?, condition = ?, note = ?, active = ?, triggered = ?, triggered_at = ?, triggered_price = ?
       WHERE id = ?`,
    )
    .run(
      alert.targetPrice,
      alert.condition,
      alert.note,
      alert.active ? 1 : 0,
      alert.triggered ? 1 : 0,
      alert.triggeredAt,
      alert.triggeredPrice,
      alert.id,
    );
  return { ...alert };
}

export function deleteKernelAlert(metaDb: NodeSqliteDatabase, priceAlerts: PriceAlert[], id: string): boolean {
  const idx = priceAlerts.findIndex((a) => a.id === id);
  if (idx === -1) return false;
  priceAlerts.splice(idx, 1);
  metaDb.prepare("DELETE FROM price_alerts WHERE id = ?").run(id);
  return true;
}

export function evaluateKernelAlerts(
  metaDb: NodeSqliteDatabase,
  priceAlerts: PriceAlert[],
  symbol: string,
  price: number,
  timeMs: number,
  onTriggered: (alert: PriceAlert) => void,
): PriceAlert[] {
  if (!Number.isFinite(price) || price <= 0) return [];
  const upper = symbol.trim().toUpperCase();
  const fired: PriceAlert[] = [];
  const stmt = metaDb.prepare(
    `UPDATE price_alerts SET active = 0, triggered = 1, triggered_at = ?, triggered_price = ? WHERE id = ?`,
  );
  const iso = new Date(Number.isFinite(timeMs) && timeMs > 0 ? timeMs : Date.now()).toISOString();

  for (const alert of priceAlerts) {
    if (!alert.active || alert.triggered) continue;
    if (alert.symbol.toUpperCase() !== upper) continue;
    const crossed = alert.condition === "above" ? price >= alert.targetPrice : price <= alert.targetPrice;
    if (!crossed) continue;

    alert.active = false;
    alert.triggered = true;
    alert.triggeredAt = iso;
    alert.triggeredPrice = price;
    stmt.run(iso, price, alert.id);
    const copy = { ...alert };
    fired.push(copy);
    onTriggered(copy);
  }

  return fired;
}
