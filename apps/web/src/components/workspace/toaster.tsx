"use client";

import { AlertTriangle, CheckCircle2, Info, X } from "lucide-react";
import { useEffect } from "react";

export type Toast = {
  id: string;
  tone: "success" | "error" | "info";
  title: string;
  body?: string;
  action?: { label: string; onClick: () => void };
};

const ICONS = {
  success: <CheckCircle2 className="size-5 text-emerald-600" aria-hidden="true" />,
  error: <AlertTriangle className="size-5 text-red-600" aria-hidden="true" />,
  info: <Info className="size-5 text-indigo-600" aria-hidden="true" />,
};

/** Short notices in the corner, read out by screen readers. Errors stay longer. */
export function Toaster({ toasts, onDismiss }: { toasts: Toast[]; onDismiss: (id: string) => void }) {
  return (
    <div
      aria-live="polite"
      className="pointer-events-none fixed right-4 bottom-4 z-50 flex w-[calc(100%-2rem)] max-w-sm flex-col gap-2"
    >
      {toasts.map((toast) => (
        <ToastItem key={toast.id} toast={toast} onDismiss={onDismiss} />
      ))}
    </div>
  );
}

function ToastItem({ toast, onDismiss }: { toast: Toast; onDismiss: (id: string) => void }) {
  useEffect(() => {
    const timer = window.setTimeout(() => onDismiss(toast.id), toast.tone === "error" ? 12_000 : 7_000);
    return () => window.clearTimeout(timer);
  }, [toast.id, toast.tone, onDismiss]);

  return (
    <div
      role={toast.tone === "error" ? "alert" : "status"}
      className="pointer-events-auto flex gap-3 rounded-xl border border-slate-200 bg-white p-4 shadow-lg"
    >
      {ICONS[toast.tone]}
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium break-words text-slate-900">{toast.title}</p>
        {toast.body && <p className="mt-0.5 text-sm text-slate-600">{toast.body}</p>}
        {toast.action && (
          <button
            type="button"
            onClick={() => {
              toast.action?.onClick();
              onDismiss(toast.id);
            }}
            className="mt-2 text-sm font-medium text-indigo-600 hover:text-indigo-500"
          >
            {toast.action.label}
          </button>
        )}
      </div>
      <button
        type="button"
        onClick={() => onDismiss(toast.id)}
        aria-label="Dismiss"
        className="-m-1 self-start rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
      >
        <X className="size-4" aria-hidden="true" />
      </button>
    </div>
  );
}
