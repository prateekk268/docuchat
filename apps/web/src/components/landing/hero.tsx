import Link from "next/link";

import { siteConfig } from "@/config/site";

export function Hero() {
  return (
    <section aria-labelledby="hero-title" className="relative overflow-hidden">
      <div
        aria-hidden="true"
        className="absolute inset-x-0 top-0 -z-10 h-[32rem] bg-gradient-to-b from-indigo-50 to-white"
      />
      <div className="mx-auto grid max-w-6xl items-center gap-12 px-6 py-16 sm:py-24 lg:grid-cols-[1.1fr_1fr]">
        <div>
          <p className="mb-4 inline-flex items-center rounded-full border border-indigo-200 bg-white px-3 py-1 text-xs font-medium text-indigo-700">
            Chat with your contracts, policies, manuals and reports
          </p>
          <h1
            id="hero-title"
            className="text-4xl font-semibold tracking-tight text-balance text-slate-900 sm:text-5xl"
          >
            {siteConfig.tagline}
          </h1>
          <p className="mt-5 max-w-xl text-lg text-pretty text-slate-600">
            Upload your documents and ask questions in plain language. Every answer shows the
            exact page it came from, and if the answer isn&apos;t in your documents, {siteConfig.name}{" "}
            tells you instead of guessing.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link
              href="/signup"
              className="rounded-lg bg-indigo-600 px-5 py-3 text-sm font-medium text-white shadow-sm transition-colors hover:bg-indigo-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-600"
            >
              Get started
            </Link>
            <a
              href="#how-it-works"
              className="rounded-lg border border-slate-300 bg-white px-5 py-3 text-sm font-medium text-slate-700 transition-colors hover:bg-slate-50"
            >
              See how it works
            </a>
          </div>
        </div>
        <ChatPreview />
      </div>
    </section>
  );
}

/** Static illustration of a cited answer. Decorative, so it is labelled as an example. */
function ChatPreview() {
  return (
    <figure className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xl shadow-indigo-100/60">
      <figcaption className="sr-only">Example of a question and a cited answer</figcaption>
      <div className="flex items-center justify-between border-b border-slate-100 pb-3 text-xs text-slate-500">
        <span className="font-medium text-slate-700">Office lease</span>
        <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-700">Latest version</span>
      </div>

      <div className="mt-4 flex justify-end">
        <p className="max-w-[85%] rounded-2xl rounded-br-sm bg-indigo-600 px-4 py-2.5 text-sm text-white">
          Can we end the lease early? How much notice do we need?
        </p>
      </div>

      <div className="mt-4 max-w-[92%] rounded-2xl rounded-bl-sm bg-slate-100 px-4 py-3 text-sm text-slate-800">
        <p>
          Yes. After the first 12 months, either party can end the lease with{" "}
          <strong>60 days&apos; written notice</strong>
          <sup className="ml-0.5 font-medium text-indigo-600">1</sup>.
        </p>
        <div className="mt-3 rounded-lg border border-slate-200 bg-white p-3">
          <p className="flex items-center gap-1.5 font-mono text-[11px] text-slate-500">
            <span className="rounded bg-indigo-50 px-1.5 py-0.5 font-sans font-medium text-indigo-700">
              1
            </span>
            office-lease-v3.pdf · page 14
          </p>
          <blockquote className="mt-2 border-l-2 border-indigo-300 pl-3 text-xs text-slate-600 italic">
            “Following the expiry of the initial twelve (12) month term, either party may terminate
            this Lease by giving not less than sixty (60) days&apos; written notice…”
          </blockquote>
        </div>
      </div>
    </figure>
  );
}
