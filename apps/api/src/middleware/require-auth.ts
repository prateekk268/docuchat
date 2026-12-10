import type { Request, RequestHandler } from "express";

import type { AuthUser, TokenVerifier } from "../modules/auth/token-verifier.js";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      /** Set by requireAuth. Always present in handlers mounted after it. */
      user?: AuthUser;
    }
  }
}

/**
 * Rejects the request with 401 unless it carries a valid
 * `Authorization: Bearer <access token>` header. The user id from the verified
 * token is the only identity handlers may trust — never one from the body or query.
 */
export function createRequireAuth(verifyToken: TokenVerifier): RequestHandler {
  return async (req, res, next) => {
    const header = req.get("authorization");
    const match = header?.match(/^Bearer\s+(\S+)$/i);
    if (!match?.[1]) {
      res.status(401).json({ error: "Sign in required" });
      return;
    }

    try {
      req.user = await verifyToken(match[1]);
      next();
    } catch {
      res.status(401).json({ error: "Your session has expired. Sign in again." });
    }
  };
}

/** Returns the authenticated user. Use only in routes behind requireAuth. */
export function currentUser(req: Request): AuthUser {
  if (!req.user) {
    throw new Error("currentUser() called on a route without requireAuth");
  }
  return req.user;
}
