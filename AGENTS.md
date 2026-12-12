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
| Data, files | Supabase Postgres + pgvector, private Storage bucket `documents`. Data API is off; the API and worker connect to Postgres directly (`pg`) and use Storage with the server-only secret key |
| Jobs | pg-boss (Postgres-backed queue); the worker is a separate process (`src/worker.ts`) |
| AI | OpenAI only (the user has no Anthropic key). Embeddings: `text-embedding-3-small` at 1536 dims (`OPENAI_API_KEY`). Answering: `gpt-5.4-mini` for routing, grading and answers (`AGENT_API_KEY`; models set by `AGENT_FAST_MODEL` / `AGENT_ANSWER_MODEL`). Every model call sends `store: false` |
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
                       from-api.ts (API → UI mapping), test-fixtures.ts (tests only)
  src/lib/api/         API client: Bearer token on every call, uploads (XHR for progress),
                       the event stream (fetch-based SSE, reconnects)
  src/lib/             env, Supabase clients, auth validation + error messages
  src/proxy.ts         Session refresh + sign-in redirects (Next 16 "proxy" = old middleware)
apps/api/        Express API
  src/app.ts           createApp({ ...deps }) — dependencies injected; tests use in-memory fakes
  src/server.ts        HTTP entry point
  src/worker.ts        Background worker entry (pg-boss): process-version, remove-files
  src/config/env.ts    zod-validated env, fails fast
  src/db/              pg pool + transactions, migrate.ts (applies supabase/migrations)
  src/jobs/queue.ts    Queue names, job payload schemas, jobs queued inside DB transactions
  src/modules/<feature>/   routes, validation, queries kept together (auth, documents, events, chats, usage)
  src/rag/             parse.ts (PDF/DOCX/text → pages), chunk.ts (structure-aware chunking),
                       embed.ts (OpenAI), process-version.ts (the staged pipeline)
  src/rag/ask/         answer.ts (the question pipeline), retrieve.ts (hybrid search SQL),
                       agent.ts (OpenAI calls), prompts.ts (all prompts, injection-safe input)
  src/storage/         Supabase Storage wrapper (private bucket)
  tests/               vitest + supertest
supabase/migrations/ SQL migrations, applied in name order by `npm run db:migrate`
docs/            Architecture notes and AI-usage log (a submission deliverable)
```

Planned, add when first needed: `packages/shared` (zod schemas shared by web + api).
Until then the DTO and event schemas are mirrored: `apps/api/src/modules/documents/document-dto.ts`
and `apps/api/src/modules/chats/chat-dto.ts` in the API, `apps/web/src/lib/api/` in the web app;
change both.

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
  processes, and stops when it's deleted. The API stores the scope when the chat is
  created and enforces it on every question; it ignores any scope the browser sends later.
- Keep it simple: the sidebar holds chats only and clearly marks the open one; documents
  are managed on their own page; the source panel opens only when a citation is clicked.
- Deleting a document also removes past answers that cited it (shown as "removed").
- Uploading a new version takes the old version out of search immediately.
- Never show similarity scores or "% match" to users. Show document, version, page and
  the exact passage instead.
## Upload pipeline rules

- Upload = accept and respond: the API checks the file (extension AND first bytes, 25 MB
  max), stores it at `<user id>/<document id>/<version id>`, creates the version row and
  queues the job in ONE transaction, and answers 202. Never parse in the request.
- The worker runs parse → chunk → embed. Every stage writes status + progress to
  `document_versions` and sends `pg_notify('document_events', …)`; the API forwards each
  event only to that user's open `GET /events` streams. The database is the source of
  truth; events are hints, so the browser reloads the list whenever its stream reconnects.
- Stages must be safe to re-run (pg-boss retries). Failures the user can fix throw
  `UserFacingError` (plain language, shown in the UI, no retry); anything else retries,
  then fails with a generic message. Never log or notify document text.
- A version is searched only when it is the document's `current_version_id` AND `ready`.
  When a new version becomes ready, older versions' chunks are deleted and their files
  removed by a job.
- Chunking is deterministic code (headings, whole paragraphs, tables never split mid-row,
  header row repeated, page numbers kept, small overlap). Chunks are small (~300 tokens,
  450 max) and end at a page break once they hold ~120 tokens, so a citation names one
  page. An LLM may add context to chunks; it never decides boundaries.

## Answering rules

- Pipeline (`src/rag/ask/answer.ts`): route every message (input guardrail; it also
  rewrites follow-ups) while the search already runs (a follow-up is searched as typed
  and joined to the previous question, results merged; grading and answering get the
  rewrite plus the previous turn, as data) → `conversation` gets a friendly reply written without any
  document text; `overview` reads passages spread across the document(s);
  `document_question` runs hybrid search (pgvector + full-text, fused with reciprocal
  rank fusion) over the chat's scope, then the fast model grades each candidate (whole
  text, never truncated) 0–3 and only passages graded 2+ (max 6) go on → stream the
  answer → check citations (output guardrail). When unsure, the router must choose `document_question`.
- The UI says "Thinking…" until the first stage event; stages are sent only once the
  message is known to need the documents. Search settings (HNSW iterative scan) are set
  per connection (`SEARCH_SESSION_SETTINGS`), so a search is one round trip.
- Conversational replies never state document facts: the model writing them sees only
  document names. Any request for information is a document question, even general
  knowledge, so it is answered from the documents or "not found".
- It's a fixed workflow, not a model-driven agent loop (e.g. the Agents SDK): scope,
  abstention and citation checks must be guaranteed by code. Memory is the chat's last
  3 turns, from Postgres. No OpenAI tracing (it would export document text).
- Abstain at every step: no candidates, nothing graded 2+, a `NOT_FOUND` reply, or an
  answer with no valid `[n]` citation all become "not found". Never relax this to get
  more answers.
- Citations are checked by the server: markers must point at a passage that was sent;
  others are dropped and the rest renumbered. The saved citation stores the passage text,
  version and pages, so the source panel shows exactly what the answer used.
- Document text (and document names) go to models only as JSON string values in the user
  turn, never in instructions, and every prompt says passages are untrusted data.
- Deleting a document marks answers that cited it `removed`, clears their text and
  deletes their citations in the same transaction.
- Never log questions, passages or answers; log error stacks only.

- The workspace is kept alive by Next.js when hidden (see Conventions): reset transient
  UI (dialogs, drawers, drafts) in a `useLayoutEffect` cleanup, keep the chat state.

## Usage limits and connections

- Anything that costs money per user is capped in the API (`src/modules/usage`): documents
  kept, uploads and questions per rolling 24 hours (env `MAX_*`), recorded in
  `usage_events` under a per-user advisory lock. Check the limit before doing paid work;
  refund only failures on our side, never deletes. A new paid action gets a limit too.
- `DB_URL` is Supabase's Session pooler (15 clients). Pool sizes are fixed in
  `POOL_SIZES` (API 8, worker 5 including pg-boss and LISTEN); a new pool or process
  must fit in that budget.

## Commands (run from the repo root)

```bash
nvm use            # Node 24
npm install
npm run db:migrate # apply supabase/migrations to DB_URL (safe to re-run)
npm run dev        # web on :3000, api on :4000, and the worker
npm run check      # typecheck + lint + test + build — must pass before every commit
```

Production (Railway, see README "Deploy"): `npm run build:api`, then `npm run start:api`
or `npm run start:worker`; migrations with `npm run db:migrate:built` (compiled, no tsx:
dev dependencies may be pruned).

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
