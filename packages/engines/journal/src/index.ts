import { createHash, randomUUID } from "node:crypto";
import { join } from "node:path";
import {
  buildRoundTrips,
  bySymbol,
  calendarMonth,
  computeEdgeScore,
  computeMetrics,
  dailyStats,
  drawdown,
  equityCurve,
  type AnnotatedTrade,
  type BucketStats,
  type DayStats,
  type EdgeScore,
  type EquityPoint,
  type Execution,
  type TradeAnnotations,
  type TradeMetrics,
} from "@luxalgo/journal-core";
import { FORMATS, parseAuto } from "@luxalgo/journal-importers";
import { openSqlite, type ExecutionFillEvent, type KernelEventBus, type NodeSqliteDatabase } from "@luxalgo-ai/shared";

interface ExecutionRow {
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

interface AnnotationRow {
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

export interface JournalOverview {
  metrics: TradeMetrics;
  edgeScore: EdgeScore;
  equityCurve: EquityPoint[];
  drawdown: ReturnType<typeof drawdown>;
  bySymbol: BucketStats[];
  dailyStats: DayStats[];
  trades: Array<AnnotatedTrade & { note?: string }>;
  executionCount: number;
  supportedImportFormats: Array<{ id: string; name: string }>;
}

export class JournalEngineService {
  private readonly bus: KernelEventBus;
  private readonly db: NodeSqliteDatabase;
  private initialBalance: number;

  constructor(options: { dataDir: string; bus: KernelEventBus; initialBalance?: number }) {
    this.bus = options.bus;
    this.initialBalance = options.initialBalance ?? 100_000;
    this.db = openSqlite(join(options.dataDir, "journal.db"));

    this.db.exec(`
      CREATE TABLE IF NOT EXISTS executions (
        id TEXT PRIMARY KEY,
        account_id TEXT NOT NULL,
        symbol TEXT NOT NULL,
        side TEXT NOT NULL,
        quantity REAL NOT NULL,
        price REAL NOT NULL,
        fee REAL NOT NULL DEFAULT 0,
        executed_at TEXT NOT NULL,
        asset_class TEXT,
        source TEXT NOT NULL DEFAULT 'sync',
        content_hash TEXT NOT NULL UNIQUE
      );
      CREATE INDEX IF NOT EXISTS idx_exec_time ON executions(executed_at ASC);
      CREATE INDEX IF NOT EXISTS idx_exec_time_id ON executions(executed_at ASC, id ASC);

      CREATE TABLE IF NOT EXISTS trade_annotations (
        trade_key TEXT PRIMARY KEY,
        note TEXT,
        tags_json TEXT,
        mistakes_json TEXT,
        playbook TEXT,
        rating INTEGER,
        stop_loss REAL,
        profit_target REAL,
        reviewed INTEGER NOT NULL DEFAULT 0,
        updated_at TEXT NOT NULL
      );

      CREATE TABLE IF NOT EXISTS daily_notes (
        date TEXT PRIMARY KEY,
        note TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
    `);

    // Auto-sync EVERY fill from trade-relay / Persistent Simulator straight into Journal!
    this.bus.on("fill", (fill) => {
      this.recordFill(fill);
    });
  }

  setInitialBalance(balance: number): void {
    if (balance > 0) this.initialBalance = balance;
  }

  private hashExecution(exec: Pick<Execution, "accountId" | "symbol" | "side" | "quantity" | "price" | "executedAt" | "id">): string {
    return createHash("sha256")
      .update(`${exec.id}|${exec.accountId}|${exec.symbol}|${exec.side}|${exec.quantity}|${exec.price}|${exec.executedAt}`)
      .digest("hex");
  }

  private hashImportedExecution(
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

  private formatCsvNumber(value: number): string {
    if (!Number.isFinite(value)) return "0";
    if (value === 0) return "0";
    const s = String(value);
    if (!/[eE]/.test(s)) return s;
    return value.toFixed(10).replace(/\.?0+$/, "") || "0";
  }

  private escapeCsvCell(value: string): string {
    const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
    if (/[",\r\n]/.test(safe)) {
      return `"${safe.replace(/"/g, '""')}"`;
    }
    return safe;
  }

  recordFill(fill: ExecutionFillEvent): { inserted: boolean } {
    const hash = this.hashExecution({
      id: fill.id,
      accountId: fill.accountId,
      symbol: fill.symbol,
      side: fill.side,
      quantity: fill.quantity,
      price: fill.price,
      executedAt: fill.executedAt,
    });

    const res = this.db
      .prepare(
        `INSERT OR IGNORE INTO executions
          (id, account_id, symbol, side, quantity, price, fee, executed_at, asset_class, source, content_hash)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        fill.id,
        fill.accountId,
        fill.symbol.toUpperCase(),
        fill.side,
        fill.quantity,
        fill.price,
        fill.fee,
        fill.executedAt,
        fill.assetClass,
        "sync",
        hash,
      );

    const inserted = Number(res.changes) > 0;
    if (inserted) {
      const ov = this.getOverview();
      this.bus.emit("journalUpdated", {
        totalTrades: ov.metrics.totalTrades,
        edgeScore: ov.edgeScore.score,
      });
    }
    return { inserted };
  }

  importStatement(csvContent: string, accountId = "imported"): {
    formatId: string | null;
    formatName: string | null;
    parsedCount: number;
    insertedCount: number;
    duplicateCount: number;
    errors: string[];
  } {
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
        errors: ["Could not auto-detect statement format. Supported: TradingView, MT4/MT5, IBKR, ThinkorSwim, TradeZella, Tradervue, TopstepX, NinjaTrader, Tradovate, Webull, Hyperliquid, etc."],
      };
    }

    let insertedCount = 0;
    let duplicateCount = 0;
    const batchOccurrence = new Map<string, number>();
    const stmt = this.db.prepare(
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
      const hash = this.hashImportedExecution(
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

    if (insertedCount > 0) {
      const ov = this.getOverview();
      this.bus.emit("journalUpdated", {
        totalTrades: ov.metrics.totalTrades,
        edgeScore: ov.edgeScore.score,
      });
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
   * Export executions in lossless Tradervue CSV format (Date,Time,Symbol,Quantity,Price,Side,Commission,TransFee,ECNFee).
   * Preserves UTC millisecond timestamps, exchange prefixes (e.g. OANDA:XAUUSD), fractional quantities, and fees.
   */
  exportCsv(): string {
    const rows = this.db
      .prepare("SELECT * FROM executions ORDER BY executed_at ASC, id ASC")
      .all<ExecutionRow>();
    const header = "Date,Time,Symbol,Quantity,Price,Side,Commission,TransFee,ECNFee";
    const lines = [header];
    for (const r of rows) {
      const ms = Date.parse(r.executed_at);
      if (Number.isNaN(ms)) continue;
      const iso = new Date(ms).toISOString();
      const datePart = iso.slice(0, 10);
      const timePart = iso.slice(11, 23);
      lines.push(
        [
          datePart,
          timePart,
          this.escapeCsvCell(r.symbol),
          this.formatCsvNumber(r.quantity),
          this.formatCsvNumber(r.price),
          r.side === "buy" ? "BUY" : "SELL",
          this.formatCsvNumber(r.fee),
          "0",
          "0",
        ].join(","),
      );
    }
    return lines.join("\n");
  }

  saveTradeAnnotation(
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
  ): void {
    const existing = this.db
      .prepare("SELECT * FROM trade_annotations WHERE trade_key = ?")
      .get<AnnotationRow>(tradeKey);

    const note = patch.note !== undefined ? patch.note : (existing?.note ?? null);
    const tagsJson = patch.tags !== undefined ? JSON.stringify(patch.tags) : (existing?.tags_json ?? null);
    const mistakesJson = patch.mistakes !== undefined ? JSON.stringify(patch.mistakes) : (existing?.mistakes_json ?? null);
    const playbook = patch.playbook !== undefined ? patch.playbook : (existing?.playbook ?? null);
    const rating = patch.rating !== undefined ? patch.rating : (existing?.rating ?? null);
    const stopLoss = patch.stopLoss !== undefined ? patch.stopLoss : (existing?.stop_loss ?? null);
    const profitTarget = patch.profitTarget !== undefined ? patch.profitTarget : (existing?.profit_target ?? null);
    const reviewed = patch.reviewed !== undefined ? (patch.reviewed ? 1 : 0) : (existing?.reviewed ?? 0);

    this.db
      .prepare(
        `INSERT INTO trade_annotations
          (trade_key, note, tags_json, mistakes_json, playbook, rating, stop_loss, profit_target, reviewed, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(trade_key) DO UPDATE SET
           note = excluded.note,
           tags_json = excluded.tags_json,
           mistakes_json = excluded.mistakes_json,
           playbook = excluded.playbook,
           rating = excluded.rating,
           stop_loss = excluded.stop_loss,
           profit_target = excluded.profit_target,
           reviewed = excluded.reviewed,
           updated_at = excluded.updated_at`,
      )
      .run(tradeKey, note, tagsJson, mistakesJson, playbook, rating, stopLoss, profitTarget, reviewed, new Date().toISOString());
  }

  clearAll(): void {
    this.db.exec("DELETE FROM executions; DELETE FROM trade_annotations;");
    this.bus.emit("journalUpdated", { totalTrades: 0, edgeScore: null });
  }

  getOverview(): JournalOverview {
    const rows = this.db
      .prepare("SELECT * FROM executions ORDER BY executed_at ASC")
      .all<ExecutionRow>();

    const executions: Execution[] = rows.map((r) => ({
      id: r.id,
      accountId: r.account_id,
      symbol: r.symbol,
      side: r.side,
      quantity: r.quantity,
      price: r.price,
      fee: r.fee,
      executedAt: r.executed_at,
      ...(r.asset_class ? { assetClass: r.asset_class as Execution["assetClass"] } : {}),
      source: r.source,
    }));

    const annRows = this.db.prepare("SELECT * FROM trade_annotations").all<AnnotationRow>();
    const annMap = new Map<string, { annotations: TradeAnnotations; note?: string }>();
    for (const a of annRows) {
      const annotations: TradeAnnotations = {
        ...(a.tags_json ? { tags: JSON.parse(a.tags_json) as string[] } : {}),
        ...(a.mistakes_json ? { mistakes: JSON.parse(a.mistakes_json) as string[] } : {}),
        ...(a.playbook ? { playbook: a.playbook } : {}),
        ...(a.rating !== null ? { rating: a.rating } : {}),
        ...(a.stop_loss !== null ? { stopLoss: a.stop_loss } : {}),
        ...(a.profit_target !== null ? { profitTarget: a.profit_target } : {}),
        reviewed: a.reviewed === 1,
      };
      annMap.set(a.trade_key, { annotations, ...(a.note ? { note: a.note } : {}) });
    }

    // Filter out sub-micro IEEE-754 floating-point dust (< 1e-6) so closed crypto legs never show as phantom 0-qty open trades
    const roundTrips = buildRoundTrips(executions, { method: "fifo" }).filter((rt) => rt.quantity > 1e-6);
    const annotatedTrades: Array<AnnotatedTrade & { note?: string }> = roundTrips.map((rt) => {
      const extra = annMap.get(rt.key);
      return extra ? { ...rt, annotations: extra.annotations, ...(extra.note ? { note: extra.note } : {}) } : rt;
    });

    const metrics = computeMetrics(annotatedTrades, { initialBalance: this.initialBalance, timeZone: "UTC" });
    const edgeScore = computeEdgeScore(metrics);
    const curve = equityCurve(annotatedTrades);
    const dd = drawdown(curve, this.initialBalance);
    const symbols = bySymbol(annotatedTrades);
    const days = dailyStats(annotatedTrades, "UTC");

    return {
      metrics,
      edgeScore,
      equityCurve: curve,
      drawdown: dd,
      bySymbol: symbols,
      dailyStats: days,
      trades: annotatedTrades.slice().reverse(),
      executionCount: executions.length,
      supportedImportFormats: FORMATS.map((f) => ({ id: f.id, name: f.label })),
    };
  }

  getCalendar(year: number, month: number) {
    const ov = this.getOverview();
    return calendarMonth(ov.trades, year, month, "UTC");
  }

  exportBackupData(): {
    initialBalance: number;
    executions: Array<{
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
    }>;
    annotations: Array<{
      tradeKey: string;
      note: string | null;
      tags: string[] | null;
      mistakes: string[] | null;
      playbook: string | null;
      rating: number | null;
      stopLoss: number | null;
      profitTarget: number | null;
      reviewed: boolean;
    }>;
  } {
    const execRows = this.db.prepare("SELECT * FROM executions ORDER BY executed_at ASC").all<ExecutionRow>();
    const annRows = this.db.prepare("SELECT * FROM trade_annotations").all<AnnotationRow>();
    return {
      initialBalance: this.initialBalance,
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

  restoreBackupData(
    data: {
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
    },
    options?: { replaceExisting?: boolean },
  ): { restoredExecutions: number; restoredAnnotations: number } {
    if (options?.replaceExisting) {
      this.db.exec("DELETE FROM executions; DELETE FROM trade_annotations;");
    }
    if (data.initialBalance && data.initialBalance > 0) {
      this.initialBalance = data.initialBalance;
    }

    let restoredExecutions = 0;
    const stmt = this.db.prepare(
      `INSERT OR IGNORE INTO executions
        (id, account_id, symbol, side, quantity, price, fee, executed_at, asset_class, source, content_hash)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    for (const ex of data.executions ?? []) {
      const hash = this.hashExecution({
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
      this.saveTradeAnnotation(ann.tradeKey, {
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

    const ov = this.getOverview();
    this.bus.emit("journalUpdated", {
      totalTrades: ov.metrics.totalTrades,
      edgeScore: ov.edgeScore.score,
    });
    return { restoredExecutions, restoredAnnotations };
  }

  close(): void {
    this.db.close();
  }
}
