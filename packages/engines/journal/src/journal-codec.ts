import { createHash } from "node:crypto";
import type { Execution } from "@luxalgo/journal-core";
import type { NodeSqliteDatabase } from "@luxalgo-ai/shared";

export interface ExecutionRow {
  id: string;
  account_id: string;
  symbol: string;
  side: "buy" | "sell";
  quantity: number;
  price: number;
  fee: number;
  executed_at: string;
  asset_class: string | null;
  source: "sync" | "import" | "manual";
}

export interface AnnotationRow {
  trade_key: string;
  note: string | null;
  tags_json: string | null;
  mistakes_json: string | null;
  playbook: string | null;
  rating: number | null;
  stop_loss: number | null;
  profit_target: number | null;
  reviewed: number;
}

export interface JournalBackupExecution {
  id: string;
  accountId: string;
  symbol: string;
  side: "buy" | "sell";
  quantity: number;
  price: number;
  fee: number;
  executedAt: string;
  assetClass: string | null;
  source: "sync" | "import" | "manual";
}

export interface JournalBackupAnnotation {
  tradeKey: string;
  note: string | null;
  tags: string[] | null;
  mistakes: string[] | null;
  playbook: string | null;
  rating: number | null;
  stopLoss: number | null;
  profitTarget: number | null;
  reviewed: boolean;
}

export interface JournalBackupData {
  initialBalance: number;
  executions: JournalBackupExecution[];
  annotations: JournalBackupAnnotation[];
}

export function hashExecution(
  exec: Pick<Execution, "accountId" | "symbol" | "side" | "quantity" | "price" | "executedAt" | "id">,
): string {
  return createHash("sha256")
    .update(`${exec.id}|${exec.accountId}|${exec.symbol}|${exec.side}|${exec.quantity}|${exec.price}|${exec.executedAt}`)
    .digest("hex");
}

export function hashImportedExecution(
  accountId: string,
  exec: {
    symbol: string;
    side: "buy" | "sell";
    quantity: number;
    price: number;
    fee: number;
    executedAt: string;
    importId?: string;
  },
  occurrence: number,
): string {
  // Deterministic hash omits random UUID so re-importing the same CSV deduplicates cleanly
  // while per-batch occurrence preserves legitimate identical partial fills.
  return createHash("sha256")
    .update(
      `import|${accountId}|${exec.symbol.toUpperCase()}|${exec.side}|${exec.quantity}|${exec.price}|${exec.fee}|${exec.executedAt}|${exec.importId ?? ""}|#${occurrence}`,
    )
    .digest("hex");
}

export function formatCsvNumber(value: number): string {
  if (!Number.isFinite(value) || value === 0) return "0";
  const s = String(value);
  if (!/[eE]/.test(s)) return s;
  return value.toFixed(10).replace(/\.?0+$/, "") || "0";
}

export function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export function formatExecutionsCsv(rows: readonly ExecutionRow[]): string {
  const header = "Date,Time,Symbol,Quantity,Price,Side,Commission,TransFee,ECNFee";
  const lines = [header];
  for (const r of rows) {
    const ms = Date.parse(r.executed_at);
    if (Number.isNaN(ms)) continue;
    const iso = new Date(ms).toISOString();
    lines.push(
      [
        iso.slice(0, 10),
        iso.slice(11, 23),
        escapeCsvCell(r.symbol),
        formatCsvNumber(r.quantity),
        formatCsvNumber(r.price),
        r.side === "buy" ? "BUY" : "SELL",
        formatCsvNumber(r.fee),
        "0",
        "0",
      ].join(","),
    );
  }
  return lines.join("\n");
}

export function exportJournalBackup(db: NodeSqliteDatabase, initialBalance: number): JournalBackupData {
  const execRows = db.prepare("SELECT * FROM executions ORDER BY executed_at ASC").all<ExecutionRow>();
  const annRows = db.prepare("SELECT * FROM trade_annotations").all<AnnotationRow>();
  return {
    initialBalance,
    executions: execRows.map((r) => ({
      id: r.id,
      accountId: r.account_id,
      symbol: r.symbol,
      side: r.side,
      quantity: r.quantity,
      price: r.price,
      fee: r.fee,
      executedAt: r.executed_at,
      assetClass: r.asset_class,
      source: r.source,
    })),
    annotations: annRows.map((a) => ({
      tradeKey: a.trade_key,
      note: a.note,
      tags: a.tags_json ? (JSON.parse(a.tags_json) as string[]) : null,
      mistakes: a.mistakes_json ? (JSON.parse(a.mistakes_json) as string[]) : null,
      playbook: a.playbook,
      rating: a.rating,
      stopLoss: a.stop_loss,
      profitTarget: a.profit_target,
      reviewed: a.reviewed === 1,
    })),
  };
}
