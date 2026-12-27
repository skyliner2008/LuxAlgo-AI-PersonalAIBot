import { mkdirSync } from "node:fs";
import { dirname } from "node:path";

export interface NodeSqliteStatement {
  run(...params: unknown[]): { changes: number | bigint; lastInsertRowid: number | bigint };
  get<T = Record<string, unknown>>(...params: unknown[]): T | undefined;
  all<T = Record<string, unknown>>(...params: unknown[]): T[];
}

export interface NodeSqliteDatabase {
  exec(sql: string): void;
  prepare(sql: string): NodeSqliteStatement;
  close(): void;
}

interface NodeSqliteModule {
  DatabaseSync: new (path: string) => NodeSqliteDatabase;
}

function loadNodeSqlite(): NodeSqliteModule {
  const getter = (process as unknown as { getBuiltinModule?: (id: string) => unknown }).getBuiltinModule;
  const mod = getter?.("node:sqlite") as NodeSqliteModule | undefined;
  if (!mod?.DatabaseSync) {
    throw new Error("LuxAlgo-AI requires Node.js >= 22.13 with built-in node:sqlite (DatabaseSync).");
  }
  return mod;
}

const openDatabases = new Set<NodeSqliteDatabase>();

export type WalCheckpointMode = "PASSIVE" | "FULL" | "RESTART" | "TRUNCATE";

export function checkpointSqliteWal(db: NodeSqliteDatabase, mode: WalCheckpointMode = "PASSIVE"): boolean {
  try {
    db.exec(`PRAGMA wal_checkpoint(${mode});`);
    return true;
  } catch {
    return false;
  }
}

export function checkpointAllSqliteWal(mode: WalCheckpointMode = "PASSIVE"): {
  total: number;
  checkpointed: number;
  errors: number;
} {
  let checkpointed = 0;
  let errors = 0;
  for (const db of openDatabases) {
    if (checkpointSqliteWal(db, mode)) checkpointed += 1;
    else errors += 1;
  }
  return { total: openDatabases.size, checkpointed, errors };
}

export function openSqlite(filePath: string): NodeSqliteDatabase {
  if (filePath !== ":memory:") {
    mkdirSync(dirname(filePath), { recursive: true });
  }
  const { DatabaseSync } = loadNodeSqlite();
  const db = new DatabaseSync(filePath);
  db.exec("PRAGMA journal_mode = WAL;");
  db.exec("PRAGMA synchronous = NORMAL;");
  db.exec("PRAGMA busy_timeout = 5000;");
  db.exec("PRAGMA foreign_keys = ON;");
  if (filePath !== ":memory:") {
    openDatabases.add(db);
    const origClose = db.close.bind(db);
    db.close = () => {
      openDatabases.delete(db);
      checkpointSqliteWal(db, "TRUNCATE");
      origClose();
    };
  }
  return db;
}
