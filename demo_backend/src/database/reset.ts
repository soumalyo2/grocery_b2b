import fs from 'fs';
import { closeDb, getDbPath } from './db';
import { runMigrations } from './migrate';
import { runSeed } from './seed';

export function resetDatabase(): void {
  closeDb();
  const dbPath = getDbPath();
  if (dbPath !== ':memory:') {
    for (const suffix of ['', '-wal', '-shm']) {
      const target = `${dbPath}${suffix}`;
      if (fs.existsSync(target)) {
        fs.unlinkSync(target);
      }
    }
  }
  runMigrations();
  runSeed();
}

if (require.main === module) {
  resetDatabase();
  console.log('[reset] Demo database reset complete.');
}
