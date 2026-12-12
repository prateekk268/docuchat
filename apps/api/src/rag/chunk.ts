import type { ParsedPage } from "./parse.js";

/**
 * Structure-aware chunking, done in code so it is fast, repeatable and testable:
 *
 * - Chunks follow the document's structure: a new heading starts a new chunk, and
 *   paragraphs are kept whole where they fit.
 * - Tables are never split mid-row. A table too big for one chunk is split by rows,
 *   repeating its header row in every part so each part still makes sense alone.
 * - Each chunk keeps the pages it came from (for citations) and its heading path.
 *   Chunks are small and start a new page once they have some content, so most
 *   cite a single page.
 * - Consecutive chunks overlap by a sentence or two so an answer that straddles a
 *   boundary is still found.
 */

export type Chunk = {
  ordinal: number;
  content: string;
  /** e.g. "Termination > Fees"; null before the first heading or in formats without headings. */
  heading: string | null;
  pageStart: number | null;
  pageEnd: number | null;
  tokenCount: number;
};

export const CHUNK_TARGET_TOKENS = 300;
export const CHUNK_MAX_TOKENS = 450;
export const CHUNK_OVERLAP_TOKENS = 40;
/** A chunk this big ends at a page break, so citations stay on one page. */
export const CHUNK_PAGE_BREAK_TOKENS = 120;

/** Close enough for sizing chunks (about 4 characters per token in English). */
export function estimateTokens(text: string): number {
  return Math.ceil(text.length / 4);
}

type Piece = { text: string; page: number | null; kind: "text" | "table" };

type Block =
  | { kind: "heading"; level: number; text: string }
  | { kind: "text" | "table"; text: string; page: number | null };

const HEADING = /^(#{1,6})\s+(.+?)\s*#*$/;
const TABLE_ROW = /^\s*\|.*\|\s*$/;
const TABLE_SEPARATOR = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;

export function chunkDocument(pages: ParsedPage[]): Chunk[] {
  const chunks: Chunk[] = [];
  const headingPath: string[] = [];
  let parts: Piece[] = [];
  let tokens = 0;
  let headingAtStart: string | null = null;
  /** The tail carried over from the previous chunk, if any. */
  let overlapPiece: Piece | null = null;

  const currentHeading = () => (headingPath.length > 0 ? headingPath.filter(Boolean).join(" > ") : null);

  function flush(withOverlap: boolean): void {
    const content = parts.map((p) => p.text).join("\n\n").trim();
    const hasNewContent = parts.some((p) => p !== overlapPiece);
    if (content && hasNewContent) {
      const pageNumbers = parts.map((p) => p.page).filter((p): p is number => p !== null);
      chunks.push({
        ordinal: chunks.length,
        content,
        heading: headingAtStart,
        pageStart: pageNumbers.length > 0 ? Math.min(...pageNumbers) : null,
        pageEnd: pageNumbers.length > 0 ? Math.max(...pageNumbers) : null,
        tokenCount: estimateTokens(content),
      });
    }
    const last = parts.at(-1);
    parts = [];
    tokens = 0;
    overlapPiece = null;
    headingAtStart = currentHeading();
    if (withOverlap && last?.kind === "text") {
      const tail = tailSentences(last.text, CHUNK_OVERLAP_TOKENS);
      if (tail) {
        overlapPiece = { text: tail, page: last.page, kind: "text" };
        parts.push(overlapPiece);
        tokens = estimateTokens(tail);
      }
    }
  }
  function add(piece: Piece): void {
    const size = estimateTokens(piece.text);
    const lastPage = parts.at(-1)?.page ?? null;
    if (
      tokens >= CHUNK_PAGE_BREAK_TOKENS &&
      piece.page !== null &&
      lastPage !== null &&
      piece.page !== lastPage
    ) {
      // New page: no overlap, so the chunk's pages are only its own.
      flush(false);
    } else if (tokens > 0 && (tokens + size > CHUNK_MAX_TOKENS || tokens >= CHUNK_TARGET_TOKENS)) {
      // Tables don't take a tail of the previous text: keep them clean.
      flush(piece.kind === "text");
    }
    parts.push(piece);
    tokens += size;
  }

  for (const block of toBlocks(pages)) {
    if (block.kind === "heading") {
      flush(false);
      headingPath.length = block.level - 1;
      headingPath[block.level - 1] = block.text;
      headingAtStart = currentHeading();
      continue;
    }
    const pieces = block.kind === "table" ? splitTable(block.text) : splitText(block.text);
    for (const text of pieces) add({ text, page: block.page, kind: block.kind });
  }
  flush(false);
  return chunks;
}

/** Turns pages into headings, paragraphs and tables. Blocks never span pages. */
function toBlocks(pages: ParsedPage[]): Block[] {
  const blocks: Block[] = [];
  for (const { page, text } of pages) {
    let paragraph: string[] = [];
    let table: string[] = [];
    const flushParagraph = () => {
      if (paragraph.length > 0) blocks.push({ kind: "text", text: paragraph.join("\n"), page });
      paragraph = [];
    };
    const flushTable = () => {
      if (table.length > 0) blocks.push({ kind: "table", text: table.join("\n"), page });
      table = [];
    };

    for (const line of text.split("\n")) {
      if (TABLE_ROW.test(line)) {
        flushParagraph();
        table.push(line.trim());
        continue;
      }
      flushTable();
      const heading = HEADING.exec(line);
      if (heading?.[1] && heading[2]) {
        flushParagraph();
        blocks.push({ kind: "heading", level: heading[1].length, text: heading[2] });
      } else if (line.trim() === "") {
        flushParagraph();
      } else {
        paragraph.push(line);
      }
    }
    flushParagraph();
    flushTable();
  }
  return blocks;
}

/** Splits text bigger than a chunk at line, then sentence, then word boundaries. */
function splitText(text: string): string[] {
  if (estimateTokens(text) <= CHUNK_MAX_TOKENS) return [text];
  const units = text.split("\n").flatMap((line) =>
    estimateTokens(line) <= CHUNK_TARGET_TOKENS ? [line] : sentences(line).flatMap(hardSplit),
  );
  return pack(units, "\n", CHUNK_TARGET_TOKENS);
}

/** Splits a big table by rows, repeating the header (and separator) row in each part. */
function splitTable(table: string): string[] {
  if (estimateTokens(table) <= CHUNK_MAX_TOKENS) return [table];
  const rows = table.split("\n");
  const headerSize = rows.length > 1 && rows[1] && TABLE_SEPARATOR.test(rows[1]) ? 2 : 1;
  const header = rows.slice(0, headerSize).join("\n");
  const budget = Math.max(CHUNK_TARGET_TOKENS - estimateTokens(header), 50);
  return pack(rows.slice(headerSize), "\n", budget).map((body) => `${header}\n${body}`);
}

function pack(units: string[], joiner: string, budget: number): string[] {
  const out: string[] = [];
  let current: string[] = [];
  let size = 0;
  for (const unit of units) {
    const unitSize = estimateTokens(unit);
    if (current.length > 0 && size + unitSize > budget) {
      out.push(current.join(joiner));
      current = [];
      size = 0;
    }
    current.push(unit);
    size += unitSize;
  }
  if (current.length > 0) out.push(current.join(joiner));
  return out;
}

function sentences(text: string): string[] {
  return text.match(/[^.!?]+(?:[.!?]+["')\]]*\s*|$)/g)?.map((s) => s.trim()).filter(Boolean) ?? [text];
}

function hardSplit(text: string): string[] {
  const maxChars = CHUNK_TARGET_TOKENS * 4;
  if (text.length <= maxChars) return [text];
  const out: string[] = [];
  for (let i = 0; i < text.length; i += maxChars) out.push(text.slice(i, i + maxChars));
  return out;
}

/** The last few sentences of `text`, up to about `budget` tokens. */
function tailSentences(text: string, budget: number): string | null {
  const all = sentences(text.replace(/\n/g, " "));
  const picked: string[] = [];
  let size = 0;
  for (let i = all.length - 1; i >= 0; i--) {
    const sentence = all[i]!;
    const sentenceSize = estimateTokens(sentence);
    if (size + sentenceSize > budget) break;
    picked.unshift(sentence);
    size += sentenceSize;
  }
  // Overlap only when it is a real tail, not the whole piece again.
  return picked.length > 0 && picked.length < all.length ? picked.join(" ") : null;
}
