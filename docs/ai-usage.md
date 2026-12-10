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

### Stack recommendation: keeping the old document version searchable during re-upload
- **What it did:** Claude Code first proposed keeping a document's old version in
  retrieval until the new version finished processing, then switching atomically.
- **How we caught it:** Comparing Claude Code's plan with Codex's. The brief says
  "I can't have answers coming from the old one", and processing can take minutes.
- **Fix:** The old version leaves retrieval as soon as the replacement upload starts.
