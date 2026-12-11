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
| Auth | Supabase Auth, email + password only (see "Auth" below) |
| Data, files | Supabase (Postgres + pgvector, private Storage) — not added yet. Data API is off; the API connects to Postgres directly |
| Jobs | pg-boss (Postgres-backed queue), separate `worker.ts` entry — not added yet |
| AI | Claude for answers (with citations), Voyage AI embeddings — not added yet |
| Hosting | Vercel (web), Railway (api + worker), Supabase |

## Repo layout

```
apps/web/        Next.js app. Landing page lives in src/components/landing/
  src/config/site.ts   Site-wide content (name, contact email, LinkedIn)
  src/app/(auth)/      /login and /signup pages (shared AuthForm component)
  src/app/dashboard/   Signed-in workspace: layout.tsx (shared state + chats sidebar),
                       page.tsx (chat), documents/page.tsx (documents table)
  src/components/workspace/  WorkspaceProvider (state, dialogs), WorkspaceShell, Sidebar (chats only),
                       ChatPanel, SourcePanel, DocumentsPanel, Message, dialogs
  src/lib/workspace/   types.ts (UI data shapes), reducer.ts (all workspace state rules, tested),
                       demo-data.ts (DEMO ONLY — delete once the API serves real data)
  src/lib/             env, Supabase clients, auth validation + error messages
  src/proxy.ts         Session refresh + sign-in redirects (Next 16 "proxy" = old middleware)
apps/api/        Express API
  src/app.ts           createApp({ env, verifyToken }) — dependencies injected for tests
  src/server.ts        HTTP entry point
  src/config/env.ts    zod-validated env, fails fast
  src/modules/<feature>/   routes, validation, service, queries kept together
  tests/               vitest + supertest
docs/            Architecture notes and AI-usage log (a submission deliverable)
```

Planned, add when first needed: `packages/shared` (zod schemas shared by web + api),
`supabase/migrations/`, `apps/api/src/rag/`, `apps/api/src/worker.ts`, `tests/fixtures/`.

## Auth

- Sign-up and log-in take **email + password only**. No names, social login or
  magic links unless the user asks.
- The browser talks to Supabase Auth with the **publishable** key
  (`apps/web/src/lib/supabase/client.ts`). The session is stored in cookies.
- `apps/web/src/proxy.ts` refreshes the session and redirects: signed-out users
  away from `/dashboard`, signed-in users away from `/login` and `/signup`. This is
  for navigation only. It is not the security boundary.
- **The security boundary is the Express API.** The web app sends
  `Authorization: Bearer <access token>`. `requireAuth` verifies the token with
  Supabase's public keys (ES256, JWKS) and checks issuer and audience. Handlers get
  the user from `currentUser(req)`. Never take a user id from the body or query.
- Every new API route that touches user data goes behind `requireAuth`, with a test
  that it returns 401 without a token.
- The Supabase secret key is never needed by the web app and must never be exposed
  through a `NEXT_PUBLIC_` variable.

## Dashboard rules

- Answers come from **every ready document**, at its **current version**, unless the
  chat is limited to one document. There are no per-document checkboxes (users found
  them confusing). `searchableDocuments()` in the reducer is the single definition.
- A chat's scope (all documents, or one) is chosen when it starts ("Ask" on the Documents
  page, or the "Search" picker on an empty chat) and is fixed after the first question.
  A one-document chat follows that document's current version, waits while it
  processes, and stops when it's deleted. When the API exists, it must enforce the
  scope server-side too; never trust the browser to filter.
- Keep it simple: the sidebar holds chats only and clearly marks the open one; documents
  are managed on their own page; the source panel opens only when a citation is clicked.
- Deleting a document also removes past answers that cited it (shown as "removed").
- Uploading a new version takes the old version out of search immediately.
- Never show similarity scores or "% match" to users. Show document, version, page and
  the exact passage instead.
- The workspace is kept alive by Next.js when hidden (see Conventions): reset transient
  UI (dialogs, drawers, drafts) in a `useLayoutEffect` cleanup, keep the chat state.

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
