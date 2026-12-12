import type { UsageDto } from "@/lib/api/usage";

/** Below this many questions left, the chat shows the count. */
export const LOW_QUESTIONS = 10;

/** Mirrors waitText in apps/api/src/modules/usage/usage.routes.ts. */
export function waitText(retryAt: Date, now: Date): string {
  const minutes = Math.max(1, Math.ceil((retryAt.getTime() - now.getTime()) / 60_000));
  if (minutes < 60) return `in ${minutes} minute${minutes === 1 ? "" : "s"}`;
  const hours = Math.round(minutes / 60);
  return `in about ${hours} hour${hours === 1 ? "" : "s"}`;
}

const left = (window: { used: number; limit: number }) => Math.max(0, window.limit - window.used);

export function questionsLeft(usage: UsageDto | null): number | null {
  return usage ? left(usage.questions) : null;
}

/** Shown in the chat only when questions are running low; null otherwise. */
export function questionsNote(usage: UsageDto | null, now: Date): string | null {
  const remaining = questionsLeft(usage);
  if (!usage || remaining === null || remaining > LOW_QUESTIONS) return null;
  if (remaining === 0) {
    const when = usage.questions.resetsAt ? ` You can ask again ${waitText(new Date(usage.questions.resetsAt), now)}.` : "";
    return `You've used today's ${usage.questions.limit} questions.${when}`;
  }
  return `${remaining} question${remaining === 1 ? "" : "s"} left today.`;
}

/** The documents page's usage line, e.g. "4 of 25 documents · 17 of 20 uploads left today". */
export function documentsNote(usage: UsageDto, now: Date): string {
  const uploads = left(usage.uploads);
  const documents = `${usage.documents.used} of ${usage.documents.limit} documents`;
  if (uploads === 0 && usage.uploads.resetsAt) {
    return `${documents} · No uploads left today; more ${waitText(new Date(usage.uploads.resetsAt), now)}`;
  }
  return `${documents} · ${uploads} of ${usage.uploads.limit} uploads left today`;
}
