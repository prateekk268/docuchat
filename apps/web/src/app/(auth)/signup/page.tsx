import type { Metadata } from "next";

import { AuthForm } from "@/components/auth/auth-form";
import { siteConfig } from "@/config/site";

export const metadata: Metadata = {
  title: `Sign up — ${siteConfig.name}`,
};

export default function SignupPage() {
  return (
    <>
      <h1 className="text-2xl font-semibold tracking-tight text-slate-900">Create your account</h1>
      <p className="mt-1 mb-6 text-sm text-slate-600">Just an email and a password.</p>
      <AuthForm mode="signup" />
    </>
  );
}
