import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";

import { USAGE_WINDOW_MS, type UsageLimits } from "../src/modules/usage/usage.repository.js";
import { usageDtoSchema, waitText } from "../src/modules/usage/usage.routes.js";

import { createTestAuth } from "./helpers/auth.js";
import { makePdf } from "./helpers/pdf.js";

const USER_A = "11111111-1111-1111-1111-111111111111";
const USER_B = "22222222-2222-2222-2222-222222222222";
const CHATS = [
  "44444444-4444-4444-8444-444444444444",
  "55555555-5555-4555-8555-555555555555",
  "66666666-6666-4666-8666-666666666666",
];
const pdf = makePdf([["Quarterly report"]]);

let t: Awaited<ReturnType<typeof createTestAuth>>;
let tokenA: string;
let tokenB: string;

async function setup(limits: Partial<UsageLimits>) {
  t = await createTestAuth({ limits });
  tokenA = await t.signToken({ sub: USER_A });
  tokenB = await t.signToken({ sub: USER_B });
}

const upload = (token: string, path = "/documents", bytes: Buffer = pdf) =>
  request(t.app).post(path).set("Authorization", `Bearer ${token}`).attach("file", bytes, "report.pdf");

async function readyDocument(token: string): Promise<string> {
  const res = await upload(token);
  t.documents.markReady(res.body.document.id);
  return res.body.document.id;
}

/** Asks a question; returns the status, plus the JSON error when it was refused. */
async function ask(token: string, chatId: string) {
  const res = await request(t.app)
    .post(`/conversations/${chatId}/messages`)
    .set("Authorization", `Bearer ${token}`)
    .send({ question: "What are the fees?" })
    .buffer(true)
    .parse((stream, callback) => {
      let text = "";
      stream.setEncoding("utf8");
      stream.on("data", (chunk: string) => (text += chunk));
      stream.on("end", () => callback(null, text));
    });
  const raw = res.body as string;
  return { status: res.status, error: res.status === 200 ? null : (JSON.parse(raw) as { error: string }).error, raw };
}

async function usageOf(token: string) {
  const res = await request(t.app).get("/usage").set("Authorization", `Bearer ${token}`);
  expect(res.status).toBe(200);
  return usageDtoSchema.parse(res.body.usage);
}

describe("usage limits", () => {
  beforeEach(() => setup({}));

  it("GET /usage needs a token", async () => {
    expect((await request(t.app).get("/usage")).status).toBe(401);
  });

  it("caps uploads per day, counting new versions, and says when more are allowed", async () => {
    await setup({ uploadsPerDay: 2 });
    const id = await readyDocument(tokenA);
    expect((await upload(tokenA, `/documents/${id}/versions`)).status).toBe(202);

    const refused = await upload(tokenA);
    expect(refused.status).toBe(429);
    expect(refused.body.error).toBe("You've used all 2 uploads for today. You can upload again in about 24 hours.");
    // Nothing was stored for the refused upload.
    expect(t.storage.files.size).toBe(2);
    // Other users have their own allowance.
    expect((await upload(tokenB)).status).toBe(202);
  });

  it("doesn't give an upload back when the document is deleted", async () => {
    await setup({ uploadsPerDay: 1 });
    const id = await readyDocument(tokenA);
    await request(t.app).delete(`/documents/${id}`).set("Authorization", `Bearer ${tokenA}`).expect(204);
    expect((await upload(tokenA)).status).toBe(429);
  });

  it("allows uploads again once the oldest one is 24 hours old", async () => {
    await setup({ uploadsPerDay: 1 });
    await readyDocument(tokenA);
    expect((await upload(tokenA)).status).toBe(429);
    const later = Date.now() + USAGE_WINDOW_MS + 1000;
    t.usage.now = () => new Date(later);
    expect((await upload(tokenA)).status).toBe(202);
  });

  it("doesn't count uploads that were refused or failed", async () => {
    await setup({ uploadsPerDay: 1 });
    // A bad file is refused before it counts.
    expect((await upload(tokenA, "/documents", Buffer.from("not a pdf"))).status).toBe(400);
    // A version for a missing document is given back.
    expect((await upload(tokenA, "/documents/99999999-9999-4999-8999-999999999999/versions")).status).toBe(404);
    expect((await usageOf(tokenA)).uploads.used).toBe(0);
    expect((await upload(tokenA)).status).toBe(202);
  });

  it("caps how many documents a user keeps, but still allows new versions", async () => {
    await setup({ documents: 1 });
    const id = await readyDocument(tokenA);
    const refused = await upload(tokenA);
    expect(refused.status).toBe(429);
    expect(refused.body.error).toBe(
      "You can keep up to 1 documents. Delete one to add another, or upload a new version of an existing one.",
    );
    expect((await upload(tokenA, `/documents/${id}/versions`)).status).toBe(202);
    await request(t.app).delete(`/documents/${id}`).set("Authorization", `Bearer ${tokenA}`).expect(204);
    expect((await upload(tokenA)).status).toBe(202);
  });

  it("caps questions per day without creating an empty chat", async () => {
    await setup({ questionsPerDay: 2 });
    await readyDocument(tokenA);
    expect((await ask(tokenA, CHATS[0]!)).status).toBe(200);
    expect((await ask(tokenA, CHATS[0]!)).status).toBe(200);

    const refused = await ask(tokenA, CHATS[1]!);
    expect(refused.status).toBe(429);
    expect(refused.error).toBe("You've asked 2 questions today, the daily limit. You can ask again in about 24 hours.");
    expect(t.asker.calls).toHaveLength(2);
    const chats = await request(t.app).get("/conversations").set("Authorization", `Bearer ${tokenA}`);
    expect(chats.body.conversations).toHaveLength(1);
  });

  it("gives a question back when answering fails on our side", async () => {
    await setup({ questionsPerDay: 1 });
    await readyDocument(tokenA);
    t.asker.respond = async () => {
      throw new Error("model down");
    };
    const failed = await ask(tokenA, CHATS[0]!);
    expect(failed.raw).toContain('"type":"error"');
    expect((await usageOf(tokenA)).questions.used).toBe(0);

    t.asker.respond = async () => ({ kind: "not_found" });
    expect((await ask(tokenA, CHATS[2]!)).status).toBe(200);
  });

  it("reports usage and limits for the signed-in user only", async () => {
    await setup({ documents: 5, uploadsPerDay: 10, questionsPerDay: 50 });
    await readyDocument(tokenA);
    await ask(tokenA, CHATS[0]!);
    const usage = await usageOf(tokenA);
    expect(usage.documents).toEqual({ used: 1, limit: 5 });
    expect(usage.uploads).toMatchObject({ used: 1, limit: 10 });
    expect(usage.questions).toMatchObject({ used: 1, limit: 50 });
    expect(Date.parse(usage.uploads.resetsAt!)).toBeGreaterThan(Date.now() + USAGE_WINDOW_MS - 60_000);

    const other = await usageOf(tokenB);
    expect(other).toEqual({
      documents: { used: 0, limit: 5 },
      uploads: { used: 0, limit: 10, resetsAt: null },
      questions: { used: 0, limit: 50, resetsAt: null },
    });
  });
});

describe("waitText", () => {
  const now = new Date("2026-12-12T10:00:00Z");
  const at = (minutes: number) => new Date(now.getTime() + minutes * 60_000);

  it("uses minutes under an hour and rounded hours above", () => {
    expect(waitText(at(0.2), now)).toBe("in 1 minute");
    expect(waitText(at(42), now)).toBe("in 42 minutes");
    expect(waitText(at(65), now)).toBe("in about 1 hour");
    expect(waitText(at(170), now)).toBe("in about 3 hours");
  });
});
