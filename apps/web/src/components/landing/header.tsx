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
              <li key={link.href} className={link.href === "#contact" ? "" : "hidden sm:block"}>
                <a
                  href={link.href}
                  className="rounded-md px-3 py-2 transition-colors hover:bg-slate-100 hover:text-slate-900"
                >
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
      </div>
    </header>
  );
}
