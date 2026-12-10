import { siteConfig } from "@/config/site";

import { Logo } from "./logo";

export function Footer() {
  return (
    <footer className="border-t border-slate-200">
      <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-6 py-8 text-sm text-slate-500 sm:flex-row">
        <span className="flex items-center gap-2 font-medium text-slate-700">
          <Logo className="size-5" />
          {siteConfig.name}
        </span>
        <div className="flex gap-5">
          <a href={`mailto:${siteConfig.contact.email}`} className="hover:text-slate-900">
            Email
          </a>
          <a
            href={siteConfig.contact.linkedin}
            target="_blank"
            rel="noopener noreferrer"
            className="hover:text-slate-900"
          >
            LinkedIn
          </a>
        </div>
      </div>
    </footer>
  );
}
