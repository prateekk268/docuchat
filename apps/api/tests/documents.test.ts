import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";

import { createTestAuth } from "./helpers/auth.js";
import { makePdf } from "./helpers/pdf.js";

const USER_A = "11111111-1111-1111-1111-111111111111";
const USER_B = "22222222-2222-2222-2222-222222222222";
const SOME_ID = "33333333-3333-3333-3333-333333333333";
const pdf = makePdf([["Quarterly report"]]);

let t: Awaited<ReturnType<typeof createTestAuth>>;
let tokenA: string;
let tokenB: string;

beforeEach(async () => {
  t = await createTestAuth();
  tokenA = await t.signToken({ sub: USER_A });
  tokenB = await t.signToken({ sub: USER_B });
});

const uploadAs = (token: string, name: string, bytes: Buffer, path = "/documents") =>
  request(t.app).post(path).set("Authorization", `Bearer ${token}`).attach("file", bytes, name);

describe("every documents route needs a signed-in user", () => {
  it.each([
    ["get", "/documents"],
    ["post", "/documents"],
    ["post", `/documents/${SOME_ID}/versions`],
    ["delete", `/documents/${SOME_ID}`],
    ["get", "/events"],
  ] as const)("%s %s returns 401 without a token", async (method, path) => {
    const res = await request(t.app)[method](path);
    expect(res.status).toBe(401);
  });

  it("does not read the upload before checking the token", async () => {
    const res = await request(t.app).post("/documents").attach("file", pdf, "report.pdf");
    expect(res.status).toBe(401);
    expect(t.storage.files.size).toBe(0);
  });
});

describe("POST /documents (accept and respond)", () => {
  it("stores the file privately under the user's folder and answers 202 straight away", async () => {
    const res = await uploadAs(tokenA, "report.pdf", pdf);
    expect(res.status).toBe(202);
    expect(res.body.document).toMatchObject({ name: "report.pdf", version: 1, status: "queued", progress: 0 });

    const [path, file] = [...t.storage.files.entries()][0]!;
    expect(path.startsWith(`${USER_A}/${res.body.document.id}/`)).toBe(true);
    expect(file.contentType).toBe("application/pdf");
  });

  it("keeps non-ASCII file names intact", async () => {
    const res = await uploadAs(tokenA, "résumé – 2025.pdf", pdf);
    expect(res.body.document.name).toBe("résumé – 2025.pdf");
  });

  it.each([
    ["an unsupported type", "photo.png", Buffer.from("png"), /isn't supported/],
    ["a file whose contents don't match its type", "fake.pdf", Buffer.from("hello"), /don't match/],
    ["an empty file", "empty.txt", Buffer.alloc(0), /empty/],
  ])("rejects %s with 400", async (_label, name, bytes, message) => {
    const res = await uploadAs(tokenA, name, bytes);
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(message);
    expect(t.storage.files.size).toBe(0);
  });

  it("rejects files over 25 MB with 413", async () => {
    const res = await uploadAs(tokenA, "big.txt", Buffer.alloc(25 * 1024 * 1024 + 1, "a"));
    expect(res.status).toBe(413);
    expect(t.storage.files.size).toBe(0);
  });

  it("asks for the file when none is sent", async () => {
    const res = await request(t.app).post("/documents").set("Authorization", `Bearer ${tokenA}`);
    expect(res.status).toBe(400);
  });
});

describe("documents are private", () => {
  it("lists only the signed-in user's documents", async () => {
    await uploadAs(tokenA, "a.pdf", pdf);
    const mine = await request(t.app).get("/documents").set("Authorization", `Bearer ${tokenA}`);
    const theirs = await request(t.app).get("/documents").set("Authorization", `Bearer ${tokenB}`);
    expect(mine.body.documents).toHaveLength(1);
    expect(theirs.body.documents).toHaveLength(0);
  });

  it("won't delete or add versions to another user's document", async () => {
    const { body } = await uploadAs(tokenA, "a.pdf", pdf);
    t.documents.markReady(body.document.id);

    const del = await request(t.app).delete(`/documents/${body.document.id}`).set("Authorization", `Bearer ${tokenB}`);
    expect(del.status).toBe(404);

    const version = await uploadAs(tokenB, "b.pdf", pdf, `/documents/${body.document.id}/versions`);
    expect(version.status).toBe(404);
    expect(t.storage.files.size).toBe(1); // B's file was not kept
  });
});

describe("new versions", () => {
  it("are refused while the current version is still processing", async () => {
    const { body } = await uploadAs(tokenA, "a.pdf", pdf);
    const res = await uploadAs(tokenA, "a.pdf", pdf, `/documents/${body.document.id}/versions`);
    expect(res.status).toBe(409);
    expect(t.storage.files.size).toBe(1);
  });

  it("are accepted once it is ready", async () => {
    const { body } = await uploadAs(tokenA, "a.pdf", pdf);
    t.documents.markReady(body.document.id);
    const res = await uploadAs(tokenA, "a.pdf", pdf, `/documents/${body.document.id}/versions`);
    expect(res.status).toBe(202);
    expect(res.body.document).toMatchObject({ version: 2, status: "queued" });
  });

  it("404 for ids that aren't UUIDs", async () => {
    const res = await uploadAs(tokenA, "a.pdf", pdf, "/documents/not-an-id/versions");
    expect(res.status).toBe(404);
  });
});

describe("DELETE /documents/:id", () => {
  it("removes the document", async () => {
    const { body } = await uploadAs(tokenA, "a.pdf", pdf);
    const res = await request(t.app).delete(`/documents/${body.document.id}`).set("Authorization", `Bearer ${tokenA}`);
    expect(res.status).toBe(204);
    const list = await request(t.app).get("/documents").set("Authorization", `Bearer ${tokenA}`);
    expect(list.body.documents).toHaveLength(0);
  });
});
