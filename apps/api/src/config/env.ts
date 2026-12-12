import { z } from "zod";

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  PORT: z.coerce.number().int().positive().default(4000),
  // Origin of the Next.js app, allowed by CORS.
  WEB_ORIGIN: z.url().default("http://localhost:3000"),
  // Supabase project URL, e.g. https://<ref>.supabase.co. Used to verify login tokens.
  SUPABASE_URL: z.url(),
  // Server-only Supabase key (sb_secret_…) for private Storage. Never sent to the browser.
  SUPABASE_SECRET_KEY: z.string().min(1),
  // Postgres connection string: Supabase's Session pooler (works over IPv4 and IPv6).
  DB_URL: z.string().regex(/^postgres(ql)?:\/\//, "Must be a postgres:// connection string"),
  // Optional PEM of the Supabase CA, to verify the database's TLS certificate.
  DB_CA_CERT: z.string().optional(),
  OPENAI_API_KEY: z.string().min(1),
  OPENAI_EMBEDDING_MODEL: z.string().default("text-embedding-3-small"),
  // OpenAI key for the question-answering steps (routing, grading, answers).
  AGENT_API_KEY: z.string().min(1),
  // Routes each message (and rewrites follow-ups) and grades passages; must be fast.
  AGENT_FAST_MODEL: z.string().default("gpt-5.4-mini"),
  // Writes the cited answer.
  AGENT_ANSWER_MODEL: z.string().default("gpt-5.4-mini"),
  // Per-user limits, so open sign-up can't run up the OpenAI bill. Per rolling 24 hours,
  // except documents (how many one user may keep).
  MAX_DOCUMENTS_PER_USER: z.coerce.number().int().positive().default(25),
  MAX_UPLOADS_PER_DAY: z.coerce.number().int().positive().default(20),
  MAX_QUESTIONS_PER_DAY: z.coerce.number().int().positive().default(100),
});

export type Env = z.infer<typeof envSchema>;

/** Parses process.env once at startup and fails fast with a readable message. */
export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const result = envSchema.safeParse(source);
  if (!result.success) {
    console.error("Invalid environment variables:\n" + z.prettifyError(result.error));
    process.exit(1);
  }
  if (result.data.NODE_ENV === "production" && !result.data.DB_CA_CERT) {
    console.warn(
      "DB_CA_CERT is not set: database connections are encrypted but the server's certificate " +
        "is not verified. Set it to the Supabase CA certificate (Database settings → SSL).",
    );
  }
  return result.data;
}
