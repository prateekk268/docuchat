-- Documents, their versions, and the chunks used for retrieval.
--
-- Only the API and worker touch these tables, through a direct Postgres connection.
-- The Supabase Data API is off, and row level security is on with no policies, so
-- nothing is reachable through Supabase's public endpoints even if it were turned on.
-- Every query in the app filters by user_id; see apps/api/src/modules/documents.

create extension if not exists vector with schema extensions;

create table public.documents (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 255),
  -- The latest uploaded version. Only this version is ever searched, and only once
  -- it is ready, so a new upload takes the old version out of search immediately.
  current_version_id uuid,
  created_at timestamptz not null default now()
);

create index documents_user_created_idx on public.documents (user_id, created_at desc);

create table public.document_versions (
  id uuid primary key,
  document_id uuid not null references public.documents (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  version integer not null check (version > 0),
  storage_path text not null,
  mime_type text not null,
  size_bytes integer not null check (size_bytes > 0),
  sha256 text not null,
  status text not null default 'queued'
    check (status in ('queued', 'parsing', 'chunking', 'embedding', 'ready', 'failed')),
  progress smallint not null default 0 check (progress between 0 and 100),
  page_count integer,
  -- Shown to the user, so plain language only; never document text.
  failure_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (document_id, version)
);

alter table public.documents
  add constraint documents_current_version_fk
  foreign key (current_version_id) references public.document_versions (id)
  on delete set null deferrable initially deferred;

create table public.chunks (
  id uuid primary key default gen_random_uuid(),
  version_id uuid not null references public.document_versions (id) on delete cascade,
  document_id uuid not null references public.documents (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  ordinal integer not null,
  content text not null,
  -- Heading path at the start of the chunk, e.g. "Termination > Fees".
  heading text,
  -- One or two sentences placing the chunk in its document (contextual retrieval).
  context text,
  -- Null for formats without pages (Markdown, plain text, Word).
  page_start integer,
  page_end integer,
  token_count integer not null,
  embedding extensions.vector(1536),
  fts tsvector generated always as (
    to_tsvector('english', coalesce(heading, '') || ' ' || coalesce(context, '') || ' ' || content)
  ) stored,
  unique (version_id, ordinal)
);

create index chunks_user_version_idx on public.chunks (user_id, version_id);
create index chunks_fts_idx on public.chunks using gin (fts);
create index chunks_embedding_idx on public.chunks using hnsw (embedding extensions.vector_cosine_ops);

alter table public.documents enable row level security;
alter table public.document_versions enable row level security;
alter table public.chunks enable row level security;

-- Private bucket for the uploaded files. Objects live at <user id>/<document id>/<version id>.
insert into storage.buckets (id, name, public, file_size_limit)
values ('documents', 'documents', false, 26214400)
on conflict (id) do nothing;
