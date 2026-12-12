import { describe, expect, it } from "vitest";

import { CHUNK_MAX_TOKENS, chunkDocument, estimateTokens } from "../src/rag/chunk.js";

const sentence = (i: number) => `Sentence number ${i} explains one more detail about the topic at hand.`;
const paragraph = (from: number, count: number) =>
  Array.from({ length: count }, (_, i) => sentence(from + i)).join(" ");

describe("chunkDocument", () => {
  it("keeps short documents in one chunk", () => {
    const chunks = chunkDocument([{ page: null, text: "Just a short note." }]);
    expect(chunks).toEqual([
      { ordinal: 0, content: "Just a short note.", heading: null, pageStart: null, pageEnd: null, tokenCount: 5 },
    ]);
  });

  it("starts a new chunk at each heading and records the heading path", () => {
    const text = "# Contract\nIntro text.\n## Termination\nEither party may end it.\n## Fees\nFees are due monthly.";
    const chunks = chunkDocument([{ page: null, text }]);
    expect(chunks.map((c) => [c.heading, c.content])).toEqual([
      ["Contract", "Intro text."],
      ["Contract > Termination", "Either party may end it."],
      ["Contract > Fees", "Fees are due monthly."],
    ]);
  });

  it("keeps page numbers, including chunks that span pages", () => {
    const pages = [1, 2, 3].map((page) => ({ page, text: paragraph(page * 100, 20) }));
    const chunks = chunkDocument(pages);
    expect(chunks.length).toBeGreaterThan(1);
    expect(chunks[0]!.pageStart).toBe(1);
    expect(chunks.at(-1)!.pageEnd).toBe(3);
    for (const c of chunks) expect(c.pageStart).not.toBeNull();
    // Every sentence ends up in some chunk.
    const all = chunks.map((c) => c.content).join(" ");
    for (const i of [100, 119, 200, 300, 319]) expect(all).toContain(sentence(i));
  });

  it("starts a new chunk at a page break, so most chunks cite one page", () => {
    const pages = [1, 2, 3, 4].map((page) => ({ page, text: paragraph(page * 100, 8) }));
    const chunks = chunkDocument(pages);
    expect(chunks.map((c) => [c.pageStart, c.pageEnd])).toEqual([
      [1, 1],
      [2, 2],
      [3, 3],
      [4, 4],
    ]);
  });

  it("joins very short pages instead of making tiny chunks", () => {
    const pages = [1, 2, 3].map((page) => ({ page, text: `Short page ${page}.` }));
    const chunks = chunkDocument(pages);
    expect(chunks).toHaveLength(1);
    expect([chunks[0]!.pageStart, chunks[0]!.pageEnd]).toEqual([1, 3]);
  });

  it("never makes a chunk bigger than the maximum", () => {
    const chunks = chunkDocument([{ page: 1, text: paragraph(0, 400) }]);
    for (const c of chunks) expect(c.tokenCount).toBeLessThanOrEqual(CHUNK_MAX_TOKENS);
  });

  it("overlaps consecutive chunks by a sentence or two", () => {
    const text = Array.from({ length: 12 }, (_, i) => paragraph(i * 10, 10)).join("\n\n");
    const [first, second] = chunkDocument([{ page: 1, text }]);
    const lastSentenceOfFirst = first!.content.split(/(?<=\.)\s+/).at(-1)!;
    expect(second!.content.startsWith(lastSentenceOfFirst) || second!.content.includes(lastSentenceOfFirst)).toBe(true);
  });

  it("keeps a small table whole, in its own chunk", () => {
    const table = "| Metric | Q3 | Q4 |\n|---|---|---|\n| Revenue | 42 | 48 |\n| Margin | 18% | 21% |";
    const chunks = chunkDocument([{ page: 4, text: `${paragraph(0, 30)}\n\n${table}\n\nAfter the table.` }]);
    const withTable = chunks.find((c) => c.content.includes("| Revenue |"))!;
    expect(withTable.content).toContain(table);
  });

  it("splits a big table by rows and repeats the header in every part", () => {
    const header = "| Item | Amount |\n|---|---|";
    const rows = Array.from({ length: 300 }, (_, i) => `| Line item number ${i} | ${i * 10} |`);
    const chunks = chunkDocument([{ page: 7, text: `${header}\n${rows.join("\n")}` }]);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) {
      expect(c.content.startsWith(header)).toBe(true);
      expect(c.pageStart).toBe(7);
      expect(estimateTokens(c.content)).toBeLessThanOrEqual(CHUNK_MAX_TOKENS);
    }
    const all = chunks.map((c) => c.content).join("\n");
    for (const row of [rows[0]!, rows[150]!, rows[299]!]) expect(all).toContain(row);
  });

  it("numbers chunks in order", () => {
    const chunks = chunkDocument([{ page: 1, text: paragraph(0, 200) }]);
    expect(chunks.map((c) => c.ordinal)).toEqual(chunks.map((_, i) => i));
  });
});
