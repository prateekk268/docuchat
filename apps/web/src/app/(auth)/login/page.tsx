import type { Metadata } from "next";

import { AuthForm } from "@/components/auth/auth-form";
import { siteConfig } from "@/config/site";

export const metadata: Metadata = {
  title: `Log in — ${siteConfig.name}`,
};

export default function LoginPage() {
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Log in</h1>
      <p className="mt-1 mb-6 text-sm text-slate-600">Welcome back. Your documents are waiting.</p>
      <AuthForm mode="login" />
    </>
  );
}
