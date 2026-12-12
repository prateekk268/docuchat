import { z } from "zod";

import { apiFetch } from "./client";

/** Mirrors usageDtoSchema in apps/api/src/modules/usage/usage.routes.ts. */
const windowSchema = z.object({ used: z.number().int(), limit: z.number().int(), resetsAt: z.string().nullable() });
export const usageDtoSchema = z.object({
  documents: z.object({ used: z.number().int(), limit: z.number().int() }),
  uploads: windowSchema,
  questions: windowSchema,
});
export type UsageDto = z.infer<typeof usageDtoSchema>;

export async function getUsage(): Promise<UsageDto> {
  const res = await apiFetch("/usage");
  return z.object({ usage: usageDtoSchema }).parse(await res.json()).usage;
}
