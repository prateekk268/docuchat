import type pg from "pg";

import { withTransaction, type Db } from "../../db/pool.js";
import type { JobQueue } from "../../jobs/queue.js";

import {
  DOCUMENT_EVENTS_CHANNEL,
  type DocumentDto,
  type DocumentEvent,
  type DocumentNotification,
  type DocumentStatus,
} from "./document-dto.js";

export type NewUpload = {
  userId: string;
  documentId: string;
  versionId: string;
  name: string;
  storagePath: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
};

/** Everything the HTTP routes need. Every method is scoped to one user. */
export interface DocumentsRepository {
  list(userId: string): Promise<DocumentDto[]>;
  create(upload: NewUpload): Promise<DocumentDto>;
  /** `busy` while the current version is still being processed. */
  addVersion(upload: NewUpload): Promise<DocumentDto | "not_found" | "busy">;
  /** Removes the document, its versions and chunks now; files are removed by a job. */
  remove(userId: string, documentId: string): Promise<boolean>;
}

type DtoRow = {
  id: string;
  name: string;
  version: number;
  status: DocumentStatus;
  progress: number;
  page_count: number | null;
  failure_reason: string | null;
  created_at: Date;
  updated_at: Date;
};

const DTO_SELECT = `
  select d.id, d.name, v.version, v.status, v.progress, v.page_count, v.failure_reason,
         d.created_at, v.updated_at
  from public.documents d
  join public.document_versions v on v.id = d.current_version_id`;

function toDto(row: DtoRow): DocumentDto {
  return {
    id: row.id,
    name: row.name,
    version: row.version,
    status: row.status,
    progress: row.progress,
    pageCount: row.page_count,
    failureReason: row.failure_reason,
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}

export async function fetchDocument(db: Db, userId: string, documentId: string): Promise<DocumentDto | null> {
  const { rows } = await db.query<DtoRow>(`${DTO_SELECT} where d.id = $1 and d.user_id = $2`, [documentId, userId]);
  return rows[0] ? toDto(rows[0]) : null;
}

/** Sent on commit when `db` is in a transaction, so listeners never see uncommitted state. */
export async function notifyUser(db: Db, userId: string, event: DocumentEvent): Promise<void> {
  const payload: DocumentNotification = { userId, event };
  await db.query("select pg_notify($1, $2)", [DOCUMENT_EVENTS_CHANNEL, JSON.stringify(payload)]);
}

export async function notifyDocumentUpdated(db: Db, userId: string, documentId: string): Promise<void> {
  const document = await fetchDocument(db, userId, documentId);
  if (document) await notifyUser(db, userId, { type: "document.updated", document });
}

async function insertVersion(client: pg.PoolClient, upload: NewUpload, version: number): Promise<void> {
  await client.query(
    `insert into public.document_versions
       (id, document_id, user_id, version, storage_path, mime_type, size_bytes, sha256)
     values ($1, $2, $3, $4, $5, $6, $7, $8)`,
    [
      upload.versionId,
      upload.documentId,
      upload.userId,
      version,
      upload.storagePath,
      upload.mimeType,
      upload.sizeBytes,
      upload.sha256,
    ],
  );
}

export function createPgDocumentsRepository(pool: pg.Pool, queue: JobQueue): DocumentsRepository {
  return {
    async list(userId) {
      const { rows } = await pool.query<DtoRow>(`${DTO_SELECT} where d.user_id = $1 order by d.created_at desc`, [
        userId,
      ]);
      return rows.map(toDto);
    },

    create(upload) {
      return withTransaction(pool, async (client) => {
        await client.query(
          `insert into public.documents (id, user_id, name, current_version_id) values ($1, $2, $3, $4)`,
          [upload.documentId, upload.userId, upload.name, upload.versionId],
        );
        await insertVersion(client, upload, 1);
        await queue.processVersion({ versionId: upload.versionId }, client);
        const document = await fetchDocument(client, upload.userId, upload.documentId);
        if (!document) throw new Error("Document vanished inside its own transaction");
        await notifyUser(client, upload.userId, { type: "document.updated", document });
        return document;
      });
    },

    addVersion(upload) {
      return withTransaction(pool, async (client) => {
        const { rows } = await client.query<{ status: DocumentStatus; version: number }>(
          `select v.status, (select max(version) from public.document_versions where document_id = d.id) as version
           from public.documents d
           join public.document_versions v on v.id = d.current_version_id
           where d.id = $1 and d.user_id = $2
           for update of d`,
          [upload.documentId, upload.userId],
        );
        const current = rows[0];
        if (!current) return "not_found" as const;
        if (current.status !== "ready" && current.status !== "failed") return "busy" as const;

        await insertVersion(client, upload, current.version + 1);
        // From here the old version is no longer searched: search only uses the
        // current version, and only once it is ready.
        await client.query(`update public.documents set current_version_id = $1 where id = $2`, [
          upload.versionId,
          upload.documentId,
        ]);
        await queue.processVersion({ versionId: upload.versionId }, client);
        const document = await fetchDocument(client, upload.userId, upload.documentId);
        if (!document) throw new Error("Document vanished inside its own transaction");
        await notifyUser(client, upload.userId, { type: "document.updated", document });
        return document;
      });
    },

    remove(userId, documentId) {
      return withTransaction(pool, async (client) => {
        const { rows } = await client.query<{ storage_path: string }>(
          `select storage_path from public.document_versions where document_id = $1 and user_id = $2`,
          [documentId, userId],
        );
        // Answers that cited it are removed (text and all citations), not just hidden.
        await client.query(
          `update public.messages set kind = 'removed', content = '', searched_count = null
           where user_id = $2 and id in (
             select message_id from public.message_citations where document_id = $1 and user_id = $2
           )`,
          [documentId, userId],
        );
        // Versions, chunks and citations go with the document (on delete cascade).
        const deleted = await client.query(`delete from public.documents where id = $1 and user_id = $2`, [
          documentId,
          userId,
        ]);
        if (deleted.rowCount === 0) return false;

        if (rows.length > 0) await queue.removeFiles({ paths: rows.map((r) => r.storage_path) }, client);
        await notifyUser(client, userId, { type: "document.deleted", documentId });
        return true;
      });
    },
  };
}
