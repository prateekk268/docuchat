import pg from "pg";


export type Db = pg.Pool | pg.PoolClient;

/**
 * Supabase needs TLS. With DB_CA_CERT (the project's CA certificate, Project Settings →
 * Database) the server is verified; without it the connection is still encrypted but
 * not verified, which is acceptable for local development only.
 */
export function sslOptions(caCert: string | undefined): pg.PoolConfig["ssl"] {
  return caCert ? { ca: caCert, rejectUnauthorized: true } : { rejectUnauthorized: false };
}

/**
 * Opening a Supabase connection is slow (TLS + password check: 1–5 s measured from a
 * laptop, while the TCP round trip is ~100 ms). pg's defaults make that hurt twice:
 * idle connections are closed after 10 s, so a quiet process reconnects on almost every
 * query, and connects can time out. So: keep idle connections for 10 minutes, keep them
 * alive at the TCP level, and allow 30 s to connect. Used by our pools, pg-boss's pool
 * and the LISTEN client.
 */
export function connectionOptions(caCert: string | undefined) {
  return {
    ssl: sslOptions(caCert),
    connectionTimeoutMillis: 30_000,
    idleTimeoutMillis: 10 * 60_000,
    keepAlive: true,
    keepAliveInitialDelayMillis: 10_000,
  } satisfies pg.PoolConfig;
}

/**
 * Connection budget. Supabase's Session pooler allows 15 clients per project (more on
 * bigger plans); past that, connects fail with EMAXCONNSESSION. So every process keeps
 * a fixed share, and a busy pool makes queries wait for a free connection instead:
 *   API     POOL_SIZES.api (5) + pg-boss (2) + LISTEN (1) = 8
 *   worker  POOL_SIZES.worker (3) + pg-boss (2)          = 5
 * That leaves 2 for `npm run db:migrate` and one-off scripts.
 */
export const POOL_SIZES = { api: 5, worker: 3, jobs: 2, migrate: 1 } as const;

/**
 * `sessionSettings` run once on each new connection (e.g. search settings), so
 * queries don't need a transaction and extra round trips to set them.
 */
export function createPool(
  connectionString: string,
  caCert: string | undefined,
  max = 5,
  sessionSettings: string[] = [],
): pg.Pool {
  const pool = new pg.Pool({
    connectionString,
    ...connectionOptions(caCert),
    max,
    // pg-pool waits for this before handing the connection out.
    onConnect: async (client: pg.ClientBase) => {
      for (const statement of sessionSettings) await client.query(statement);
    },
  });
  // An idle client losing its connection must not crash the process.
  pool.on("error", (err) => console.error("Postgres pool error:", err.message));
  return pool;
}

export async function withTransaction<T>(pool: pg.Pool, fn: (client: pg.PoolClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("begin");
    const result = await fn(client);
    await client.query("commit");
    return result;
  } catch (err) {
    await client.query("rollback").catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}
