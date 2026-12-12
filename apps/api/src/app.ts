import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";

import type { Env } from "./config/env.js";
import { errorHandler, notFound } from "./middleware/errors.js";
import { createRequireAuth } from "./middleware/require-auth.js";
import { createAuthRouter } from "./modules/auth/auth.routes.js";
import type { TokenVerifier } from "./modules/auth/token-verifier.js";
import type { ChatsRepository } from "./modules/chats/chats.repository.js";
import { createChatsRouter } from "./modules/chats/chats.routes.js";
import type { DocumentsRepository } from "./modules/documents/documents.repository.js";
import { createDocumentsRouter } from "./modules/documents/documents.routes.js";
import type { EventHub } from "./modules/events/event-hub.js";
import { createEventsRouter } from "./modules/events/events.routes.js";
import { healthRouter } from "./modules/health/health.routes.js";
import type { UsageLimits, UsageRepository } from "./modules/usage/usage.repository.js";
import { createUsageRouter } from "./modules/usage/usage.routes.js";
import type { Asker } from "./rag/ask/answer.js";
import type { DocumentStorage } from "./storage/document-storage.js";

export type AppDeps = {
  env: Pick<Env, "WEB_ORIGIN">;
  verifyToken: TokenVerifier;
  documents: DocumentsRepository;
  storage: DocumentStorage;
  events: EventHub;
  chats: ChatsRepository;
  ask: Asker;
  usage: UsageRepository;
  limits: UsageLimits;
};

export function createApp(deps: AppDeps): Express {
  const { env, verifyToken, documents, storage, events, chats, ask, usage, limits } = deps;
  const app = express();
  const requireAuth = createRequireAuth(verifyToken);

  app.disable("x-powered-by");
  app.use(helmet());
  app.use(cors({ origin: env.WEB_ORIGIN }));
  app.use(express.json({ limit: "1mb" }));

  app.use("/health", healthRouter);
  app.use(createAuthRouter(requireAuth));
  app.use(createDocumentsRouter({ requireAuth, repository: documents, storage, usage, limits }));
  app.use(createEventsRouter(requireAuth, events));
  app.use(createChatsRouter({ requireAuth, repository: chats, ask, usage, limits }));
  app.use(createUsageRouter({ requireAuth, usage, limits }));

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
