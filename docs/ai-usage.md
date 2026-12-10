# AI usage

Tools used: Claude Code and Codex. Shared instructions live in [`AGENTS.md`](../AGENTS.md);
[`CLAUDE.md`](../CLAUDE.md) imports it so both tools follow the same rules.

## Where the AI was wrong, and how it was caught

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
