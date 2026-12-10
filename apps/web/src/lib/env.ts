import { z } from "zod";

const publicEnvSchema = z.object({
  NEXT_PUBLIC_SUPABASE_URL: z.url(),
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
  NEXT_PUBLIC_API_URL: z.url(),
});

export type PublicEnv = z.infer<typeof publicEnvSchema>;

let cached: PublicEnv | undefined;

/**
 * Browser-safe settings. Read lazily (not at import time) so pages that don't
 * need them still build without a .env.local.
 *
 * Each variable is referenced by its full literal name because Next.js only
 * inlines `process.env.NEXT_PUBLIC_*` when written out like this.
 */
export function getPublicEnv(): PublicEnv {
  if (cached) return cached;

  const result = publicEnvSchema.safeParse({
    NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL,
    NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY,
    NEXT_PUBLIC_API_URL: process.env.NEXT_PUBLIC_API_URL,
  });

  if (!result.success) {
    throw new Error(
      "Missing or invalid web environment variables. Copy apps/web/.env.example to " +
        "apps/web/.env.local and fill it in.\n" +
        z.prettifyError(result.error),
    );
  }

  cached = result.data;
  return cached;
}
