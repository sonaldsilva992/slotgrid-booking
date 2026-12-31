import fs from 'fs';
import path from 'path';
import { RowDataPacket } from 'mysql2/promise';
import { closePool, executeSql, getPool, queryRows } from '../config/database';
import { toSqlUtc } from '../utils/time';

interface MigrationRow extends RowDataPacket {
  filename: string;
}

function resolveMigrationsDir(): string {
  const candidates = [
    path.resolve(process.cwd(), 'database/migrations'),
    path.resolve(process.cwd(), '../database/migrations'),
    path.resolve(__dirname, '../../../database/migrations'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(dir)) return dir;
  }
  throw new Error('Could not locate database/migrations directory');
}

/**
 * Splits a standard SQL migration file into individual statements
 * while ignoring comment-only lines and blank statements.
 */
export function splitSqlStatements(sql: string): string[] {
  const stripped = sql
    .split('\n')
    .filter((line) => !line.trim().startsWith('--'))
    .join('\n');

  return stripped
    .split(';')
    .map((stmt) => stmt.trim())
    .filter((stmt) => stmt.length > 0);
}

export async function runMigrations(): Promise<string[]> {
  const pool = getPool();

  await executeSql(
    `CREATE TABLE IF NOT EXISTS schema_migrations (
      filename    VARCHAR(255) NOT NULL,
      applied_at  DATETIME(3)  NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
      CONSTRAINT pk_schema_migrations PRIMARY KEY (filename)
    )`,
    [],
    pool
  );

  const appliedRows = await queryRows<MigrationRow>(
    'SELECT filename FROM schema_migrations ORDER BY filename ASC',
    [],
    pool
  );
  const applied = new Set(appliedRows.map((r) => r.filename));

  const dir = resolveMigrationsDir();
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  const newlyApplied: string[] = [];

  for (const file of files) {
    if (applied.has(file)) {
      continue;
    }
    const content = fs.readFileSync(path.join(dir, file), 'utf8');
    const statements = splitSqlStatements(content);

    console.log(`[migrate] Applying ${file} (${statements.length} statements)...`);
    const conn = await pool.getConnection();
    try {
      for (const stmt of statements) {
        await conn.query(stmt);
      }
      await conn.query(
        'INSERT INTO schema_migrations (filename, applied_at) VALUES (?, ?)',
        [file, toSqlUtc(new Date())]
      );
      newlyApplied.push(file);
    } finally {
      conn.release();
    }
  }

  if (newlyApplied.length === 0) {
    console.log('[migrate] Database schema is up to date.');
  } else {
    console.log(`[migrate] Applied ${newlyApplied.length} migration(s): ${newlyApplied.join(', ')}`);
  }

  return newlyApplied;
}

if (require.main === module) {
  runMigrations()
    .then(async () => {
      await closePool();
      process.exit(0);
    })
    .catch(async (err) => {
      console.error('[migrate] Failed:', err);
      await closePool();
      process.exit(1);
    });
}
