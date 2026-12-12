import { Router, type RequestHandler, type Response } from "express";
import { z } from "zod";

import { currentUser } from "../../middleware/require-auth.js";
import type { Asker } from "../../rag/ask/answer.js";
import type { UsageLimits, UsageRepository } from "../usage/usage.repository.js";
import { limitMessages } from "../usage/usage.routes.js";

import type { AskEvent, ChatScopeDto } from "./chat-dto.js";
import { askRequestSchema } from "./chat-dto.js";
import { titleFrom, type AskBlocker, type ChatsRepository, type Readiness } from "./chats.repository.js";

type ChatsRouterDeps = {
  requireAuth: RequestHandler;
  repository: ChatsRepository;
  ask: Asker;
  usage: UsageRepository;
  limits: UsageLimits;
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

export function createChatsRouter({ requireAuth, repository, ask, usage, limits }: ChatsRouterDeps): Router {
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

    // Answers in progress are counted synchronously, so parallel requests can't slip past.
    const running = answering.get(user.id) ?? 0;
    if (running >= MAX_ANSWERS_PER_USER) {
      return void res.status(429).json({ error: "Wait for your other answers to finish, then try again." });
    }
    answering.set(user.id, running + 1);
    try {
      const quota = await usage.claim(user.id, "question", limits.questionsPerDay);
      if (!quota.allowed) {
        return void res.status(429).json({ error: limitMessages.questions(limits.questionsPerDay, quota.retryAt) });
      }
      // A question that fails on our side doesn't count against the user's daily limit.
      const giveBack = () =>
        usage.refund(user.id, quota.id).catch((err: unknown) => {
          console.error("Could not refund a question:", err instanceof Error ? err.message : err);
        });

      try {
        if (!existing && !(await repository.create(user.id, { id: conversationId, title: titleFrom(question), scope }))) {
          // The id belongs to another user's chat (or this user's, created a moment ago).
          if (!(await repository.find(user.id, conversationId))) {
            await giveBack();
            return void res.status(404).json({ error: "Not found" });
          }
        }
        const outcome = await streamAnswer(res, { repository, ask }, { userId: user.id, conversationId, question, scope, readiness });
        if (outcome === "failed") await giveBack();
      } catch (err) {
        await giveBack();
        throw err;
      }
    } finally {
      const left = (answering.get(user.id) ?? 1) - 1;
      if (left > 0) answering.set(user.id, left);
      else answering.delete(user.id);
    }
  });

  return router;
}

type AnswerRequest = {
  userId: string;
  conversationId: string;
  question: string;
  scope: ChatScopeDto;
  readiness: Readiness;
};

/**
 * Saves the question, streams the answer (Server-Sent Events) and saves it. Returns
 * "failed" when answering failed on our side, "done" otherwise (including when the
 * user closed the page: the model calls were made).
 */
async function streamAnswer(
  res: Response,
  { repository, ask }: { repository: ChatsRepository; ask: Asker },
  { userId, conversationId, question, scope, readiness }: AnswerRequest,
): Promise<"done" | "failed"> {
  const controller = new AbortController();
  res.on("close", () => {
    if (!res.writableEnded) controller.abort();
  });

  const history = await repository.history(userId, conversationId);
  const saved = await repository.addQuestion(userId, conversationId, question);
  const send = openEventStream(res);
  send({ type: "question", message: saved });

  try {
    const result = await ask(
      {
        userId,
        documentId: scope.kind === "document" ? scope.documentId : null,
        documentNames: readiness.documentNames,
        question,
        history,
      },
      { stage: (stage) => send({ type: "stage", stage }), delta: (text) => send({ type: "delta", text }) },
      controller.signal,
    );
    if (controller.signal.aborted) return "done";
    const message = await repository.saveAnswer(userId, conversationId, result, readiness.searchable);
    send({ type: "done", message });
    return "done";
  } catch (err) {
    if (controller.signal.aborted) return "done";
    // The stack only: never the question, passages or answer.
    console.error("Answer failed:", err instanceof Error ? err.stack : err);
    send({ type: "error", error: ANSWER_FAILED });
    return "failed";
  } finally {
    res.end();
  }
}
