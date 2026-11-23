-- Run once in Supabase: Dashboard -> SQL Editor -> New query -> paste -> Run.
-- One small table holds the bot's state and chat history (the Zaizoom WhatsApp bot can share it:
-- each bot uses its own key prefix). Every value is encrypted by the bot (STORE_SECRET).
-- If you already ran this for the Zaizoom bot, there is nothing to do.

create table if not exists public.daico_store (
  key        text primary key,
  value      text not null,
  updated_at timestamptz not null default now()
);

-- Row Level Security on, with no policies: the public (publishable/anon) key can read
-- or write nothing. Only the bot's secret key, which bypasses RLS, can use the table.
alter table public.daico_store enable row level security;
revoke all on table public.daico_store from anon, authenticated;

-- The secret key acts as the service_role. Newer projects do not always grant new
-- tables to it automatically (the bot then gets HTTP 403), so grant it explicitly.
grant select, insert, update, delete on table public.daico_store to service_role;
