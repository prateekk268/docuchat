import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";

export type AuthUser = {
  id: string;
  email: string | null;
};

/** Verifies an access token and returns the user it belongs to, or throws. */
export type TokenVerifier = (token: string) => Promise<AuthUser>;

/**
 * Builds a verifier for Supabase access tokens.
 *
 * Supabase signs tokens with an asymmetric key (ES256) and publishes the public
 * keys at /auth/v1/.well-known/jwks.json, so the API needs no Supabase secret.
 * `jose` caches the key set and refetches it when it sees an unknown key id.
 */
export function createSupabaseTokenVerifier(
  supabaseUrl: string,
  keys: JWTVerifyGetKey = createRemoteJWKSet(
    new URL("/auth/v1/.well-known/jwks.json", supabaseUrl),
  ),
): TokenVerifier {
  const issuer = new URL("/auth/v1", supabaseUrl).toString();

  return async (token) => {
    const { payload } = await jwtVerify(token, keys, {
      issuer,
      audience: "authenticated",
      algorithms: ["ES256", "RS256"],
    });

    if (typeof payload.sub !== "string" || payload.sub.length === 0) {
      throw new Error("Token has no subject");
    }

    return {
      id: payload.sub,
      email: typeof payload["email"] === "string" ? payload["email"] : null,
    };
  };
}
