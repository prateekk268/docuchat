import { getPublicEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/client";

/** An API error with a message that is safe and useful to show the user. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function apiUrl(path: string): string {
  return new URL(path, getPublicEnv().NEXT_PUBLIC_API_URL).toString();
}

/** The current access token. The Supabase client refreshes it when it is about to expire. */
export async function accessToken(): Promise<string> {
  const { data } = await createClient().auth.getSession();
  if (!data.session) throw new ApiError(401, "Your session has ended. Sign in again.");
  return data.session.access_token;
}

/** Reads `{ error }` from an API error response, with a fallback for anything else. */
export async function errorFrom(res: Response): Promise<ApiError> {
  let message = "Something went wrong. Try again.";
  try {
    const body: unknown = await res.json();
    if (body && typeof body === "object" && "error" in body && typeof body.error === "string") message = body.error;
  } catch {
    // Not JSON; keep the fallback.
  }
  return new ApiError(res.status, message);
}

export async function apiFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set("Authorization", `Bearer ${await accessToken()}`);
  let res: Response;
  try {
    res = await fetch(apiUrl(path), { ...init, headers });
  } catch {
    throw new ApiError(0, "Can't reach DocuChat right now. Check your connection and try again.");
  }
  if (!res.ok) throw await errorFrom(res);
  return res;
}
