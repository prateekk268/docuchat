import type { AnswerStage, AssistantMessage, ChatScope, Citation, Conversation, WorkspaceDocument } from "./types";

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
  /** The full list from the server (first load, or after the event stream reconnects). */
  | { type: "documents_loaded"; documents: WorkspaceDocument[] }
  /** A new document or a change to one, from an upload response or the event stream. */
  | { type: "document_upserted"; document: WorkspaceDocument }
  | { type: "delete_document"; id: string }
  /** Saved chats from the server (first load). Chats with an answer in progress are kept. */
  | { type: "conversations_loaded"; conversations: Conversation[] }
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
  /** Progress of the answer being written into the pending message `messageId`. */
  | { type: "answer_stage"; conversationId: string; messageId: string; stage: AnswerStage }
  | { type: "answer_delta"; conversationId: string; messageId: string; text: string }
  /** The checked answer (or not found) replaces the pending message. */
  | { type: "answer_finished"; conversationId: string; messageId: string; message: AssistantMessage }
  | { type: "answer_failed"; conversationId: string; messageId: string; error: string }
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

/** Whether the chat is waiting for an answer; one question at a time per chat. */
export function isAnswering(conversation: Conversation | null): boolean {
  return conversation?.messages.some((m) => m.role === "assistant" && m.kind === "pending") ?? false;
}

/** Applies `update` to one message of one conversation. */
function updateMessage(
  state: WorkspaceState,
  conversationId: string,
  messageId: string,
  update: (message: AssistantMessage) => AssistantMessage,
): WorkspaceState {
  return {
    ...state,
    conversations: state.conversations.map((c) =>
      c.id !== conversationId
        ? c
        : {
            ...c,
            messages: c.messages.map((m) => (m.id === messageId && m.role === "assistant" ? update(m) : m)),
          },
    ),
  };
}

function scopeFor(state: WorkspaceState, documentId: string | null | undefined): ChatScope {
  const doc = documentId ? state.documents.find((d) => d.id === documentId) : undefined;
  return doc ? { kind: "document", documentId: doc.id, documentName: doc.name } : ALL_DOCUMENTS;
}

export function workspaceReducer(state: WorkspaceState, action: WorkspaceAction): WorkspaceState {
  switch (action.type) {
    case "documents_loaded": {
      const loaded = { ...state, documents: action.documents };
      // Documents deleted elsewhere (another tab, a missed event) go with everything built on them.
      const gone = state.documents.filter((d) => !action.documents.some((n) => n.id === d.id));
      return gone.reduce((next, doc) => workspaceReducer(next, { type: "delete_document", id: doc.id }), loaded);
    }

    case "document_upserted": {
      const exists = state.documents.some((d) => d.id === action.document.id);
      return {
        ...state,
        documents: exists
          ? state.documents.map((d) => (d.id === action.document.id ? action.document : d))
          : [action.document, ...state.documents],
      };
    }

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

    case "conversations_loaded": {
      const loadedIds = new Set(action.conversations.map((c) => c.id));
      const inProgress = state.conversations.filter((c) => isAnswering(c) && !loadedIds.has(c.id));
      return { ...state, conversations: [...inProgress, ...action.conversations] };
    }

    case "answer_stage":
      return updateMessage(state, action.conversationId, action.messageId, (m) =>
        m.kind === "pending" ? { ...m, stage: action.stage } : m,
      );

    case "answer_delta":
      return updateMessage(state, action.conversationId, action.messageId, (m) =>
        m.kind === "pending" ? { ...m, stage: "writing", text: m.text + action.text } : m,
      );

    case "answer_finished":
      return updateMessage(state, action.conversationId, action.messageId, (m) =>
        m.kind === "pending" ? action.message : m,
      );

    case "answer_failed":
      return updateMessage(state, action.conversationId, action.messageId, (m) =>
        m.kind === "pending" ? { id: m.id, role: "assistant", kind: "error", error: action.error } : m,
      );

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
      if (askBlocker(state, scope) || isAnswering(current)) return state;

      const reply: AssistantMessage = { id: action.ids.assistant, role: "assistant", kind: "pending", stage: null, text: "" };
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

/** Same rule as the API, so the title doesn't change when chats reload. */
function titleFrom(question: string): string {
  const oneLine = question.replace(/\s+/g, " ").trim();
  return oneLine.length > 60 ? `${oneLine.slice(0, 59).trimEnd()}…` : oneLine;
}
