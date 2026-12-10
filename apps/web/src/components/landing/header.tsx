import Link from "next/link";

import { siteConfig } from "@/config/site";

import { Logo } from "./logo";

const navLinks = [
  { href: "#how-it-works", label: "How it works" },
  { href: "#features", label: "Features" },
  { href: "#contact", label: "Contact" },
] as const;

export function Header() {
  return (
    <header className="sticky top-0 z-40 border-b border-slate-200/80 bg-white/85 backdrop-blur">
      <div className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
        <a href="#main" className="flex items-center gap-2 font-semibold text-slate-900">
          <Logo className="size-7" />
          {siteConfig.name}
        </a>
        <nav aria-label="Main">
          <ul className="flex items-center gap-1 text-sm text-slate-600 sm:gap-2">
            {navLinks.map((link) => (
              <li key={link.href} className="hidden md:block">
                <a
                  href={link.href}
                  className="rounded-md px-3 py-2 transition-colors hover:bg-slate-100 hover:text-slate-900"
                >
                  {link.label}
                </a>
              </li>
            ))}
            <li>
              <Link
                href="/login"
                className="rounded-md px-3 py-2 font-medium text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900"
              >
                Log in
              </Link>
            </li>
            <li>
              <Link
                href="/signup"
                className="ml-1 rounded-lg bg-indigo-600 px-4 py-2 font-medium text-white shadow-sm transition-colors hover:bg-indigo-500"
              >
                Sign up
              </Link>
            </li>
          </ul>
        </nav>
      </div>
    </header>
  );
}
