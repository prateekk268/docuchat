"use client";

import { useRouter } from "next/navigation";
import { useEffect, useLayoutEffect, useState } from "react";

import { getPublicEnv } from "@/lib/env";
import { createClient } from "@/lib/supabase/client";

export type Account = {
  email: string | null;
  /** `false` when the API couldn't be reached; the UI shows a warning. */
  apiReachable: boolean;
};

/**
 * Loads the signed-in user and confirms the Express API accepts their session.
 * Redirects to /login if there is no session or the API rejects it.
 */
export function useAccount() {
  const router = useRouter();
  const [account, setAccount] = useState<Account | null>(null);
  const [signingOut, setSigningOut] = useState(false);

  // Next.js keeps this page alive (hidden) after navigating away. Reset so a
  // later visit never shows a stale "Signing out…" or another account's email.
  useLayoutEffect(() => {
    return () => {
      setAccount(null);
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

      let apiReachable = true;
      try {
        const res = await fetch(new URL("/me", getPublicEnv().NEXT_PUBLIC_API_URL), {
          headers: { Authorization: `Bearer ${session.access_token}` },
        });
        if (res.status === 401) {
          await supabase.auth.signOut({ scope: "local" });
          router.replace("/login");
          return;
        }
        apiReachable = res.ok;
      } catch {
        apiReachable = false;
      }

      if (!cancelled) {
        setAccount({ email: session.user.email ?? null, apiReachable });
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

  return { account, signingOut, signOut };
}
