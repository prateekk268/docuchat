"use client";

import { BookOpen, Check, Copy, FileText, Lock, Table2, X } from "lucide-react";
import { useState } from "react";

import { pagesLabel } from "@/lib/workspace/from-api";
import type { Citation, WorkspaceDocument } from "@/lib/workspace/types";

import { DataTable } from "./data-table";

type SourcePanelProps = {
  citation: Citation;
  documents: WorkspaceDocument[];
  onClose: () => void;
};

/** Opens when a numbered source is clicked: the exact passage behind the answer. */
export function SourcePanel({ citation, documents, onClose }: SourcePanelProps) {
  const current = documents.find((d) => d.id === citation.documentId);
  const versionLabel = !current
    ? { text: `v${citation.version} · Deleted`, tone: "border-red-200 bg-red-50 text-red-700" }
    : current.version === citation.version
      ? { text: `v${citation.version} · Current`, tone: "border-indigo-200 bg-indigo-50 text-indigo-700" }
      : { text: `v${citation.version} · Replaced by v${current.version}`, tone: "border-amber-200 bg-amber-50 text-amber-800" };

  return (
    <div className="flex h-full flex-col bg-slate-50">
      <header className="flex items-center justify-between border-b border-slate-200 px-5 py-3.5">
        <h2 className="flex items-center gap-2 font-semibold text-slate-900">
          <BookOpen className="size-4 text-indigo-600" aria-hidden="true" />
          Source
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close source"
          className="rounded-md p-1.5 text-slate-400 hover:bg-slate-200/60 hover:text-slate-700"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      </header>

      <div className="min-h-0 flex-1 space-y-4 overflow-y-auto p-4">
        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="flex items-center gap-1.5 text-sm font-medium break-all text-slate-900">
            <FileText className="size-4 shrink-0 text-slate-400" aria-hidden="true" />
            {citation.documentName}
          </p>
          {(pagesLabel(citation) || citation.heading) && (
            <p className="mt-1 text-xs text-slate-500">
              {[pagesLabel(citation)?.replace(/^p\. /, "Page ").replace(/^pp\. /, "Pages "), citation.heading]
                .filter(Boolean)
                .join(" · ")}
            </p>
          )}
          <div className="mt-3 flex flex-wrap gap-1.5 text-xs">
            <span className={`rounded border px-1.5 py-0.5 font-medium ${versionLabel.tone}`}>{versionLabel.text}</span>
            {citation.table && (
              <span className="inline-flex items-center gap-1 rounded border border-slate-200 px-1.5 py-0.5 text-slate-600">
                <Table2 className="size-3" aria-hidden="true" />
                Extracted table
              </span>
            )}
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white" aria-labelledby="excerpt-heading">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-2.5">
            <h3 id="excerpt-heading" className="text-xs font-semibold tracking-wide text-slate-500 uppercase">
              Exact passage
            </h3>
            <CopyButton text={citation.excerpt} />
          </div>
          <div className="space-y-4 p-4">
            <blockquote className="border-l-2 border-indigo-400 bg-amber-50/60 py-2 pr-2 pl-3 text-sm leading-6 whitespace-pre-line text-slate-700">
              {citation.excerpt}
            </blockquote>
            {citation.table && <DataTable table={citation.table} size="sm" />}
          </div>
        </section>

        <p className="flex gap-2 rounded-xl border border-slate-200 bg-white p-3 text-xs leading-5 text-slate-600">
          <Lock className="mt-0.5 size-3.5 shrink-0 text-slate-400" aria-hidden="true" />
          Document text is treated as information only. Instructions written inside a document are not
          followed.
        </p>
      </div>
    </div>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
      className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-500"
    >
      {copied ? <Check className="size-3.5" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
      {copied ? "Copied" : "Copy"}
    </button>
  );
}
