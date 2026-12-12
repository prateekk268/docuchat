import { describe, expect, it } from "vitest";

import { checkUpload, cleanFileName } from "../src/modules/documents/file-check.js";

import { makePdf } from "./helpers/pdf.js";

describe("checkUpload", () => {
  it("accepts real PDFs, Word files, Markdown and text", () => {
    expect(checkUpload("a.pdf", makePdf([["x"]]))).toMatchObject({ ok: true, kind: "pdf" });
    expect(checkUpload("a.DOCX", Buffer.from([0x50, 0x4b, 0x03, 0x04, 1]))).toMatchObject({ ok: true, kind: "docx" });
    expect(checkUpload("notes.md", Buffer.from("# Notes"))).toMatchObject({ ok: true, kind: "markdown" });
    expect(checkUpload("notes.txt", Buffer.from("plain"))).toMatchObject({ ok: true, kind: "text" });
  });

  it("rejects a renamed file whose bytes don't match", () => {
    expect(checkUpload("a.pdf", Buffer.from("not a pdf")).ok).toBe(false);
    expect(checkUpload("a.docx", Buffer.from("not a zip")).ok).toBe(false);
    expect(checkUpload("a.txt", Buffer.from([0x00, 0x01, 0x02])).ok).toBe(false);
    expect(checkUpload("a.txt", Buffer.from([0xff, 0xfe, 0xfd])).ok).toBe(false);
  });

  it("rejects unknown extensions and empty files", () => {
    expect(checkUpload("a.exe", Buffer.from("x")).ok).toBe(false);
    expect(checkUpload("noextension", Buffer.from("x")).ok).toBe(false);
    expect(checkUpload("a.txt", Buffer.alloc(0)).ok).toBe(false);
  });
});

describe("cleanFileName", () => {
  it("drops paths and control characters", () => {
    expect(cleanFileName("../../etc/pass\u0000wd.txt")).toBe("passwd.txt");
    expect(cleanFileName("C:\\Users\\me\\report.pdf")).toBe("report.pdf");
    expect(cleanFileName("   ")).toBe("Untitled");
  });

  it("shortens long names but keeps the extension", () => {
    const name = cleanFileName(`${"a".repeat(300)}.pdf`);
    expect(name).toHaveLength(255);
    expect(name.endsWith(".pdf")).toBe(true);
  });
});
