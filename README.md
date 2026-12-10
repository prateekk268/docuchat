# DocuChat

Sign up, upload your own documents (PDF, DOCX, TXT) and ask questions in plain language.
Every answer cites the document and page it came from.

> Work in progress. Done so far: monorepo setup, landing page, API skeleton.

## Run locally

Requirements: Node.js 24 (`nvm use` reads `.nvmrc`).

```bash
nvm use
npm install
cp apps/api/.env.example apps/api/.env
npm run dev
```

- Web: http://localhost:3000
- API: http://localhost:4000/health

`npm run check` runs typecheck, lint, tests and build for every workspace.

## Repo layout

| Path | What |
|---|---|
| `apps/web` | Next.js 16 + Tailwind CSS 4 frontend |
| `apps/api` | Express 5 API (TypeScript, ESM) |
| `docs/` | Architecture notes and AI-usage log |
| `AGENTS.md` / `CLAUDE.md` | Instructions for AI coding agents |

## Stack and hosting

Next.js on Vercel, Express on Railway, Supabase for Postgres + pgvector, auth and file
storage. Decisions, trade-offs and risks will be written up here as features land.
