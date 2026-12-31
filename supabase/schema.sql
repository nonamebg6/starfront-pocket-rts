-- =============================================================================
-- Starfront: Pocket Cartoon RTS — Supabase Analytics Schema
-- =============================================================================
-- Safe to run repeatedly in the Supabase SQL Editor (idempotent).
-- Designed for Supabase Free Tier (500 MB DB):
--   * ~1-1.5 KB per match row  -> ~250k-400k matches inside 500 MB
--   * Sequential BIGINT IDENTITY keys (no UUIDv4 index fragmentation)
--   * RLS enabled + all public/anon/authenticated grants revoked; only
--     server.mjs using SUPABASE_SECRET_KEY (service_role) can write.
--   * All analytics views use security_invoker = true and are restricted
--     to service_role / postgres (Dashboard SQL Editor).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. Match Summaries (Primary table for balance tuning)
-- -----------------------------------------------------------------------------
create table if not exists public.analytics_matches (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  match_uid text not null unique,
  source text not null,
  game_version text not null,
  game_build integer not null default 0,
  env text not null default 'prod',
  mode text not null,
  client_id text,
  map_id text not null,
  map_random boolean not null default false,
  duration_sec integer not null,
  end_phase text not null,
  winner_team smallint,
  win_reason text not null,
  ai_difficulty text,
  ai_personality text,
  tutorial_part_id text,
  team0_faction text not null,
  team1_faction text not null,
  team0_random boolean not null default false,
  team1_random boolean not null default false,
  team0_stats jsonb not null default '{}'::jsonb,
  team1_stats jsonb not null default '{}'::jsonb
);

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'analytics_matches_source_check'
      and conrelid = 'public.analytics_matches'::regclass
  ) then
    alter table public.analytics_matches
      add constraint analytics_matches_source_check
      check (source in ('server', 'client'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'analytics_matches_mode_check'
      and conrelid = 'public.analytics_matches'::regclass
  ) then
    alter table public.analytics_matches
      add constraint analytics_matches_mode_check
      check (mode in ('1v1_quick', '1v1_room', 'bot', 'tutorial', 'sandbox'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'analytics_matches_end_phase_check'
      and conrelid = 'public.analytics_matches'::regclass
  ) then
    alter table public.analytics_matches
      add constraint analytics_matches_end_phase_check
      check (end_phase in ('regulation', 'overtime', 'tiebreaker'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'analytics_matches_winner_team_check'
      and conrelid = 'public.analytics_matches'::regclass
  ) then
    alter table public.analytics_matches
      add constraint analytics_matches_winner_team_check
      check (winner_team is null or winner_team in (0, 1));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'analytics_matches_duration_sec_check'
      and conrelid = 'public.analytics_matches'::regclass
  ) then
    alter table public.analytics_matches
      add constraint analytics_matches_duration_sec_check
      check (duration_sec >= 0 and duration_sec <= 7200);
  end if;
end $$;

-- Composite indexes (equality columns first, range/sort columns last)
create index if not exists idx_analytics_matches_ver_mode_created
  on public.analytics_matches (game_version, mode, created_at desc);

create index if not exists idx_analytics_matches_ver_map_factions
  on public.analytics_matches (game_version, map_id, team0_faction, team1_faction);

create index if not exists idx_analytics_matches_created_at
  on public.analytics_matches (created_at desc);

-- -----------------------------------------------------------------------------
-- 2. Product & Feature Events (Tutorial funnel, MP queue, sessions, errors)
-- -----------------------------------------------------------------------------
create table if not exists public.analytics_events (
  id bigint generated always as identity primary key,
  created_at timestamptz not null default now(),
  game_version text not null,
  game_build integer not null default 0,
  env text not null default 'prod',
  client_id text not null,
  session_id text,
  event_name text not null,
  props jsonb not null default '{}'::jsonb
);

create index if not exists idx_analytics_events_name_ver_created
  on public.analytics_events (event_name, game_version, created_at desc);

create index if not exists idx_analytics_events_client_created
  on public.analytics_events (client_id, created_at desc);

create index if not exists idx_analytics_events_created_at
  on public.analytics_events (created_at desc);

-- -----------------------------------------------------------------------------
-- 3. Row Level Security & Least-Privilege Grants
-- -----------------------------------------------------------------------------
-- Enable RLS on both tables in exposed schema `public`.
-- Revoke all access from anon and authenticated so no browser client can read
-- or write directly through the Data API; only server.mjs (service_role /
-- secret key) inserts rows, and you query via Supabase Studio SQL Editor.
alter table public.analytics_matches enable row level security;
alter table public.analytics_events enable row level security;

revoke all on table public.analytics_matches from public, anon, authenticated;
revoke all on table public.analytics_events from public, anon, authenticated;
revoke all on sequence public.analytics_matches_id_seq from public, anon, authenticated;
revoke all on sequence public.analytics_events_id_seq from public, anon, authenticated;

grant select, insert, update, delete on table public.analytics_matches to service_role;
grant select, insert, update, delete on table public.analytics_events to service_role;
grant usage, select on sequence public.analytics_matches_id_seq to service_role;
grant usage, select on sequence public.analytics_events_id_seq to service_role;

-- -----------------------------------------------------------------------------
-- 4. Ready-to-Query Balance & Product Views (security_invoker = true)
-- -----------------------------------------------------------------------------

-- 4a. Faction vs Faction Winrates (per version & mode)
create or replace view public.v_faction_winrates
with (security_invoker = true) as
with team_rows as (
  select
    game_version,
    env,
    mode,
    map_id,
    duration_sec,
    end_phase,
    team0_faction as faction,
    team1_faction as vs_faction,
    (team0_faction = team1_faction) as is_mirror,
    case when winner_team = 0 then 1 else 0 end as won,
    coalesce((team0_stats->>'watchtowerSec')::numeric, 0) as watchtower_sec
  from public.analytics_matches
  where winner_team in (0, 1)
    and mode in ('1v1_quick', '1v1_room', 'bot')
  union all
  select
    game_version,
    env,
    mode,
    map_id,
    duration_sec,
    end_phase,
    team1_faction as faction,
    team0_faction as vs_faction,
    (team0_faction = team1_faction) as is_mirror,
    case when winner_team = 1 then 1 else 0 end as won,
    coalesce((team1_stats->>'watchtowerSec')::numeric, 0) as watchtower_sec
  from public.analytics_matches
  where winner_team in (0, 1)
    and mode in ('1v1_quick', '1v1_room')
)
select
  game_version,
  env,
  mode,
  faction,
  vs_faction,
  is_mirror,
  count(*) as games,
  sum(won) as wins,
  round(100.0 * avg(won), 1) as win_rate_pct,
  round(avg(duration_sec), 1) as avg_duration_sec,
  round(avg(watchtower_sec), 1) as avg_watchtower_sec
from team_rows
group by game_version, env, mode, faction, vs_faction, is_mirror;

-- 4b. Map Balance & Match Pacing (Regulation vs Overtime vs Tiebreaker)
create or replace view public.v_map_balance
with (security_invoker = true) as
select
  game_version,
  env,
  mode,
  map_id,
  count(*) as matches,
  round(avg(duration_sec), 1) as avg_duration_sec,
  round(100.0 * avg(case when end_phase = 'regulation' then 1 else 0 end), 1) as regulation_pct,
  round(100.0 * avg(case when end_phase = 'overtime' then 1 else 0 end), 1) as overtime_pct,
  round(100.0 * avg(case when end_phase = 'tiebreaker' then 1 else 0 end), 1) as tiebreaker_pct,
  round(100.0 * avg(case when win_reason = 'surrender' then 1 else 0 end), 1) as surrender_pct,
  round(100.0 * avg(case when win_reason = 'disconnect' then 1 else 0 end), 1) as disconnect_pct
from public.analytics_matches
where mode in ('1v1_quick', '1v1_room', 'bot')
group by game_version, env, mode, map_id;

-- 4c. Unit Balance (Pick rate, trained count, damage dealt, winrate when built)
create or replace view public.v_unit_balance
with (security_invoker = true) as
with sides as (
  select
    game_version,
    env,
    mode,
    team0_faction as faction,
    case when winner_team = 0 then 1 else 0 end as won,
    team0_stats as stats
  from public.analytics_matches
  where winner_team in (0, 1)
    and mode in ('1v1_quick', '1v1_room', 'bot')
  union all
  select
    game_version,
    env,
    mode,
    team1_faction as faction,
    case when winner_team = 1 then 1 else 0 end as won,
    team1_stats as stats
  from public.analytics_matches
  where winner_team in (0, 1)
    and mode in ('1v1_quick', '1v1_room')
),
unit_rows as (
  select
    s.game_version,
    s.env,
    s.mode,
    s.faction,
    u.key as unit_type,
    (u.value)::numeric as trained_count,
    coalesce((s.stats->'unitsLostByType'->>u.key)::numeric, 0) as lost_count,
    coalesce((s.stats->'damageDealtByUnitType'->>u.key)::numeric, 0) as damage_dealt,
    s.won
  from sides s
  cross join lateral jsonb_each_text(coalesce(s.stats->'unitsTrainedByType', '{}'::jsonb)) u
)
select
  game_version,
  env,
  mode,
  faction,
  unit_type,
  count(*) as matches_trained_in,
  round(avg(trained_count), 1) as avg_trained_per_match,
  round(avg(lost_count), 1) as avg_lost_per_match,
  round(avg(damage_dealt), 0) as avg_damage_per_match,
  round(100.0 * avg(won), 1) as win_rate_when_trained_pct
from unit_rows
group by game_version, env, mode, faction, unit_type;

-- 4d. Upgrade & Ability Balance (Winrate when researched / cast)
create or replace view public.v_upgrade_ability_balance
with (security_invoker = true) as
with sides as (
  select
    game_version,
    env,
    mode,
    team0_faction as faction,
    case when winner_team = 0 then 1 else 0 end as won,
    team0_stats as stats
  from public.analytics_matches
  where winner_team in (0, 1)
    and mode in ('1v1_quick', '1v1_room', 'bot')
  union all
  select
    game_version,
    env,
    mode,
    team1_faction as faction,
    case when winner_team = 1 then 1 else 0 end as won,
    team1_stats as stats
  from public.analytics_matches
  where winner_team in (0, 1)
    and mode in ('1v1_quick', '1v1_room')
),
upgrade_rows as (
  select
    s.game_version,
    s.env,
    s.mode,
    s.faction,
    'upgrade'::text as kind,
    upg as item_id,
    1::numeric as uses_in_match,
    s.won
  from sides s
  cross join lateral jsonb_array_elements_text(coalesce(s.stats->'upgrades', '[]'::jsonb)) upg
),
ability_rows as (
  select
    s.game_version,
    s.env,
    s.mode,
    s.faction,
    'ability'::text as kind,
    ab.key as item_id,
    (ab.value)::numeric as uses_in_match,
    s.won
  from sides s
  cross join lateral jsonb_each_text(coalesce(s.stats->'abilitiesUsedByType', '{}'::jsonb)) ab
),
combined as (
  select * from upgrade_rows
  union all
  select * from ability_rows
)
select
  game_version,
  env,
  mode,
  faction,
  kind,
  item_id,
  count(*) as matches_used_in,
  round(avg(uses_in_match), 1) as avg_uses_per_match,
  round(100.0 * avg(won), 1) as win_rate_when_used_pct
from combined
group by game_version, env, mode, faction, kind, item_id;

-- 4e. Tutorial Drop-off Funnel (by Part)
create or replace view public.v_tutorial_funnel
with (security_invoker = true) as
select
  game_version,
  env,
  props->>'partId' as part_id,
  min((props->>'partNumber')::integer) as part_number,
  count(distinct client_id) filter (where event_name = 'tutorial_part_started') as players_started,
  count(distinct client_id) filter (where event_name = 'tutorial_part_completed') as players_completed,
  count(*) filter (where event_name = 'tutorial_step_skipped') as total_skips,
  count(*) filter (where event_name = 'tutorial_dismissed') as total_dismissals,
  round(
    100.0 * count(distinct client_id) filter (where event_name = 'tutorial_part_completed')
    / nullif(count(distinct client_id) filter (where event_name = 'tutorial_part_started'), 0),
    1
  ) as completion_rate_pct
from public.analytics_events
where event_name in (
  'tutorial_part_started',
  'tutorial_part_completed',
  'tutorial_step_skipped',
  'tutorial_dismissed'
)
group by game_version, env, props->>'partId';

-- 4f. Daily Active Players & Platform Breakdown
create or replace view public.v_daily_active_players
with (security_invoker = true) as
select
  date_trunc('day', created_at)::date as day_utc,
  env,
  count(distinct client_id) as dau,
  count(*) filter (where event_name = 'session_start') as sessions,
  count(distinct client_id) filter (
    where event_name = 'session_start' and (props->>'isPwa')::boolean is true
  ) as pwa_players,
  count(distinct client_id) filter (
    where event_name = 'session_start' and props->>'inputType' = 'touch'
  ) as mobile_touch_players,
  count(distinct client_id) filter (
    where event_name = 'session_start' and props->>'orientation' = 'landscape'
  ) as landscape_players
from public.analytics_events
where event_name = 'session_start'
group by date_trunc('day', created_at)::date, env;

revoke all on table
  public.v_faction_winrates,
  public.v_map_balance,
  public.v_unit_balance,
  public.v_upgrade_ability_balance,
  public.v_tutorial_funnel,
  public.v_daily_active_players
from public, anon, authenticated;

grant select on table
  public.v_faction_winrates,
  public.v_map_balance,
  public.v_unit_balance,
  public.v_upgrade_ability_balance,
  public.v_tutorial_funnel,
  public.v_daily_active_players
to service_role;
