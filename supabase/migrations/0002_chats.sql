-- Chats, their messages and the passages each answer cites.
--
-- A chat's scope (all documents, or one) is stored here when the chat starts and is
-- enforced by the API on every question; the browser's view of it is never trusted.
-- Deleting a document marks every answer that cited it as removed and deletes the
-- citations (see the documents repository), so nothing taken from it remains.

create table public.conversations (
  id uuid primary key,
  user_id uuid not null references auth.users (id) on delete cascade,
  title text not null check (char_length(title) between 1 and 120),
  scope_kind text not null check (scope_kind in ('all', 'document')),
  -- Set null when the document is deleted; the chat then refuses new questions.
  scope_document_id uuid references public.documents (id) on delete set null,
  -- Kept so the chat can still say which document it was limited to.
  scope_document_name text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (scope_kind = 'all' or scope_document_name is not null)
);

create index conversations_user_updated_idx on public.conversations (user_id, updated_at desc);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  -- question: the user's text. answer: text with [n] citation markers.
  -- not_found: nothing relevant was found. removed: a cited document was deleted.
  kind text not null check (kind in ('question', 'answer', 'not_found', 'removed')),
  content text not null default '',
  -- For not_found: how many documents were searched.
  searched_count integer,
  created_at timestamptz not null default now()
);

create index messages_conversation_created_idx on public.messages (conversation_id, created_at);

create table public.message_citations (
  message_id uuid not null references public.messages (id) on delete cascade,
  -- The [n] marker in the answer, from 1.
  ordinal integer not null check (ordinal > 0),
  user_id uuid not null references auth.users (id) on delete cascade,
  document_id uuid not null references public.documents (id) on delete cascade,
  version_id uuid not null references public.document_versions (id) on delete cascade,
  version integer not null,
  document_name text not null,
  heading text,
  page_start integer,
  page_end integer,
  -- The cited passage exactly as stored when the answer was given.
  excerpt text not null,
  primary key (message_id, ordinal)
);

create index message_citations_document_idx on public.message_citations (document_id);

alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.message_citations enable row level security;
