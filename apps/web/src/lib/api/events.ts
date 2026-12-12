import { z } from "zod";

import { accessToken, apiUrl } from "./client";
import { documentDtoSchema } from "./documents";
import { readSse } from "./sse";

export const documentEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("document.updated"), document: documentDtoSchema }),
  z.object({ type: z.literal("document.deleted"), documentId: z.string() }),
  z.object({ type: z.literal("resync") }),
]);
export type DocumentEvent = z.infer<typeof documentEventSchema>;

type Handlers = {
  onEvent: (event: DocumentEvent) => void;
  /** Called each time the stream (re)opens: events may have been missed, so reload state. */
  onOpen: () => void;
};

/**
 * Listens to the signed-in user's document events (Server-Sent Events from GET /events).
 * Uses fetch() rather than EventSource so the request carries the Bearer token.
 * Reconnects with backoff, with a fresh token each time, until `signal` aborts.
 */
export async function listenToDocumentEvents(signal: AbortSignal, handlers: Handlers): Promise<void> {
  let delay = 1000;
  while (!signal.aborted) {
    try {
      const res = await fetch(apiUrl("/events"), {
        headers: { Authorization: `Bearer ${await accessToken()}`, Accept: "text/event-stream" },
        signal,
      });
      if (!res.ok || !res.body) throw new Error(`Event stream failed (${res.status})`);
      delay = 1000;
      handlers.onOpen();
      await readSse(res.body, (data) => {
        const parsed = documentEventSchema.safeParse(data);
        if (parsed.success) handlers.onEvent(parsed.data);
      });
    } catch {
      if (signal.aborted) return;
    }
    await new Promise((resolve) => setTimeout(resolve, delay));
    delay = Math.min(delay * 2, 30_000);
  }
}
