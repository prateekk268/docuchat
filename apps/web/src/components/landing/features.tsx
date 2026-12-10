import type { ReactNode } from "react";

type Feature = {
  title: string;
  body: string;
  icon: ReactNode;
};

const iconProps = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
  className: "size-5",
} as const;

const features: Feature[] = [
  {
    title: "Every answer shows its source",
    body: "Each claim points to the document and page it came from, with the exact passage, so you can check it before you act on it.",
    icon: (
      <svg {...iconProps}>
        <path d="M9 12h6M9 16h4M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1Z" />
      </svg>
    ),
  },
  {
    title: "Says so when it doesn't know",
    body: "A wrong answer is worse than no answer. If your documents don't contain it, DocuChat tells you rather than guessing.",
    icon: (
      <svg {...iconProps}>
        <circle cx="12" cy="12" r="9" />
        <path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6v.6M12 17h.01" />
      </svg>
    ),
  },
  {
    title: "Private to you",
    body: "Only you can see your documents and anything drawn from them, including summaries and past answers.",
    icon: (
      <svg {...iconProps}>
        <rect x="5" y="11" width="14" height="10" rx="2" />
        <path d="M8 11V7a4 4 0 0 1 8 0v4" />
      </svg>
    ),
  },
  {
    title: "Always the latest version",
    body: "Upload a newer version and the old one stops being used straight away. Answers never come from an outdated copy.",
    icon: (
      <svg {...iconProps}>
        <path d="M20 11a8 8 0 1 0-2.3 5.7M20 4v7h-7" />
      </svg>
    ),
  },
  {
    title: "Built for real documents",
    body: "Long PDFs, tables and multi-column layouts are read with their structure intact, not flattened into jumbled text.",
    icon: (
      <svg {...iconProps}>
        <rect x="3" y="4" width="18" height="16" rx="2" />
        <path d="M3 10h18M9 10v10" />
      </svg>
    ),
  },
  {
    title: "Delete means delete",
    body: "Remove a document and its file, extracted text and the answers built from it are gone too.",
    icon: (
      <svg {...iconProps}>
        <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13M9 7V4h6v3" />
      </svg>
    ),
  },
];

export function Features() {
  return (
    <section id="features" aria-labelledby="features-title" className="scroll-mt-16 bg-slate-50 py-20">
      <div className="mx-auto max-w-6xl px-6">
        <h2 id="features-title" className="text-3xl font-semibold tracking-tight text-slate-900">
          Answers you can make decisions on
        </h2>
        <p className="mt-3 max-w-2xl text-slate-600">
          Built around what people told us they need from their own documents.
        </p>
        <ul className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {features.map((feature) => (
            <li key={feature.title} className="rounded-xl border border-slate-200 bg-white p-6">
              <span className="flex size-10 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
                {feature.icon}
              </span>
              <h3 className="mt-4 font-semibold text-slate-900">{feature.title}</h3>
              <p className="mt-2 text-sm leading-6 text-slate-600">{feature.body}</p>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
