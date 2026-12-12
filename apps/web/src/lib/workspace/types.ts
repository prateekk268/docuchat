/** Shapes the dashboard renders. Documents and chats are mapped from the API (see from-api.ts). */

export type DocumentStatus = "ready" | "processing" | "failed";

/** Where a processing document is in the pipeline. */
export type ProcessingStage = "queued" | "parsing" | "chunking" | "embedding";

export type WorkspaceDocument = {
  id: string;
  name: string;
  /** The active version. Only this version is ever used for answers. */
  version: number;
  status: DocumentStatus;
  /** Set while processing. */
  stage: ProcessingStage | null;
  /** 0–100 across all stages. */
  progress: number;
  pageCount: number | null;
  /** Short plain-language summary, so users know what's in files others wrote. */
  summary: string | null;
  failureReason: string | null;
};

export type ExtractedTable = {
  caption?: string;
  columns: string[];
  rows: string[][];
};

export type Citation = {
  /** Unique across all answers. */
  id: string;
  documentId: string;
  documentName: string;
  /** The document version the passage was taken from. */
  version: number;
  /** Heading path at the start of the passage, e.g. "Termination > Fees". */
  heading: string | null;
  /** Null for formats without pages (Word, Markdown, plain text). */
  pageStart: number | null;
  pageEnd: number | null;
  /** The passage, quoted exactly as it appears in the document. */
  excerpt: string;
  table?: ExtractedTable;
};

/** Where an answer being written is: searching, then reading passages, then writing. */
export type AnswerStage = "searching" | "reading" | "writing";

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
  /** A friendly reply to conversation ("Hi!"); nothing from the documents, so no sources. */
  | { id: string; role: "assistant"; kind: "reply"; text: string }
  /** Being answered: the current stage, and the text written so far (unchecked). */
  | { id: string; role: "assistant"; kind: "pending"; stage: AnswerStage | null; text: string }
  /** The question couldn't be answered (network, server or model error). */
  | { id: string; role: "assistant"; kind: "error"; error: string };

export type ChatMessage = UserMessage | AssistantMessage;

/**
 * Which documents a chat answers from. Chosen when the chat starts and fixed after the
 * first question, so answers in one chat never mix different sets of documents.
 * A one-document chat follows that document's current version.
 */
export type ChatScope =
  | { kind: "all" }
  /**
   * `documentName` is kept so the chat can still say which document was deleted.
   * `documentId` is null once the server has deleted the document.
   */
  | { kind: "document"; documentId: string | null; documentName: string };

export type Conversation = {
  id: string;
  title: string;
  scope: ChatScope;
  messages: ChatMessage[];
};
