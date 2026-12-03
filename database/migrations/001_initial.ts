import fs from 'node:fs';
import path from 'node:path';
import type Database from 'better-sqlite3';

export function runMigrations(db: Database.Database): void {
  db.pragma('journal_mode = WAL');
  db.pragma('foreign_keys = ON');

  db.exec(`
    CREATE TABLE IF NOT EXISTS schema_migrations (
      version TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL DEFAULT (datetime('now'))
    );
  `);

  const applied001 = db
    .prepare('SELECT version FROM schema_migrations WHERE version = ?')
    .get('001_initial') as { version: string } | undefined;

  if (!applied001) {
    const schemaPath = path.resolve(process.cwd(), 'database', 'schema', 'sqlite.sql');
    const sql = fs.readFileSync(schemaPath, 'utf-8');
    db.transaction(() => {
      db.exec(sql);
      db.prepare('INSERT OR IGNORE INTO schema_migrations (version) VALUES (?)').run('001_initial');
      db.prepare('INSERT OR IGNORE INTO schema_migrations (version) VALUES (?)').run('002_cloudflare_pages');
    })();
    return;
  }

  const applied002 = db
    .prepare('SELECT version FROM schema_migrations WHERE version = ?')
    .get('002_cloudflare_pages') as { version: string } | undefined;

  if (!applied002) {
    const columns = db.prepare('PRAGMA table_info(websites)').all() as Array<{ name: string }>;
    const colNames = new Set(columns.map((c) => c.name));

    db.transaction(() => {
      if (!colNames.has('pages_id')) {
        db.exec("ALTER TABLE websites ADD COLUMN pages_id TEXT NOT NULL DEFAULT ''");
      }
      if (!colNames.has('cf_project_name')) {
        db.exec('ALTER TABLE websites ADD COLUMN cf_project_name TEXT');
      }
      if (!colNames.has('cf_deployment_id')) {
        db.exec('ALTER TABLE websites ADD COLUMN cf_deployment_id TEXT');
      }
      db.prepare('INSERT OR IGNORE INTO schema_migrations (version) VALUES (?)').run('002_cloudflare_pages');
    })();
  }
}
