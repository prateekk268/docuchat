import type pg from "pg";

import { toVectorLiteral } from "../embed.js";

/** A passage that may answer the question. */
export type Candidate = {
  chunkId: string;
  documentId: string;
  versionId: string;
  documentName: string;
  version: number;
  heading: string | null;
  pageStart: number | null;
  pageEnd: number | null;
  content: string;
};

export type SearchInput = {
  userId: string;
  /** Limits the search to one document; `null` searches all of the user's documents. */
  documentId: string | null;
  query: string;
  embedding: number[];
};

export type ScopeInput = { userId: string; documentId: string | null };

export interface Retriever {
  /** Best passages first. Only the current, ready version of each document is searched. */
  search(input: SearchInput): Promise<Candidate[]>;
  /**
   * For "what is this about?": up to `limit` passages spread evenly through each
   * document in scope (always including its first), in document order.
   */
  overview(input: ScopeInput & { limit: number }): Promise<Candidate[]>;
}

/** Ordinals to read from a document with `count` chunks: `take` of them, evenly spaced, starting at 0. */
export function spreadOrdinals(count: number, take: number): number[] {
  if (count <= take) return Array.from({ length: count }, (_, i) => i);
  return [...new Set(Array.from({ length: take }, (_, i) => Math.round((i * (count - 1)) / (take - 1 || 1))))];
}

/**
 * Set on every API database connection (see createPool). The HNSW index returns the
 * nearest chunks of all users; iterative scans keep going until enough of this user's
 * chunks are found, instead of filtering a fixed set down to too few.
 */
export const SEARCH_SESSION_SETTINGS = ["set hnsw.iterative_scan = relaxed_order", "set hnsw.ef_search = 100"];

/** Candidates from each search, and after fusing. */
const PER_SEARCH = 30;
export const MAX_CANDIDATES = 20;
/** Reciprocal rank fusion constant: dampens the advantage of the very top ranks. */
const RRF_K = 60;

/**
 * A keyword query that matches any of the question's words (to_tsquery drops English
 * stop words). websearch_to_tsquery would require all of them, which misses passages
 * that phrase things differently. Only letters and digits get through, so user text
 * can't inject tsquery syntax.
 */
export function keywordQuery(text: string): string | null {
  const words = [...new Set(text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [])].slice(0, 32);
  return words.length > 0 ? words.join(" | ") : null;
}

/** The current, ready version of each document in scope. Shared by every query here. */
const SCOPE_SQL = `
  select d.id as document_id, d.name, d.created_at, d.current_version_id as version_id
  from public.documents d
  join public.document_versions v on v.id = d.current_version_id
  where d.user_id = $1 and v.status = 'ready' and ($2::uuid is null or d.id = $2::uuid)`;

const PASSAGE_COLUMNS = `
  c.id as chunk_id, c.document_id, c.version_id, d.name as document_name, v.version,
  c.heading, c.page_start, c.page_end, c.content`;

/**
 * Hybrid search: vector similarity (meaning) and full-text search (exact terms, names,
 * numbers), merged with reciprocal rank fusion, so a passage ranked well by either
 * search is kept. Scope is applied in SQL: the user's own documents, current version,
 * status ready, and the chat's document when it has one.
 */
const SEARCH_SQL = `
with scope as (${SCOPE_SQL}),
by_meaning as (
  select id, row_number() over (order by distance) as rank
  from (
    select c.id, c.embedding operator(extensions.<=>) $3::extensions.vector as distance
    from public.chunks c
    where c.user_id = $1 and c.version_id in (select version_id from scope) and c.embedding is not null
    order by distance
    limit ${PER_SEARCH}
  ) nearest
),
by_words as (
  select id, row_number() over (order by score desc) as rank
  from (
    select c.id, ts_rank_cd(c.fts, query) as score
    from public.chunks c, to_tsquery('english', $4) query
    where $4 is not null and c.user_id = $1 and c.version_id in (select version_id from scope) and c.fts @@ query
    order by score desc
    limit ${PER_SEARCH}
  ) matches
),
fused as (
  select id, sum(1.0 / (${RRF_K} + rank)) as score
  from (select id, rank from by_meaning union all select id, rank from by_words) ranked
  group by id
)
select ${PASSAGE_COLUMNS}
from fused f
join public.chunks c on c.id = f.id
join public.documents d on d.id = c.document_id
join public.document_versions v on v.id = c.version_id
order by f.score desc, c.ordinal
limit ${MAX_CANDIDATES}`;

type Row = {
  chunk_id: string;
  document_id: string;
  version_id: string;
  document_name: string;
  version: number;
  heading: string | null;
  page_start: number | null;
  page_end: number | null;
  content: string;
};

function toCandidate(r: Row): Candidate {
  return {
    chunkId: r.chunk_id,
    documentId: r.document_id,
    versionId: r.version_id,
    documentName: r.document_name,
    version: r.version,
    heading: r.heading,
    pageStart: r.page_start,
    pageEnd: r.page_end,
    content: r.content,
  };
}

export function createPgRetriever(pool: pg.Pool): Retriever {
  return {
    async overview({ userId, documentId, limit }) {
      const { rows: counts } = await pool.query<{ version_id: string; count: number }>(
        `select scope.version_id, count(c.id)::int as count
         from (${SCOPE_SQL}) scope join public.chunks c on c.version_id = scope.version_id and c.user_id = $1
         group by scope.version_id, scope.created_at order by scope.created_at desc limit ${limit}`,
        [userId, documentId],
      );
      if (counts.length === 0) return [];
      // Share the passages between the documents, then spread each share through its document.
      const share = Math.max(1, Math.floor(limit / counts.length));
      const picks = counts.flatMap((c) => spreadOrdinals(c.count, share).map((ordinal) => [c.version_id, ordinal] as const));
      const { rows } = await pool.query<Row>(
        `select ${PASSAGE_COLUMNS}
         from unnest($2::uuid[], $3::int[]) pick(version_id, ordinal)
         join public.chunks c on c.version_id = pick.version_id and c.ordinal = pick.ordinal and c.user_id = $1
         join public.documents d on d.id = c.document_id
         join public.document_versions v on v.id = c.version_id
         order by d.created_at desc, c.ordinal`,
        [userId, picks.map((p) => p[0]), picks.map((p) => p[1])],
      );
      return rows.map(toCandidate);
    },

    // One round trip: the HNSW settings are already set on the connection.
    async search({ userId, documentId, query, embedding }) {
      const { rows } = await pool.query<Row>(SEARCH_SQL, [
        userId,
        documentId,
        toVectorLiteral(embedding),
        keywordQuery(query),
      ]);
      return rows.map(toCandidate);
    },
  };
}
