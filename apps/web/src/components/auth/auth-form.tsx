"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useId, useLayoutEffect, useState, type FormEvent } from "react";

import { authErrorMessage } from "@/lib/auth/errors";
import {
  PASSWORD_MIN_LENGTH,
  validateCredentials,
  type AuthMode,
  type FieldErrors,
} from "@/lib/auth/validation";
import { createClient } from "@/lib/supabase/client";

const copy = {
  login: {
    submit: "Log in",
    pending: "Logging in…",
    switchPrompt: "Don't have an account?",
    switchLabel: "Sign up",
    switchHref: "/signup",
    passwordAutocomplete: "current-password",
  },
  signup: {
    submit: "Create account",
    pending: "Creating account…",
    switchPrompt: "Already have an account?",
    switchLabel: "Log in",
    switchHref: "/login",
    passwordAutocomplete: "new-password",
  },
} as const;

type AuthFormProps = {
  mode: AuthMode;
};

export function AuthForm({ mode }: AuthFormProps) {
  const router = useRouter();
  const ids = { email: useId(), password: useId(), hint: useId() };
  const text = copy[mode];

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmEmailFor, setConfirmEmailFor] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  // With cacheComponents, Next.js keeps this page alive (hidden) after navigating
  // away, including typed values. Clear everything when hidden so a password never
  // lingers in the page while the user is on the dashboard, and the next visit
  // starts fresh.
  useLayoutEffect(() => {
    return () => {
      setEmail("");
      setPassword("");
      setFieldErrors({});
      setFormError(null);
      setConfirmEmailFor(null);
      setPending(false);
      setShowPassword(false);
    };
  }, []);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    const result = validateCredentials(mode, { email, password });
    setFieldErrors(result.ok ? {} : result.errors);
    if (!result.ok) return;

    setPending(true);
    try {
      const supabase = createClient();
      const { data, error } =
        mode === "signup"
          ? await supabase.auth.signUp(result.data)
          : await supabase.auth.signInWithPassword(result.data);

      if (error) {
        setFormError(authErrorMessage(error));
        setPending(false);
        return;
      }

      setPassword("");

      // Sign-up returns no session when the project requires email confirmation.
      if (!data.session) {
        setConfirmEmailFor(result.data.email);
        setPending(false);
        return;
      }

      // Stay pending while the dashboard loads: the cleanup above resets it once this
      // page is hidden, so the button never flips back to "Log in" mid-navigation.
      router.replace("/dashboard");
      router.refresh();
    } catch {
      setFormError(authErrorMessage({ status: 0 }));
      setPending(false);
    }
  }

  if (confirmEmailFor) {
    return (
      <div role="status" className="space-y-3 text-center">
        <h2 className="text-lg font-semibold text-slate-900">Check your email</h2>
        <p className="text-sm text-slate-600">
          We sent a confirmation link to <strong className="text-slate-900">{confirmEmailFor}</strong>.
          Open it to activate your account, then log in.
        </p>
        <Link href="/login" className="inline-block text-sm font-medium text-indigo-600 hover:text-indigo-500">
          Go to log in
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} noValidate aria-busy={pending} className="space-y-5">
      {formError && (
        <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
          {formError}
        </p>
      )}

      <div>
        <label htmlFor={ids.email} className="block text-sm font-medium text-slate-700">
          Email
        </label>
        <input
          id={ids.email}
          name="email"
          type="email"
          autoComplete="email"
          inputMode="email"
          required
          disabled={pending}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          aria-invalid={Boolean(fieldErrors.email)}
          aria-describedby={fieldErrors.email ? `${ids.email}-error` : undefined}
          className={inputClass(Boolean(fieldErrors.email))}
        />
        {fieldErrors.email && (
          <p id={`${ids.email}-error`} className="mt-1.5 text-sm text-red-600">
            {fieldErrors.email}
          </p>
        )}
      </div>

      <div>
        <label htmlFor={ids.password} className="block text-sm font-medium text-slate-700">
          Password
        </label>
        <div className="relative">
          <input
            id={ids.password}
            name="password"
            type={showPassword ? "text" : "password"}
            autoComplete={text.passwordAutocomplete}
            required
            disabled={pending}
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            aria-invalid={Boolean(fieldErrors.password)}
            aria-describedby={
              [mode === "signup" ? ids.hint : null, fieldErrors.password ? `${ids.password}-error` : null]
                .filter(Boolean)
                .join(" ") || undefined
            }
            className={`${inputClass(Boolean(fieldErrors.password))} pr-16`}
          />
          <button
            type="button"
            onClick={() => setShowPassword((value) => !value)}
            disabled={pending}
            aria-pressed={showPassword}
            className="absolute inset-y-0 right-0 mt-1.5 px-3 text-xs font-medium text-slate-500 hover:text-slate-800"
          >
            {showPassword ? "Hide" : "Show"}
            <span className="sr-only"> password</span>
          </button>
        </div>
        {mode === "signup" && !fieldErrors.password && (
          <p id={ids.hint} className="mt-1.5 text-xs text-slate-500">
            At least {PASSWORD_MIN_LENGTH} characters.
          </p>
        )}
        {fieldErrors.password && (
          <p id={`${ids.password}-error`} className="mt-1.5 text-sm text-red-600">
            {fieldErrors.password}
          </p>
        )}
      </div>

      <button
        type="submit"
        disabled={pending}
        className="flex w-full items-center justify-center gap-2 rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white shadow-sm transition-colors hover:bg-indigo-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600 disabled:cursor-wait disabled:opacity-70"
      >
        {pending && <Loader2 className="size-4 animate-spin" aria-hidden="true" />}
        {pending ? text.pending : text.submit}
      </button>
      <p className="sr-only" aria-live="polite">
        {pending ? text.pending : ""}
      </p>

      <p className="text-center text-sm text-slate-600">
        {text.switchPrompt}{" "}
        <Link href={text.switchHref} className="font-medium text-indigo-600 hover:text-indigo-500">
          {text.switchLabel}
        </Link>
      </p>
    </form>
  );
}

function inputClass(hasError: boolean): string {
  const base =
    "mt-1.5 block w-full rounded-lg border bg-white px-3 py-2.5 text-sm text-slate-900 shadow-sm outline-none transition-colors focus:ring-2 disabled:bg-slate-50 disabled:text-slate-500";
  return hasError
    ? `${base} border-red-300 focus:border-red-400 focus:ring-red-100`
    : `${base} border-slate-300 focus:border-indigo-500 focus:ring-indigo-100`;
}
