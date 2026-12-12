-- Conversational replies ("Hi!", "What can you do?"): a short friendly message that is
-- not taken from any document, so it has no citations.
alter table public.messages drop constraint messages_kind_check;
alter table public.messages add constraint messages_kind_check
  check (kind in ('question', 'answer', 'not_found', 'removed', 'reply'));
