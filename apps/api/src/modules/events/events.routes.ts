import { Router, type RequestHandler } from "express";

import { currentUser } from "../../middleware/require-auth.js";

import type { EventHub } from "./event-hub.js";

/** Keeps proxies from closing an idle stream. */
const HEARTBEAT_MS = 25_000;

/**
 * GET /events: a Server-Sent Events stream of the signed-in user's document events.
 * Authenticated like every other route (Bearer token), so the browser reads it with
 * fetch() rather than EventSource, which can't send headers. The token is checked when
 * the stream opens; the browser reconnects with a fresh token if it drops.
 */
export function createEventsRouter(requireAuth: RequestHandler, hub: EventHub): Router {
  const router = Router();

  router.get("/events", requireAuth, (req, res) => {
    const user = currentUser(req);
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.write(": connected\n\n");

    const unsubscribe = hub.subscribe(user.id, (event) => {
      res.write(`data: ${JSON.stringify(event)}\n\n`);
    });
    const heartbeat = setInterval(() => res.write(": ping\n\n"), HEARTBEAT_MS);

    req.on("close", () => {
      clearInterval(heartbeat);
      unsubscribe();
    });
  });

  return router;
}
