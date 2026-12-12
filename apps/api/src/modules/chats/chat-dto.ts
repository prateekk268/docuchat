import { z } from "zod";

/**
 * Chat shapes sent to the browser. Mirrored in apps/web/src/lib/api/chats.ts:
 * change both together.
 */

export const citationDtoSchema = z.object({
  /** The [n] marker in the answer text. */
  n: z.number().int().positive(),
  documentId: z.string(),
  documentName: z.string(),
  version: z.number().int().positive(),
  heading: z.string().nullable(),
  pageStart: z.number().int().nullable(),
  pageEnd: z.number().int().nullable(),
  /** The passage exactly as stored. */
  excerpt: z.string(),
});
export type CitationDto = z.infer<typeof citationDtoSchema>;

export const messageDtoSchema = z.discriminatedUnion("kind", [
  z.object({ id: z.string(), kind: z.literal("question"), text: z.string() }),
  z.object({ id: z.string(), kind: z.literal("answer"), text: z.string(), citations: z.array(citationDtoSchema) }),
  z.object({ id: z.string(), kind: z.literal("not_found"), searchedCount: z.number().int().nonnegative() }),
  z.object({ id: z.string(), kind: z.literal("removed") }),
  /** A conversational reply ("Hi!"): nothing from the documents, so no citations. */
  z.object({ id: z.string(), kind: z.literal("reply"), text: z.string() }),
]);
export type MessageDto = z.infer<typeof messageDtoSchema>;

export const chatScopeDtoSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("all") }),
  /** `documentId` is null once the document has been deleted. */
  z.object({ kind: z.literal("document"), documentId: z.string().nullable(), documentName: z.string() }),
]);
export type ChatScopeDto = z.infer<typeof chatScopeDtoSchema>;

export const conversationDtoSchema = z.object({
  id: z.string(),
  title: z.string(),
  scope: chatScopeDtoSchema,
  messages: z.array(messageDtoSchema),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type ConversationDto = z.infer<typeof conversationDtoSchema>;

/** Body of POST /conversations/:id/messages. `scope` is used only when the chat is new. */
export const askRequestSchema = z.object({
  question: z.string().trim().min(1, "Type a question.").max(2000, "Questions can be up to 2,000 characters."),
  scope: z
    .discriminatedUnion("kind", [
      z.object({ kind: z.literal("all") }),
      z.object({ kind: z.literal("document"), documentId: z.uuid() }),
    ])
    .optional(),
});
export type AskRequest = z.infer<typeof askRequestSchema>;

/** Server-Sent Events of one answer, in order: question, stage…, delta…, then done or error. */
export const askEventSchema = z.discriminatedUnion("type", [
  /** The saved question; first event. */
  z.object({ type: z.literal("question"), message: messageDtoSchema }),
  z.object({ type: z.literal("stage"), stage: z.enum(["searching", "reading", "writing"]) }),
  /** Answer text as written. Its markers use draft numbers; `done` has the checked answer. */
  z.object({ type: z.literal("delta"), text: z.string() }),
  z.object({ type: z.literal("done"), message: messageDtoSchema }),
  z.object({ type: z.literal("error"), error: z.string() }),
]);
export type AskEvent = z.infer<typeof askEventSchema>;
