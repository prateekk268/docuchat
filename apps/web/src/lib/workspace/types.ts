/**
 * Shapes the dashboard renders. The demo data uses them today; the API responses
 * will be mapped onto them when documents and chat are real.
 */

export type DocumentStatus = "ready" | "processing" | "failed";

export type WorkspaceDocument = {
  id: string;
  name: string;
  /** The active version. Only this version is ever used for answers. */
  version: number;
  status: DocumentStatus;
  pageCount: number | null;
  /** Short plain-language summary, so users know what's in files others wrote. */
  summary: string | null;
  failureReason?: string;
};

export type ExtractedTable = {
  caption?: string;
  columns: string[];
  rows: string[][];
};

export type Citation = {
  id: string;
  documentId: string;
  documentName: string;
  /** The document version the passage was taken from. */
  version: number;
  page: number;
  /** The passage, quoted exactly as it appears in the document. */
  excerpt: string;
  table?: ExtractedTable;
};

/** Answer text: plain strings, bold spans, and citation markers (1-based). */
export type AnswerPart = string | { bold: string } | { cite: number };

export type UserMessage = { id: string; role: "user"; text: string };

export type AssistantMessage =
  | {
      id: string;
      role: "assistant";
      kind: "answer";
      parts: AnswerPart[];
      table?: ExtractedTable;
      citations: Citation[];
    }
  | {
      id: string;
      role: "assistant";
      kind: "not_found";
      searchedCount: number;
      /** Set when the chat is limited to one document. */
      documentName?: string;
    }
  /** Replaces an answer whose source document was deleted. */
  | { id: string; role: "assistant"; kind: "removed" }
  | {
      id: string;
      role: "assistant";
      kind: "demo_notice";
      reason: "unknown_question" | "document_changed";
    };

export type ChatMessage = UserMessage | AssistantMessage;

/**
 * Which documents a chat answers from. Chosen when the chat starts and fixed after the
 * first question, so answers in one chat never mix different sets of documents.
 * A one-document chat follows that document's current version.
 */
export type ChatScope =
  | { kind: "all" }
  /** `documentName` is kept so the chat can still say which document was deleted. */
  | { kind: "document"; documentId: string; documentName: string };

export type Conversation = {
  id: string;
  title: string;
  scope: ChatScope;
  messages: ChatMessage[];
};
