import { Platform } from 'react-native';
import * as SQLite from 'expo-sqlite';

let dbPromise: Promise<SQLite.SQLiteDatabase> | null = null;
const memoryFallback = new Map<string, string>();

async function getLocalDb(): Promise<SQLite.SQLiteDatabase | null> {
  if (Platform.OS === 'web') {
    return null;
  }
  if (!dbPromise) {
    dbPromise = (async () => {
      const db = await SQLite.openDatabaseAsync('customer_local_cache.db');
      await db.execAsync(`
        CREATE TABLE IF NOT EXISTS kv_store (
          key TEXT PRIMARY KEY NOT NULL,
          value TEXT NOT NULL
        );
      `);
      return db;
    })();
  }
  return dbPromise;
}

export async function setLocalItem(key: string, value: string): Promise<void> {
  const db = await getLocalDb();
  if (!db) {
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem(key, value);
    } else {
      memoryFallback.set(key, value);
    }
    return;
  }
  await db.runAsync(
    'INSERT INTO kv_store (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
    [key, value]
  );
}

export async function getLocalItem(key: string): Promise<string | null> {
  const db = await getLocalDb();
  if (!db) {
    if (typeof localStorage !== 'undefined') {
      return localStorage.getItem(key);
    }
    return memoryFallback.get(key) ?? null;
  }
  const row = await db.getFirstAsync<{ value: string }>(
    'SELECT value FROM kv_store WHERE key = ?',
    [key]
  );
  return row?.value ?? null;
}

export async function removeLocalItem(key: string): Promise<void> {
  const db = await getLocalDb();
  if (!db) {
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem(key);
    } else {
      memoryFallback.delete(key);
    }
    return;
  }
  await db.runAsync('DELETE FROM kv_store WHERE key = ?', [key]);
}
