import type { Metadata } from "next";

import { AccountPanel } from "@/components/dashboard/account-panel";
import { siteConfig } from "@/config/site";

export const metadata: Metadata = {
  title: `Dashboard — ${siteConfig.name}`,
};

/**
 * Placeholder home for signed-in users. The proxy redirects signed-out
 * visitors to /login; documents and chat will live here next.
 */
export default function DashboardPage() {
  return (
    <main className="mx-auto w-full max-w-3xl flex-1 px-6 py-12">
      <AccountPanel />
    </main>
  );
}
