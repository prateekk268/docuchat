import type pg from "pg";

import { withTransaction } from "../../db/pool.js";

/**
 * Per-user caps on what costs money: uploads (embeddings) and questions (model calls)
 * over a rolling 24 hours, and how many documents one user may keep.
 */
export type UsageLimits = { documents: number; uploadsPerDay: number; questionsPerDay: number };
export type UsageKind = "upload" | "question";

export const USAGE_WINDOW_MS = 24 * 60 * 60 * 1000;

export type Claim = { allowed: true; id: string } | { allowed: false; retryAt: Date };

export type WindowUsage = { used: number; resetsAt: Date | null };
export type UsageSummary = { documents: number; uploads: WindowUsage; questions: WindowUsage };

export interface UsageRepository {
  /**
   * Records one use if the user has fewer than `limit` in the last 24 hours. Checked
   * and recorded under a per-user lock, so parallel requests can't slip past the limit.
   */
  claim(userId: string, kind: UsageKind, limit: number): Promise<Claim>;
  /** Gives a use back when the request failed on our side or never started. */
  refund(userId: string, id: string): Promise<void>;
  documentCount(userId: string): Promise<number>;
  summary(userId: string): Promise<UsageSummary>;
}

const WINDOW = "interval '24 hours'";

export function createPgUsageRepository(pool: pg.Pool): UsageRepository {
  return {
    async claim(userId, kind, limit) {
      return withTransaction(pool, async (client) => {
        await client.query("select pg_advisory_xact_lock(hashtextextended($1, 0))", [`usage:${userId}:${kind}`]);
        // Housekeeping: rows outside the window no longer count.
        await client.query(`delete from public.usage_events where user_id = $1 and created_at <= now() - ${WINDOW}`, [
          userId,
        ]);
        const { rows } = await client.query<{ used: number; oldest: Date | null }>(
          `select count(*)::int as used, min(created_at) as oldest
             from public.usage_events
            where user_id = $1 and kind = $2 and created_at > now() - ${WINDOW}`,
          [userId, kind],
        );
        const { used, oldest } = rows[0]!;
        if (used >= limit) {
          return { allowed: false, retryAt: new Date((oldest ?? new Date()).getTime() + USAGE_WINDOW_MS) };
        }
        const inserted = await client.query<{ id: string }>(
          "insert into public.usage_events (user_id, kind) values ($1, $2) returning id",
          [userId, kind],
        );
        return { allowed: true, id: inserted.rows[0]!.id };
      });
    },

    async refund(userId, id) {
      await pool.query("delete from public.usage_events where id = $1 and user_id = $2", [id, userId]);
    },

    async documentCount(userId) {
      const { rows } = await pool.query<{ count: number }>(
        "select count(*)::int as count from public.documents where user_id = $1",
        [userId],
      );
      return rows[0]!.count;
    },

    async summary(userId) {
      const { rows } = await pool.query<{
        documents: number;
        uploads: number;
        uploads_oldest: Date | null;
        questions: number;
        questions_oldest: Date | null;
      }>(
        `select (select count(*)::int from public.documents where user_id = $1) as documents,
                count(*) filter (where kind = 'upload')::int as uploads,
                min(created_at) filter (where kind = 'upload') as uploads_oldest,
                count(*) filter (where kind = 'question')::int as questions,
                min(created_at) filter (where kind = 'question') as questions_oldest
           from public.usage_events
          where user_id = $1 and created_at > now() - ${WINDOW}`,
        [userId],
      );
      const row = rows[0]!;
      const resetsAt = (oldest: Date | null) => (oldest ? new Date(oldest.getTime() + USAGE_WINDOW_MS) : null);
      return {
        documents: row.documents,
        uploads: { used: row.uploads, resetsAt: resetsAt(row.uploads_oldest) },
        questions: { used: row.questions, resetsAt: resetsAt(row.questions_oldest) },
      };
    },
  };
}
