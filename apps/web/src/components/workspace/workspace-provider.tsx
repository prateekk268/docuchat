"use client";

import {
  createContext,
  use,
  useEffect,
  useLayoutEffect,
  useReducer,
  useRef,
  useState,
  type Dispatch,
  type ReactNode,
} from "react";

import { demoConversations, demoDocuments } from "@/lib/workspace/demo-data";
import { workspaceReducer, type WorkspaceAction, type WorkspaceState } from "@/lib/workspace/reducer";
import type { WorkspaceDocument } from "@/lib/workspace/types";
import { useAccount, type Account } from "@/lib/workspace/use-account";

import { DeleteDocumentDialog, UploadDialog, type UploadTarget } from "./dialogs";

/** How long a demo "upload" spends processing before it's ready. */
const DEMO_PROCESSING_MS = 2500;

type WorkspaceContextValue = {
  state: WorkspaceState;
  dispatch: Dispatch<WorkspaceAction>;
  account: Account | null;
  signingOut: boolean;
  signOut: () => void;
  startUpload: (target: UploadTarget) => void;
  confirmDelete: (document: WorkspaceDocument) => void;
};

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

export function useWorkspace(): WorkspaceContextValue {
  const value = use(WorkspaceContext);
  if (!value) throw new Error("useWorkspace must be used inside <WorkspaceProvider>");
  return value;
}

function initialState(): WorkspaceState {
  return {
    documents: demoDocuments,
    conversations: demoConversations,
    activeConversationId: demoConversations[0]?.id ?? null,
    newChatScope: { kind: "all" },
    inspectedCitation: null,
  };
}

/**
 * Holds the workspace for every /dashboard page, so switching between the chat
 * and the documents page keeps chats, documents and uploads in progress.
 */
export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [state, dispatch] = useReducer(workspaceReducer, undefined, initialState);
  const { account, signingOut, signOut } = useAccount();
  const [deleting, setDeleting] = useState<WorkspaceDocument | null>(null);
  const [uploading, setUploading] = useState<UploadTarget | null>(null);
  const timers = useRef<number[]>([]);

  // Close dialogs when Next.js hides the dashboard; keep the chats and documents.
  useLayoutEffect(() => {
    return () => {
      setDeleting(null);
      setUploading(null);
    };
  }, []);

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach((timer) => window.clearTimeout(timer));
  }, []);

  function handleFile(target: UploadTarget, file: File) {
    const id = target.kind === "new" ? `doc-${crypto.randomUUID()}` : target.document.id;
    const previousSummary = target.kind === "version" ? target.document.summary : null;

    dispatch(target.kind === "new" ? { type: "add_document", id, name: file.name } : { type: "upload_new_version", id });
    setUploading(null);

    // Demo only: pretend processing takes a moment, then mark it ready.
    const timer = window.setTimeout(() => {
      dispatch({
        type: "processing_finished",
        id,
        pageCount: Math.max(1, Math.round(file.size / 60_000)),
        summary:
          previousSummary ?? "Demo mode: a real summary appears here once document processing is connected.",
      });
    }, DEMO_PROCESSING_MS);
    timers.current.push(timer);
  }

  const value: WorkspaceContextValue = {
    state,
    dispatch,
    account,
    signingOut,
    signOut,
    startUpload: setUploading,
    confirmDelete: setDeleting,
  };

  return (
    <WorkspaceContext value={value}>
      {children}
      <DeleteDocumentDialog
        document={deleting}
        onCancel={() => setDeleting(null)}
        onConfirm={(id) => {
          dispatch({ type: "delete_document", id });
          setDeleting(null);
        }}
      />
      <UploadDialog target={uploading} onCancel={() => setUploading(null)} onFile={handleFile} />
    </WorkspaceContext>
  );
}
