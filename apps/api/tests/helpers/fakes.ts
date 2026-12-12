import { randomUUID } from "node:crypto";

import type { ChatScopeDto, ConversationDto, MessageDto } from "../../src/modules/chats/chat-dto.js";
import type { ChatsRepository, Readiness, StoredConversation } from "../../src/modules/chats/chats.repository.js";
import type { AskCallbacks, Asker, AskInput, AskResult } from "../../src/rag/ask/answer.js";
import type { HistoryTurn } from "../../src/rag/ask/prompts.js";
import type { DocumentDto } from "../../src/modules/documents/document-dto.js";
import type { DocumentsRepository, NewUpload } from "../../src/modules/documents/documents.repository.js";
import {
  USAGE_WINDOW_MS,
  type Claim,
  type UsageKind,
  type UsageRepository,
  type UsageSummary,
} from "../../src/modules/usage/usage.repository.js";
import type { DocumentStorage } from "../../src/storage/document-storage.js";

export class MemoryStorage implements DocumentStorage {
  readonly files = new Map<string, { bytes: Uint8Array; contentType: string }>();

  async put(path: string, bytes: Uint8Array, contentType: string) {
    this.files.set(path, { bytes, contentType });
  }
  async get(path: string) {
    const file = this.files.get(path);
    if (!file) throw new Error("not found");
    return Buffer.from(file.bytes);
  }
  async remove(paths: string[]) {
    for (const path of paths) this.files.delete(path);
  }
}

/** Same rules as the Postgres repository: everything is scoped to one user. */
export class MemoryDocuments implements DocumentsRepository {
  readonly rows = new Map<string, { userId: string; dto: DocumentDto }>();

  async list(userId: string) {
    return [...this.rows.values()].filter((r) => r.userId === userId).map((r) => r.dto);
  }

  async create(upload: NewUpload) {
    const now = new Date().toISOString();
    const dto: DocumentDto = {
      id: upload.documentId,
      name: upload.name,
      version: 1,
      status: "queued",
      progress: 0,
      pageCount: null,
      failureReason: null,
      createdAt: now,
      updatedAt: now,
    };
    this.rows.set(upload.documentId, { userId: upload.userId, dto });
    return dto;
  }

  async addVersion(upload: NewUpload) {
    const row = this.rows.get(upload.documentId);
    if (!row || row.userId !== upload.userId) return "not_found" as const;
    if (row.dto.status !== "ready" && row.dto.status !== "failed") return "busy" as const;
    row.dto = { ...row.dto, version: row.dto.version + 1, status: "queued", progress: 0 };
    return row.dto;
  }

  async remove(userId: string, documentId: string) {
    const row = this.rows.get(documentId);
    if (!row || row.userId !== userId) return false;
    this.rows.delete(documentId);
    return true;
  }

  /** Test helper: pretend the worker finished. */
  markReady(documentId: string) {
    const row = this.rows.get(documentId);
    if (row) row.dto = { ...row.dto, status: "ready", progress: 100 };
  }
}

type MemoryConversation = StoredConversation & { userId: string; title: string; messages: MessageDto[] };

/** Same rules as the Postgres chats repository, over MemoryDocuments. */
export class MemoryChats implements ChatsRepository {
  readonly rows = new Map<string, MemoryConversation>();

  constructor(private readonly documents: MemoryDocuments) {}

  private own(userId: string, id: string) {
    const row = this.rows.get(id);
    return row && row.userId === userId ? row : null;
  }

  async list(userId: string): Promise<ConversationDto[]> {
    return [...this.rows.values()]
      .filter((r) => r.userId === userId)
      .map((r) => ({ id: r.id, title: r.title, scope: r.scope, messages: r.messages, createdAt: "", updatedAt: "" }));
  }

  async find(userId: string, id: string) {
    const row = this.own(userId, id);
    return row ? { id: row.id, scope: row.scope } : null;
  }

  async documentName(userId: string, documentId: string) {
    const row = this.documents.rows.get(documentId);
    return row && row.userId === userId ? row.dto.name : null;
  }

  async readiness(userId: string, scope: ChatScopeDto): Promise<Readiness> {
    const mine = [...this.documents.rows.values()].filter((r) => r.userId === userId);
    if (scope.kind === "all") {
      const ready = mine.filter((r) => r.dto.status === "ready");
      const names = ready.map((r) => r.dto.name);
      return { searchable: ready.length, documentNames: names, blocker: ready.length > 0 ? null : "no_documents" };
    }
    const doc = mine.find((r) => r.dto.id === scope.documentId);
    if (!doc) return { searchable: 0, documentNames: [], blocker: "deleted" };
    if (doc.dto.status === "ready") return { searchable: 1, documentNames: [doc.dto.name], blocker: null };
    return { searchable: 0, documentNames: [], blocker: doc.dto.status === "failed" ? "failed" : "processing" };
  }

  async create(userId: string, conversation: StoredConversation & { title: string }) {
    if (this.rows.has(conversation.id)) return false;
    this.rows.set(conversation.id, { ...conversation, userId, messages: [] });
    return true;
  }

  async history(userId: string, id: string): Promise<HistoryTurn[]> {
    const turns: HistoryTurn[] = [];
    for (const m of this.own(userId, id)?.messages ?? []) {
      if (m.kind === "question") turns.push({ question: m.text, answer: null });
      else if ((m.kind === "answer" || m.kind === "reply") && turns.length > 0) turns[turns.length - 1]!.answer = m.text;
    }
    return turns.slice(-3);
  }

  async addQuestion(userId: string, id: string, text: string): Promise<MessageDto> {
    const message: MessageDto = { id: randomUUID(), kind: "question", text };
    this.own(userId, id)?.messages.push(message);
    return message;
  }

  async saveAnswer(userId: string, id: string, result: AskResult, searchedCount: number): Promise<MessageDto> {
    const message: MessageDto =
      result.kind === "not_found"
        ? { id: randomUUID(), kind: "not_found", searchedCount }
        : result.kind === "reply"
          ? { id: randomUUID(), kind: "reply", text: result.text }
          : {
            id: randomUUID(),
            kind: "answer",
            text: result.text,
            citations: result.citations.map((p) => ({
              n: p.n,
              documentId: p.documentId,
              documentName: p.documentName,
              version: p.version,
              heading: p.heading,
              pageStart: p.pageStart,
              pageEnd: p.pageEnd,
              excerpt: p.content,
            })),
          };
    this.own(userId, id)?.messages.push(message);
    return message;
  }
}

/** An Asker whose behaviour each test sets; it records what it was asked. */
export class FakeAsker {
  readonly calls: AskInput[] = [];
  respond: (input: AskInput, callbacks: AskCallbacks) => Promise<AskResult> = async () => ({ kind: "not_found" });

  readonly ask: Asker = (input, callbacks) => {
    this.calls.push(input);
    return this.respond(input, callbacks);
  };
}

/** Same rules as the Postgres usage repository: a rolling 24-hour window per user and kind. */
export class MemoryUsage implements UsageRepository {
  readonly events: { id: string; userId: string; kind: UsageKind; at: Date }[] = [];
  /** Tests move the clock forward to check when limits reset. */
  now = () => new Date();

  constructor(private readonly documents: MemoryDocuments) {}

  private inWindow(userId: string, kind: UsageKind) {
    const since = this.now().getTime() - USAGE_WINDOW_MS;
    return this.events.filter((e) => e.userId === userId && e.kind === kind && e.at.getTime() > since);
  }

  async claim(userId: string, kind: UsageKind, limit: number): Promise<Claim> {
    const used = this.inWindow(userId, kind);
    if (used.length >= limit) {
      const oldest = Math.min(...used.map((e) => e.at.getTime()));
      return { allowed: false, retryAt: new Date(oldest + USAGE_WINDOW_MS) };
    }
    const id = randomUUID();
    this.events.push({ id, userId, kind, at: this.now() });
    return { allowed: true, id };
  }

  async refund(userId: string, id: string) {
    const i = this.events.findIndex((e) => e.id === id && e.userId === userId);
    if (i >= 0) this.events.splice(i, 1);
  }

  async documentCount(userId: string) {
    return (await this.documents.list(userId)).length;
  }

  async summary(userId: string): Promise<UsageSummary> {
    const window = (kind: UsageKind) => {
      const used = this.inWindow(userId, kind);
      const oldest = used.length > 0 ? Math.min(...used.map((e) => e.at.getTime())) : null;
      return { used: used.length, resetsAt: oldest === null ? null : new Date(oldest + USAGE_WINDOW_MS) };
    };
    return { documents: await this.documentCount(userId), uploads: window("upload"), questions: window("question") };
  }
}
