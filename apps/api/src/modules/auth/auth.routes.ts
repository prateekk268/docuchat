import { Router, type RequestHandler } from "express";

import { currentUser } from "../../middleware/require-auth.js";

/** Routes about the signed-in user. Mount behind requireAuth. */
export function createAuthRouter(requireAuth: RequestHandler): Router {
  const router = Router();

  router.get("/me", requireAuth, (req, res) => {
    const user = currentUser(req);
    res.json({ id: user.id, email: user.email });
  });

  return router;
}
