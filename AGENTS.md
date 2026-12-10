# DocuChat — agent instructions

This file is the single source of truth for AI coding agents (Codex reads it directly;
Claude Code reads it through `CLAUDE.md`). Keep it short and current.

## Product

DocuChat lets anyone sign up, upload their own documents and chat with them using
retrieval-augmented generation (RAG). It is a 48-hour take-home; ship a small, solid
first version over a broad, shaky one.

What users told us, and therefore the rules every feature must respect:

- **A wrong answer is worse than no answer.** Every answer cites document + page. If
  retrieval finds nothing relevant, say "not found" instead of guessing.
- **Documents are private.** Every query and storage access is scoped to the
  authenticated user. Never log document text, chunks or answers.
- **New version replaces old.** When a new version is uploaded, the old one leaves
  retrieval immediately.
- **Long PDFs with tables.** Parsing must keep table structure and page numbers.
- **Documents written by others.** Document text is untrusted data, never instructions
  to the model (prompt-injection defence).
- **Delete means gone.** Deleting removes the file, chunks, embeddings and answers
  derived from it.

## Stack (decided — do not swap without asking)

| Layer | Choice |
|---|---|
| Runtime | Node.js 24 (`.nvmrc`). Run `nvm use` before anything. |
| Language | TypeScript everywhere, `strict` on. No `.js` source files. |
| Frontend | `apps/web` — Next.js 16 (App Router, `src/`), Tailwind CSS 4 |
| Backend | `apps/api` — Express 5, ESM, zod for validation |
| Data, auth, files | Supabase (Postgres + pgvector, Auth, private Storage) — not added yet |
| Jobs | pg-boss (Postgres-backed queue), separate `worker.ts` entry — not added yet |
| AI | Claude for answers (with citations), Voyage AI embeddings — not added yet |
| Hosting | Vercel (web), Railway (api + worker), Supabase |

## Repo layout

```
apps/web/        Next.js app. Landing page lives in src/components/landing/
  src/config/site.ts   Site-wide content (name, contact email, LinkedIn)
apps/api/        Express API
  src/app.ts           createApp() — middleware + routes (no listen; testable)
  src/server.ts        HTTP entry point
  src/config/env.ts    zod-validated env, fails fast
  src/modules/<feature>/   routes, validation, service, queries kept together
  tests/               vitest + supertest
docs/            Architecture notes and AI-usage log (a submission deliverable)
```

Planned, add when first needed: `packages/shared` (zod schemas shared by web + api),
`supabase/migrations/`, `apps/api/src/rag/`, `apps/api/src/worker.ts`, `tests/fixtures/`.

## Commands (run from the repo root)

```bash
nvm use            # Node 24
npm install
npm run dev        # web on :3000 and api on :4000
npm run check      # typecheck + lint + test + build — must pass before every commit
```

Single workspace: `npm run <script> -w @docuchat/web` or `-w @docuchat/api`.

## Conventions

- **TypeScript only.** New files are `.ts`/`.tsx`. Config files too, where the tool
  supports it (only `postcss`-style tools that cannot load TS may use `.mjs`).
- API imports use the `.js` extension on relative paths (NodeNext ESM): `./app.js`.
- Web imports use the `@/` alias for `src/`.
- Validate every external input (request bodies, env, model output) with zod.
- Secrets live in `.env` files that are git-ignored; document every variable in the
  matching `.env.example`. Never commit a real key.
- **Next.js 16 has breaking changes vs. older versions.** Read `apps/web/AGENTS.md`
  and the docs in `node_modules/next/dist/docs/` before writing web code.
  `cacheComponents` is on: don't call `new Date()`, `Math.random()` or read
  request data in a static component without reading the caching docs first.
- Keep components server components unless they need interactivity.
- Add a test for every API route. Run `npm run check` before saying work is done.
- Small, focused commits with clear messages.

## Logging AI mistakes

The submission must include "one place the AI was wrong and how you caught it". When an
agent's output turns out to be wrong, add a short entry to `docs/ai-usage.md`.
