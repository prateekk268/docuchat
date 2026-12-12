-- Usage limits: one row per upload (new document or new version) and per question.
--
-- Anyone can sign up, and every upload (embeddings) and question (model calls) costs
-- money, so the API caps them per user over a rolling 24 hours. Rows are kept separate
-- from documents and messages so that deleting a document doesn't hand the upload back.
-- They hold no document text, only what was used and when, and rows older than the
-- window are deleted as new ones are added.

create table public.usage_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('upload', 'question')),
  created_at timestamptz not null default now()
);

create index usage_events_user_kind_time on public.usage_events (user_id, kind, created_at);

alter table public.usage_events enable row level security;
