-- FLECT Instagram DM Automation — Supabase Postgres Schema
-- Run this in Supabase SQL Editor (or let the server auto-create tables on first request).

create table if not exists public.accounts (
  id text primary key,
  ig_user_id text not null unique,
  app_scoped_id text,
  username text not null,
  account_type text,
  auth_mode text not null default 'instagram_login',
  access_token_enc text not null,
  token_expires_at bigint not null,
  is_active integer not null default 1,
  default_reply_enabled integer not null default 0,
  default_reply_text text not null default 'Thanks for messaging us! Someone from our team will reply shortly.',
  cooldown_seconds integer not null default 10,
  created_at bigint not null,
  updated_at bigint not null
);

create index if not exists idx_accounts_app_scoped_id
  on public.accounts (app_scoped_id);

create table if not exists public.rules (
  id text primary key,
  account_id text not null references public.accounts(id) on delete cascade,
  name text not null,
  match_type text not null,
  keywords_json text not null,
  reply_text text not null,
  quick_replies_json text,
  priority integer not null default 100,
  case_sensitive integer not null default 0,
  is_active integer not null default 1,
  created_at bigint not null,
  updated_at bigint not null
);

create index if not exists idx_rules_account_priority
  on public.rules (account_id, priority, created_at);

create table if not exists public.processed_events (
  event_key text primary key,
  account_id text not null,
  created_at bigint not null
);

create index if not exists idx_processed_events_created_at
  on public.processed_events (created_at);

create table if not exists public.sender_cooldowns (
  account_id text not null references public.accounts(id) on delete cascade,
  sender_igsid text not null,
  last_user_msg_at bigint not null,
  last_auto_reply_at bigint,
  last_rule_id text,
  primary key (account_id, sender_igsid)
);

create table if not exists public.message_logs (
  id text primary key,
  account_id text not null references public.accounts(id) on delete cascade,
  sender_igsid text not null,
  incoming_mid text,
  incoming_text text not null,
  matched_rule_id text,
  matched_rule_name text,
  reply_text text,
  status text not null,
  error_message text,
  created_at bigint not null
);

create index if not exists idx_message_logs_account_created
  on public.message_logs (account_id, created_at desc);

-- Lock down PostgREST access: the Express backend connects via privileged DATABASE_URL.
alter table public.accounts enable row level security;
alter table public.rules enable row level security;
alter table public.processed_events enable row level security;
alter table public.sender_cooldowns enable row level security;
alter table public.message_logs enable row level security;
