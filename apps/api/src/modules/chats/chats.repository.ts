import type pg from "pg";

import { withTransaction } from "../../db/pool.js";
import type { AskResult } from "../../rag/ask/answer.js";
import type { HistoryTurn } from "../../rag/ask/prompts.js";

import type { ChatScopeDto, CitationDto, ConversationDto, MessageDto } from "./chat-dto.js";

export type StoredConversation = { id: string; scope: ChatScopeDto };

/** Why a chat can't take a question right now. */
export type AskBlocker = "no_documents" | "processing" | "failed" | "deleted";
/** How many ready documents the chat can search, their names (newest 20), or why it can't. */
export type Readiness = { searchable: number; documentNames: string[]; blocker: AskBlocker | null };

/** Earlier turns given to the router, to understand follow-up messages. */
export const HISTORY_TURNS = 3;
/** Chats returned by GET /conversations, most recent first. */
export const LIST_LIMIT = 50;

/** Every method is scoped to `userId`, which comes from the verified token. */
export interface ChatsRepository {
  list(userId: string): Promise<ConversationDto[]>;
  find(userId: string, conversationId: string): Promise<StoredConversation | null>;
  /** The name of the user's document, or null if it isn't theirs (or doesn't exist). */
  documentName(userId: string, documentId: string): Promise<string | null>;
  readiness(userId: string, scope: ChatScopeDto): Promise<Readiness>;
  /** False if the id is already taken (by another user's chat). */
  create(userId: string, conversation: StoredConversation & { title: string }): Promise<boolean>;
  history(userId: string, conversationId: string): Promise<HistoryTurn[]>;
  addQuestion(userId: string, conversationId: string, text: string): Promise<MessageDto>;
  saveAnswer(userId: string, conversationId: string, result: AskResult, searchedCount: number): Promise<MessageDto>;
}

export function titleFrom(question: string): string {
  const oneLine = question.replace(/\s+/g, " ").trim();
  return oneLine.length > 60 ? `${oneLine.slice(0, 59).trimEnd()}…` : oneLine;
}

type ConversationRow = {
  id: string;
  title: string;
  scope_kind: "all" | "document";
  scope_document_id: string | null;
  scope_document_name: string | null;
  created_at: Date;
  updated_at: Date;
};

type MessageRow = {
  id: string;
  conversation_id: string;
  kind: MessageDto["kind"];
  content: string;
  searched_count: number | null;
};

type CitationRow = {
  message_id: string;
  ordinal: number;
  document_id: string;
  document_name: string;
  version: number;
  heading: string | null;
  page_start: number | null;
  page_end: number | null;
  excerpt: string;
};

function toScope(row: Pick<ConversationRow, "scope_kind" | "scope_document_id" | "scope_document_name">): ChatScopeDto {
  return row.scope_kind === "document"
    ? { kind: "document", documentId: row.scope_document_id, documentName: row.scope_document_name ?? "" }
    : { kind: "all" };
}

function toCitation(row: CitationRow): CitationDto {
  return {
    n: row.ordinal,
    documentId: row.document_id,
    documentName: row.document_name,
    version: row.version,
    heading: row.heading,
    pageStart: row.page_start,
    pageEnd: row.page_end,
    excerpt: row.excerpt,
  };
}

function toMessage(row: MessageRow, citations: CitationDto[]): MessageDto {
  switch (row.kind) {
    case "question":
      return { id: row.id, kind: "question", text: row.content };
    case "answer":
      return { id: row.id, kind: "answer", text: row.content, citations };
    case "not_found":
      return { id: row.id, kind: "not_found", searchedCount: row.searched_count ?? 0 };
    case "removed":
      return { id: row.id, kind: "removed" };
    case "reply":
      return { id: row.id, kind: "reply", text: row.content };
  }
}

const FOREIGN_KEY_VIOLATION = "23503";

export function createPgChatsRepository(pool: pg.Pool): ChatsRepository {
  return {
    async list(userId) {
      const { rows: conversations } = await pool.query<ConversationRow>(
        `select id, title, scope_kind, scope_document_id, scope_document_name, created_at, updated_at
         from public.conversations where user_id = $1 order by updated_at desc limit ${LIST_LIMIT}`,
        [userId],
      );
      if (conversations.length === 0) return [];
      const ids = conversations.map((c) => c.id);

      const { rows: messages } = await pool.query<MessageRow>(
        `select id, conversation_id, kind, content, searched_count from public.messages
         where user_id = $1 and conversation_id = any($2::uuid[]) order by created_at, id`,
        [userId, ids],
      );
      const { rows: citations } = await pool.query<CitationRow>(
        `select mc.message_id, mc.ordinal, mc.document_id, mc.document_name, mc.version, mc.heading,
                mc.page_start, mc.page_end, mc.excerpt
         from public.message_citations mc join public.messages m on m.id = mc.message_id
         where mc.user_id = $1 and m.conversation_id = any($2::uuid[]) order by mc.ordinal`,
        [userId, ids],
      );

      const citationsBy = Map.groupBy(citations, (c) => c.message_id);
      const messagesBy = Map.groupBy(messages, (m) => m.conversation_id);
      return conversations.map((c) => ({
        id: c.id,
        title: c.title,
        scope: toScope(c),
        messages: (messagesBy.get(c.id) ?? []).map((m) => toMessage(m, (citationsBy.get(m.id) ?? []).map(toCitation))),
        createdAt: c.created_at.toISOString(),
        updatedAt: c.updated_at.toISOString(),
      }));
    },

    async find(userId, conversationId) {
      const { rows } = await pool.query<ConversationRow>(
        `select id, scope_kind, scope_document_id, scope_document_name from public.conversations
         where id = $1 and user_id = $2`,
        [conversationId, userId],
      );
      const row = rows[0];
      return row ? { id: row.id, scope: toScope(row) } : null;
    },

    async documentName(userId, documentId) {
      const { rows } = await pool.query<{ name: string }>(
        `select name from public.documents where id = $1 and user_id = $2`,
        [documentId, userId],
      );
      return rows[0]?.name ?? null;
    },

    async readiness(userId, scope) {
      if (scope.kind === "all") {
        const { rows } = await pool.query<{ name: string; total: number }>(
          `select d.name, count(*) over ()::int as total from public.documents d
           join public.document_versions v on v.id = d.current_version_id
           where d.user_id = $1 and v.status = 'ready'
           order by d.created_at desc limit 20`,
          [userId],
        );
        const searchable = rows[0]?.total ?? 0;
        return { searchable, documentNames: rows.map((r) => r.name), blocker: searchable > 0 ? null : "no_documents" };
      }
      const none = { searchable: 0, documentNames: [] };
      if (scope.documentId === null) return { ...none, blocker: "deleted" };
      const { rows } = await pool.query<{ name: string; status: string | null }>(
        `select d.name, v.status from public.documents d
         left join public.document_versions v on v.id = d.current_version_id
         where d.id = $1 and d.user_id = $2`,
        [scope.documentId, userId],
      );
      const row = rows[0];
      if (!row) return { ...none, blocker: "deleted" };
      if (row.status === "ready") return { searchable: 1, documentNames: [row.name], blocker: null };
      return { ...none, blocker: row.status === "failed" ? "failed" : "processing" };
    },

    async create(userId, { id, title, scope }) {
      const result = await pool.query(
        `insert into public.conversations (id, user_id, title, scope_kind, scope_document_id, scope_document_name)
         values ($1, $2, $3, $4, $5, $6) on conflict (id) do nothing`,
        [
          id,
          userId,
          title,
          scope.kind,
          scope.kind === "document" ? scope.documentId : null,
          scope.kind === "document" ? scope.documentName : null,
        ],
      );
      return result.rowCount === 1;
    },

    async history(userId, conversationId) {
      const { rows } = await pool.query<MessageRow>(
        `select id, conversation_id, kind, content, searched_count from public.messages
         where conversation_id = $1 and user_id = $2 order by created_at desc, id desc limit ${HISTORY_TURNS * 2}`,
        [conversationId, userId],
      );
      const turns: HistoryTurn[] = [];
      for (const row of rows.reverse()) {
        if (row.kind === "question") turns.push({ question: row.content, answer: null });
        else if ((row.kind === "answer" || row.kind === "reply") && turns.length > 0) {
          turns[turns.length - 1]!.answer = row.content;
        }
      }
      return turns.slice(-HISTORY_TURNS);
    },

    async addQuestion(userId, conversationId, text) {
      const { rows } = await pool.query<{ id: string }>(
        `insert into public.messages (conversation_id, user_id, kind, content) values ($1, $2, 'question', $3)
         returning id`,
        [conversationId, userId, text],
      );
      await pool.query(`update public.conversations set updated_at = now() where id = $1 and user_id = $2`, [
        conversationId,
        userId,
      ]);
      return { id: rows[0]!.id, kind: "question", text };
    },

    async saveAnswer(userId, conversationId, result, searchedCount) {
      try {
        return await withTransaction(pool, async (client) => {
          const { rows } = await client.query<{ id: string }>(
            `insert into public.messages (conversation_id, user_id, kind, content, searched_count)
             values ($1, $2, $3, $4, $5) returning id`,
            [
              conversationId,
              userId,
              result.kind,
              result.kind === "not_found" ? "" : result.text,
              result.kind === "not_found" ? searchedCount : null,
            ],
          );
          const id = rows[0]!.id;
          await client.query(`update public.conversations set updated_at = now() where id = $1 and user_id = $2`, [
            conversationId,
            userId,
          ]);
          if (result.kind === "not_found") return { id, kind: "not_found", searchedCount } satisfies MessageDto;
          if (result.kind === "reply") return { id, kind: "reply", text: result.text } satisfies MessageDto;

          const c = result.citations;
          await client.query(
            `insert into public.message_citations
               (message_id, ordinal, user_id, document_id, version_id, version, document_name, heading,
                page_start, page_end, excerpt)
             select $1, * from unnest($2::int[], $3::uuid[], $4::uuid[], $5::uuid[], $6::int[], $7::text[],
                                      $8::text[], $9::int[], $10::int[], $11::text[])`,
            [
              id,
              c.map((p) => p.n),
              c.map(() => userId),
              c.map((p) => p.documentId),
              c.map((p) => p.versionId),
              c.map((p) => p.version),
              c.map((p) => p.documentName),
              c.map((p) => p.heading),
              c.map((p) => p.pageStart),
              c.map((p) => p.pageEnd),
              c.map((p) => p.content),
            ],
          );
          return {
            id,
            kind: "answer",
            text: result.text,
            citations: c.map((p) => ({
              n: p.n,
              documentId: p.documentId,
              documentName: p.documentName,
              version: p.version,
              heading: p.heading,
              pageStart: p.pageStart,
              pageEnd: p.pageEnd,
              excerpt: p.content,
            })),
          } satisfies MessageDto;
        });
      } catch (err) {
        // A cited document was deleted while the answer was being written: it must not
        // survive in the answer, so save the answer as removed.
        if ((err as { code?: string }).code !== FOREIGN_KEY_VIOLATION || result.kind !== "answer") throw err;
        const { rows } = await pool.query<{ id: string }>(
          `insert into public.messages (conversation_id, user_id, kind) values ($1, $2, 'removed') returning id`,
          [conversationId, userId],
        );
        return { id: rows[0]!.id, kind: "removed" };
      }
    },
  };
}
