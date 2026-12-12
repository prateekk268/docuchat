import { z } from "zod";

import { accessToken, apiFetch, apiUrl, ApiError, errorFrom } from "./client";
import { readSse } from "./sse";

/** Mirrors apps/api/src/modules/chats/chat-dto.ts: change both together. */

export const citationDtoSchema = z.object({
  n: z.number().int().positive(),
  documentId: z.string(),
  documentName: z.string(),
  version: z.number().int().positive(),
  heading: z.string().nullable(),
  pageStart: z.number().int().nullable(),
  pageEnd: z.number().int().nullable(),
  excerpt: z.string(),
});
export type CitationDto = z.infer<typeof citationDtoSchema>;

export const messageDtoSchema = z.discriminatedUnion("kind", [
  z.object({ id: z.string(), kind: z.literal("question"), text: z.string() }),
  z.object({ id: z.string(), kind: z.literal("answer"), text: z.string(), citations: z.array(citationDtoSchema) }),
  z.object({ id: z.string(), kind: z.literal("not_found"), searchedCount: z.number().int().nonnegative() }),
  z.object({ id: z.string(), kind: z.literal("removed") }),
  z.object({ id: z.string(), kind: z.literal("reply"), text: z.string() }),
]);
export type MessageDto = z.infer<typeof messageDtoSchema>;

export const chatScopeDtoSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("all") }),
  z.object({ kind: z.literal("document"), documentId: z.string().nullable(), documentName: z.string() }),
]);

export const conversationDtoSchema = z.object({
  id: z.string(),
  title: z.string(),
  scope: chatScopeDtoSchema,
  messages: z.array(messageDtoSchema),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ConversationDto = z.infer<typeof conversationDtoSchema>;

export const askEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("question"), message: messageDtoSchema }),
  z.object({ type: z.literal("stage"), stage: z.enum(["searching", "reading", "writing"]) }),
  z.object({ type: z.literal("delta"), text: z.string() }),
  z.object({ type: z.literal("done"), message: messageDtoSchema }),
  z.object({ type: z.literal("error"), error: z.string() }),
]);
export type AskEvent = z.infer<typeof askEventSchema>;

export type AskScope = { kind: "all" } | { kind: "document"; documentId: string };

export async function listConversations(): Promise<ConversationDto[]> {
  const res = await apiFetch("/conversations");
  return z.object({ conversations: z.array(conversationDtoSchema) }).parse(await res.json()).conversations;
}

/**
 * Asks a question and calls `onEvent` for each streamed event. `scope` is used by the
 * server only when the chat is new; after that the chat's stored scope applies.
 * Rejects with an ApiError if the server refuses (e.g. the document is processing)
 * or the stream ends without an answer.
 */
export async function askQuestion(
  conversationId: string,
  question: string,
  scope: AskScope,
  onEvent: (event: AskEvent) => void,
  signal?: AbortSignal,
): Promise<void> {
  let res: Response;
  try {
    res = await fetch(apiUrl(`/conversations/${encodeURIComponent(conversationId)}/messages`), {
      method: "POST",
      headers: {
        Authorization: `Bearer ${await accessToken()}`,
        "Content-Type": "application/json",
        Accept: "text/event-stream",
      },
      body: JSON.stringify({ question, scope }),
      ...(signal && { signal }),
    });
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError(0, "Can't reach DocuChat right now. Check your connection and try again.");
  }
  if (!res.ok || !res.body) throw await errorFrom(res);

  let finished = false;
  try {
    await readSse(res.body, (data) => {
      const parsed = askEventSchema.safeParse(data);
      if (!parsed.success) return;
      if (parsed.data.type === "done" || parsed.data.type === "error") finished = true;
      onEvent(parsed.data);
    });
  } catch {
    // The connection dropped; handled below.
  }
  if (!finished) throw new ApiError(0, "The answer was interrupted. Ask again.");
}
