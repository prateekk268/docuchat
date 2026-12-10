import type { NextRequest } from "next/server";

import { updateSession } from "@/lib/supabase/proxy";

export async function proxy(request: NextRequest) {
  return updateSession(request);
}

// Only the pages that depend on sign-in state. The landing page stays static.
export const config = {
  matcher: ["/dashboard/:path*", "/login", "/signup"],
};
