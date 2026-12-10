import cors from "cors";
import express, { type Express } from "express";
import helmet from "helmet";

import type { Env } from "./config/env.js";
import { errorHandler, notFound } from "./middleware/errors.js";
import { createRequireAuth } from "./middleware/require-auth.js";
import { createAuthRouter } from "./modules/auth/auth.routes.js";
import type { TokenVerifier } from "./modules/auth/token-verifier.js";
import { healthRouter } from "./modules/health/health.routes.js";

export type AppDeps = {
  env: Pick<Env, "WEB_ORIGIN">;
  verifyToken: TokenVerifier;
};

export function createApp({ env, verifyToken }: AppDeps): Express {
  const app = express();
  const requireAuth = createRequireAuth(verifyToken);

  app.disable("x-powered-by");
  app.use(helmet());
  app.use(cors({ origin: env.WEB_ORIGIN }));
  app.use(express.json({ limit: "1mb" }));

  app.use("/health", healthRouter);
  app.use(createAuthRouter(requireAuth));

  app.use(notFound);
  app.use(errorHandler);

  return app;
}
