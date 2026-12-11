# DocuChat

Sign up, upload your own documents (PDF, DOCX, TXT) and ask questions in plain language.
Every answer cites the document and page it came from.

> Work in progress. Done so far: monorepo setup, landing page, sign-up and log-in, and the
> dashboard UI running on demo data (chats with citations and a source panel, plus a
> documents page with upload, new-version and delete flows). Upload, retrieval and answers are not connected yet.

## Run locally

Requirements: Node.js 24 (`nvm use` reads `.nvmrc`) and a Supabase project.

```bash
nvm use
npm install
cp apps/api/.env.example apps/api/.env          # set SUPABASE_URL
cp apps/web/.env.example apps/web/.env.local    # set the Supabase URL + publishable key
npm run dev
```

- Web: http://localhost:3000
- API: http://localhost:4000/health

`npm run check` runs typecheck, lint, tests and build for every workspace.

### Supabase settings

In the Supabase dashboard, under **Authentication**:

| Setting | Value | Why |
|---|---|---|
| Sign In / Providers → Email | Enabled | Email + password is the only sign-in method |
| Confirm email | **Off** for the demo | Testers can sign up and start straight away. Supabase's built-in email sender allows only a few emails per hour. The app still handles confirmation if it is turned on. |
| Minimum password length | 8 | Matches the sign-up form's check, so the server enforces it too |
| URL Configuration → Site URL | The web app's URL | Where Supabase sends users back from email links |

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

## Repo layout

| Path | What |
|---|---|
| `apps/web` | Next.js 16 + Tailwind CSS 4 frontend |
| `apps/api` | Express 5 API (TypeScript, ESM) |
| `docs/` | Architecture notes and AI-usage log |
| `AGENTS.md` / `CLAUDE.md` | Instructions for AI coding agents |

## Stack and hosting

Next.js on Vercel, Express on Railway, Supabase for auth, Postgres + pgvector and file
storage. Decisions, trade-offs and risks will be written up here as features land.
