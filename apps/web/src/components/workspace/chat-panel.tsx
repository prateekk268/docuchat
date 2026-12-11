"use client";

import { FileText, Loader2, SendHorizontal, Sparkles } from "lucide-react";
import Link from "next/link";
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";

import { demoPromptsFor } from "@/lib/workspace/demo-data";
import {
  activeConversation,
  askBlocker,
  chatScope,
  searchableDocuments,
  type AskBlocker,
} from "@/lib/workspace/reducer";
import type { ChatScope, WorkspaceDocument } from "@/lib/workspace/types";

import { Message } from "./message";
import { DOCUMENTS_PATH } from "./sidebar";
import { SourcePanel } from "./source-panel";
import { useWorkspace } from "./workspace-provider";

/**
 * The chat page. A chat searches all ready documents, or one document if it was
 * started that way. The scope is picked on an empty chat and fixed after that.
 */
export function ChatPanel() {
  const { state, dispatch } = useWorkspace();
  const [draft, setDraft] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);

  const conversation = activeConversation(state);
  const scope = chatScope(state);
  const readyCount = searchableDocuments(state).length;
  const processingCount = state.documents.filter((d) => d.status === "processing").length;
  const blocker = askBlocker(state);
  const canAsk = blocker === null;
  const messageCount = conversation?.messages.length ?? 0;
  const source = state.inspectedCitation;

  // Keep the latest message in view.
  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messageCount, conversation?.id]);

  // When Next.js hides this page, drop the half-typed question and close the source panel.
  useLayoutEffect(() => {
    return () => {
      setDraft("");
      dispatch({ type: "close_inspector" });
    };
  }, [dispatch]);

  function ask(question: string) {
    dispatch({
      type: "ask",
      question,
      ids: { conversation: crypto.randomUUID(), user: crypto.randomUUID(), assistant: crypto.randomUUID() },
    });
  }

  function submit(event?: FormEvent) {
    event?.preventDefault();
    const question = draft.trim();
    if (!question || !canAsk) return;
    ask(question);
    setDraft("");
  }

  function onKeyDown(event: KeyboardEvent<HTMLTextAreaElement>) {
    if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  }

  return (
    <div className="flex h-full">
      <div className="flex h-full min-w-0 flex-1 flex-col bg-white">
        <header className="flex items-center gap-3 border-b border-slate-200 px-4 py-3 sm:px-6">
          <div className="min-w-0 flex-1">
            <h1 className="truncate font-semibold text-slate-900">{conversation?.title ?? "New chat"}</h1>
            {scope.kind === "document" ? (
              <p className="mt-0.5 flex min-w-0 items-center gap-1.5 text-xs text-slate-500">
                <span className="inline-flex min-w-0 items-center gap-1 rounded-full border border-indigo-200 bg-indigo-50 px-2 py-0.5 font-medium text-indigo-800">
                  <FileText className="size-3 shrink-0" aria-hidden="true" />
                  <span className="truncate">{scope.documentName}</span>
                </span>
                <span className="shrink-0">only</span>
              </p>
            ) : (
              <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-slate-500">
                <span
                  className={`size-1.5 rounded-full ${canAsk ? "bg-emerald-500" : "bg-slate-300"}`}
                  aria-hidden="true"
                />
                {canAsk
                  ? `Answers from all ${readyCount} ready ${readyCount === 1 ? "document" : "documents"}`
                  : "No ready documents yet"}
                {processingCount > 0 && (
                  <span className="inline-flex items-center gap-1 text-amber-700">
                    · <Loader2 className="size-3 animate-spin" aria-hidden="true" />
                    {processingCount} processing
                  </span>
                )}
              </p>
            )}
          </div>
          <span className="hidden rounded-full border border-amber-200 bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800 sm:inline">
            Demo data
          </span>
        </header>

        <div ref={scrollRef} className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-3xl px-4 py-8 sm:px-6">
            {conversation && conversation.messages.length > 0 ? (
              <ol className="space-y-7" aria-label="Conversation">
                {conversation.messages.map((message) => (
                  <li key={message.id}>
                    <Message
                      message={message}
                      documents={state.documents}
                      activeCitationId={source?.id ?? null}
                      onCitation={(citation) => dispatch({ type: "inspect_citation", citation })}
                    />
                  </li>
                ))}
              </ol>
            ) : (
              <EmptyState scope={scope} blocker={blocker} onPick={ask} />
            )}
          </div>
        </div>

        <form onSubmit={submit} className="border-t border-slate-200 px-4 py-4 sm:px-6">
          <div className="mx-auto max-w-3xl">
            {!conversation && (
              <ScopePicker
                scope={scope}
                documents={state.documents}
                onChange={(documentId) => dispatch({ type: "set_new_chat_scope", documentId })}
              />
            )}
            {blocker && blocker !== "no_documents" && scope.kind === "document" && (
              <p
                role="status"
                className="mb-2 flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"
              >
                {blocker === "processing" && <Loader2 className="size-3.5 shrink-0 animate-spin" aria-hidden="true" />}
                {blockerText(blocker, scope.documentName)}
              </p>
            )}
            <label htmlFor="question" className="sr-only">
              Ask a question about your documents
            </label>
            <div className="flex items-end gap-2 rounded-xl border border-slate-300 bg-white p-2 shadow-sm focus-within:border-indigo-500 focus-within:ring-2 focus-within:ring-indigo-100">
              <textarea
                id="question"
                rows={1}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={onKeyDown}
                disabled={!canAsk}
                placeholder={
                  canAsk
                    ? scope.kind === "document"
                      ? `Ask about ${scope.documentName}…`
                      : "Ask a question about your documents…"
                    : blocker === "no_documents"
                      ? "Upload a document to start asking questions"
                      : blocker === "processing"
                        ? "Waiting for the document to be ready…"
                        : "This chat can't answer more questions"
                }
                className="max-h-40 min-h-9 flex-1 resize-none bg-transparent px-2 py-1.5 text-sm text-slate-900 outline-none placeholder:text-slate-400 disabled:cursor-not-allowed [field-sizing:content]"
              />
              <button
                type="submit"
                disabled={!canAsk || draft.trim() === ""}
                aria-label="Send question"
                className="rounded-lg bg-indigo-600 p-2 text-white transition-colors hover:bg-indigo-500 disabled:bg-slate-200 disabled:text-slate-400"
              >
                <SendHorizontal className="size-4" aria-hidden="true" />
              </button>
            </div>
            <p className="mt-2 flex justify-between gap-4 px-1 text-xs text-slate-400">
              <span>Every answer shows the document and page it came from.</span>
              <span className="hidden sm:inline">Enter to send · Shift+Enter for a new line</span>
            </p>
          </div>
        </form>
      </div>

      {source && (
        <>
          <div
            aria-hidden="true"
            onClick={() => dispatch({ type: "close_inspector" })}
            className="fixed inset-0 z-20 bg-slate-900/30 lg:hidden"
          />
          <aside
            aria-label="Source"
            className="fixed inset-y-0 right-0 z-30 w-full max-w-sm border-l border-slate-200 shadow-xl lg:static lg:w-96 lg:max-w-none lg:shadow-none"
          >
            <SourcePanel
              citation={source}
              documents={state.documents}
              onClose={() => dispatch({ type: "close_inspector" })}
            />
          </aside>
        </>
      )}
    </div>
  );
}

function blockerText(blocker: Exclude<AskBlocker, "no_documents">, name: string): string {
  switch (blocker) {
    case "processing":
      return `${name} is still processing. You can ask once it's ready.`;
    case "failed":
      return `${name} couldn't be read, so it can't be searched. Upload a new version to try again.`;
    case "deleted":
      return `${name} was deleted, so this chat can't answer more questions. Start a new chat to keep asking.`;
  }
}

/** On an empty chat: choose all documents or one. Hidden once the chat has a question. */
function ScopePicker({
  scope,
  documents,
  onChange,
}: {
  scope: ChatScope;
  documents: WorkspaceDocument[];
  onChange: (documentId: string | null) => void;
}) {
  const choices = documents.filter((d) => d.status !== "failed");
  return (
    <div className="mb-2 flex items-center gap-2 px-1 text-xs text-slate-600">
      <label htmlFor="chat-scope" className="font-medium">
        Search
      </label>
      <select
        id="chat-scope"
        value={scope.kind === "document" ? scope.documentId : ""}
        onChange={(event) => onChange(event.target.value || null)}
        className="max-w-full min-w-0 truncate rounded-md border border-slate-300 bg-white py-1 pr-7 pl-2 text-xs text-slate-800 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 focus:outline-none"
      >
        <option value="">All documents</option>
        {choices.map((doc) => (
          <option key={doc.id} value={doc.id}>
            {doc.name}
            {doc.status === "processing" ? " (processing)" : ""}
          </option>
        ))}
      </select>
    </div>
  );
}

function EmptyState({
  scope,
  blocker,
  onPick,
}: {
  scope: ChatScope;
  blocker: AskBlocker | null;
  onPick: (question: string) => void;
}) {
  if (blocker === "no_documents") {
    return (
      <div className="flex flex-col items-center pt-16 text-center">
        <span className="flex size-12 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
          <FileText className="size-6" aria-hidden="true" />
        </span>
        <h2 className="mt-4 text-xl font-semibold text-slate-900">No documents to search yet</h2>
        <p className="mt-2 max-w-md text-sm text-slate-600">
          Upload a document, and once it&apos;s ready you can ask questions about it here.
        </p>
        <Link
          href={DOCUMENTS_PATH}
          className="mt-6 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-indigo-500"
        >
          Go to Documents
        </Link>
      </div>
    );
  }

  const prompts = blocker ? [] : demoPromptsFor(scope);
  return (
    <div className="flex flex-col items-center pt-10 text-center">
      <span className="flex size-12 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600">
        {scope.kind === "document" ? (
          <FileText className="size-6" aria-hidden="true" />
        ) : (
          <Sparkles className="size-6" aria-hidden="true" />
        )}
      </span>
      <h2 className="mt-4 text-xl font-semibold break-all text-slate-900">
        {scope.kind === "document" ? `Ask about ${scope.documentName}` : "Ask anything about your documents"}
      </h2>
      <p className="mt-2 max-w-md text-sm text-slate-600">
        {scope.kind === "document"
          ? "This chat only uses this document, with the page and passage behind every answer. If the answer isn't in it, you'll be told so."
          : "Every answer comes only from your documents, with the page and passage it came from. If the answer isn't there, you'll be told so."}
      </p>
      {prompts.length > 0 && (
        <ul className="mt-8 grid w-full max-w-2xl gap-3 sm:grid-cols-2">
          {prompts.map((prompt) => (
            <li key={prompt.question}>
              <button
                type="button"
                onClick={() => onPick(prompt.question)}
                className="h-full w-full rounded-xl border border-slate-200 bg-white p-4 text-left transition-colors hover:border-indigo-200 hover:bg-indigo-50/40"
              >
                <span className="block text-sm font-medium text-slate-800">&ldquo;{prompt.question}&rdquo;</span>
                <span className="mt-2 block text-xs text-slate-500">{prompt.hint}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
