"use client";

import { Trash2, Upload, X } from "lucide-react";
import { useId, useState, type DragEvent } from "react";

import type { WorkspaceDocument } from "@/lib/workspace/types";

import { Modal } from "./modal";

export const ACCEPTED_EXTENSIONS = [".pdf", ".docx", ".md", ".txt"] as const;
export const MAX_UPLOAD_MB = 25;

/** Returns an error message, or null if the file can be uploaded. */
export function checkUploadFile(file: { name: string; size: number }): string | null {
  const name = file.name.toLowerCase();
  if (!ACCEPTED_EXTENSIONS.some((ext) => name.endsWith(ext))) {
    return "That file type isn't supported. Upload a PDF, DOCX, Markdown or TXT file.";
  }
  if (file.size === 0) {
    return "That file is empty.";
  }
  if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
    return `That file is larger than ${MAX_UPLOAD_MB} MB.`;
  }
  return null;
}

type DeleteDialogProps = {
  document: WorkspaceDocument | null;
  onCancel: () => void;
  onConfirm: () => void;
};

export function DeleteDocumentDialog({ document, onCancel, onConfirm }: DeleteDialogProps) {
  const titleId = useId();
  return (
    <Modal open={document !== null} onClose={onCancel} labelledBy={titleId}>
      {document && (
        <>
          <div className="flex gap-4 p-6">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-full bg-red-50 text-red-600">
              <Trash2 className="size-5" aria-hidden="true" />
            </span>
            <div>
              <h2 id={titleId} className="font-semibold text-slate-900">
                Delete {document.name} permanently?
              </h2>
              <p className="mt-2 text-sm leading-6 text-slate-600">
                This removes the file, its extracted text and search index, and any answers built from
                it. Future questions can&apos;t use it. <strong className="text-slate-900">This can&apos;t be undone.</strong>
              </p>
            </div>
          </div>
          <div className="flex justify-end gap-3 border-t border-slate-100 bg-slate-50 px-6 py-4">
            <button
              type="button"
              onClick={onCancel}
              className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={onConfirm}
              className="rounded-lg bg-red-600 px-4 py-2 text-sm font-medium text-white hover:bg-red-500"
            >
              Delete permanently
            </button>
          </div>
        </>
      )}
    </Modal>
  );
}

export type UploadTarget = { kind: "new" } | { kind: "version"; document: WorkspaceDocument };

type UploadDialogProps = {
  target: UploadTarget | null;
  onCancel: () => void;
  /** Resolves once the server has accepted the file; rejects with a message to show. */
  onUpload: (
    target: UploadTarget,
    file: File,
    onProgress: (percent: number) => void,
    signal: AbortSignal,
  ) => Promise<void>;
};

export function UploadDialog({ target, onCancel, onUpload }: UploadDialogProps) {
  const titleId = useId();
  const inputId = useId();
  const [error, setError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [sending, setSending] = useState<{ name: string; percent: number; controller: AbortController } | null>(null);

  function close() {
    sending?.controller.abort();
    setSending(null);
    setError(null);
    setDragging(false);
    onCancel();
  }

  async function accept(file: File | undefined) {
    if (!file || !target || sending) return;
    const problem = checkUploadFile(file);
    if (problem) {
      setError(problem);
      return;
    }
    setError(null);
    const controller = new AbortController();
    setSending({ name: file.name, percent: 0, controller });
    try {
      await onUpload(
        target,
        file,
        (percent) => setSending((current) => (current ? { ...current, percent } : current)),
        controller.signal,
      );
      setSending(null);
    } catch (err) {
      setSending(null);
      if (!controller.signal.aborted) {
        setError(err instanceof Error ? err.message : "The upload didn't go through. Try again.");
      }
    }
  }

  function onDrop(event: DragEvent<HTMLLabelElement>) {
    event.preventDefault();
    setDragging(false);
    void accept(event.dataTransfer.files[0]);
  }

  return (
    <Modal open={target !== null} onClose={close} labelledBy={titleId}>
      {target && (
        <div className="p-6">
          <div className="flex items-start justify-between gap-4">
            <h2 id={titleId} className="font-semibold break-all text-slate-900">
              {target.kind === "new" ? "Upload a document" : `Upload a new version of ${target.document.name}`}
            </h2>
            <button
              type="button"
              onClick={close}
              aria-label="Close"
              className="-m-1 rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
            >
              <X className="size-4" aria-hidden="true" />
            </button>
          </div>

          {target.kind === "version" && (
            <p className="mt-2 text-sm text-slate-600">
              Version {target.document.version} stops being used for answers as soon as you upload. The
              new version becomes v{target.document.version + 1}.
            </p>
          )}

          {sending ? (
            <div className="mt-5 rounded-xl border border-slate-200 px-5 py-6" aria-live="polite">
              <p className="text-sm font-medium break-all text-slate-900">Uploading {sending.name}</p>
              <div
                role="progressbar"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={sending.percent}
                aria-label="Upload progress"
                className="mt-3 h-2 overflow-hidden rounded-full bg-slate-100"
              >
                <div className="h-full bg-indigo-600 transition-[width]" style={{ width: `${sending.percent}%` }} />
              </div>
              <div className="mt-2 flex items-center justify-between text-xs text-slate-500">
                <span>{sending.percent < 100 ? `${sending.percent}%` : "Saving…"}</span>
                <button type="button" onClick={close} className="font-medium text-slate-700 hover:text-slate-900">
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <label
              htmlFor={inputId}
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              className={`mt-5 flex cursor-pointer flex-col items-center rounded-xl border-2 border-dashed px-6 py-10 text-center transition-colors ${
                dragging ? "border-indigo-400 bg-indigo-50" : "border-slate-300 hover:border-indigo-300 hover:bg-slate-50"
              }`}
            >
              <Upload className="size-6 text-indigo-600" aria-hidden="true" />
              <span className="mt-3 text-sm font-medium text-slate-900">Choose a file or drag it here</span>
              <span className="mt-1 text-xs text-slate-500">
                PDF, DOCX, Markdown or TXT · up to {MAX_UPLOAD_MB} MB
              </span>
              <input
                id={inputId}
                type="file"
                accept={ACCEPTED_EXTENSIONS.join(",")}
                className="sr-only"
                onChange={(event) => {
                  void accept(event.target.files?.[0]);
                  event.target.value = "";
                }}
              />
            </label>
          )}

          {error && (
            <p role="alert" className="mt-3 text-sm text-red-600">
              {error}
            </p>
          )}

          <p className="mt-4 text-xs text-slate-500">
            Files are stored privately and only used to answer your questions. Once uploaded, the file is
            read and indexed in the background; you can keep working.
          </p>
        </div>
      )}
    </Modal>
  );
}
