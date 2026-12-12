import { createApp } from "./app.js";
import { loadEnv } from "./config/env.js";
import { createPool, POOL_SIZES } from "./db/pool.js";
import { createJobQueue, startBoss } from "./jobs/queue.js";
import { createSupabaseTokenVerifier } from "./modules/auth/token-verifier.js";
import { createPgChatsRepository } from "./modules/chats/chats.repository.js";
import { createPgDocumentsRepository } from "./modules/documents/documents.repository.js";
import { EventHub } from "./modules/events/event-hub.js";
import { listenForDocumentEvents } from "./modules/events/pg-listener.js";
import { createPgUsageRepository } from "./modules/usage/usage.repository.js";
import { createOpenAIAgent } from "./rag/ask/agent.js";
import { createAsker } from "./rag/ask/answer.js";
import { createPgRetriever, SEARCH_SESSION_SETTINGS } from "./rag/ask/retrieve.js";
import { createOpenAIEmbedder } from "./rag/embed.js";
import { createSupabaseStorage } from "./storage/document-storage.js";

const env = loadEnv();
// Busy moments queue for a connection: the Session pooler caps clients (see POOL_SIZES).
const pool = createPool(env.DB_URL, env.DB_CA_CERT, POOL_SIZES.api, SEARCH_SESSION_SETTINGS);
const boss = await startBoss(env.DB_URL, env.DB_CA_CERT, "api");
const events = new EventHub();
const listener = listenForDocumentEvents(env.DB_URL, env.DB_CA_CERT, events);

const app = createApp({
  env,
  verifyToken: createSupabaseTokenVerifier(env.SUPABASE_URL),
  documents: createPgDocumentsRepository(pool, createJobQueue(boss)),
  storage: createSupabaseStorage(env.SUPABASE_URL, env.SUPABASE_SECRET_KEY),
  events,
  chats: createPgChatsRepository(pool),
  usage: createPgUsageRepository(pool),
  limits: {
    documents: env.MAX_DOCUMENTS_PER_USER,
    uploadsPerDay: env.MAX_UPLOADS_PER_DAY,
    questionsPerDay: env.MAX_QUESTIONS_PER_DAY,
  },
  ask: createAsker({
    embedder: createOpenAIEmbedder(env.OPENAI_API_KEY, env.OPENAI_EMBEDDING_MODEL),
    retriever: createPgRetriever(pool),
    models: createOpenAIAgent(env.AGENT_API_KEY, { fast: env.AGENT_FAST_MODEL, answer: env.AGENT_ANSWER_MODEL }),
  }),
});

const server = app.listen(env.PORT, () => {
  console.log(`API listening on http://localhost:${env.PORT}`);
});

async function shutdown(signal: string): Promise<void> {
  console.log(`${signal} received, shutting down`);
  // Open event streams never end on their own; close them so the server can stop.
  server.closeAllConnections();
  server.close();
  await listener.stop();
  await boss.stop({ graceful: true });
  await pool.end();
  process.exit(0);
}

process.on("SIGTERM", () => void shutdown("SIGTERM"));
process.on("SIGINT", () => void shutdown("SIGINT"));
