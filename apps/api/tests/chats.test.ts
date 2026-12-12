import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";

import { askEventSchema, type AskEvent } from "../src/modules/chats/chat-dto.js";
import type { CitedPassage } from "../src/rag/ask/answer.js";

import { createTestAuth } from "./helpers/auth.js";
import { makePdf } from "./helpers/pdf.js";

const USER_A = "11111111-1111-1111-1111-111111111111";
const USER_B = "22222222-2222-2222-2222-222222222222";
const CHAT = "44444444-4444-4444-8444-444444444444";
const CHAT_2 = "55555555-5555-4555-8555-555555555555";
const pdf = makePdf([["Quarterly report"]]);

let t: Awaited<ReturnType<typeof createTestAuth>>;
let tokenA: string;
let tokenB: string;

beforeEach(async () => {
  t = await createTestAuth();
  tokenA = await t.signToken({ sub: USER_A });
  tokenB = await t.signToken({ sub: USER_B });
});

async function readyDocument(token: string, name = "report.pdf"): Promise<string> {
  const res = await request(t.app).post("/documents").set("Authorization", `Bearer ${token}`).attach("file", pdf, name);
  t.documents.markReady(res.body.document.id);
  return res.body.document.id;
}

/** Posts a question and collects the streamed events (or the JSON error). */
async function ask(token: string, chatId: string, body: object) {
  const res = await request(t.app)
    .post(`/conversations/${chatId}/messages`)
    .set("Authorization", `Bearer ${token}`)
    .send(body)
    .buffer(true)
    .parse((stream, callback) => {
      let text = "";
      stream.setEncoding("utf8");
      stream.on("data", (chunk: string) => (text += chunk));
      stream.on("end", () => callback(null, text));
    });
  const raw = res.body as string;
  const events: AskEvent[] = res.headers["content-type"]?.startsWith("text/event-stream")
    ? raw
        .split("\n\n")
        .filter((block) => block.startsWith("data: "))
        .map((block) => askEventSchema.parse(JSON.parse(block.slice(6))))
    : [];
  const error = events.length === 0 && raw ? (JSON.parse(raw) as { error: string }).error : null;
  return { status: res.status, events, error };
}

function passage(documentId: string, n: number): CitedPassage {
  return {
    n,
    chunkId: crypto.randomUUID(),
    documentId,
    versionId: crypto.randomUUID(),
    documentName: "report.pdf",
    version: 1,
    heading: "Fees",
    pageStart: 3,
    pageEnd: 3,
    content: "Late fees are 2% per month.",
  };
}

describe("chat routes need a signed-in user", () => {
  it.each([
    ["get", "/conversations"],
    ["post", `/conversations/${CHAT}/messages`],
  ] as const)("%s %s returns 401 without a token", async (method, path) => {
    const res = await request(t.app)[method](path).send({ question: "Hi" });
    expect(res.status).toBe(401);
    expect(t.asker.calls).toHaveLength(0);
  });
});

describe("POST /conversations/:id/messages", () => {
  it("streams the stages and the answer, then saves the chat", async () => {
    const documentId = await readyDocument(tokenA);
    t.asker.respond = async (_input, callbacks) => {
      callbacks.stage("searching");
      callbacks.stage("writing");
      callbacks.delta("Late fees are 2% [1].");
      return { kind: "answer", text: "Late fees are 2% [1].", citations: [passage(documentId, 1)] };
    };

    const { status, events } = await ask(tokenA, CHAT, { question: "What are the late fees?" });
    expect(status).toBe(200);
    expect(events.map((e) => e.type)).toEqual(["question", "stage", "stage", "delta", "done"]);
    const done = events.at(-1)!;
    expect(done.type === "done" && done.message).toMatchObject({
      kind: "answer",
      citations: [{ n: 1, documentId, documentName: "report.pdf", pageStart: 3, excerpt: "Late fees are 2% per month." }],
    });

    const list = await request(t.app).get("/conversations").set("Authorization", `Bearer ${tokenA}`);
    expect(list.body.conversations).toHaveLength(1);
    expect(list.body.conversations[0]).toMatchObject({
      id: CHAT,
      title: "What are the late fees?",
      scope: { kind: "all" },
    });
    expect(list.body.conversations[0].messages.map((m: { kind: string }) => m.kind)).toEqual(["question", "answer"]);
  });

  it("saves 'not found' with how many documents were searched", async () => {
    await readyDocument(tokenA);
    await readyDocument(tokenA, "other.pdf");
    const { events } = await ask(tokenA, CHAT, { question: "Who won the 1998 World Cup?" });
    expect(events.at(-1)).toEqual({ type: "done", message: expect.objectContaining({ kind: "not_found", searchedCount: 2 }) });
  });

  it("saves a friendly reply to conversation, with no citations", async () => {
    await readyDocument(tokenA);
    t.asker.respond = async (_input, callbacks) => {
      callbacks.delta("Hi! Want a summary of report.pdf?");
      return { kind: "reply", text: "Hi! Want a summary of report.pdf?" };
    };
    const { events } = await ask(tokenA, CHAT, { question: "Hey buddy" });
    expect(events.at(-1)).toEqual({
      type: "done",
      message: expect.objectContaining({ kind: "reply", text: "Hi! Want a summary of report.pdf?" }),
    });
    const list = await request(t.app).get("/conversations").set("Authorization", `Bearer ${tokenA}`);
    expect(list.body.conversations[0].messages.at(-1)).toMatchObject({ kind: "reply" });
  });

  it("refuses when there is nothing ready to search, without creating the chat", async () => {
    const { status, error } = await ask(tokenA, CHAT, { question: "Anything?" });
    expect(status).toBe(409);
    expect(error).toMatch(/no ready documents/);
    expect(t.chats.rows.size).toBe(0);
    expect(t.asker.calls).toHaveLength(0);
  });

  it("rejects an empty question and a non-uuid chat id", async () => {
    await readyDocument(tokenA);
    expect((await ask(tokenA, CHAT, { question: "   " })).status).toBe(400);
    expect((await ask(tokenA, "not-a-uuid", { question: "Hi" })).status).toBe(404);
  });

  it("never searches only another user's documents: their document is not found", async () => {
    const theirs = await readyDocument(tokenB);
    await readyDocument(tokenA);
    const { status } = await ask(tokenA, CHAT, { question: "Hi", scope: { kind: "document", documentId: theirs } });
    expect(status).toBe(404);
    expect(t.asker.calls).toHaveLength(0);
  });

  it("can't post into another user's chat", async () => {
    await readyDocument(tokenA);
    await readyDocument(tokenB);
    await ask(tokenB, CHAT, { question: "B's question" });
    const { status } = await ask(tokenA, CHAT, { question: "A's question" });
    expect(status).toBe(404);
    expect(t.asker.calls).toHaveLength(1);
    expect(t.chats.rows.get(CHAT)!.messages.filter((m) => m.kind === "question")).toHaveLength(1);
  });

  it("fixes the scope when the chat starts and ignores later attempts to change it", async () => {
    const first = await readyDocument(tokenA, "first.pdf");
    const second = await readyDocument(tokenA, "second.pdf");
    await ask(tokenA, CHAT, { question: "Q1", scope: { kind: "document", documentId: first } });
    await ask(tokenA, CHAT, { question: "Q2", scope: { kind: "document", documentId: second } });
    await ask(tokenA, CHAT, { question: "Q3", scope: { kind: "all" } });
    expect(t.asker.calls.map((c) => c.documentId)).toEqual([first, first, first]);

    await ask(tokenA, CHAT_2, { question: "All of them" });
    expect(t.asker.calls.at(-1)!.documentId).toBeNull();
  });

  it("waits while a one-document chat's document processes, and stops when it's deleted", async () => {
    const documentId = await readyDocument(tokenA);
    await readyDocument(tokenA, "other.pdf");
    await ask(tokenA, CHAT, { question: "Q1", scope: { kind: "document", documentId } });

    await request(t.app)
      .post(`/documents/${documentId}/versions`)
      .set("Authorization", `Bearer ${tokenA}`)
      .attach("file", pdf, "report.pdf");
    const processing = await ask(tokenA, CHAT, { question: "Q2" });
    expect(processing.status).toBe(409);
    expect(processing.error).toMatch(/still processing/);

    await request(t.app).delete(`/documents/${documentId}`).set("Authorization", `Bearer ${tokenA}`);
    const deleted = await ask(tokenA, CHAT, { question: "Q3" });
    expect(deleted.status).toBe(409);
    expect(deleted.error).toMatch(/was deleted/);
    expect(t.asker.calls).toHaveLength(1);
  });

  it("passes earlier turns so follow-ups can be rewritten", async () => {
    const documentId = await readyDocument(tokenA);
    t.asker.respond = async () => ({ kind: "answer", text: "2% [1].", citations: [passage(documentId, 1)] });
    await ask(tokenA, CHAT, { question: "What are the late fees?" });
    await ask(tokenA, CHAT, { question: "And when do they apply?" });
    expect(t.asker.calls[0]!.history).toEqual([]);
    expect(t.asker.calls[1]!.history).toEqual([{ question: "What are the late fees?", answer: "2% [1]." }]);
  });

  it("reports a failure without details", async () => {
    await readyDocument(tokenA);
    t.asker.respond = async () => {
      throw new Error("upstream said: secret passage text");
    };
    const { events } = await ask(tokenA, CHAT, { question: "Hi" });
    const last = events.at(-1)!;
    expect(last).toEqual({ type: "error", error: "Couldn't answer right now. Try again in a moment." });
  });
});
