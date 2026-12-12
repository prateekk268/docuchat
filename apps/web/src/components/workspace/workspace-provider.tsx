"use client";

import { useRouter } from "next/navigation";
import {
  createContext,
  use,
  useCallback,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
} from "react";

import { askQuestion, listConversations, type AskScope } from "@/lib/api/chats";
import { ApiError } from "@/lib/api/client";
import { deleteDocument, listDocuments, uploadDocument } from "@/lib/api/documents";
import { listenToDocumentEvents, type DocumentEvent } from "@/lib/api/events";
import { getUsage, type UsageDto } from "@/lib/api/usage";
import { toChatMessage, toConversation, toWorkspaceDocument } from "@/lib/workspace/from-api";
import {
  activeConversation,
  askBlocker,
  isAnswering,
  workspaceReducer,
  type WorkspaceAction,
  type WorkspaceState,
} from "@/lib/workspace/reducer";
import type { AssistantMessage, WorkspaceDocument } from "@/lib/workspace/types";
import { useAccount, type Account } from "@/lib/workspace/use-account";

import { DeleteDocumentDialog, UploadDialog, type UploadTarget } from "./dialogs";
import { CHAT_PATH } from "./sidebar";
import { Toaster, type Toast } from "./toaster";

export type LoadState = "loading" | "ready" | "error";

type WorkspaceContextValue = {
  state: WorkspaceState;
  dispatch: Dispatch<WorkspaceAction>;
  account: Account | null;
  signingOut: boolean;
  signOut: () => void;
  /** Whether the document list has loaded from the API. */
  loadState: LoadState;
  reloadDocuments: () => void;
  /** The user's limits and what's used of them; null until loaded. */
  usage: UsageDto | null;
  /** Asks in the open chat (or starts one) and streams the answer into it. */
  ask: (question: string) => void;
  startUpload: (target: UploadTarget) => void;
  confirmDelete: (document: WorkspaceDocument) => void;
};

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function useWorkspace(): WorkspaceContextValue {
  const value = use(WorkspaceContext);
  if (!value) throw new Error("useWorkspace must be used inside <WorkspaceProvider>");
  return value;
}

const initialState: WorkspaceState = {
  documents: [],
  conversations: [],
  activeConversationId: null,
  newChatScope: { kind: "all" },
  inspectedCitation: null,
};

function errorMessage(err: unknown): string {
  return err instanceof ApiError ? err.message : "Something went wrong. Try again.";
}

/**
 * Holds the workspace for every /dashboard page. Documents come from the API and stay
 * live through the user's event stream (GET /events). Chats are saved by the API;
 * answers stream in from POST /conversations/:id/messages.
 */
export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const [state, dispatch] = useReducer(workspaceReducer, initialState);
  const { account, signingOut, signOut } = useAccount();
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [deleting, setDeleting] = useState<WorkspaceDocument | null>(null);
  const [uploading, setUploading] = useState<UploadTarget | null>(null);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [usage, setUsage] = useState<UsageDto | null>(null);
  const documentsRef = useRef<WorkspaceDocument[]>([]);
  const stateRef = useRef(state);

  useEffect(() => {
    documentsRef.current = state.documents;
    stateRef.current = state;
  }, [state]);

  // Close dialogs and notices when Next.js hides the dashboard; keep chats and documents.
  useLayoutEffect(() => {
    return () => {
      setDeleting(null);
      setUploading(null);
      setToasts([]);
    };
  }, []);

  const notify = useCallback((toast: Omit<Toast, "id">) => {
    setToasts((current) => [...current.slice(-3), { ...toast, id: crypto.randomUUID() }]);
  }, []);
  const dismiss = useCallback((id: string) => setToasts((current) => current.filter((t) => t.id !== id)), []);

  const askAbout = useCallback(
    (documentId: string) => {
      dispatch({ type: "new_chat", documentId });
      router.push(CHAT_PATH);
    },
    [router],
  );

  // Usage is informational; the API enforces the limits, so a failed refresh is ignored.
  const refreshUsage = useCallback(() => {
    getUsage().then(setUsage, () => undefined);
  }, []);

  // When a used-up limit resets, check again so the page doesn't stay blocked.
  useEffect(() => {
    if (!usage) return;
    const resets = [usage.questions, usage.uploads]
      .filter((w) => w.used >= w.limit && w.resetsAt !== null)
      .map((w) => Date.parse(w.resetsAt!));
    if (resets.length === 0) return;
    const timer = setTimeout(refreshUsage, Math.max(1000, Math.min(...resets) - Date.now() + 1000));
    return () => clearTimeout(timer);
  }, [usage, refreshUsage]);

  const reloadDocuments = useCallback(async () => {
    try {
      const documents = await listDocuments();
      dispatch({ type: "documents_loaded", documents: documents.map(toWorkspaceDocument) });
      setLoadState("ready");
    } catch {
      setLoadState((current) => (current === "ready" ? current : "error"));
    }
  }, []);

  const onEvent = useCallback(
    (event: DocumentEvent) => {
      if (event.type === "resync") return void reloadDocuments();
      if (event.type === "document.deleted") return dispatch({ type: "delete_document", id: event.documentId });

      const next = toWorkspaceDocument(event.document);
      const previous = documentsRef.current.find((d) => d.id === next.id);
      dispatch({ type: "document_upserted", document: next });

      const changed = previous?.status !== next.status || previous.version !== next.version;
      if (changed && next.status === "ready") {
        notify({
          tone: "success",
          title: `${next.name} is ready`,
          body: "You can ask questions about it now.",
          action: { label: "Ask about it", onClick: () => askAbout(next.id) },
        });
      } else if (changed && next.status === "failed") {
        notify({ tone: "error", title: `${next.name} couldn't be processed`, body: next.failureReason ?? undefined });
      }
    },
    [askAbout, notify, reloadDocuments],
  );

  // Load the list, then keep it live. When the stream reconnects, reload in case events were missed.
  useEffect(() => {
    const controller = new AbortController();
    let opened = false;
    listDocuments().then(
      (documents) => {
        dispatch({ type: "documents_loaded", documents: documents.map(toWorkspaceDocument) });
        setLoadState("ready");
      },
      () => setLoadState((current) => (current === "ready" ? current : "error")),
    );
    listConversations().then(
      (conversations) => dispatch({ type: "conversations_loaded", conversations: conversations.map(toConversation) }),
      () => notify({ tone: "error", title: "Couldn't load your chats", body: "Reload the page to try again." }),
    );
    refreshUsage();
    void listenToDocumentEvents(controller.signal, {
      onOpen: () => {
        if (opened) void reloadDocuments();
        opened = true;
      },
      onEvent,
    });
    return () => controller.abort();
  }, [reloadDocuments, onEvent, notify, refreshUsage]);

  const ask = useCallback((question: string) => {
    const current = stateRef.current;
    const conversation = activeConversation(current);
    const scope = conversation?.scope ?? current.newChatScope;
    if (!question.trim() || askBlocker(current, scope) || isAnswering(conversation)) return;
    // A blocked scope (deleted document) never gets here, so documentId is set.
    if (scope.kind === "document" && scope.documentId === null) return;

    const conversationId = conversation?.id ?? crypto.randomUUID();
    const messageId = crypto.randomUUID();
    dispatch({ type: "ask", question, ids: { conversation: conversationId, user: crypto.randomUUID(), assistant: messageId } });

    const askScope: AskScope =
      scope.kind === "document" && scope.documentId !== null ? { kind: "document", documentId: scope.documentId } : { kind: "all" };
    const target = { conversationId, messageId };
    askQuestion(conversationId, question.trim(), askScope, (event) => {
      switch (event.type) {
        case "stage":
          return dispatch({ type: "answer_stage", ...target, stage: event.stage });
        case "delta":
          return dispatch({ type: "answer_delta", ...target, text: event.text });
        case "done":
          refreshUsage();
          return dispatch({
            type: "answer_finished",
            ...target,
            message: { ...(toChatMessage(event.message, scope) as AssistantMessage), id: messageId },
          });
        case "error":
          refreshUsage();
          return dispatch({ type: "answer_failed", ...target, error: event.error });
      }
    }).catch((err: unknown) => {
      refreshUsage();
      dispatch({ type: "answer_failed", ...target, error: errorMessage(err) });
    });
  }, [refreshUsage]);

  async function upload(target: UploadTarget, file: File, onProgress: (percent: number) => void, signal: AbortSignal) {
    let dto;
    try {
      dto = await uploadDocument(file, {
        ...(target.kind === "version" && { documentId: target.document.id }),
        onProgress,
        signal,
      });
    } finally {
      refreshUsage();
    }
    dispatch({ type: "document_upserted", document: toWorkspaceDocument(dto) });
    setUploading(null);
    notify({
      tone: "info",
      title: `Uploaded ${dto.name}`,
      body: "Processing it now. You'll see a notice here when it's ready.",
    });
  }

  async function remove(document: WorkspaceDocument) {
    setDeleting(null);
    // Gone from the screen at once, answers built on it included.
    dispatch({ type: "delete_document", id: document.id });
    try {
      await deleteDocument(document.id);
      refreshUsage();
    } catch (err) {
      notify({ tone: "error", title: `Couldn't delete ${document.name}`, body: errorMessage(err) });
      void reloadDocuments();
    }
  }

  const value: WorkspaceContextValue = {
    state,
    dispatch,
    account,
    signingOut,
    signOut,
    loadState,
    reloadDocuments: () => void reloadDocuments(),
    usage,
    ask,
    startUpload: setUploading,
    confirmDelete: setDeleting,
  };

  return (
    <WorkspaceContext value={value}>
      {children}
      <DeleteDocumentDialog
        document={deleting}
        onCancel={() => setDeleting(null)}
        onConfirm={() => deleting && void remove(deleting)}
      />
      <UploadDialog target={uploading} onCancel={() => setUploading(null)} onUpload={upload} />
      <Toaster toasts={toasts} onDismiss={dismiss} />
    </WorkspaceContext>
  );
}
