import Link from "next/link";
import type { ReactNode } from "react";

import { Logo } from "@/components/landing/logo";
import { siteConfig } from "@/config/site";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="flex flex-1 flex-col items-center justify-center bg-gradient-to-b from-indigo-50 to-white px-6 py-16">
      <Link href="/" className="mb-8 flex items-center gap-2 text-lg font-semibold text-slate-900">
        <Logo className="size-8" />
        {siteConfig.name}
      </Link>
      <div className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-8 shadow-xl shadow-indigo-100/50">
        {children}
      </div>
    </main>
  );
}
