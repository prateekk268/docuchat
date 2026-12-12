# AI usage

Tools used: Claude Code and Codex. Shared instructions live in [`AGENTS.md`](../AGENTS.md);
[`CLAUDE.md`](../CLAUDE.md) imports it so both tools follow the same rules.

## Where the AI was wrong, and how it was caught

### A database DNS failure left an upload queued after all retries failed
- **What it did:** The worker assumed it could always write the final failure status
  to PostgreSQL. When database DNS resolution failed, reporting that failure also
  failed, leaving the document queued at 0% even though pg-boss had exhausted retries.
- **How we caught it:** Compared the real document version with its queue record:
  the version was queued with no chunks, while the job was failed after three retries
  with `ENOTFOUND`. The system resolver failed, but alternate DNS and the database worked.
- **Fix:** The worker reconciles terminal jobs at startup and every minute, and does
  not fail versions with live jobs or completed processing. That part stayed.
- **Later corrected:** The first fix also added a fallback DNS setting for database
  sockets. That treated the symptom: the real cause was that the direct database host
  is IPv6-only and the network's IPv6 was unreliable. `DB_URL` now uses Supabase's
  Session pooler (IPv4), startup retries instead of crashing, and the DNS fallback was
  removed.

<!-- Add an entry whenever an agent's output was wrong. Format:
### Short title
- **What it did:**
- **How we caught it:**
- **Fix:**
-->

### Sign out stuck on "Signing out…", and passwords left in hidden forms
- **What it did:** Claude Code wrote sign-out as `signOut()` then `router.replace("/login")`,
  assuming the dashboard unmounts on navigation. With Next.js 16 `cacheComponents`, pages
  are kept alive (hidden with React `<Activity>`) and restored with their state. After
  signing out and logging back in, the dashboard came back showing a disabled
  "Signing out…" button. The same behaviour kept the typed email and password in the
  hidden login form for the whole session. It had read the Next.js doc that describes
  this behaviour while setting up the project, but didn't apply it.
- **How we caught it:** Manual testing in the browser. Then a Puppeteer script reproduced
  it: sign up, sign out, log in again without a reload, read the button state and every
  input value in the DOM.
- **Fix:** Sign-out does a full page load (`window.location.assign`), which discards all
  in-memory state. The auth form and dashboard reset their state in a `useLayoutEffect`
  cleanup when hidden, following the Next.js "Preserving UI state" guide. The script now
  checks all six cases.

### Stack recommendation: keeping the old document version searchable during re-upload
- **What it did:** Claude Code first proposed keeping a document's old version in
  retrieval until the new version finished processing, then switching atomically.
- **How we caught it:** Comparing Claude Code's plan with Codex's. The brief says
  "I can't have answers coming from the old one", and processing can take minutes.
- **Fix:** The old version leaves retrieval as soon as the replacement upload starts.

### Database connections: library defaults that kept reconnecting
- **What it did:** Claude Code set up the `pg` pools, pg-boss and the LISTEN client with
  the libraries' default connection settings. With those defaults an idle connection is
  closed after 10 s, and pg-boss gives up on a connect after 10 s. Opening a Supabase
  connection takes 1–5 s (TLS + password check), though a TCP round trip takes ~100 ms.
  So a quiet API reconnected on nearly every query, and some connects timed out:
  `pg-boss error: Connection terminated due to connection timeout`.
- **How we caught it:** The dev server logs. Claude Code then checked that only one API
  and one worker process were running, counted connections in `pg_stat_activity` (~7,
  limit 60) and timed TCP connects against full Postgres connects.
- **Fix:** One `connectionOptions()` in `apps/api/src/db/pool.ts`, used by every pool and
  client: idle connections kept for 10 minutes, TCP keep-alive, 30 s connect timeout.
  Afterwards `pg_stat_activity` showed the same 7 connections for 75 s and no new ones.

### Grading only saw the first 1500 characters of each passage
- **What it did:** Claude Code wrote the grading step (the rerank + abstention gate) to
  send each passage cut to 1500 characters, to keep the call small. Chunks were up to
  ~2400 characters (about 3 PDF pages). A fact near the end of a chunk was invisible to
  the grader, scored 0, and the answer came back "not found".
- **How we caught it:** Testing in Claude Desktop with a 41-page manual: two facts that
  appear word for word ("64 GB" on p.19, "North car park, bay 12" on p.34) came back
  not found. Claude Code rebuilt the manual synthetically and traced each step: the chunk
  with the fact was ranked first by search, then graded 0. Moving the facts earlier in
  their chunk made them pass, which confirmed the truncation.
- **Fix:** The grader gets the whole passage. Chunks are also smaller (~300 tokens) and
  end at page breaks, so citations name one page (they were 3-page ranges like
  "pp. 18–21"). Re-run: both facts graded 3 and cited as p.21 and p.36.

### Switching to the Session pooler without checking its connection limit
- **What it did:** Claude Code moved `DB_URL` to Supabase's Session pooler (to fix
  IPv6-only connections) but kept the pool sizes chosen for a direct connection: up to
  14 connections for the API and 8 for the worker. The pooler allows 15 per project.
- **How we caught it:** A load test for the usage limits sent 5 uploads at once. 2 were
  accepted as expected, but the other 3 got a 500 instead of a 429; the log showed
  `EMAXCONNSESSION max clients reached in session mode`.
- **Fix:** Fixed pool sizes in one place (`POOL_SIZES`: API 8, worker 5, 2 spare); a busy
  pool queues queries instead of opening more connections. Re-run: 8 parallel uploads
  with a limit of 2 gave exactly 2 × 202 and 6 × 429.
