import mysql, { Pool, PoolConnection, RowDataPacket, ResultSetHeader } from 'mysql2/promise';
import { env } from './env';

export type DbClient = Pool | PoolConnection;

let pool: Pool | null = null;

export function getPool(): Pool {
  if (!pool) {
    pool = mysql.createPool({
      host: env.DB_HOST,
      port: env.DB_PORT,
      database: env.DB_NAME,
      user: env.DB_USER,
      password: env.DB_PASSWORD,
      waitForConnections: true,
      connectionLimit: env.DB_POOL_LIMIT,
      queueLimit: 0,
      timezone: 'Z',
      dateStrings: true,
      multipleStatements: false,
      decimalNumbers: true,
    });
  }
  return pool;
}

export async function closePool(): Promise<void> {
  if (pool) {
    await pool.end();
    pool = null;
  }
}

export async function queryRows<T extends RowDataPacket>(
  sql: string,
  params: unknown[] = [],
  client: DbClient = getPool()
): Promise<T[]> {
  const [rows] = await client.query<T[]>(sql, params);
  return rows;
}

export async function executeSql(
  sql: string,
  params: unknown[] = [],
  client: DbClient = getPool()
): Promise<ResultSetHeader> {
  const [result] = await client.query<ResultSetHeader>(sql, params);
  return result;
}

const DEADLOCK_ERRNOS = new Set([1213, 1205]);

/**
 * Runs a callback inside an ACID transaction with READ COMMITTED isolation.
 * Retries transient deadlocks/lock-wait timeouts safely up to maxRetries times.
 */
export async function withTransaction<T>(
  fn: (conn: PoolConnection) => Promise<T>,
  options: { maxRetries?: number } = {}
): Promise<T> {
  const maxRetries = options.maxRetries ?? 2;
  let attempt = 0;

  while (true) {
    const conn = await getPool().getConnection();
    try {
      await conn.query('SET TRANSACTION ISOLATION LEVEL READ COMMITTED');
      await conn.beginTransaction();
      const result = await fn(conn);
      await conn.commit();
      return result;
    } catch (err: unknown) {
      try {
        await conn.rollback();
      } catch {
        // Ignore rollback failure when connection is already dropped
      }
      const errno = (err as { errno?: number })?.errno;
      if (errno && DEADLOCK_ERRNOS.has(errno) && attempt < maxRetries) {
        attempt += 1;
        await new Promise((r) => setTimeout(r, 25 * attempt));
        continue;
      }
      throw err;
    } finally {
      conn.release();
    }
  }
}

export function isDuplicateEntryError(err: unknown): boolean {
  const e = err as { code?: string; errno?: number };
  return e?.code === 'ER_DUP_ENTRY' || e?.errno === 1062;
}

export function isCheckConstraintError(err: unknown): boolean {
  const e = err as { code?: string; errno?: number };
  return e?.code === 'ER_CHECK_CONSTRAINT_VIOLATED' || e?.errno === 3819;
}

export function isForeignKeyError(err: unknown): boolean {
  const e = err as { code?: string; errno?: number };
  return e?.code === 'ER_NO_REFERENCED_ROW_2' || e?.errno === 1452 || e?.errno === 1451;
}
