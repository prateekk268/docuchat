import type { AddressInfo } from "node:net";

import { afterEach, describe, expect, it } from "vitest";

import { EventHub } from "../src/modules/events/event-hub.js";

import { createTestAuth } from "./helpers/auth.js";

const USER_A = "11111111-1111-1111-1111-111111111111";
const USER_B = "22222222-2222-2222-2222-222222222222";
const DOC = "33333333-3333-3333-3333-333333333333";

describe("EventHub", () => {
  it("delivers an event only to that user's listeners", () => {
    const hub = new EventHub();
    const a: unknown[] = [];
    const b: unknown[] = [];
    hub.subscribe(USER_A, (e) => a.push(e));
    hub.subscribe(USER_B, (e) => b.push(e));
    hub.publish(USER_A, { type: "document.deleted", documentId: DOC });
    expect(a).toHaveLength(1);
    expect(b).toHaveLength(0);
  });

  it("forgets listeners that unsubscribe", () => {
    const hub = new EventHub();
    const stop = hub.subscribe(USER_A, () => undefined);
    expect(hub.connectionCount).toBe(1);
    stop();
    expect(hub.connectionCount).toBe(0);
  });
});

describe("GET /events", () => {
  const closers: Array<() => void> = [];
  afterEach(() => closers.splice(0).forEach((close) => close()));

  it("streams the signed-in user's events, and nobody else's", async () => {
    const t = await createTestAuth();
    const server = t.app.listen(0);
    closers.push(() => server.close());
    const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    async function open(sub: string) {
      const controller = new AbortController();
      closers.push(() => controller.abort());
      const res = await fetch(`${base}/events`, {
        headers: { Authorization: `Bearer ${await t.signToken({ sub })}` },
        signal: controller.signal,
      });
      expect(res.headers.get("content-type")).toMatch(/text\/event-stream/);
      const reader = res.body!.getReader();
      let text = "";
      return {
        async readUntil(needle: string, ms = 1000) {
          const deadline = Date.now() + ms;
          while (!text.includes(needle) && Date.now() < deadline) {
            const chunk = await Promise.race([
              reader.read(),
              new Promise<null>((r) => setTimeout(() => r(null), deadline - Date.now())),
            ]);
            if (!chunk || chunk.done) break;
            text += new TextDecoder().decode(chunk.value);
          }
          return text;
        },
      };
    }

    const a = await open(USER_A);
    const b = await open(USER_B);
    await a.readUntil(": connected");
    await b.readUntil(": connected");
    expect(t.events.connectionCount).toBe(2);

    t.events.publish(USER_A, { type: "document.deleted", documentId: DOC });
    expect(await a.readUntil(DOC)).toContain(`data: {"type":"document.deleted","documentId":"${DOC}"}`);
    expect(await b.readUntil(DOC, 300)).not.toContain(DOC);
  });
});
