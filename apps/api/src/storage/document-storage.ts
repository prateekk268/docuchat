import { createClient } from "@supabase/supabase-js";

/** Private bucket created by supabase/migrations/0001_documents.sql. */
export const STORAGE_BUCKET = "documents";

/** Where a version's file lives. Starts with the user id, so a user's files are easy to find and remove. */
export function storagePath(userId: string, documentId: string, versionId: string): string {
  return `${userId}/${documentId}/${versionId}`;
}

export interface DocumentStorage {
  put(path: string, bytes: Uint8Array, contentType: string): Promise<void>;
  get(path: string): Promise<Buffer>;
  /** Removing a path that doesn't exist is not an error. */
  remove(paths: string[]): Promise<void>;
}

/** Supabase Storage with the server-only secret key. The browser never touches Storage directly. */
export function createSupabaseStorage(supabaseUrl: string, secretKey: string): DocumentStorage {
  const bucket = createClient(supabaseUrl, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  }).storage.from(STORAGE_BUCKET);

  return {
    async put(path, bytes, contentType) {
      const { error } = await bucket.upload(path, bytes, { contentType, upsert: false });
      if (error) throw new Error(`Storage upload failed: ${error.message}`);
    },
    async get(path) {
      const { data, error } = await bucket.download(path);
      if (error) throw new Error(`Storage download failed: ${error.message}`);
      return Buffer.from(await data.arrayBuffer());
    },
    async remove(paths) {
      if (paths.length === 0) return;
      const { error } = await bucket.remove(paths);
      if (error) throw new Error(`Storage remove failed: ${error.message}`);
    },
  };
}
