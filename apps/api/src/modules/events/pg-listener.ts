import pg from "pg";

import { connectionOptions } from "../../db/pool.js";
import { DOCUMENT_EVENTS_CHANNEL, documentNotificationSchema } from "../documents/document-dto.js";

import type { EventHub } from "./event-hub.js";

/**
 * Holds one Postgres connection that LISTENs for document events (sent by the API and
 * the worker with pg_notify) and hands each one to the user it belongs to.
 * Reconnects on failure and then tells every open stream to reload, since
 * notifications sent while disconnected are lost.
 */
export function listenForDocumentEvents(
  connectionString: string,
  caCert: string | undefined,
  hub: EventHub,
): { stop: () => Promise<void> } {
  let client: pg.Client | null = null;
  let stopped = false;
  let retryMs = 1000;
  let timer: NodeJS.Timeout | undefined;

  async function connect(isReconnect: boolean): Promise<void> {
    const next = new pg.Client({ connectionString, ...connectionOptions(caCert) });
    next.on("notification", (message) => {
      if (message.channel !== DOCUMENT_EVENTS_CHANNEL || !message.payload) return;
      let json: unknown;
      try {
        json = JSON.parse(message.payload);
      } catch {
        return;
      }
      const parsed = documentNotificationSchema.safeParse(json);
      if (parsed.success) hub.publish(parsed.data.userId, parsed.data.event);
    });
    next.on("error", (err) => {
      console.error("Event listener connection error:", err.message);
      scheduleReconnect(next);
    });
    next.on("end", () => scheduleReconnect(next));

    try {
      await next.connect();
      await next.query(`listen ${DOCUMENT_EVENTS_CHANNEL}`);
      client = next;
      retryMs = 1000;
      if (isReconnect) hub.broadcast({ type: "resync" });
    } catch (err) {
      console.error("Event listener could not connect:", err instanceof Error ? err.message : err);
      scheduleReconnect(next);
    }
  }

  function scheduleReconnect(failed: pg.Client): void {
    if (stopped || timer || (client !== null && client !== failed)) return;
    client = null;
    failed.removeAllListeners();
    failed.end().catch(() => undefined);
    timer = setTimeout(() => {
      timer = undefined;
      void connect(true);
    }, retryMs);
    retryMs = Math.min(retryMs * 2, 30_000);
  }

  void connect(false);

  return {
    async stop() {
      stopped = true;
      clearTimeout(timer);
      await client?.end().catch(() => undefined);
    },
  };
}
