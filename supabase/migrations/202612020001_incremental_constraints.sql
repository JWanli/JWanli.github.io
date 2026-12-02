-- Additive migration for the observed public schema; never merges or deletes data.
-- Run the catalog audit first. This migration intentionally leaves RLS unchanged.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- Prevent writes between duplicate checks and index creation.
LOCK TABLE public.players, public.teams, public.player_teams, public.elo_history
  IN SHARE ROW EXCLUSIVE MODE;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM public.player_teams
    WHERE player_id IS NOT NULL AND team_id IS NOT NULL
    GROUP BY player_id, team_id HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate player/team relationships: review before migration';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.elo_history
    WHERE source = 'import' AND match_id IS NULL AND player_id IS NOT NULL
    GROUP BY player_id, date HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate imported daily history: review before migration';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.teams GROUP BY btrim(name) HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate team names: review before migration';
  END IF;
END $$;

-- Reuse the constraint-backed index already present in the audited live schema.
CREATE UNIQUE INDEX IF NOT EXISTS player_teams_player_id_team_id_key
  ON public.player_teams (player_id, team_id);
CREATE UNIQUE INDEX IF NOT EXISTS dq_history_import_daily_unique
  ON public.elo_history (player_id, date)
  WHERE source = 'import' AND match_id IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS dq_teams_name_unique
  ON public.teams (btrim(name));

CREATE INDEX IF NOT EXISTS dq_players_elo_order
  ON public.players (current_elo DESC NULLS LAST, id ASC);
CREATE INDEX IF NOT EXISTS dq_players_activity_order
  ON public.players (activity DESC NULLS LAST, current_elo DESC NULLS LAST, id ASC);
CREATE INDEX IF NOT EXISTS dq_history_player_date
  ON public.elo_history (player_id, date, id);
COMMIT;
