import { randomUUID } from "node:crypto";
import { FORMATS, parseAuto } from "@luxalgo/journal-importers";
import type { NodeSqliteDatabase } from "@luxalgo-ai/shared";
import { hashExecution, hashImportedExecution } from "./journal-codec.js";

export interface JournalImportResult {
  formatId: string | null;
  formatName: string | null;
  parsedCount: number;
  insertedCount: number;
  duplicateCount: number;
  errors: string[];
}

export interface JournalRestorePayload {
  initialBalance?: number;
  executions?: Array<{
    id: string;
    accountId: string;
    symbol: string;
    side: "buy" | "sell";
    quantity: number;
    price: number;
    fee?: number;
    executedAt: string;
    assetClass?: string | null;
    source?: "sync" | "import" | "manual";
  }>;
  annotations?: Array<{
    tradeKey: string;
    note?: string | null;
    tags?: string[] | null;
    mistakes?: string[] | null;
    playbook?: string | null;
    rating?: number | null;
    stopLoss?: number | null;
    profitTarget?: number | null;
    reviewed?: boolean;
  }>;
}

export type SaveTradeAnnotationFn = (
  tradeKey: string,
  patch: {
    note?: string;
    tags?: string[];
    mistakes?: string[];
    playbook?: string;
    rating?: number;
    stopLoss?: number;
    profitTarget?: number;
    reviewed?: boolean;
  },
) => void;

/**
 * CSV statement auto-detect importer extracted from `packages/engines/journal/src/index.ts`
 * (Wave 139, Cycle 761) — keeps both modules `< 310` lines with zero API drift.
 */
export function importJournalStatement(
  db: NodeSqliteDatabase,
  csvContent: string,
  accountId = "imported",
): JournalImportResult {
  if (!csvContent.trim()) {
    return {
      formatId: null,
      formatName: null,
      parsedCount: 0,
      insertedCount: 0,
      duplicateCount: 0,
      errors: ["CSV statement content is empty."],
    };
  }

  const parsed = parseAuto(csvContent, {});
  if (!parsed) {
    return {
      formatId: null,
      formatName: null,
      parsedCount: 0,
      insertedCount: 0,
      duplicateCount: 0,
      errors: [
        "Could not auto-detect statement format. Supported: TradingView, MT4/MT5, IBKR, ThinkorSwim, TradeZella, Tradervue, TopstepX, NinjaTrader, Tradovate, Webull, Hyperliquid, etc.",
      ],
    };
  }

  let insertedCount = 0;
  let duplicateCount = 0;
  const batchOccurrence = new Map<string, number>();
  const stmt = db.prepare(
    `INSERT OR IGNORE INTO executions
      (id, account_id, symbol, side, quantity, price, fee, executed_at, asset_class, source, content_hash)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );

  for (const ex of parsed.executions) {
    const symbol = ex.symbol.trim().toUpperCase();
    const fee = Number.isFinite(ex.fee) ? ex.fee : 0;
    const baseKey = `${symbol}|${ex.side}|${ex.quantity}|${ex.price}|${fee}|${ex.executedAt}|${ex.importMetadata?.id ?? ""}`;
    const seenCount = batchOccurrence.get(baseKey) ?? 0;
    batchOccurrence.set(baseKey, seenCount + 1);
    const occ = ex.occurrence !== undefined ? ex.occurrence : seenCount;

    const id = `imp-${randomUUID()}`;
    const hash = hashImportedExecution(
      accountId,
      {
        symbol,
        side: ex.side,
        quantity: ex.quantity,
        price: ex.price,
        fee,
        executedAt: ex.executedAt,
        ...(ex.importMetadata?.id ? { importId: ex.importMetadata.id } : {}),
      },
      occ,
    );
    const r = stmt.run(
      id,
      accountId,
      symbol,
      ex.side,
      ex.quantity,
      ex.price,
      fee,
      ex.executedAt,
      ex.assetClass ?? null,
      "import",
      hash,
    );
    if (Number(r.changes) > 0) insertedCount += 1;
    else duplicateCount += 1;
  }

  const fmtInfo = FORMATS.find((f) => f.id === parsed.format);
  return {
    formatId: parsed.format,
    formatName: fmtInfo?.label ?? parsed.format,
    parsedCount: parsed.executions.length,
    insertedCount,
    duplicateCount,
    errors: parsed.errors ?? [],
  };
}

/**
 * Journal backup restore helper extracted from `packages/engines/journal/src/index.ts`.
 */
export function restoreJournalBackup(
  db: NodeSqliteDatabase,
  data: JournalRestorePayload,
  saveTradeAnnotation: SaveTradeAnnotationFn,
  options?: { replaceExisting?: boolean },
): { restoredExecutions: number; restoredAnnotations: number } {
  if (options?.replaceExisting) {
    db.exec("DELETE FROM executions; DELETE FROM trade_annotations;");
  }

  let restoredExecutions = 0;
  const stmt = db.prepare(
    `INSERT OR IGNORE INTO executions
      (id, account_id, symbol, side, quantity, price, fee, executed_at, asset_class, source, content_hash)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  );
  for (const ex of data.executions ?? []) {
    const hash = hashExecution({
      id: ex.id,
      accountId: ex.accountId,
      symbol: ex.symbol,
      side: ex.side,
      quantity: ex.quantity,
      price: ex.price,
      executedAt: ex.executedAt,
    });
    const r = stmt.run(
      ex.id,
      ex.accountId,
      ex.symbol.toUpperCase(),
      ex.side,
      ex.quantity,
      ex.price,
      ex.fee ?? 0,
      ex.executedAt,
      ex.assetClass ?? null,
      ex.source ?? "import",
      hash,
    );
    if (Number(r.changes) > 0) restoredExecutions += 1;
  }

  let restoredAnnotations = 0;
  for (const ann of data.annotations ?? []) {
    saveTradeAnnotation(ann.tradeKey, {
      ...(ann.note !== null && ann.note !== undefined ? { note: ann.note } : {}),
      ...(ann.tags ? { tags: ann.tags } : {}),
      ...(ann.mistakes ? { mistakes: ann.mistakes } : {}),
      ...(ann.playbook ? { playbook: ann.playbook } : {}),
      ...(ann.rating !== null && ann.rating !== undefined ? { rating: ann.rating } : {}),
      ...(ann.stopLoss !== null && ann.stopLoss !== undefined ? { stopLoss: ann.stopLoss } : {}),
      ...(ann.profitTarget !== null && ann.profitTarget !== undefined ? { profitTarget: ann.profitTarget } : {}),
      ...(ann.reviewed !== undefined ? { reviewed: ann.reviewed } : {}),
    });
    restoredAnnotations += 1;
  }

  return { restoredExecutions, restoredAnnotations };
}
