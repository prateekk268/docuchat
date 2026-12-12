import type pg from "pg";

import { withTransaction, type Db } from "../db/pool.js";
import type { JobQueue } from "../jobs/queue.js";
import type { DocumentStatus } from "../modules/documents/document-dto.js";
import { notifyDocumentUpdated } from "../modules/documents/documents.repository.js";
import type { DocumentStorage } from "../storage/document-storage.js";

import { chunkDocument, type Chunk } from "./chunk.js";
import { EMBED_BATCH_SIZE, embeddingInput, toVectorLiteral, type Embedder } from "./embed.js";
import { parseDocument, UserFacingError } from "./parse.js";

export type ProcessDeps = {
  pool: pg.Pool;
  storage: DocumentStorage;
  embedder: Embedder;
  queue: JobQueue;
};

type VersionRow = {
  id: string;
  document_id: string;
  user_id: string;
  storage_path: string;
  mime_type: string;
  status: DocumentStatus;
  is_current: boolean;
  chunk_count: number;
};

/** Progress shown to the user at the start of each stage; embedding fills 40 → 95. */
const PROGRESS = { parsing: 5, chunking: 30, embedding: 40, embeddingEnd: 95 } as const;

export const GENERIC_FAILURE = "Something went wrong while processing this document. Try uploading it again.";

/**
 * Parse → chunk → embed one document version. Each stage saves its status and tells
 * the user (pg_notify → API → SSE). Safe to re-run: chunks are written in one
 * transaction and embedding only fills chunks that don't have a vector yet, so a
 * retry after a failed embedding call carries on where it stopped.
 *
 * Stops quietly when the document was deleted or a newer version was uploaded.
 */
export async function processVersion(deps: ProcessDeps, versionId: string): Promise<void> {
  const { pool } = deps;
  let version = await loadVersion(pool, versionId);
  if (!version?.is_current || version.status === "ready" || version.status === "failed") return;

  if (version.chunk_count === 0) {
    await setStage(pool, version, "parsing", PROGRESS.parsing);
    const bytes = await deps.storage.get(version.storage_path);
    const parsed = await parseDocument(bytes, version.mime_type);

    version = await loadVersion(pool, versionId);
    if (!version?.is_current) return;
    await setStage(pool, version, "chunking", PROGRESS.chunking, { pageCount: parsed.pageCount });

    const chunks = chunkDocument(parsed.pages);
    if (chunks.length === 0) throw new UserFacingError("No text was found in this document.");
    const saved = await saveChunks(pool, version, chunks);
    if (!saved) return;
  }

  version = await loadVersion(pool, versionId);
  if (!version?.is_current) return;
  await setStage(pool, version, "embedding", PROGRESS.embedding);
  if (!(await embedMissing(deps, version))) return;

  await finish(deps, version);
}

/** Marks the version failed with a message the user can read. */
export async function markFailed(pool: pg.Pool, versionId: string, reason: string): Promise<void> {
  const version = await loadVersion(pool, versionId);
  if (!version || version.status === "ready") return;
  await withTransaction(pool, async (client) => {
    await client.query(
      `update public.document_versions
       set status = 'failed', failure_reason = $2, updated_at = now() where id = $1`,
      [versionId, reason],
    );
    await client.query(`delete from public.chunks where version_id = $1`, [versionId]);
    await notifyDocumentUpdated(client, version.user_id, version.document_id);
  });
}

async function loadVersion(db: Db, versionId: string): Promise<VersionRow | null> {
  const { rows } = await db.query<VersionRow>(
    `select v.id, v.document_id, v.user_id, v.storage_path, v.mime_type, v.status,
            d.current_version_id = v.id as is_current,
            (select count(*)::int from public.chunks c where c.version_id = v.id) as chunk_count
     from public.document_versions v
     join public.documents d on d.id = v.document_id
     where v.id = $1`,
    [versionId],
  );
  return rows[0] ?? null;
}

async function setStage(
  pool: pg.Pool,
  version: VersionRow,
  status: DocumentStatus,
  progress: number,
  extra: { pageCount?: number | null } = {},
): Promise<void> {
  await withTransaction(pool, async (client) => {
    await client.query(
      `update public.document_versions
       set status = $2, progress = $3, page_count = coalesce($4, page_count), updated_at = now()
       where id = $1`,
      [version.id, status, progress, extra.pageCount ?? null],
    );
    await notifyDocumentUpdated(client, version.user_id, version.document_id);
  });
}

/** Writes all chunks at once. Returns false if the version was deleted meanwhile. */
async function saveChunks(pool: pg.Pool, version: VersionRow, chunks: Chunk[]): Promise<boolean> {
  try {
    await withTransaction(pool, async (client) => {
      await client.query(`delete from public.chunks where version_id = $1`, [version.id]);
      await client.query(
        `insert into public.chunks
           (version_id, document_id, user_id, ordinal, content, heading, page_start, page_end, token_count)
         select $1, $2, $3, *
         from unnest($4::int[], $5::text[], $6::text[], $7::int[], $8::int[], $9::int[])`,
        [
          version.id,
          version.document_id,
          version.user_id,
          chunks.map((c) => c.ordinal),
          chunks.map((c) => c.content),
          chunks.map((c) => c.heading),
          chunks.map((c) => c.pageStart),
          chunks.map((c) => c.pageEnd),
          chunks.map((c) => c.tokenCount),
        ],
      );
    });
    return true;
  } catch (err) {
    if (isForeignKeyViolation(err)) return false;
    throw err;
  }
}

/** Embeds chunks that have no vector yet, in batches. Returns false if the version went away. */
async function embedMissing(deps: ProcessDeps, version: VersionRow): Promise<boolean> {
  const { pool, embedder } = deps;
  const { rows: totals } = await pool.query<{ total: number; done: number }>(
    `select count(*)::int as total, count(embedding)::int as done from public.chunks where version_id = $1`,
    [version.id],
  );
  const total = totals[0]?.total ?? 0;
  let done = totals[0]?.done ?? 0;

  for (;;) {
    const { rows } = await pool.query<{ id: string; heading: string | null; context: string | null; content: string }>(
      `select id, heading, context, content from public.chunks
       where version_id = $1 and embedding is null order by ordinal limit $2`,
      [version.id, EMBED_BATCH_SIZE],
    );
    if (rows.length === 0) return true;

    const vectors = await embedder.embed(rows.map(embeddingInput));
    await pool.query(
      `update public.chunks c set embedding = v.embedding::extensions.vector
       from unnest($1::uuid[], $2::text[]) as v(id, embedding)
       where c.id = v.id`,
      [rows.map((r) => r.id), vectors.map(toVectorLiteral)],
    );
    done += rows.length;

    const current = await loadVersion(pool, version.id);
    if (!current?.is_current) return false;
    const span = PROGRESS.embeddingEnd - PROGRESS.embedding;
    await setStage(pool, version, "embedding", PROGRESS.embedding + Math.floor((span * done) / Math.max(total, 1)));
  }
}

/**
 * Makes the version searchable, and removes what is left of older versions: their
 * chunks now, their files through a job.
 */
async function finish(deps: ProcessDeps, version: VersionRow): Promise<void> {
  await withTransaction(deps.pool, async (client) => {
    const { rowCount } = await client.query(
      `update public.document_versions v set status = 'ready', progress = 100, updated_at = now()
       from public.documents d
       where v.id = $1 and d.id = v.document_id and d.current_version_id = v.id`,
      [version.id],
    );
    if (rowCount === 0) return;

    await client.query(`delete from public.chunks where document_id = $1 and version_id <> $2`, [
      version.document_id,
      version.id,
    ]);
    const { rows } = await client.query<{ storage_path: string }>(
      `select storage_path from public.document_versions where document_id = $1 and id <> $2`,
      [version.document_id, version.id],
    );
    if (rows.length > 0) await deps.queue.removeFiles({ paths: rows.map((r) => r.storage_path) }, client);
    await notifyDocumentUpdated(client, version.user_id, version.document_id);
  });
}

function isForeignKeyViolation(err: unknown): boolean {
  return typeof err === "object" && err !== null && "code" in err && err.code === "23503";
}
