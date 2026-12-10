import { createApp } from "./app.js";
import { loadEnv } from "./config/env.js";
import { createSupabaseTokenVerifier } from "./modules/auth/token-verifier.js";

const env = loadEnv();
const app = createApp({
  env,
  verifyToken: createSupabaseTokenVerifier(env.SUPABASE_URL),
});

const server = app.listen(env.PORT, () => {
  console.log(`API listening on http://localhost:${env.PORT}`);
});

function shutdown(signal: string): void {
  console.log(`${signal} received, shutting down`);
  server.close(() => process.exit(0));
}

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
