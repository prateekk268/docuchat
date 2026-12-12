"use client";

import { AlertTriangle, CircleAlert, FileX, History, Loader2 } from "lucide-react";

import { Logo } from "@/components/landing/logo";
import { pagesLabel, parseAnswer } from "@/lib/workspace/from-api";
import type { AnswerPart, AnswerStage, AssistantMessage, ChatMessage, Citation, WorkspaceDocument } from "@/lib/workspace/types";

import { DataTable } from "./data-table";

type MessageProps = {
  message: ChatMessage;
  documents: WorkspaceDocument[];
  activeCitationId: string | null;
  onCitation: (citation: Citation) => void;
};

export function Message({ message, documents, activeCitationId, onCitation }: MessageProps) {
  if (message.role === "user") {
    return (
      <div className="flex justify-end">
        <p className="max-w-[85%] rounded-2xl rounded-br-sm bg-slate-900 px-4 py-2.5 text-sm whitespace-pre-wrap text-white">
          {message.text}
        </p>
      </div>
    );
  }
  return (
    <AssistantBubble
      message={message}
      documents={documents}
      activeCitationId={activeCitationId}
      onCitation={onCitation}
    />
  );
}

function AssistantBubble({
  message,
  documents,
  activeCitationId,
  onCitation,
}: Omit<MessageProps, "message"> & { message: AssistantMessage }) {
  if (message.kind === "not_found") {
    return (
      <Row icon={<AlertTriangle className="size-4" aria-hidden="true" />} iconClass="bg-amber-100 text-amber-700">
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3">
          <p className="text-xs font-semibold tracking-wide text-amber-800 uppercase">
            {message.documentName ? "Not found in this document" : "Not found in your documents"}
          </p>
          <p className="mt-1 text-sm leading-6 text-amber-900">
            {message.documentName ? (
              <>
                I couldn&apos;t find this in <span className="font-medium break-all">{message.documentName}</span>,
                so I won&apos;t guess. This chat only uses that document. Start a new chat to search all your
                documents.
              </>
            ) : (
              <>
                I couldn&apos;t find this in your {message.searchedCount} ready{" "}
                {message.searchedCount === 1 ? "document" : "documents"}, so I won&apos;t guess. Try rephrasing,
                or upload the document that covers it.
              </>
            )}
          </p>
        </div>
      </Row>
    );
  }

  if (message.kind === "removed") {
    return (
      <Row icon={<FileX className="size-4" aria-hidden="true" />} iconClass="bg-slate-100 text-slate-500">
        <p className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-slate-500 italic">
          This answer was removed because its source document was deleted.
        </p>
      </Row>
    );
  }

  if (message.kind === "reply") {
    return (
      <Row icon={<Logo className="size-7" />}>
        <p className="text-sm leading-7 whitespace-pre-line text-slate-800">
          <AnswerText parts={parseAnswer(message.text)} citations={[]} />
        </p>
      </Row>
    );
  }

  if (message.kind === "error") {
    return (
      <Row icon={<CircleAlert className="size-4" aria-hidden="true" />} iconClass="bg-red-100 text-red-700">
        <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {message.error}
        </p>
      </Row>
    );
  }

  if (message.kind === "pending") {
    return (
      <Row icon={<Logo className="size-7" />}>
        <div aria-live="polite" aria-busy="true">
          {message.text ? (
            <p className="text-sm leading-7 whitespace-pre-line text-slate-800">
              <AnswerText parts={parseAnswer(message.text)} citations={[]} />
              <span className="ml-0.5 inline-block h-4 w-1.5 animate-pulse rounded-sm bg-indigo-400 align-text-bottom" />
            </p>
          ) : (
            <p className="flex items-center gap-2 py-1 text-sm text-slate-500">
              <Loader2 className="size-4 animate-spin text-indigo-500" aria-hidden="true" />
              {message.stage ? STAGE_TEXT[message.stage] : "Thinking…"}
            </p>
          )}
        </div>
      </Row>
    );
  }

  const outdated = message.citations.some((c) => {
    const doc = documents.find((d) => d.id === c.documentId);
    return doc !== undefined && doc.version !== c.version;
  });

  return (
    <Row icon={<Logo className="size-7" />}>
      <div className="space-y-4">
        <p className="text-sm leading-7 whitespace-pre-line text-slate-800">
          <AnswerText
            parts={message.parts}
            citations={message.citations}
            activeCitationId={activeCitationId}
            onCitation={onCitation}
          />
        </p>

        {message.table && <DataTable table={message.table} />}

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-slate-500">Sources:</span>
          {message.citations.map((citation, index) => (
            <button
              key={citation.id}
              type="button"
              onClick={() => onCitation(citation)}
              aria-pressed={citation.id === activeCitationId}
              className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-1 transition-colors ${
                citation.id === activeCitationId
                  ? "border-indigo-300 bg-indigo-50 text-indigo-700"
                  : "border-slate-200 bg-white text-slate-700 hover:border-indigo-200 hover:bg-indigo-50/50"
              }`}
            >
              <span className="font-medium text-indigo-600">[{index + 1}]</span>
              {citation.documentName}
              <span className="text-slate-400">
                v{citation.version}
                {pagesLabel(citation) && ` · ${pagesLabel(citation)}`}
              </span>
            </button>
          ))}
        </div>

        {outdated && (
          <p className="flex items-center gap-1.5 text-xs text-amber-700">
            <History className="size-3.5" aria-hidden="true" />
            A newer version of a source has been uploaded since this answer. Ask again to use it.
          </p>
        )}
      </div>
    </Row>
  );
}

const STAGE_TEXT: Record<AnswerStage, string> = {
  searching: "Searching your documents…",
  reading: "Reading the best passages…",
  writing: "Writing the answer…",
};

/**
 * Answer text with bold spans and numbered citation markers. While an answer streams
 * in, `citations` is empty: its markers aren't checked yet, so they aren't shown.
 */
function AnswerText({
  parts,
  citations,
  activeCitationId = null,
  onCitation,
}: {
  parts: AnswerPart[];
  citations: Citation[];
  activeCitationId?: string | null;
  onCitation?: (citation: Citation) => void;
}) {
  return parts.map((part, index) => {
    if (typeof part === "string") return <span key={index}>{part}</span>;
    if ("bold" in part)
      return (
        <strong key={index} className="font-semibold text-slate-900">
          {part.bold}
        </strong>
      );
    const citation = citations[part.cite - 1];
    if (!citation) return null;
    return (
      <CitationMarker
        key={index}
        number={part.cite}
        citation={citation}
        active={citation.id === activeCitationId}
        onClick={() => onCitation?.(citation)}
      />
    );
  });
}

function Row({ icon, iconClass = "", children }: { icon: React.ReactNode; iconClass?: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-3">
      <span className={`flex size-7 shrink-0 items-center justify-center rounded-lg ${iconClass}`}>{icon}</span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

function CitationMarker({
  number,
  citation,
  active,
  onClick,
}: {
  number: number;
  citation: Citation;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`Source ${number}: ${citation.documentName}${pagesLabel(citation) ? `, ${pagesLabel(citation)}` : ""}`}
      aria-pressed={active}
      className={`mx-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded px-1 align-text-top text-[11px] font-semibold transition-colors ${
        active ? "bg-indigo-600 text-white" : "bg-indigo-50 text-indigo-700 hover:bg-indigo-100"
      }`}
    >
      {number}
    </button>
  );
}
