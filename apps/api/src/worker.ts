/**
 * Background worker: processes uploaded document versions and removes deleted files.
 * Runs as its own process (npm run dev:worker / start:worker) so slow parsing and
 * embedding never hold up the API.
 */
import { loadEnv } from "./config/env.js";
import { createPool, POOL_SIZES } from "./db/pool.js";
import { reconcileFailedVersions } from "./jobs/reconcile.js";
import {
  createJobQueue,
  processVersionJobSchema,
  QUEUES,
  removeFilesJobSchema,
  RETRY_LIMIT,
  startBoss,
} from "./jobs/queue.js";
import { createOpenAIEmbedder } from "./rag/embed.js";
import { UserFacingError } from "./rag/parse.js";
import { GENERIC_FAILURE, markFailed, processVersion } from "./rag/process-version.js";
import { createSupabaseStorage } from "./storage/document-storage.js";

const env = loadEnv();
const pool = createPool(env.DB_URL, env.DB_CA_CERT, POOL_SIZES.worker);
const boss = await startBoss(env.DB_URL, env.DB_CA_CERT, "worker");
const storage = createSupabaseStorage(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY);
const deps = {
  pool,
  storage,
  embedder: createOpenAIEmbedder(env.OPENAI_API_KEY, env.OPENAI_EMBEDDING_MODEL),
  queue: createJobQueue(boss),
};

await boss.work(QUEUES.processVersion, { localConcurrency: 2 }, async ([job]) => {
  if (!job) return;
  const { versionId } = processVersionJobSchema.parse(job.data);
  try {
    await processVersion(deps, versionId);
  } catch (err) {
    if (err instanceof UserFacingError) {
      // Retrying won't help: tell the user why, and finish the job.
      await markFailed(pool, versionId, err.message);
      return;
    }
    // Never log document text: only the error's message and stack.
    console.error(`Processing version ${versionId} failed (attempt ${job.retryCount + 1}):`, errorText(err));
    if (job.retryCount >= RETRY_LIMIT) await markFailed(pool, versionId, GENERIC_FAILURE);
    throw err;
  }
});

await boss.work(QUEUES.removeFiles, async ([job]) => {
  if (!job) return;
  await storage.remove(removeFilesJobSchema.parse(job.data).paths);
});

// Never overlap checks. A failed check is tried again after connectivity returns.
let reconciliation: Promise<void> | undefined;
function reconcile(): void {
  if (reconciliation) return;
  reconciliation = reconcileFailedVersions(pool)
    .then((count) => {
      if (count > 0) console.log(`Reconciled ${count} failed processing job(s)`);
    })
    .catch((err: unknown) => console.error("Processing reconciliation failed:", errorText(err)))
    .finally(() => { reconciliation = undefined; });
}
reconcile();
const reconciliationTimer = setInterval(reconcile, 60_000);
reconciliationTimer.unref();

console.log("Worker started");

function errorText(err: unknown): string {
  return err instanceof Error ? (err.stack ?? err.message) : String(err);
}

async function shutdown(signal: string): Promise<void> {
  console.log(`${signal} received, stopping worker`);
  clearInterval(reconciliationTimer);
  await reconciliation;
  await boss.stop({ graceful: true, timeout: 20_000 });
  await pool.end();
  process.exit(0);
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
