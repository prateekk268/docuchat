import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type CryptoKey } from "jose";

import { createApp } from "../../src/app.js";
import { createSupabaseTokenVerifier } from "../../src/modules/auth/token-verifier.js";
import { EventHub } from "../../src/modules/events/event-hub.js";

import type { UsageLimits } from "../../src/modules/usage/usage.repository.js";

import { FakeAsker, MemoryChats, MemoryDocuments, MemoryStorage, MemoryUsage } from "./fakes.js";

/** Generous enough that only the usage tests hit them. */
export const TEST_LIMITS: UsageLimits = { documents: 25, uploadsPerDay: 20, questionsPerDay: 100 };

export const TEST_SUPABASE_URL = "https://test-project.supabase.co";
const ISSUER = `${TEST_SUPABASE_URL}/auth/v1`;

type TokenOptions = {
  sub?: string;
  email?: string;
  issuer?: string;
  audience?: string;
  expiresIn?: string | number;
  key?: CryptoKey;
};

/**
 * Builds an app whose token verifier trusts a key pair generated for the test,
 * plus a helper that signs tokens shaped like Supabase access tokens.
 */
export async function createTestAuth(options: { limits?: Partial<UsageLimits> } = {}) {
  const { publicKey, privateKey } = await generateKeyPair("ES256");
  const jwk = { ...(await exportJWK(publicKey)), kid: "test-key", alg: "ES256" };
  const verifyToken = createSupabaseTokenVerifier(
    TEST_SUPABASE_URL,
    createLocalJWKSet({ keys: [jwk] }),
  );

  const documents = new MemoryDocuments();
  const storage = new MemoryStorage();
  const events = new EventHub();
  const chats = new MemoryChats(documents);
  const asker = new FakeAsker();
  const usage = new MemoryUsage(documents);
  const app = createApp({
    env: { WEB_ORIGIN: "http://localhost:3000" },
    verifyToken,
    documents,
    storage,
    events,
    chats,
    ask: asker.ask,
    usage,
    limits: { ...TEST_LIMITS, ...options.limits },
  });

  async function signToken(options: TokenOptions = {}): Promise<string> {
    const jwt = new SignJWT({ email: options.email ?? "user@example.com", role: "authenticated" })
      .setProtectedHeader({ alg: "ES256", kid: "test-key" })
      .setIssuer(options.issuer ?? ISSUER)
      .setAudience(options.audience ?? "authenticated")
      .setIssuedAt()
      .setExpirationTime(options.expiresIn ?? "1h");
    if (options.sub !== "") {
      jwt.setSubject(options.sub ?? "11111111-1111-1111-1111-111111111111");
    }
    return jwt.sign(options.key ?? privateKey);
  }

  return { app, signToken, documents, storage, events, chats, asker, usage };
}
