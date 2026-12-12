import { describe, expect, it } from "vitest";

import { parseDocument, UserFacingError } from "../src/rag/parse.js";

import { makePdf } from "./helpers/pdf.js";

const words = (n: number) => Array.from({ length: n }, (_, i) => `word${i}`).join(" ");

describe("parseDocument", () => {
  it("reads PDF text page by page, with page numbers", async () => {
    const pdf = makePdf([
      ["Quarterly report", words(20)],
      ["Operating costs fell", words(20)],
    ]);
    const parsed = await parseDocument(pdf, "application/pdf");
    expect(parsed.pageCount).toBe(2);
    expect(parsed.pages.map((p) => p.page)).toEqual([1, 2]);
    expect(parsed.pages[0]!.text).toContain("Quarterly report");
    expect(parsed.pages[1]!.text).toContain("Operating costs fell");
  });

  it("explains that scanned PDFs (no text) can't be read yet", async () => {
    await expect(parseDocument(makePdf([[], []]), "application/pdf")).rejects.toThrow(UserFacingError);
    await expect(parseDocument(makePdf([[], []]), "application/pdf")).rejects.toThrow(/scanned/);
  });

  it("explains that a damaged PDF can't be read", async () => {
    await expect(parseDocument(Buffer.from("%PDF-1.4 garbage"), "application/pdf")).rejects.toThrow(UserFacingError);
  });

  it("reads text and Markdown as one page-less section, without a BOM", async () => {
    const parsed = await parseDocument(Buffer.from("\uFEFF# Title\r\nBody"), "text/markdown; charset=utf-8");
    expect(parsed).toEqual({ pageCount: null, pages: [{ page: null, text: "# Title\nBody" }] });
  });
});
