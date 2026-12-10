const steps = [
  {
    title: "Upload your documents",
    body: "Add PDFs, Word files or text, including long reports full of tables. Uploading a newer version replaces the old one.",
  },
  {
    title: "Get a quick summary",
    body: "Each document gets a short summary, so you know what's inside files other people wrote before you ask anything.",
  },
  {
    title: "Ask, then check the source",
    body: "Ask in plain language. Every answer links to the document and page it came from, with the passage quoted.",
  },
] as const;

export function HowItWorks() {
  return (
    <section id="how-it-works" aria-labelledby="how-title" className="scroll-mt-16 border-t border-slate-100 py-20">
      <div className="mx-auto max-w-6xl px-6">
        <h2 id="how-title" className="text-3xl font-semibold tracking-tight text-slate-900">
          How it works
        </h2>
        <p className="mt-3 max-w-2xl text-slate-600">
          Finding one answer shouldn&apos;t mean reading every document you own.
        </p>
        <ol className="mt-10 grid gap-6 md:grid-cols-3">
          {steps.map((step, index) => (
            <li key={step.title} className="rounded-xl border border-slate-200 p-6">
              <span className="flex size-8 items-center justify-center rounded-full bg-indigo-600 text-sm font-semibold text-white">
                {index + 1}
              </span>
              <h3 className="mt-4 font-semibold text-slate-900">{step.title}</h3>
              <p className="mt-2 text-sm leading-6 text-slate-600">{step.body}</p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
