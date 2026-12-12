import { Router, type RequestHandler } from "express";
import { z } from "zod";

import { currentUser } from "../../middleware/require-auth.js";

import type { UsageLimits, UsageRepository } from "./usage.repository.js";

/** Mirrored in apps/web/src/lib/api/usage.ts. */
const windowDtoSchema = z.object({ used: z.number().int(), limit: z.number().int(), resetsAt: z.string().nullable() });
export const usageDtoSchema = z.object({
  documents: z.object({ used: z.number().int(), limit: z.number().int() }),
  uploads: windowDtoSchema,
  questions: windowDtoSchema,
});
export type UsageDto = z.infer<typeof usageDtoSchema>;

/** "in 12 minutes", "in about 3 hours": the user's clock and time zone don't matter. */
export function waitText(retryAt: Date, now = new Date()): string {
  const minutes = Math.max(1, Math.ceil((retryAt.getTime() - now.getTime()) / 60_000));
  if (minutes < 60) return `in ${minutes} minute${minutes === 1 ? "" : "s"}`;
  const hours = Math.round(minutes / 60);
  return `in about ${hours} hour${hours === 1 ? "" : "s"}`;
}

export const limitMessages = {
  documents: (limit: number) =>
    `You can keep up to ${limit} documents. Delete one to add another, or upload a new version of an existing one.`,
  uploads: (limit: number, retryAt: Date, now?: Date) =>
    `You've used all ${limit} uploads for today. You can upload again ${waitText(retryAt, now)}.`,
  questions: (limit: number, retryAt: Date, now?: Date) =>
    `You've asked ${limit} questions today, the daily limit. You can ask again ${waitText(retryAt, now)}.`,
};

export function createUsageRouter(deps: {
  requireAuth: RequestHandler;
  usage: UsageRepository;
  limits: UsageLimits;
}): Router {
  const { requireAuth, usage, limits } = deps;
  const router = Router();

  router.get("/usage", requireAuth, async (req, res) => {
    const summary = await usage.summary(currentUser(req).id);
    const dto: UsageDto = {
      documents: { used: summary.documents, limit: limits.documents },
      uploads: {
        used: summary.uploads.used,
        limit: limits.uploadsPerDay,
        resetsAt: summary.uploads.resetsAt?.toISOString() ?? null,
      },
      questions: {
        used: summary.questions.used,
        limit: limits.questionsPerDay,
        resetsAt: summary.questions.resetsAt?.toISOString() ?? null,
      },
    };
    res.json({ usage: dto });
  });

  return router;
}
