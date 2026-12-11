import { demoPrompts } from "./demo-data";
import type { AssistantMessage, ChatScope, Citation, Conversation, WorkspaceDocument } from "./types";

export type WorkspaceState = {
  documents: WorkspaceDocument[];
  conversations: Conversation[];
  /** `null` means a new, empty chat. */
  activeConversationId: string | null;
  /** Scope of the new chat; it becomes the chat's fixed scope on the first question. */
  newChatScope: ChatScope;
  /** The source shown in the side panel; `null` means the panel is closed. */
  inspectedCitation: Citation | null;
};

export type WorkspaceAction =
  | { type: "delete_document"; id: string }
  | { type: "upload_new_version"; id: string }
  | { type: "add_document"; id: string; name: string }
  | { type: "processing_finished"; id: string; pageCount: number; summary: string }
  /** Starts an empty chat, over one document when `documentId` is given. */
  | { type: "new_chat"; documentId?: string }
  /** Changes the scope of the empty new chat. `null` means all documents. */
  | { type: "set_new_chat_scope"; documentId: string | null }
  | { type: "open_conversation"; id: string }
  | {
      type: "ask";
      question: string;
      ids: { conversation: string; user: string; assistant: string };
    }
  | { type: "inspect_citation"; citation: Citation }
  | { type: "close_inspector" };

export const ALL_DOCUMENTS: ChatScope = { kind: "all" };

export function activeConversation(state: WorkspaceState): Conversation | null {
  return state.conversations.find((c) => c.id === state.activeConversationId) ?? null;
}

/** The scope of the chat on screen: the open conversation's, or the new chat's. */
export function chatScope(state: WorkspaceState): ChatScope {
  return activeConversation(state)?.scope ?? state.newChatScope;
}

/**
 * The single definition of which documents an answer may come from: ready documents
 * at their current version, limited to the chat's document when it has one.
 */
export function searchableDocuments(
  state: WorkspaceState,
  scope: ChatScope = chatScope(state),
): WorkspaceDocument[] {
  return state.documents.filter(
    (doc) => doc.status === "ready" && (scope.kind === "all" || doc.id === scope.documentId),
  );
}

/** Why a question can't be asked in this scope right now, or `null` if it can. */
export type AskBlocker = "no_documents" | "processing" | "failed" | "deleted";

export function askBlocker(state: WorkspaceState, scope: ChatScope = chatScope(state)): AskBlocker | null {
  if (scope.kind === "all") {
    return searchableDocuments(state, scope).length > 0 ? null : "no_documents";
  }
  const doc = state.documents.find((d) => d.id === scope.documentId);
  if (!doc) return "deleted";
  if (doc.status === "processing") return "processing";
  if (doc.status === "failed") return "failed";
  return null;
}

function scopeFor(state: WorkspaceState, documentId: string | null | undefined): ChatScope {
  const doc = documentId ? state.documents.find((d) => d.id === documentId) : undefined;
  return doc ? { kind: "document", documentId: doc.id, documentName: doc.name } : ALL_DOCUMENTS;
}

export function workspaceReducer(state: WorkspaceState, action: WorkspaceAction): WorkspaceState {
  switch (action.type) {
    case "delete_document":
      return {
        ...state,
        documents: state.documents.filter((d) => d.id !== action.id),
        // Anything taken from a deleted document goes too, including past answers.
        // Chats limited to it keep their scope, so they can say the document was deleted.
        conversations: state.conversations.map((conversation) => ({
          ...conversation,
          messages: conversation.messages.map((message) =>
            message.role === "assistant" &&
            message.kind === "answer" &&
            message.citations.some((c) => c.documentId === action.id)
              ? { id: message.id, role: "assistant", kind: "removed" }
              : message,
          ),
        })),
        newChatScope:
          state.newChatScope.kind === "document" && state.newChatScope.documentId === action.id
            ? ALL_DOCUMENTS
            : state.newChatScope,
        inspectedCitation:
          state.inspectedCitation?.documentId === action.id ? null : state.inspectedCitation,
      };

    case "upload_new_version":
      // The old version stops being searchable immediately, not when the new one is ready.
      return {
        ...state,
        documents: state.documents.map((d) =>
          d.id === action.id
            ? { ...d, version: d.version + 1, status: "processing", pageCount: null, summary: null }
            : d,
        ),
      };

    case "add_document":
      return {
        ...state,
        documents: [
          {
            id: action.id,
            name: action.name,
            version: 1,
            status: "processing",
            pageCount: null,
            summary: null,
          },
          ...state.documents,
        ],
      };

    case "processing_finished":
      return {
        ...state,
        documents: state.documents.map((d) =>
          d.id === action.id && d.status === "processing"
            ? { ...d, status: "ready", pageCount: action.pageCount, summary: action.summary }
            : d,
        ),
      };

    case "new_chat":
      return {
        ...state,
        activeConversationId: null,
        newChatScope: scopeFor(state, action.documentId),
        inspectedCitation: null,
      };

    case "set_new_chat_scope":
      // A chat's scope is fixed once it has a question.
      if (state.activeConversationId !== null) return state;
      return { ...state, newChatScope: scopeFor(state, action.documentId) };

    case "open_conversation":
      return { ...state, activeConversationId: action.id, inspectedCitation: null };

    case "ask": {
      const question = action.question.trim();
      if (!question) return state;

      const current = activeConversation(state);
      const scope = current?.scope ?? state.newChatScope;
      if (askBlocker(state, scope)) return state;

      const reply = demoReply(state, scope, question, action.ids.assistant);
      const userMessage = { id: action.ids.user, role: "user", text: question } as const;

      const conversations = current
        ? state.conversations.map((c) =>
            c.id === current.id ? { ...c, messages: [...c.messages, userMessage, reply] } : c,
          )
        : [
            { id: action.ids.conversation, title: titleFrom(question), scope, messages: [userMessage, reply] },
            ...state.conversations,
          ];

      return {
        ...state,
        conversations,
        activeConversationId: current?.id ?? action.ids.conversation,
        newChatScope: current ? state.newChatScope : ALL_DOCUMENTS,
      };
    }

    case "inspect_citation":
      return { ...state, inspectedCitation: action.citation };

    case "close_inspector":
      return state.inspectedCitation === null ? state : { ...state, inspectedCitation: null };
  }
}

function normalise(text: string): string {
  return text.trim().toLowerCase().replace(/[?.!\s]+$/, "");
}

function titleFrom(question: string): string {
  return question.length > 48 ? `${question.slice(0, 47).trimEnd()}…` : question;
}

/**
 * Demo stand-in for retrieval + generation. It follows the real rules: answer only
 * from the chat's ready documents at their current version; otherwise say it wasn't found.
 */
function demoReply(state: WorkspaceState, scope: ChatScope, question: string, id: string): AssistantMessage {
  const searchable = searchableDocuments(state, scope);
  const prompt = demoPrompts.find((p) => normalise(p.question) === normalise(question));
  const notFound: AssistantMessage = {
    id,
    role: "assistant",
    kind: "not_found",
    searchedCount: searchable.length,
    ...(scope.kind === "document" && { documentName: scope.documentName }),
  };

  if (!prompt) {
    return { id, role: "assistant", kind: "demo_notice", reason: "unknown_question" };
  }
  if (!prompt.answer) return notFound;

  const sources = prompt.answer.citations.map((c) => ({
    citation: c,
    doc: searchable.find((d) => d.id === c.documentId),
  }));
  if (sources.some((s) => !s.doc)) return notFound;
  if (sources.some((s) => s.doc?.version !== s.citation.version)) {
    return { id, role: "assistant", kind: "demo_notice", reason: "document_changed" };
  }
  return { ...prompt.answer, id };
}
