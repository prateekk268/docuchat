export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

export type FileKind = "pdf" | "docx" | "markdown" | "text";

export const MIME_TYPES: Record<FileKind, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  markdown: "text/markdown; charset=utf-8",
  text: "text/plain; charset=utf-8",
};

const EXTENSIONS: Record<string, FileKind> = {
  ".pdf": "pdf",
  ".docx": "docx",
  ".md": "markdown",
  ".markdown": "markdown",
  ".txt": "text",
};

export type UploadCheck = { ok: true; kind: FileKind; mimeType: string } | { ok: false; error: string };

/**
 * Decides what an upload is from its name AND its first bytes. The browser's
 * content type is ignored: it comes from the client and can't be trusted.
 */
export function checkUpload(name: string, bytes: Uint8Array): UploadCheck {
  const dot = name.lastIndexOf(".");
  const kind = dot >= 0 ? EXTENSIONS[name.slice(dot).toLowerCase()] : undefined;
  if (!kind) {
    return { ok: false, error: "That file type isn't supported. Upload a PDF, DOCX, Markdown or TXT file." };
  }
  if (bytes.length === 0) return { ok: false, error: "This file is empty." };
  if (bytes.length > MAX_UPLOAD_BYTES) return { ok: false, error: "Files can be up to 25 MB." };

  const contentMatches =
    kind === "pdf" ? looksLikePdf(bytes) : kind === "docx" ? looksLikeZip(bytes) : looksLikeUtf8Text(bytes);
  if (!contentMatches) {
    return { ok: false, error: "This file's contents don't match its type. It may be damaged or renamed." };
  }
  return { ok: true, kind, mimeType: MIME_TYPES[kind] };
}

function looksLikePdf(bytes: Uint8Array): boolean {
  // The header must appear within the first 1024 bytes.
  return Buffer.from(bytes.subarray(0, 1024)).includes("%PDF-");
}

function looksLikeZip(bytes: Uint8Array): boolean {
  return bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
}

function looksLikeUtf8Text(bytes: Uint8Array): boolean {
  if (bytes.includes(0)) return false;
  try {
    new TextDecoder("utf-8", { fatal: true }).decode(bytes);
    return true;
  } catch {
    return false;
  }
}

/**
 * A display name safe to store and show: no path parts or control characters,
 * at most 255 characters, extension kept.
 */
export function cleanFileName(raw: string): string {
  const base = raw.split(/[\\/]/).pop() ?? "";
  // eslint-disable-next-line no-control-regex
  const cleaned = base.replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim();
  if (!cleaned) return "Untitled";
  if (cleaned.length <= 255) return cleaned;
  const dot = cleaned.lastIndexOf(".");
  const ext = dot > 0 && cleaned.length - dot <= 10 ? cleaned.slice(dot) : "";
  return cleaned.slice(0, 255 - ext.length) + ext;
}

/**
 * Multer decodes multipart file names as latin1. Browsers send UTF-8, so a name
 * like "résumé.pdf" arrives garbled; re-decode it when that round-trips cleanly.
 */
export function decodeMultipartName(name: string): string {
  const utf8 = Buffer.from(name, "latin1").toString("utf8");
  return utf8.includes("�") ? name : utf8;
}
