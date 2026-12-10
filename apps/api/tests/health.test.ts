import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";

import { createTestAuth } from "./helpers/auth.js";

let app: Awaited<ReturnType<typeof createTestAuth>>["app"];

beforeAll(async () => {
  ({ app } = await createTestAuth());
});

describe("GET /health", () => {
  it("returns ok without signing in", async () => {
    const res = await request(app).get("/health");
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: "ok" });
  });

  it("returns 404 JSON for unknown routes", async () => {
    const res = await request(app).get("/does-not-exist");
    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "Not found" });
  });
});
