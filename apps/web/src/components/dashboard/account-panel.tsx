"use client";

import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useState } from "react";

import { getPublicEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/client";

type State =
  | { status: "loading" }
  | { status: "ready"; email: string | null; apiVerified: boolean }
  | { status: "error"; message: string };

/**
 * Shows who is signed in and confirms the Express API accepts their session,
 * by calling GET /me with the access token.
 */
export function AccountPanel() {
  const router = useRouter();
  const [state, setState] = useState<State>({ status: "loading" });
  const [signingOut, setSigningOut] = useState(false);

  // With cacheComponents, Next.js keeps this page alive (hidden) after navigating
  // away and restores its state on return. Reset when hidden so a later visit
  // never shows a stale "Signing out…" or the previous account's email.
  useLayoutEffect(() => {
    return () => {
      setState({ status: "loading" });
      setSigningOut(false);
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function load() {
      const supabase = createClient();
      const { data } = await supabase.auth.getSession();
      const session = data.session;
      if (!session) {
        router.replace("/login");
        return;
      }

      try {
        const res = await fetch(new URL("/me", getPublicEnv().NEXT_PUBLIC_API_URL), {
          headers: { Authorization: `Bearer ${session.access_token}` },
        });
        if (res.status === 401) {
          await supabase.auth.signOut();
          router.replace("/login");
          return;
        }
        if (!cancelled) {
          setState({ status: "ready", email: session.user.email ?? null, apiVerified: res.ok });
        }
      } catch {
        if (!cancelled) {
          setState({ status: "error", message: "Couldn't reach the DocuChat API. Is it running?" });
        }
      }
    }

    void load();
    return () => {
      cancelled = true;
    };
  }, [router]);

  async function signOut() {
    setSigningOut(true);
    const supabase = createClient();
    const { error } = await supabase.auth.signOut();
    if (error) {
      // Couldn't reach Supabase to end the session everywhere; at least end it here.
      await supabase.auth.signOut({ scope: "local" });
    }
    // A full page load, not router.replace: it discards every page and cached
    // response Next.js keeps in memory, so nothing from this session survives
    // sign-out. Losing framework state is the point here, hence the lint exception.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign("/login");
  }

  return (
    <section aria-labelledby="dashboard-title" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <h1 id="dashboard-title" className="text-2xl font-semibold tracking-tight text-slate-900">
          Your documents
        </h1>
        <button
          type="button"
          onClick={signOut}
          disabled={signingOut}
          className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50 disabled:opacity-60"
        >
          {signingOut ? "Signing out…" : "Sign out"}
        </button>
      </div>

      <div className="rounded-xl border border-slate-200 p-6" aria-live="polite">
        {state.status === "loading" && <p className="text-sm text-slate-500">Loading your account…</p>}
        {state.status === "error" && <p className="text-sm text-red-600">{state.message}</p>}
        {state.status === "ready" && (
          <div className="space-y-1 text-sm text-slate-600">
            <p>
              Signed in as <strong className="text-slate-900">{state.email ?? "your account"}</strong>
            </p>
            <p className={state.apiVerified ? "text-emerald-700" : "text-amber-700"}>
              {state.apiVerified
                ? "Your session is verified by the DocuChat API."
                : "The DocuChat API didn't accept your session. Try signing in again."}
            </p>
          </div>
        )}
      </div>

      <p className="rounded-xl border border-dashed border-slate-300 p-10 text-center text-sm text-slate-500">
        Document upload is coming next.
      </p>
    </section>
  );
}
