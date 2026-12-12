import { z } from "zod";

import { accessToken, apiFetch, apiUrl, ApiError } from "./client";

export const serverStatuses = ["queued", "parsing", "chunking", "embedding", "ready", "failed"] as const;

/** Mirrors DocumentDto in apps/api/src/modules/documents/document-dto.ts. */
export const documentDtoSchema = z.object({
  id: z.string(),
  name: z.string(),
  version: z.number().int(),
  status: z.enum(serverStatuses),
  progress: z.number().int().min(0).max(100),
  pageCount: z.number().int().nullable(),
  failureReason: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type DocumentDto = z.infer<typeof documentDtoSchema>;

export async function listDocuments(): Promise<DocumentDto[]> {
  const res = await apiFetch("/documents");
  return z.object({ documents: z.array(documentDtoSchema) }).parse(await res.json()).documents;
}

export async function deleteDocument(id: string): Promise<void> {
  await apiFetch(`/documents/${encodeURIComponent(id)}`, { method: "DELETE" });
}

/**
 * Uploads a file (a new document, or a new version when `documentId` is given).
 * Uses XMLHttpRequest because fetch() can't report upload progress.
 * Resolves when the server has accepted the file; processing continues in the background.
 */
export async function uploadDocument(
  file: File,
  options: { documentId?: string; onProgress?: (percent: number) => void; signal?: AbortSignal } = {},
): Promise<DocumentDto> {
  const path = options.documentId ? `/documents/${encodeURIComponent(options.documentId)}/versions` : "/documents";
  const token = await accessToken();
  const form = new FormData();
  form.append("file", file);

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", apiUrl(path));
    xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.responseType = "json";
    xhr.upload.onprogress = (event) => {
      if (event.lengthComputable) options.onProgress?.(Math.round((event.loaded / event.total) * 100));
    };
    xhr.onload = () => {
      const body: unknown = xhr.response;
      if (xhr.status === 202) {
        const parsed = z.object({ document: documentDtoSchema }).safeParse(body);
        if (parsed.success) return resolve(parsed.data.document);
      }
      const message =
        body && typeof body === "object" && "error" in body && typeof body.error === "string"
          ? body.error
          : "The upload didn't go through. Try again.";
      reject(new ApiError(xhr.status, message));
    };
    xhr.onerror = () => reject(new ApiError(0, "Can't reach DocuChat right now. Check your connection and try again."));
    xhr.onabort = () => reject(new ApiError(0, "Upload cancelled."));
    options.signal?.addEventListener("abort", () => xhr.abort(), { once: true });
    xhr.send(form);
  });
}
