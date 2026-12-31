-- =============================================================================
-- Starfront: Pocket Cartoon RTS — Ready-to-Run Balance & Feature Queries
-- =============================================================================
-- Paste any query below into the Supabase Studio SQL Editor.

-- 1. Overall 1v1 faction winrates (excluding mirror matches) for latest version
select
  game_version,
  faction,
  sum(games) as total_games,
  sum(wins) as total_wins,
  round(100.0 * sum(wins) / nullif(sum(games), 0), 1) as overall_win_rate_pct
from public.v_faction_winrates
where mode in ('1v1_quick', '1v1_room')
  and not is_mirror
  and env = 'prod'
group by game_version, faction
order by game_version desc, overall_win_rate_pct desc;

-- 2. Head-to-head matchup matrix (1v1 non-mirror)
select *
from public.v_faction_winrates
where mode in ('1v1_quick', '1v1_room')
  and not is_mirror
  and env = 'prod'
order by game_version desc, faction, vs_faction;

-- 3. AI difficulty curve (how often players beat each bot tier)
select
  game_version,
  ai_difficulty,
  ai_personality,
  count(*) as matches,
  round(100.0 * avg(case when winner_team = 0 then 1 else 0 end), 1) as player_win_rate_pct,
  round(avg(duration_sec), 1) as avg_duration_sec
from public.analytics_matches
where mode = 'bot'
  and env = 'prod'
  and winner_team in (0, 1)
group by game_version, ai_difficulty, ai_personality
order by game_version desc, ai_difficulty, matches desc;

-- 4. Map pacing & overtime / tiebreaker frequency
select *
from public.v_map_balance
where env = 'prod'
order by game_version desc, mode, matches desc;

-- 5. Overperforming or underused units (balance candidates)
select *
from public.v_unit_balance
where env = 'prod'
  and matches_trained_in >= 5
order by game_version desc, faction, win_rate_when_trained_pct desc;

-- 6. Upgrades & abilities impact
select *
from public.v_upgrade_ability_balance
where env = 'prod'
  and matches_used_in >= 5
order by game_version desc, faction, kind, win_rate_when_used_pct desc;

-- 7. Tutorial drop-off funnel (Parts 1-7)
select *
from public.v_tutorial_funnel
where env = 'prod'
order by game_version desc, part_number asc;

-- 8. Exact tutorial steps where players skip or quit most often
select
  props->>'partId' as part_id,
  props->>'stepId' as step_id,
  count(*) filter (where event_name = 'tutorial_step_completed') as completed,
  count(*) filter (where event_name = 'tutorial_step_skipped') as skipped,
  count(*) filter (where event_name = 'tutorial_dismissed') as dismissed
from public.analytics_events
where env = 'prod'
  and event_name in ('tutorial_step_completed', 'tutorial_step_skipped', 'tutorial_dismissed')
group by props->>'partId', props->>'stepId'
order by skipped desc, dismissed desc
limit 30;

-- 9. Quick Match queue wait times & cancellation rate
select
  date_trunc('day', created_at)::date as day_utc,
  count(*) filter (where event_name = 'mp_quick_match_matched') as matched_pairs,
  count(*) filter (where event_name = 'mp_quick_match_cancelled') as cancelled,
  round(
    avg((props->>'waitMs')::numeric) filter (where event_name = 'mp_quick_match_matched') / 1000.0,
    1
  ) as avg_match_wait_sec
from public.analytics_events
where env = 'prod'
  and event_name in ('mp_quick_match_matched', 'mp_quick_match_cancelled')
group by 1
order by 1 desc
limit 30;

-- 10. Top client JS errors in the wild
select
  game_version,
  props->>'message' as error_message,
  props->>'source' as source_file,
  count(*) as occurrences,
  count(distinct client_id) as affected_players,
  max(created_at) as last_seen
from public.analytics_events
where event_name = 'client_error'
group by game_version, props->>'message', props->>'source'
order by occurrences desc
limit 25;

-- 11. Check Supabase Free Tier DB usage (500 MB limit)
select
  pg_size_pretty(pg_database_size(current_database())) as total_db_size,
  pg_size_pretty(pg_total_relation_size('public.analytics_matches')) as matches_table_size,
  pg_size_pretty(pg_total_relation_size('public.analytics_events')) as events_table_size,
  (select count(*) from public.analytics_matches) as match_rows,
  (select count(*) from public.analytics_events) as event_rows;

-- 12. Maintenance: prune raw events older than 90 days if nearing 500 MB
-- delete from public.analytics_events where created_at < now() - interval '90 days';
