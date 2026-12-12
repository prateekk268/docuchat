import type pg from "pg";

import { withTransaction } from "../db/pool.js";
import { notifyDocumentUpdated } from "../modules/documents/documents.repository.js";
import { GENERIC_FAILURE } from "../rag/process-version.js";

import { QUEUES } from "./queue.js";

/**
 * Failure reporting can itself lose its database connection. Once connectivity
 * returns, make terminal queue failures visible instead of leaving uploads stuck.
 * Only current, unfinished versions with no live processing job can be changed.
 */
export async function reconcileFailedVersions(pool: pg.Pool): Promise<number> {
  return withTransaction(pool, async (client) => {
    const { rows } = await client.query<{ id: string; user_id: string; document_id: string }>(
      `update public.document_versions v
       set status = 'failed', failure_reason = $2, updated_at = now()
       from public.documents d
       where d.current_version_id = v.id and d.id = v.document_id
         and v.status not in ('ready', 'failed')
         and (
           select j.state from pgboss.job j
           where j.name = $1 and j.data->>'versionId' = v.id::text
           order by j.created_on desc, j.id desc limit 1
         ) in ('failed', 'cancelled')
         and not exists (
           select 1 from pgboss.job j
           where j.name = $1 and j.data->>'versionId' = v.id::text
             and j.state in ('created', 'retry', 'active')
         )
       returning v.id, v.user_id, v.document_id`,
      [QUEUES.processVersion, GENERIC_FAILURE],
    );
    for (const version of rows) {
      await client.query("delete from public.chunks where version_id = $1", [version.id]);
      await notifyDocumentUpdated(client, version.user_id, version.document_id);
    }
    return rows.length;
  });
}
