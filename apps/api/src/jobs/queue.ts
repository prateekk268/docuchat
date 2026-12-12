import { PgBoss } from "pg-boss";
import { z } from "zod";

import { connectionOptions, POOL_SIZES, type Db } from "../db/pool.js";
import { retryUntilConnected } from "../db/retry.js";

export const QUEUES = {
  /** Parse, chunk and embed one document version. */
  processVersion: "process-version",
  /** Delete files from Storage after their document (or old version) is gone. */
  removeFiles: "remove-files",
} as const;

/** Attempts after the first. Transient failures (network, rate limits) are retried with backoff. */
export const RETRY_LIMIT = 3;

export const processVersionJobSchema = z.object({ versionId: z.uuid() });
export type ProcessVersionJob = z.infer<typeof processVersionJobSchema>;

export const removeFilesJobSchema = z.object({ paths: z.array(z.string().min(1)).min(1) });
export type RemoveFilesJob = z.infer<typeof removeFilesJobSchema>;

/**
 * Jobs are queued inside the caller's transaction (`db`), so a document row and its
 * job are saved together or not at all.
 */
export interface JobQueue {
  processVersion(job: ProcessVersionJob, db: Db): Promise<void>;
  removeFiles(job: RemoveFilesJob, db: Db): Promise<void>;
}

export async function startBoss(
  connectionString: string,
  caCert: string | undefined,
  role: "api" | "worker",
): Promise<PgBoss> {
  // pg-boss hands these on to its own pg.Pool; its types list only some of them
  // (idleTimeoutMillis and keepAlive are passed through at runtime), hence the variable.
  const options = {
    connectionString,
    ...connectionOptions(caCert),
    max: POOL_SIZES.jobs,
    // Only the worker runs maintenance; the API just queues jobs.
    supervise: role === "worker",
    schedule: false,
  };
  const queueOptions = { retryLimit: RETRY_LIMIT, retryDelay: 10, retryBackoff: true, expireInSeconds: 30 * 60 };

  // A fresh instance per attempt; a failed one is stopped so its pool is closed.
  return retryUntilConnected(
    `Job queue (${role})`,
    async () => {
      const boss = new PgBoss(options);
      boss.on("error", (err: unknown) => console.error("pg-boss error:", err instanceof Error ? err.message : err));
      try {
        await boss.start();
        for (const name of Object.values(QUEUES)) {
          if (!(await boss.getQueue(name))) await boss.createQueue(name, queueOptions);
        }
        return boss;
      } catch (err) {
        await boss.stop({ graceful: false }).catch(() => undefined);
        throw err;
      }
    },
    { connectionString },
  );
}

export function createJobQueue(boss: PgBoss): JobQueue {
  const inTransaction = (db: Db) => ({
    db: { executeSql: async (text: string, values?: unknown[]) => db.query(text, values) },
  });
  return {
    async processVersion(job, db) {
      await boss.send(QUEUES.processVersion, job, inTransaction(db));
    },
    async removeFiles(job, db) {
      await boss.send(QUEUES.removeFiles, job, inTransaction(db));
    },
  };
}
