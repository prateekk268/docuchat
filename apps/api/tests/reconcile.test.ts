import type pg from "pg";
import { describe, expect, it, vi } from "vitest";

import { reconcileFailedVersions } from "../src/jobs/reconcile.js";

function database(failNotification = false) {
  const query = vi.fn(async (sql: string) => {
    if (sql.startsWith("update public.document_versions")) {
      return { rows: [{ id: "version", user_id: "owner", document_id: "document" }] };
    }
    if (sql.includes("select d.id")) {
      return { rows: [{
        id: "document", name: "file.docx", version: 1, status: "failed", progress: 0,
        page_count: null, failure_reason: "Processing failed", created_at: new Date(0), updated_at: new Date(0),
      }] };
    }
    if (sql.includes("pg_notify") && failNotification) throw new Error("connection lost");
    return { rows: [] };
  });
  const release = vi.fn();
  const pool = { connect: vi.fn(async () => ({ query, release })) } as unknown as pg.Pool;
  return { pool, query, release };
}

describe("terminal processing-job reconciliation", () => {
  it("cleans partial chunks and sends an owner-scoped update before committing", async () => {
    const { pool, query, release } = database();
    expect(await reconcileFailedVersions(pool)).toBe(1);
    expect(query).toHaveBeenCalledWith("delete from public.chunks where version_id = $1", ["version"]);
    const notification = query.mock.calls.find(([sql]) => sql.includes("pg_notify"));
    expect(notification).toBeDefined();
    expect(query).toHaveBeenLastCalledWith("commit");
    expect(release).toHaveBeenCalledOnce();
  });

  it("rolls back incomplete failure reporting so the next check can retry", async () => {
    const { pool, query, release } = database(true);
    await expect(reconcileFailedVersions(pool)).rejects.toThrow("connection lost");
    expect(query).toHaveBeenLastCalledWith("rollback");
    expect(query).not.toHaveBeenCalledWith("commit");
    expect(release).toHaveBeenCalledOnce();
  });
});
