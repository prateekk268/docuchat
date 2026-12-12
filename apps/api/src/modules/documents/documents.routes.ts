import { createHash, randomUUID } from "node:crypto";

import { Router, type RequestHandler } from "express";
import multer from "multer";
import { z } from "zod";

import { currentUser } from "../../middleware/require-auth.js";
import { storagePath, type DocumentStorage } from "../../storage/document-storage.js";
import type { UsageLimits, UsageRepository } from "../usage/usage.repository.js";
import { limitMessages } from "../usage/usage.routes.js";

import type { DocumentsRepository, NewUpload } from "./documents.repository.js";
import { checkUpload, cleanFileName, decodeMultipartName, MAX_UPLOAD_BYTES } from "./file-check.js";

type DocumentsRouterDeps = {
  requireAuth: RequestHandler;
  repository: DocumentsRepository;
  storage: DocumentStorage;
  usage: UsageRepository;
  limits: UsageLimits;
};

/** A stored file plus the upload it used from the user's daily limit (refunded if saving fails). */
type StoredUpload = NewUpload & { usageId: string };

const idParam = z.object({ id: z.uuid() });

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 0, parts: 2 },
});

/** Accepts one file in the "file" field and turns multer's errors into clear 4xx answers. */
const receiveFile: RequestHandler = (req, res, next) => {
  upload.single("file")(req, res, (err: unknown) => {
    if (!err) return next();
    if (err instanceof multer.MulterError) {
      if (err.code === "LIMIT_FILE_SIZE") return res.status(413).json({ error: "Files can be up to 25 MB." });
      return res.status(400).json({ error: 'Send exactly one file in the "file" field.' });
    }
    next(err);
  });
};

export function createDocumentsRouter({ requireAuth, repository, storage, usage, limits }: DocumentsRouterDeps): Router {
  const router = Router();

  /**
   * Checks the file and the user's limits, stores the file, and returns what to save.
   * Responds and returns null on a bad file or a reached limit.
   */
  async function storeUpload(
    req: Parameters<RequestHandler>[0],
    res: Parameters<RequestHandler>[1],
    documentId: string,
    isNewDocument: boolean,
  ): Promise<StoredUpload | null> {
    const file = req.file;
    if (!file) {
      res.status(400).json({ error: 'Send exactly one file in the "file" field.' });
      return null;
    }
    const name = cleanFileName(decodeMultipartName(file.originalname));
    const check = checkUpload(name, file.buffer);
    if (!check.ok) {
      res.status(400).json({ error: check.error });
      return null;
    }

    const user = currentUser(req);
    if (isNewDocument && (await usage.documentCount(user.id)) >= limits.documents) {
      res.status(429).json({ error: limitMessages.documents(limits.documents) });
      return null;
    }
    const claim = await usage.claim(user.id, "upload", limits.uploadsPerDay);
    if (!claim.allowed) {
      res.status(429).json({ error: limitMessages.uploads(limits.uploadsPerDay, claim.retryAt) });
      return null;
    }

    const versionId = randomUUID();
    const path = storagePath(user.id, documentId, versionId);
    try {
      await storage.put(path, file.buffer, check.mimeType);
    } catch (err) {
      await refund(user.id, claim.id);
      throw err;
    }
    return {
      usageId: claim.id,
      userId: user.id,
      documentId,
      versionId,
      name,
      storagePath: path,
      mimeType: check.mimeType,
      sizeBytes: file.size,
      sha256: createHash("sha256").update(file.buffer).digest("hex"),
    };
  }

  async function refund(userId: string, usageId: string): Promise<void> {
    await usage.refund(userId, usageId).catch((err: unknown) => {
      console.error("Could not refund an upload:", err instanceof Error ? err.message : err);
    });
  }

  /** Nothing was saved: don't leave a file in Storage that no row points to, and give the upload back. */
  async function discard(stored: StoredUpload): Promise<void> {
    await storage.remove([stored.storagePath]).catch((err: unknown) => {
      console.error("Could not remove an unused upload:", err instanceof Error ? err.message : err);
    });
    await refund(stored.userId, stored.usageId);
  }

  router.get("/documents", requireAuth, async (req, res) => {
    res.json({ documents: await repository.list(currentUser(req).id) });
  });

  // Accept and respond: the file is stored and queued; processing happens in the worker.
  router.post("/documents", requireAuth, receiveFile, async (req, res) => {
    const stored = await storeUpload(req, res, randomUUID(), true);
    if (!stored) return;
    try {
      res.status(202).json({ document: await repository.create(stored) });
    } catch (err) {
      await discard(stored);
      throw err;
    }
  });

  router.post("/documents/:id/versions", requireAuth, receiveFile, async (req, res) => {
    const params = idParam.safeParse(req.params);
    if (!params.success) return void res.status(404).json({ error: "Document not found" });

    const stored = await storeUpload(req, res, params.data.id, false);
    if (!stored) return;
    let result: Awaited<ReturnType<DocumentsRepository["addVersion"]>>;
    try {
      result = await repository.addVersion(stored);
    } catch (err) {
      await discard(stored);
      throw err;
    }
    if (result === "not_found" || result === "busy") {
      await discard(stored);
      return void (result === "not_found"
        ? res.status(404).json({ error: "Document not found" })
        : res.status(409).json({ error: "This document is still being processed. Try again when it's ready." }));
    }
    res.status(202).json({ document: result });
  });

  router.delete("/documents/:id", requireAuth, async (req, res) => {
    const params = idParam.safeParse(req.params);
    if (!params.success) return void res.status(404).json({ error: "Document not found" });
    const removed = await repository.remove(currentUser(req).id, params.data.id);
    if (!removed) return void res.status(404).json({ error: "Document not found" });
    res.status(204).end();
  });

  return router;
}
