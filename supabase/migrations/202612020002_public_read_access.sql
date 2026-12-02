-- Audited 2026-12-02: these four tables have public SELECT policies only.
-- Keep those policies; remove public-client write/DDL grants as a second layer.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '30s';
LOCK TABLE public.players, public.teams, public.player_teams, public.elo_history
  IN SHARE ROW EXCLUSIVE MODE;

ALTER TABLE public.players ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.player_teams ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.elo_history ENABLE ROW LEVEL SECURITY;

REVOKE INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER
  ON TABLE public.players, public.teams, public.player_teams, public.elo_history
  FROM anon, authenticated;
GRANT SELECT
  ON TABLE public.players, public.teams, public.player_teams, public.elo_history
  TO anon, authenticated;
COMMIT;
