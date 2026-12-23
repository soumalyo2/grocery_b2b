import fs from 'fs';
import path from 'path';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { DatabaseSync } = require('node:sqlite') as {
  DatabaseSync: new (path: string) => {
    exec(sql: string): void;
    close(): void;
    prepare(sql: string): {
      run(...params: any[]): { changes: number | bigint; lastInsertRowid: number | bigint };
      get(...params: any[]): any;
      all(...params: any[]): any[];
    };
  };
};
import { env } from '../config/env';

export interface StatementWrapper {
  run(...params: any[]): { changes: number; lastInsertRowid: number };
  get(...params: any[]): any;
  all(...params: any[]): any[];
}

export interface DbWrapper {
  exec(sql: string): void;
  pragma(pragmaSql: string): void;
  prepare(sql: string): StatementWrapper;
  transaction<T>(fn: () => T): () => T;
  close(): void;
}

let dbInstance: DbWrapper | null = null;
let currentDbPath: string = env.dbPath;

function normalizeParams(params: any[]): any[] {
  return params.map((p) => (p === undefined ? null : p));
}

function createWrapper(raw: InstanceType<typeof DatabaseSync>): DbWrapper {
  let txDepth = 0;

  return {
    exec(sql: string) {
      raw.exec(sql);
    },
    pragma(pragmaSql: string) {
      raw.exec(`PRAGMA ${pragmaSql}`);
    },
    prepare(sql: string): StatementWrapper {
      const stmt = raw.prepare(sql);
      return {
        run(...params: any[]) {
          const res = stmt.run(...normalizeParams(params));
          return {
            changes: Number(res.changes),
            lastInsertRowid: Number(res.lastInsertRowid),
          };
        },
        get(...params: any[]) {
          const row = stmt.get(...normalizeParams(params));
          return row ? { ...row } : undefined;
        },
        all(...params: any[]) {
          return stmt.all(...normalizeParams(params)).map((r: any) => ({ ...r }));
        },
      };
    },
    transaction<T>(fn: () => T): () => T {
      return () => {
        const isOuter = txDepth === 0;
        txDepth += 1;
        if (isOuter) {
          raw.exec('BEGIN IMMEDIATE');
        }
        try {
          const result = fn();
          if (isOuter) {
            raw.exec('COMMIT');
          }
          return result;
        } catch (err) {
          if (isOuter) {
            try {
              raw.exec('ROLLBACK');
            } catch {
              // ignore rollback error
            }
          }
          throw err;
        } finally {
          txDepth -= 1;
        }
      };
    },
    close() {
      raw.close();
    },
  };
}

export function setDbPath(customPath: string): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
  currentDbPath = customPath;
}

export function getDbPath(): string {
  return currentDbPath;
}

export function getDb(): DbWrapper {
  if (!dbInstance) {
    if (currentDbPath !== ':memory:') {
      const dir = path.dirname(currentDbPath);
      if (!fs.existsSync(dir)) {
        fs.mkdirSync(dir, { recursive: true });
      }
    }
    const raw = new DatabaseSync(currentDbPath);
    dbInstance = createWrapper(raw);
    dbInstance.pragma('foreign_keys = ON');
    if (currentDbPath !== ':memory:') {
      dbInstance.pragma('journal_mode = WAL');
    }
    dbInstance.pragma('busy_timeout = 5000');
  }
  return dbInstance;
}

export function closeDb(): void {
  if (dbInstance) {
    dbInstance.close();
    dbInstance = null;
  }
}
