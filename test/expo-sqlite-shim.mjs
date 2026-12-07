/**
 * Test-only stand-in for `expo-sqlite`, backed by Node's built-in SQLite.
 * Implements just the sync surface Drizzle's expo driver calls, so the REAL services,
 * REAL Drizzle query builder and REAL migration SQL run under `node --test`.
 */
import { DatabaseSync } from 'node:sqlite';

// Imported (but unused) by Drizzle's live-query helpers.
export function addDatabaseChangeListener() {
  return { remove() {} };
}

export function openDatabaseSync() {
  const db = new DatabaseSync(':memory:');
  // Tests reach into the raw connection to apply migrations and assert on rows.
  globalThis.__testDb = db;

  return {
    execSync: (sql) => db.exec(sql),
    prepareSync(sql) {
      const stmt = db.prepare(sql);
      const returnsRows = stmt.columns().length > 0;
      return {
        // Used by run() / all() / get() when no field mapping is needed.
        executeSync(params = []) {
          stmt.setReturnArrays(false);
          if (returnsRows) {
            const rows = stmt.all(...params);
            return { changes: 0, lastInsertRowId: 0, getAllSync: () => rows, getFirstSync: () => rows[0] ?? null };
          }
          const { changes, lastInsertRowid } = stmt.run(...params);
          return {
            changes: Number(changes),
            lastInsertRowId: Number(lastInsertRowid),
            getAllSync: () => [],
            getFirstSync: () => null,
          };
        },
        // Used by values() — rows as positional arrays, which Drizzle maps onto fields.
        executeForRawResultSync(params = []) {
          stmt.setReturnArrays(true);
          const rows = stmt.all(...params);
          return { getAllSync: () => rows };
        },
        finalizeSync() {},
      };
    },
  };
}
