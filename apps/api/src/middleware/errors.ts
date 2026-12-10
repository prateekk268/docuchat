import type { ErrorRequestHandler, RequestHandler } from "express";

export const notFound: RequestHandler = (_req, res) => {
  res.status(404).json({ error: "Not found" });
};

/**
 * Last-resort error handler. Never echo error details or request bodies to the
 * client: they may contain document content.
 */
export const errorHandler: ErrorRequestHandler = (err: unknown, _req, res, _next) => {
  console.error(err instanceof Error ? err.stack : err);
  res.status(500).json({ error: "Something went wrong" });
};
