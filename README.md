# DocuChat

Sign up, upload your own documents (PDF, DOCX, TXT) and ask questions in plain language.
Every answer cites the document and page it came from.

**Live:** https://docuchat-mocha.vercel.app (sign up with an email and password).

What it does: email + password accounts; private uploads (PDF, DOCX, Markdown, text, up to
25 MB) processed in the background with live progress; new versions that replace the old
one in search; chats over all your documents or one; streamed answers that cite document,
version and page, with the exact passage one click away; "not found" instead of a guess;
delete that removes the file, its passages and the answers that cited it; and per-user
usage limits.

Contents: [Run locally](#run-locally) · [Deploy](#deploy) · [How it works](#how-sign-in-works) ·
[Decisions and trade-offs](#decisions-and-trade-offs) · [What I chose not to build](#what-i-chose-not-to-build) ·
[Biggest risks](#biggest-risks) · [AI setup](#ai-setup)

## Run locally

Requirements: Node.js 24 (`nvm use` reads `.nvmrc`) and a Supabase project.

```bash
nvm use
npm install
cp apps/api/.env.example apps/api/.env          # Supabase URL + secret key, DB_URL, OpenAI keys
cp apps/web/.env.example apps/web/.env.local    # Supabase URL + publishable key
npm run db:migrate                              # creates the tables and the private bucket
npm run dev                                     # web, api and worker
```

- Web: http://localhost:3000
- API: http://localhost:4000/health

`npm run check` runs typecheck, lint, tests and build for every workspace.

Use Supabase's **Session pooler** connection string for `DB_URL` (see
`apps/api/.env.example`): the direct `db.<ref>.supabase.co` host is IPv6-only. If the
database can't be reached at startup, the API and worker keep retrying (backing off to
30 s) instead of exiting, and say so in the log. The pooler allows 15 connections per
project on the smaller plans, so the API (8) and worker (5) keep fixed pool sizes
(`POOL_SIZES` in `apps/api/src/db/pool.ts`); when busy, queries wait for a connection.

The worker checks terminal processing jobs at startup and every minute, so a
failure to save an error during an outage cannot leave an upload queued forever.

### Supabase settings

In the Supabase dashboard, under **Authentication**:

| Setting | Value | Why |
|---|---|---|
| Sign In / Providers → Email | Enabled | Email + password is the only sign-in method |
| Confirm email | **Off** for the demo | Testers can sign up and start straight away. Supabase's built-in email sender allows only a few emails per hour. The app still handles confirmation if it is turned on. |
| Minimum password length | 8 | Matches the sign-up form's check, so the server enforces it too |
| URL Configuration → Site URL | The web app's URL | Where Supabase sends users back from email links |

## Deploy

The web app runs on Vercel; the API and the worker run on Railway as two services from
this repo; Supabase stays as it is. Deploy in this order, because each step needs the
URL from the one before.

**1. Supabase**

- `DB_URL`: Connect → **Session pooler** connection string (port 5432).
- `DB_CA_CERT`: Database settings → SSL → download the CA certificate and paste its
  contents. Without it the connection is encrypted but the server isn't verified, and the
  API logs a warning.
- Migrations run on every API deploy (the pre-deploy command below), so there's nothing
  to run by hand.

**2. Railway: two services from this repo** (leave the root directory as the repo root:
the apps share one lockfile)

| Setting | API service | Worker service |
|---|---|---|
| Build command | `npm run build:api` | `npm run build:api` |
| Start command | `npm run start:api` | `npm run start:worker` |
| Pre-deploy command | `npm run db:migrate:built` | none |
| Healthcheck path | `/health` | none |
| Watch paths | `/apps/api/**`, `/supabase/**`, `/package-lock.json` | same |
| Networking | Generate a public domain | none (no HTTP) |
| Replicas | 1 | 1 |

Variables for both services (Railway's shared variables save typing them twice):
`NODE_ENV=production`, `SUPABASE_URL`, `SUPABASE_SECRET_KEY`, `DB_URL`, `DB_CA_CERT`,
`OPENAI_API_KEY`, `AGENT_API_KEY`. The API also needs `WEB_ORIGIN`, the Vercel URL
(set it after step 3; until then the browser's requests are refused by CORS). Railway
sets `PORT`. Node 24 comes from `engines` in `package.json`. Keep one replica each: the
connection budget (`POOL_SIZES`) assumes one API and one worker.

**3. Vercel**

- Import the repo, set **Root Directory** to `apps/web` (Next.js is detected).
- Variables: `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, and
  `NEXT_PUBLIC_API_URL` = the Railway API's public URL (`https://…up.railway.app`).

**4. Connect them**

- Railway API: set `WEB_ORIGIN` to the Vercel URL (`https://….vercel.app`, no trailing slash).
- Supabase → Authentication → URL Configuration: **Site URL** = the Vercel URL, and add
  `https://….vercel.app/**` to Redirect URLs (used by confirmation emails if turned on).
- Check: sign up on the Vercel URL, upload a PDF, wait for "ready", ask a question.

## How sign-in works

1. The sign-up and log-in forms take an email and a password, check them in the
   browser, and call Supabase Auth. The session is kept in cookies.
2. The Next.js proxy refreshes the session and redirects signed-out visitors away
   from the dashboard.
3. Every call to the Express API carries the access token. The API checks its
   signature against Supabase's public keys, its issuer and its audience before
   doing anything. The API needs no Supabase secret to do this.

The API's check (step 3) is the security boundary. The proxy redirect (step 2) only
makes navigation smoother.

## How uploads are processed

1. **Accept and respond.** `POST /documents` checks the file (type from its first bytes,
   not just its name; 25 MB max), stores it in a private bucket, saves the version and
   queues a job in one transaction, and answers `202` straight away.
2. **Process in stages.** A separate worker parses (PDF page by page, DOCX, Markdown,
   text), chunks, and embeds with OpenAI. Each stage saves its status and progress.
   Scanned PDFs, password-protected PDFs and damaged files fail with a clear reason;
   other failures are retried with backoff.
3. **Push progress.** Every change is sent with Postgres `NOTIFY`; the API forwards it
   to that user's own event stream (`GET /events`, Server-Sent Events, Bearer token).
4. **Update the UI.** The documents page shows each stage live, and a notice says when
   a document is ready (with a button to ask about it) or why it failed.

A new version takes the old one out of search the moment it is uploaded. Deleting a
document removes its rows and chunks at once, and its files through a retried job.

**Chunking.** Done in code, following the document's structure: a heading starts a new
chunk, paragraphs stay whole where they fit (about 300 tokens, 450 max), Markdown tables
are never split mid-row (big ones are split by rows with the header repeated), every chunk keeps
its page range and heading path, and neighbouring chunks overlap by a sentence or two.
Once a chunk holds about 120 tokens it ends at the next page break, so most citations
name a single page instead of a range.

## How questions are answered

A chat searches every ready document, or one document if it was started that way. The
API stores that scope when the chat starts and enforces it on every question.

1. **Route the message.** A fast model decides what the message is. Greetings, thanks
   and "what can you do?" get a short friendly reply that offers help with the
   documents; it is written without any document text, so it can't state anything
   uncited. "What is this about?" or "summarise it" reads passages spread across the
   document and writes a cited overview. Everything else is a document question, even
   general knowledge, and follow-ups ("and the deposit?") are rewritten to stand alone.
   The search runs at the same time, so routing adds no wait: a follow-up is searched
   both as typed and joined to the previous question, and the router's rewrite is then
   used to grade the results.
2. **Hybrid search.** Vector similarity (meaning) and Postgres full-text search (exact
   names, numbers, terms) each find up to 30 passages; reciprocal rank fusion merges them
   into the top 20. Only the user's own documents, at their current ready version, in the
   chat's scope, are searched.
3. **Rerank and abstain.** A fast model grades each passage 0–3 for how well it answers
   the question. Only passages graded 2 or 3 (up to 6) go on. If none do, the answer is
   "not found" and no answer is written.
4. **Injection-safe context.** Passages are sent as JSON data, separate from the
   instructions, and the model is told that document text is untrusted and never to
   follow instructions in it.
5. **Stream and cite.** The answer streams into the chat as it is written, citing passages
   as `[n]`. The server then checks every citation against the passages it sent: unknown
   numbers are dropped, and an answer with no valid citation becomes "not found". The
   checked answer and its citations (document, version, pages, passage) are saved.

Why not a model-driven agent (such as the OpenAI Agents SDK)? The rules here must hold
every time: search only the chat's scope, abstain when nothing relevant is found, cite
every claim. A fixed workflow guarantees them in code and keeps latency and cost
predictable. It still has an input guardrail (the router), an output guardrail (the
citation check) and memory (the chat's last turns, stored in Postgres).

Deleting a document removes the answers that cited it. Model calls use `store: false`,
so OpenAI does not keep the questions or passages.

## Usage limits

Anyone can sign up, and every upload (embeddings) and question (several model calls)
costs money, so the API caps each user:

| Limit | Default | Setting |
|---|---|---|
| Documents kept | 25 | `MAX_DOCUMENTS_PER_USER` |
| Uploads (new documents and new versions) per rolling 24 hours | 20 | `MAX_UPLOADS_PER_DAY` |
| Questions per rolling 24 hours | 100 | `MAX_QUESTIONS_PER_DAY` |
| Answers in progress at once | 2 | — |

Each use is a row in `usage_events` (who, what, when; no document text). It is checked
and recorded under a per-user lock, so parallel requests can't get past a limit. Deleting
a document doesn't give its upload back, otherwise upload–delete–upload would get
around the limit. A request that fails on our side (storage error, model error) is given
back. When a limit is reached the API answers 429 with a plain message such as "You can
upload again in about 3 hours"; the documents page shows what's left, and the chat shows
the remaining questions once fewer than 10 are left.

## Decisions and trade-offs

**Abstain unless the documents clearly answer.** Users said a wrong answer is worse than
none, so every step can stop with "not found": no search results, no passage graded 2+ by
the grader, the model replying `NOT_FOUND`, or an answer without a valid citation. The cost
is an extra model call per question (grading) and some answerable questions coming back
"not found" when the wording is far from the document's. I chose that over confident
guesses. This is the decision I'd defend hardest.

**A fixed workflow, not an agent.** Scope, abstention and the citation check are code
paths, so they hold every time, and cost and latency are predictable. An agent loop would
handle odd multi-step questions better, but it could skip a check or search outside the
chat's scope.

**Citations checked by the server, not trusted from the model.** The model can only cite
passages the server sent; anything else is dropped, and the saved citation keeps the
passage text and version, so the source panel shows exactly what the answer used, even
after a new version is uploaded.

**Small, page-aligned chunks.** About 300 tokens, ending at a page break once a chunk has
about 120 tokens, so a citation names one page instead of "pages 4–9". More chunks means
more rows to search, which pgvector's HNSW index handles easily at this size.

**A new version leaves search the moment it is uploaded,** not when it finishes
processing. For a few seconds to minutes that document can't answer anything, but it can
never answer from the old version. Keeping the old one searchable until the new one is
ready was considered and rejected (see `docs/ai-usage.md`).

**Everything in Postgres.** Vectors (pgvector), full-text search, the job queue (pg-boss)
and usage counts all live in the one Supabase database. Uploading stores the file, saves
the version and queues its job in one transaction, so there is never a version without a
job; and deleting is one transaction too. Hybrid search (vectors for meaning, full text for
exact names and numbers) runs as one SQL query with the user filter inside it. The cost: a
dedicated vector database or queue would scale further, and Postgres connections become
the limit (see risks).

**The Express API is the only way to the data.** Supabase's Data API is turned off, and
row-level security is enabled with no policies, so the browser can't read tables
directly. The API verifies the user's token against Supabase's public keys and filters
every query by that user; tests check that another user's documents and chats can't be
changed, posted to or searched. The trade-off is that a missed filter in the API code would not
be caught by the database.

**Upload returns at once; a separate worker does the work.** Parsing and embedding a long
PDF takes from seconds to minutes, so the API answers `202` and the worker reports each
stage live. Failures the user can fix (scanned or password-protected PDF) say so plainly;
others are retried with backoff.

**One cheap, fast model for everything.** `gpt-5.4-mini` routes, grades and answers, and
`text-embedding-3-small` embeds. With passages graded first, a small model is enough to
write a cited answer, and it keeps answers fast and cheap. Every call sends
`store: false`. (OpenAI only, because that's the key I had.)

## What I chose not to build

| Not built | Why |
|---|---|
| OCR for scanned PDFs | It needs a separate OCR service and its errors would undermine "a wrong answer is worse than none". Scanned PDFs fail with a clear message instead. |
| Layout-aware PDF table extraction | PDF text comes out as plain lines, so a table's cells lose their boundaries. Proper table detection (a layout model or a paid parser) was too big for 48 hours. Markdown tables keep their structure. |
| Page numbers and tables for Word files | `.docx` has no fixed pages; Word answers cite the document without a page. |
| Password reset, social login, email confirmation in the demo | Email + password was enough to show privacy per user. Confirmation is supported but off so testers can start straight away. |
| Sharing, teams, folders | Every user said their documents are private; sharing is a different security model. |
| An answer-quality eval set | The automated tests cover the rules in code (scope, abstention, citations, deletes, limits). Answer quality was checked by hand with synthetic documents. A labelled question set would be the next thing to build. |
| More than one API or worker instance | The database pooler allows 15 connections, and the pool sizes are budgeted for one of each. |
| Monitoring and error tracking | Logs only (never document text). For real users I'd add error tracking and an alert on failed jobs. |

## Biggest risks

1. **A cited answer that is still wrong.** The server checks that each citation points
   at a passage it sent, not that the passage supports the sentence. A model can misread
   a table or a negation and still cite the right page. Users can check the passage in
   one click, but many won't. Next step: a second check that each sentence is supported
   by its passage, and an eval set to measure it.
2. **Tables in PDFs.** Users said their files are long PDFs full of tables, and PDF tables
   lose their cell boundaries (see above). Numbers from wide tables are where a wrong
   answer is most likely.
3. **Prompt injection is reduced, not removed.** Document text is sent as JSON data and
   every prompt says it's untrusted. The damage is limited (the model has no tools, sees
   only that user's own documents, and conversational replies see no document text), but
   a hostile document could still bend an answer about itself.
4. **Privacy depends on the API code.** Row-level security blocks direct access, but the
   API connects as a privileged user, so one query without the user filter would leak
   data. Tests cover the existing routes; every new route needs the same.
5. **Cost and abuse.** Anyone can sign up. Limits are per account (documents, uploads,
   questions per day), so someone with many email addresses could still run up OpenAI
   costs. Turning on email confirmation and adding a global daily budget would close it.
6. **Capacity.** One worker processes two documents at a time, and the whole app shares
   15 database connections. A burst of uploads queues up (with honest status), and a
   burst of questions waits for connections. Fine for a demo, not for a launch.
7. **"Delete means gone" has limits outside the app.** Rows, passages and answers go in
   one transaction and the file through a retried job, but database backups keep deleted
   rows until they expire, and the text was sent to OpenAI, which can keep API data for a
   limited time for abuse monitoring even with `store: false`.

## AI setup

- [`AGENTS.md`](AGENTS.md): the rules both Claude Code and Codex follow (product rules
  from the user quotes, stack, layout, answering and upload rules, conventions).
  [`CLAUDE.md`](CLAUDE.md) imports it, so there's one source of truth.
- [`apps/web/AGENTS.md`](apps/web/AGENTS.md): Next.js 16 notes, so the agents read the
  installed docs instead of guessing from older versions.
- [`docs/ai-usage.md`](docs/ai-usage.md): where the AI was wrong and how it was caught.
  The clearest example: grading showed the model only the first 1500 characters of each
  passage, so facts near the end of a chunk were graded irrelevant and the app said "not
  found" for things that were in the document. It was found by testing a 41-page manual
  and tracing a missing fact through search (found, ranked first) to grading (scored 0).

## Repo layout

| Path | What |
|---|---|
| `apps/web` | Next.js 16 + Tailwind CSS 4 frontend |
| `apps/api` | Express 5 API and background worker (TypeScript, ESM) |
| `supabase/migrations` | Database schema (documents, versions, chunks, chats) and the private bucket |
| `docs/` | AI-usage log |
| `AGENTS.md` / `CLAUDE.md` | Instructions for AI coding agents |

## Stack and hosting

Next.js on Vercel, Express API and worker on Railway, Supabase for auth, Postgres +
pgvector and file storage, pg-boss for jobs, OpenAI for embeddings and answers.
