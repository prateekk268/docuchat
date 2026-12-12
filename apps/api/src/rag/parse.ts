import mammoth from "mammoth";
import { extractText, getDocumentProxy } from "unpdf";

/** A failure the user can act on. Its message is shown in the UI, so plain language only. */
export class UserFacingError extends Error {
  override readonly name = "UserFacingError";
}

export type ParsedPage = {
  /** 1-based page number; null for formats without pages. */
  page: number | null;
  text: string;
};

export type ParsedDocument = {
  pageCount: number | null;
  pages: ParsedPage[];
};

/** Below this many letters per page on average, a PDF is almost certainly scanned images. */
const MIN_LETTERS_PER_PAGE = 20;

export async function parseDocument(bytes: Uint8Array, mimeType: string): Promise<ParsedDocument> {
  if (mimeType === "application/pdf") return parsePdf(bytes);
  if (mimeType.startsWith("application/vnd.openxmlformats-officedocument.wordprocessingml")) return parseDocx(bytes);
  if (mimeType.startsWith("text/")) return parseText(bytes);
  throw new UserFacingError("This file type isn't supported.");
}

async function parsePdf(bytes: Uint8Array): Promise<ParsedDocument> {
  let result: { totalPages: number; text: string[] };
  try {
    // pdf.js takes ownership of the buffer it is given, so pass a copy.
    const pdf = await getDocumentProxy(new Uint8Array(bytes));
    result = await extractText(pdf, { mergePages: false });
  } catch (err) {
    const name = err instanceof Error ? err.name : "";
    if (name === "PasswordException") {
      throw new UserFacingError("This PDF is password-protected. Remove the password and upload it again.");
    }
    if (name === "InvalidPDFException" || name === "FormatError") {
      throw new UserFacingError("This PDF is damaged and can't be read. Try exporting it again.");
    }
    throw err;
  }

  const pages = result.text.map((text, index) => ({ page: index + 1, text: normalise(text) }));
  const letters = pages.reduce((sum, p) => sum + (p.text.match(/\p{L}/gu)?.length ?? 0), 0);
  if (result.totalPages > 0 && letters < MIN_LETTERS_PER_PAGE * result.totalPages) {
    throw new UserFacingError(
      "This PDF looks like scanned images with no text in it. Reading text from images (OCR) isn't supported yet.",
    );
  }
  return { pageCount: result.totalPages, pages };
}

async function parseDocx(bytes: Uint8Array): Promise<ParsedDocument> {
  let text: string;
  try {
    text = (await mammoth.extractRawText({ buffer: Buffer.from(bytes) })).value;
  } catch {
    throw new UserFacingError("This Word document is damaged and can't be read.");
  }
  return { pageCount: null, pages: [{ page: null, text: normalise(text) }] };
}

function parseText(bytes: Uint8Array): ParsedDocument {
  const text = new TextDecoder("utf-8").decode(bytes).replace(/^\uFEFF/, "");
  return { pageCount: null, pages: [{ page: null, text: normalise(text) }] };
}

function normalise(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/ *\n */g, "\n")
    .trim();
}
