"use client";

import { AlertTriangle, FileText, Loader2, MessageSquare, RefreshCw, Trash2, Upload } from "lucide-react";
import Link from "next/link";

import type { ProcessingStage, WorkspaceDocument } from "@/lib/workspace/types";

import { CHAT_PATH } from "./sidebar";
import { documentsNote } from "@/lib/workspace/usage";

import { useWorkspace } from "./workspace-provider";

/** The documents page: one table with everything you can do to a document. */
export function DocumentsPanel() {
  const { state, dispatch, loadState, reloadDocuments, startUpload, confirmDelete, usage } = useWorkspace();
  const { documents } = state;

  return (
    <div className="h-full overflow-y-auto bg-white">
      <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-8">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold text-slate-900">Documents</h1>
            <p className="mt-1 max-w-xl text-sm text-slate-600">
              Every ready document is searched when you ask a question. Uploading a new version replaces the
              old one straight away.
            </p>
            {usage && <p className="mt-2 text-xs text-slate-500">{documentsNote(usage, new Date())}</p>}
          </div>
          <button
            type="button"
            onClick={() => startUpload({ kind: "new" })}
            className="inline-flex items-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition-colors hover:bg-indigo-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
          >
            <Upload className="size-4" aria-hidden="true" />
            Upload document
          </button>
        </div>

        {loadState === "loading" && documents.length === 0 ? (
          <p className="mt-8 flex items-center justify-center gap-2 rounded-xl border border-slate-200 px-6 py-16 text-sm text-slate-500">
            <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            Loading your documents…
          </p>
        ) : loadState === "error" && documents.length === 0 ? (
          <div role="alert" className="mt-8 rounded-xl border border-red-200 bg-red-50 px-6 py-10 text-center">
            <p className="font-medium text-red-800">Couldn&apos;t load your documents</p>
            <p className="mt-1 text-sm text-red-700">DocuChat&apos;s server didn&apos;t respond. Check your connection.</p>
            <button
              type="button"
              onClick={reloadDocuments}
              className="mt-4 rounded-lg border border-red-300 bg-white px-4 py-2 text-sm font-medium text-red-800 hover:bg-red-50"
            >
              Try again
            </button>
          </div>
        ) : documents.length === 0 ? (
          <div className="mt-8 rounded-xl border border-dashed border-slate-300 px-6 py-16 text-center">
            <FileText className="mx-auto size-8 text-slate-400" aria-hidden="true" />
            <p className="mt-3 font-medium text-slate-900">No documents yet</p>
            <p className="mt-1 text-sm text-slate-500">Upload a PDF, Word, Markdown or text file to get started.</p>
          </div>
        ) : (
          <div className="mt-8 overflow-hidden rounded-xl border border-slate-200">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs font-semibold tracking-wide text-slate-500 uppercase">
                <tr>
                  <th scope="col" className="px-4 py-3">Name</th>
                  <th scope="col" className="hidden px-4 py-3 sm:table-cell">Version</th>
                  <th scope="col" className="hidden px-4 py-3 sm:table-cell">Status</th>
                  <th scope="col" className="hidden px-4 py-3 sm:table-cell">Pages</th>
                  <th scope="col" className="px-4 py-3 text-right">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {documents.map((doc) => (
                  <DocumentRow
                    key={doc.id}
                    document={doc}
                    onAsk={() => dispatch({ type: "new_chat", documentId: doc.id })}
                    onNewVersion={() => startUpload({ kind: "version", document: doc })}
                    onDelete={() => confirmDelete(doc)}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

type DocumentRowProps = {
  document: WorkspaceDocument;
  /** Starts a chat that answers only from this document. */
  onAsk: () => void;
  onNewVersion: () => void;
  onDelete: () => void;
};

function DocumentRow({ document: doc, onAsk, onNewVersion, onDelete }: DocumentRowProps) {
  const pages = doc.status === "ready" && doc.pageCount !== null ? String(doc.pageCount) : "—";
  const note =
    doc.status === "failed"
      ? doc.failureReason
      : doc.status === "processing"
        ? `${STAGE_TEXT[doc.stage ?? "queued"]} It can't be searched until it's ready.`
        : doc.summary;

  return (
    <tr className="align-top">
      <td className="px-4 py-3.5">
        <p className="flex items-center gap-2 font-medium text-slate-900">
          <FileText className="size-4 shrink-0 text-slate-400" aria-hidden="true" />
          <span className="[overflow-wrap:anywhere]">{doc.name}</span>
        </p>
        <p className="mt-1.5 flex items-center gap-2 text-xs text-slate-500 sm:hidden">
          <StatusBadge document={doc} />
          v{doc.version}
          {pages !== "—" && ` · ${pages} pages`}
        </p>
        {note && (
          <p
            className={`mt-1 line-clamp-2 max-w-xl text-xs leading-5 ${
              doc.status === "failed" ? "text-red-700" : "text-slate-500"
            }`}
          >
            {note}
          </p>
        )}
      </td>
      <td className="hidden px-4 py-3.5 sm:table-cell">
        <span className="rounded border border-slate-200 px-1.5 py-px text-xs font-medium text-slate-600">
          v{doc.version}
        </span>
      </td>
      <td className="hidden px-4 py-3.5 sm:table-cell">
        <StatusBadge document={doc} />
      </td>
      <td className="hidden px-4 py-3.5 text-slate-600 sm:table-cell">{pages}</td>
      <td className="px-4 py-3">
        <div className="flex justify-end gap-1">
          {doc.status === "failed" ? (
            <span
              title="This document couldn't be read, so it can't be searched"
              className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium whitespace-nowrap text-slate-700 opacity-40"
            >
              <MessageSquare className="size-3.5" aria-hidden="true" />
              <span className="hidden lg:inline">Ask</span>
            </span>
          ) : (
            <Link
              href={CHAT_PATH}
              onClick={onAsk}
              title={`Chat with ${doc.name} only`}
              aria-label={`Ask about ${doc.name} only`}
              className="inline-flex items-center gap-1.5 rounded-md border border-indigo-200 bg-indigo-50 px-2.5 py-1.5 text-xs font-medium whitespace-nowrap text-indigo-700 transition-colors hover:bg-indigo-100"
            >
              <MessageSquare className="size-3.5" aria-hidden="true" />
              <span className="hidden lg:inline">Ask</span>
            </Link>
          )}
          <button
            type="button"
            onClick={onNewVersion}
            disabled={doc.status === "processing"}
            title={`Upload a new version of ${doc.name}`}
            aria-label={`Upload a new version of ${doc.name}`}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 px-2.5 py-1.5 text-xs font-medium whitespace-nowrap text-slate-700 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            <span className="hidden lg:inline">New version</span>
          </button>
          <button
            type="button"
            onClick={onDelete}
            title={`Delete ${doc.name}`}
            aria-label={`Delete ${doc.name}`}
            className="rounded-md p-1.5 text-slate-400 transition-colors hover:bg-red-50 hover:text-red-600"
          >
            <Trash2 className="size-4" aria-hidden="true" />
          </button>
        </div>
      </td>
    </tr>
  );
}

/** What the worker is doing, in plain words. */
const STAGE_TEXT: Record<ProcessingStage, string> = {
  queued: "Waiting to start.",
  parsing: "Reading the file.",
  chunking: "Splitting it into passages.",
  embedding: "Building the search index.",
};

function StatusBadge({ document: doc }: { document: WorkspaceDocument }) {
  const status = doc.status;
  if (status === "ready") {
    return (
      <span className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-1.5 py-px text-xs font-medium text-emerald-700">
        <span className="size-1.5 rounded-full bg-emerald-500" aria-hidden="true" />
        Ready
      </span>
    );
  }
  if (status === "processing") {
    return (
      <span className="inline-flex items-center gap-1 rounded border border-amber-200 bg-amber-50 px-1.5 py-px text-xs font-medium text-amber-700">
        <Loader2 className="size-3 animate-spin" aria-hidden="true" />
        Processing{doc.progress > 0 ? ` ${doc.progress}%` : ""}
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 rounded border border-red-200 bg-red-50 px-1.5 py-px text-xs font-medium text-red-700">
      <AlertTriangle className="size-3" aria-hidden="true" />
      Failed
    </span>
  );
}
