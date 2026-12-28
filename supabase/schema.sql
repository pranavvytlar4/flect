-- FLECT Multi-Channel Automation — Supabase Postgres Schema
-- Run this in Supabase SQL Editor (or let the server auto-migrate on first request).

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
  public_reply_text text,
  channels_json text not null default '["dm"]',
  target_media_id text,
  require_follow integer not null default 0,
  follow_prompt_text text,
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
  channel text not null default 'ig_dm',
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

create table if not exists public.youtube_channels (
  id text primary key,
  channel_id text not null unique,
  title text not null,
  handle text,
  access_token_enc text not null,
  refresh_token_enc text,
  token_expires_at bigint not null,
  is_active integer not null default 1,
  last_polled_at bigint,
  created_at bigint not null,
  updated_at bigint not null
);

create table if not exists public.youtube_rules (
  id text primary key,
  channel_id text not null references public.youtube_channels(id) on delete cascade,
  name text not null,
  match_type text not null,
  keywords_json text not null,
  reply_text text not null,
  target_video_id text,
  priority integer not null default 100,
  case_sensitive integer not null default 0,
  is_active integer not null default 1,
  created_at bigint not null,
  updated_at bigint not null
);

create index if not exists idx_youtube_rules_channel_priority
  on public.youtube_rules (channel_id, priority, created_at);

create table if not exists public.youtube_logs (
  id text primary key,
  channel_id text not null references public.youtube_channels(id) on delete cascade,
  comment_id text not null,
  video_id text,
  author_name text not null,
  incoming_text text not null,
  matched_rule_id text,
  matched_rule_name text,
  reply_text text,
  status text not null,
  error_message text,
  created_at bigint not null
);

create index if not exists idx_youtube_logs_channel_created
  on public.youtube_logs (channel_id, created_at desc);

-- Additive migrations for existing deployments
alter table public.rules add column if not exists public_reply_text text;
alter table public.rules add column if not exists channels_json text not null default '["dm"]';
alter table public.rules add column if not exists target_media_id text;
alter table public.rules add column if not exists require_follow integer not null default 0;
alter table public.rules add column if not exists follow_prompt_text text;
alter table public.youtube_rules add column if not exists target_video_id text;
alter table public.message_logs add column if not exists channel text not null default 'ig_dm';

-- Lock down PostgREST access: the Express backend connects via privileged DATABASE_URL.
alter table public.accounts enable row level security;
alter table public.rules enable row level security;
alter table public.processed_events enable row level security;
alter table public.sender_cooldowns enable row level security;
alter table public.message_logs enable row level security;
alter table public.youtube_channels enable row level security;
alter table public.youtube_rules enable row level security;
alter table public.youtube_logs enable row level security;
