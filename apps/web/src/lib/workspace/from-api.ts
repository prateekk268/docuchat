import type { ConversationDto, MessageDto } from "@/lib/api/chats";
import type { DocumentDto } from "@/lib/api/documents";

import type { AnswerPart, ChatMessage, ChatScope, Citation, Conversation, WorkspaceDocument } from "./types";

export function toWorkspaceDocument(dto: DocumentDto): WorkspaceDocument {
  const base = {
    id: dto.id,
    name: dto.name,
    version: dto.version,
    progress: dto.progress,
    pageCount: dto.pageCount,
    summary: null,
    failureReason: dto.failureReason,
  };
  switch (dto.status) {
    case "ready":
    case "failed":
      return { ...base, status: dto.status, stage: null };
    default:
      return { ...base, status: "processing", stage: dto.status };
  }
}

/** Splits answer text into plain text, **bold** spans and [n] citation markers. */
export function parseAnswer(text: string): AnswerPart[] {
  const parts: AnswerPart[] = [];
  for (const piece of text.split(/(\*\*[^*\n]+\*\*|\[\d+\])/g)) {
    if (!piece) continue;
    const bold = piece.match(/^\*\*([^*\n]+)\*\*$/);
    const cite = piece.match(/^\[(\d+)\]$/);
    if (bold?.[1]) parts.push({ bold: bold[1] });
    else if (cite?.[1]) parts.push({ cite: Number(cite[1]) });
    else parts.push(piece);
  }
  return parts;
}

/** A citation's page or page range, e.g. "p. 4" or "pp. 4–5"; null when the format has no pages. */
export function pagesLabel(citation: Pick<Citation, "pageStart" | "pageEnd">): string | null {
  const { pageStart, pageEnd } = citation;
  if (pageStart === null) return null;
  return pageEnd !== null && pageEnd !== pageStart ? `pp. ${pageStart}–${pageEnd}` : `p. ${pageStart}`;
}

export function toChatMessage(dto: MessageDto, scope: ChatScope): ChatMessage {
  switch (dto.kind) {
    case "question":
      return { id: dto.id, role: "user", text: dto.text };
    case "answer":
      return {
        id: dto.id,
        role: "assistant",
        kind: "answer",
        parts: parseAnswer(dto.text),
        citations: [...dto.citations]
          .sort((a, b) => a.n - b.n)
          .map((c) => ({
            id: `${dto.id}:${c.n}`,
            documentId: c.documentId,
            documentName: c.documentName,
            version: c.version,
            heading: c.heading,
            pageStart: c.pageStart,
            pageEnd: c.pageEnd,
            excerpt: c.excerpt,
          })),
      };
    case "not_found":
      return {
        id: dto.id,
        role: "assistant",
        kind: "not_found",
        searchedCount: dto.searchedCount,
        ...(scope.kind === "document" && { documentName: scope.documentName }),
      };
    case "removed":
      return { id: dto.id, role: "assistant", kind: "removed" };
    case "reply":
      return { id: dto.id, role: "assistant", kind: "reply", text: dto.text };
  }
}

export function toConversation(dto: ConversationDto): Conversation {
  return {
    id: dto.id,
    title: dto.title,
    scope: dto.scope,
    messages: dto.messages.map((m) => toChatMessage(m, dto.scope)),
  };
}
