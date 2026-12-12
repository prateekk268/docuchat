import { Router, type RequestHandler, type Response } from "express";
import { z } from "zod";

import { currentUser } from "../../middleware/require-auth.js";
import type { Asker } from "../../rag/ask/answer.js";

import type { AskEvent, ChatScopeDto } from "./chat-dto.js";
import { askRequestSchema } from "./chat-dto.js";
import { titleFrom, type AskBlocker, type ChatsRepository } from "./chats.repository.js";

type ChatsRouterDeps = {
  requireAuth: RequestHandler;
  repository: ChatsRepository;
  ask: Asker;
};

const idParam = z.object({ id: z.uuid() });

/** Answers one user may have in progress at once (each one costs model calls). */
export const MAX_ANSWERS_PER_USER = 2;

const ANSWER_FAILED = "Couldn't answer right now. Try again in a moment.";

function blockerMessage(blocker: AskBlocker, scope: ChatScopeDto): string {
  const name = scope.kind === "document" ? scope.documentName : "";
  switch (blocker) {
    case "no_documents":
      return "You have no ready documents to search yet. Upload one and wait until it's ready.";
    case "processing":
      return `${name} is still processing. You can ask once it's ready.`;
    case "failed":
      return `${name} couldn't be read, so it can't be searched. Upload a new version to try again.`;
    case "deleted":
      return "This chat's document was deleted. Start a new chat to keep asking.";
  }
}

function openEventStream(res: Response): (event: AskEvent) => void {
  res.writeHead(200, {
    "Content-Type": "text/event-stream; charset=utf-8",
    "Cache-Control": "no-cache, no-transform",
    Connection: "keep-alive",
    "X-Accel-Buffering": "no",
  });
  return (event) => {
    if (!res.writableEnded) res.write(`data: ${JSON.stringify(event)}\n\n`);
  };
}

export function createChatsRouter({ requireAuth, repository, ask }: ChatsRouterDeps): Router {
  const router = Router();
  const answering = new Map<string, number>();

  router.get("/conversations", requireAuth, async (req, res) => {
    res.json({ conversations: await repository.list(currentUser(req).id) });
  });

  /**
   * Asks a question in a chat and streams the answer (Server-Sent Events). The chat
   * is created on its first question, with the scope from the body; after that the
   * stored scope is used and the body's is ignored, so a chat's scope can't change.
   */
  router.post("/conversations/:id/messages", requireAuth, async (req, res) => {
    const params = idParam.safeParse(req.params);
    if (!params.success) return void res.status(404).json({ error: "Not found" });
    const body = askRequestSchema.safeParse(req.body);
    if (!body.success) {
      return void res.status(400).json({ error: body.error.issues[0]?.message ?? "Invalid question." });
    }

    const user = currentUser(req);
    const conversationId = params.data.id;
    const { question } = body.data;

    const existing = await repository.find(user.id, conversationId);
    let scope: ChatScopeDto;
    if (existing) {
      scope = existing.scope;
    } else if (body.data.scope?.kind === "document") {
      const documentName = await repository.documentName(user.id, body.data.scope.documentId);
      if (documentName === null) return void res.status(404).json({ error: "That document wasn't found." });
      scope = { kind: "document", documentId: body.data.scope.documentId, documentName };
    } else {
      scope = { kind: "all" };
    }

    const readiness = await repository.readiness(user.id, scope);
    if (readiness.blocker) return void res.status(409).json({ error: blockerMessage(readiness.blocker, scope) });

    if (!existing && !(await repository.create(user.id, { id: conversationId, title: titleFrom(question), scope }))) {
      // The id belongs to another user's chat (or this user's, created a moment ago).
      if (!(await repository.find(user.id, conversationId))) return void res.status(404).json({ error: "Not found" });
    }

    const running = answering.get(user.id) ?? 0;
    if (running >= MAX_ANSWERS_PER_USER) {
      return void res.status(429).json({ error: "Wait for your other answers to finish, then try again." });
    }
    answering.set(user.id, running + 1);

    const controller = new AbortController();
    res.on("close", () => {
      if (!res.writableEnded) controller.abort();
    });

    try {
      const history = await repository.history(user.id, conversationId);
      const saved = await repository.addQuestion(user.id, conversationId, question);
      const send = openEventStream(res);
      send({ type: "question", message: saved });

      try {
        const result = await ask(
          {
            userId: user.id,
            documentId: scope.kind === "document" ? scope.documentId : null,
            documentNames: readiness.documentNames,
            question,
            history,
          },
          { stage: (stage) => send({ type: "stage", stage }), delta: (text) => send({ type: "delta", text }) },
          controller.signal,
        );
        if (controller.signal.aborted) return;
        const message = await repository.saveAnswer(user.id, conversationId, result, readiness.searchable);
        send({ type: "done", message });
      } catch (err) {
        if (controller.signal.aborted) return;
        // The stack only: never the question, passages or answer.
        console.error("Answer failed:", err instanceof Error ? err.stack : err);
        send({ type: "error", error: ANSWER_FAILED });
      } finally {
        res.end();
      }
    } finally {
      const left = (answering.get(user.id) ?? 1) - 1;
      if (left > 0) answering.set(user.id, left);
      else answering.delete(user.id);
    }
  });

  return router;
}
