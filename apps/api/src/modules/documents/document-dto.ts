import { z } from "zod";

export const documentStatuses = ["queued", "parsing", "chunking", "embedding", "ready", "failed"] as const;
export type DocumentStatus = (typeof documentStatuses)[number];

/** What the browser gets for a document: its current version's state. Never document text. */
export const documentDtoSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  version: z.number().int().positive(),
  status: z.enum(documentStatuses),
  /** 0–100 across all stages. */
  progress: z.number().int().min(0).max(100),
  pageCount: z.number().int().nullable(),
  failureReason: z.string().nullable(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type DocumentDto = z.infer<typeof documentDtoSchema>;

export const documentEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("document.updated"), document: documentDtoSchema }),
  z.object({ type: z.literal("document.deleted"), documentId: z.uuid() }),
  /** Events may have been missed (e.g. the database connection dropped): reload the list. */
  z.object({ type: z.literal("resync") }),
]);
export type DocumentEvent = z.infer<typeof documentEventSchema>;

/** Postgres NOTIFY channel carrying document events from the API and worker to every API instance. */
export const DOCUMENT_EVENTS_CHANNEL = "document_events";

/** NOTIFY payload. `userId` decides who receives the event and is never sent to the browser. */
export const documentNotificationSchema = z.object({
  userId: z.uuid(),
  event: documentEventSchema,
});
export type DocumentNotification = z.infer<typeof documentNotificationSchema>;
