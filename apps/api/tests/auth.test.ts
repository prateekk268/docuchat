import { generateKeyPair } from "jose";
import request from "supertest";
import { beforeAll, describe, expect, it } from "vitest";

import { createTestAuth } from "./helpers/auth.js";

let auth: Awaited<ReturnType<typeof createTestAuth>>;

beforeAll(async () => {
  auth = await createTestAuth();
});

describe("GET /me", () => {
  it("returns the user from a valid token", async () => {
    const token = await auth.signToken({ sub: "user-123", email: "ana@example.com" });
    const res = await request(auth.app).get("/me").set("Authorization", `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ id: "user-123", email: "ana@example.com" });
  });

  it("rejects a request with no token", async () => {
    const res = await request(auth.app).get("/me");
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "Sign in required" });
  });

  it("rejects a malformed Authorization header", async () => {
    const res = await request(auth.app).get("/me").set("Authorization", "Token abc");
    expect(res.status).toBe(401);
  });

  it("rejects a token that is not a JWT", async () => {
    const res = await request(auth.app).get("/me").set("Authorization", "Bearer not-a-jwt");
    expect(res.status).toBe(401);
  });

  it("rejects an expired token", async () => {
    const token = await auth.signToken({ expiresIn: Math.floor(Date.now() / 1000) - 60 });
    const res = await request(auth.app).get("/me").set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(401);
  });

  it("rejects a token signed by a different key", async () => {
    const { privateKey } = await generateKeyPair("ES256");
    const token = await auth.signToken({ key: privateKey });
    const res = await request(auth.app).get("/me").set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(401);
  });

  it("rejects a token from another Supabase project", async () => {
    const token = await auth.signToken({ issuer: "https://other-project.supabase.co/auth/v1" });
    const res = await request(auth.app).get("/me").set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(401);
  });

  it("rejects a token with the wrong audience", async () => {
    const token = await auth.signToken({ audience: "anon" });
    const res = await request(auth.app).get("/me").set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(401);
  });

  it("rejects a token with no user id", async () => {
    const token = await auth.signToken({ sub: "" });
    const res = await request(auth.app).get("/me").set("Authorization", `Bearer ${token}`);
    expect(res.status).toBe(401);
  });
});
