/**
 * Startup must survive a database that is briefly unreachable (network drop, Supabase
 * restart): without this, the API and worker exit and `tsx watch` waits for a file change
 * instead of trying again. Retries forever, backing off to `maxDelayMs`.
 */
export async function retryUntilConnected<T>(
  label: string,
  attempt: () => Promise<T>,
  options: {
    connectionString: string;
    firstDelayMs?: number;
    maxDelayMs?: number;
    sleep?: (ms: number) => Promise<void>;
    log?: (message: string) => void;
  },
): Promise<T> {
  const { firstDelayMs = 2000, maxDelayMs = 30_000, log = console.error } = options;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  let delay = firstDelayMs;
  for (let tries = 1; ; tries++) {
    try {
      return await attempt();
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      log(`${label}: can't reach the database (${reason}). Retrying in ${Math.round(delay / 1000)} s.`);
      if (tries === 1) {
        const hint = connectionHint(options.connectionString);
        if (hint) log(hint);
      }
      await sleep(delay);
      delay = Math.min(delay * 2, maxDelayMs);
    }
  }
}

/** Points at the usual cause; never prints the connection string (it holds the password). */
export function connectionHint(connectionString: string): string | null {
  let host: string;
  try {
    host = new URL(connectionString).hostname;
  } catch {
    return "DB_URL is not a valid connection string.";
  }
  return /^db\.[^.]+\.supabase\.co$/.test(host)
    ? `DB_URL uses the direct host ${host}, which is IPv6-only. Use the Session pooler ` +
        "connection string (port 5432), which works on any network."
    : null;
}
