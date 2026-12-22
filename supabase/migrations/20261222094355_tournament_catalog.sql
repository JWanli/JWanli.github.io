-- Run once in the bootstrap transaction. The existing match FK continues to
-- point at tournaments.id. event_key is the permanent website identifier.
SET LOCAL lock_timeout = '4s';
ALTER TABLE public.tournaments
  ADD COLUMN event_key text NOT NULL DEFAULT ('event-' || gen_random_uuid()::text)
    UNIQUE CHECK (event_key ~ '^[a-z0-9][a-z0-9-]*$'),
  ADD COLUMN end_date date CHECK (end_date IS NULL OR end_date >= date),
  ADD COLUMN legacy_ids text[] NOT NULL DEFAULT '{}',
  ADD COLUMN txt_labels text[] NOT NULL DEFAULT '{}',
  ADD COLUMN review_note text,
  ADD COLUMN sources jsonb NOT NULL DEFAULT '[{"label":"维护者核对"}]'
    CHECK (jsonb_typeof(sources) = 'array' AND jsonb_array_length(sources) > 0),
  ADD COLUMN level_id text;
COMMENT ON COLUMN public.tournaments.event_key IS '永久赛事链接标识，修改名称或日期时保留。';
COMMENT ON COLUMN public.tournaments.txt_labels IS 'TXT 更新时间、峰值时间中的原始赛事标签。';
COMMENT ON COLUMN public.tournaments.date IS '赛事开始日期。实际等级分结算日见 tournament_rating_dates。';

CREATE TABLE public.tournament_levels (
  id text PRIMARY KEY CHECK (id ~ '^[a-z0-9][a-z0-9-]*$'),
  label text NOT NULL CHECK (btrim(label) <> ''),
  sort_order integer NOT NULL,
  tone text NOT NULL CHECK (tone IN ('blue','violet','amber','teal','gray'))
);
ALTER TABLE public.tournaments ADD FOREIGN KEY (level_id) REFERENCES public.tournament_levels;
CREATE INDEX tournaments_level_idx ON public.tournaments(level_id);

CREATE TABLE public.tournament_divisions (
  title text PRIMARY KEY CHECK (btrim(title) <> ''),
  tournament_id bigint NOT NULL REFERENCES public.tournaments,
  sort_order integer NOT NULL DEFAULT 0,
  level_id text REFERENCES public.tournament_levels,
  ungraded boolean NOT NULL DEFAULT false CHECK (NOT ungraded OR level_id IS NULL)
);
CREATE INDEX tournament_divisions_event_idx ON public.tournament_divisions(tournament_id);
CREATE INDEX tournament_divisions_level_idx ON public.tournament_divisions(level_id);
COMMENT ON COLUMN public.tournament_divisions.title IS 'TXT 中原始荣誉名称。无分组时也建一行，使用完整赛事名。';

CREATE TABLE public.tournament_rating_dates (
  tournament_id bigint NOT NULL REFERENCES public.tournaments,
  rating_date date NOT NULL,
  PRIMARY KEY (tournament_id, rating_date)
);
CREATE INDEX tournament_rating_dates_date_idx ON public.tournament_rating_dates(rating_date);

CREATE TABLE public.tournament_awards (
  division_title text NOT NULL REFERENCES public.tournament_divisions(title) ON UPDATE CASCADE,
  player_id bigint NOT NULL REFERENCES public.players,
  kind text NOT NULL CHECK (kind IN ('champion','runner_up','third_place','top4','top6','top8')),
  PRIMARY KEY (division_title, player_id, kind)
);
CREATE INDEX tournament_awards_player_idx ON public.tournament_awards(player_id);
COMMENT ON TABLE public.tournament_awards IS '获奖独立于等级分历史。允许并列、跨组获奖以及没有分数点的荣誉。';

-- The history FK supplies player identity. Enforce the settlement date against
-- both parents, including when a date is edited later in the table editor.
CREATE UNIQUE INDEX dq_history_id_date ON public.elo_history(id, date);
CREATE TABLE public.tournament_rating_links (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  history_id bigint NOT NULL,
  rating_date date NOT NULL,
  tournament_id bigint,
  method text NOT NULL CHECK (method IN ('label','award','cohort','exchange')),
  source jsonb NOT NULL DEFAULT '{"label":"维护者核对"}' CHECK (coalesce(btrim(source->>'label'),'') <> ''),
  CHECK ((method = 'exchange') = (tournament_id IS NULL)),
  FOREIGN KEY (history_id, rating_date) REFERENCES public.elo_history(id, date),
  FOREIGN KEY (tournament_id, rating_date) REFERENCES public.tournament_rating_dates,
  UNIQUE NULLS NOT DISTINCT (history_id, tournament_id)
);
CREATE INDEX tournament_links_event_date_idx ON public.tournament_rating_links(tournament_id, rating_date);
COMMENT ON TABLE public.tournament_rating_links IS '同一历史点可关联多场赛事。交流记录的 method 为 exchange，赛事留空。';

CREATE VIEW public.tournament_participants WITH (security_invoker = true) AS
SELECT t.id AS tournament_id, t.name AS tournament_name, p.id AS player_id,
       p.name AS player_name, p.region, array_agg(DISTINCT m.evidence ORDER BY m.evidence) AS evidence
FROM (
  SELECT l.tournament_id, h.player_id, l.method AS evidence
    FROM public.tournament_rating_links l JOIN public.elo_history h ON h.id = l.history_id
   WHERE l.tournament_id IS NOT NULL
  UNION ALL
  SELECT d.tournament_id, a.player_id, 'award'
    FROM public.tournament_awards a JOIN public.tournament_divisions d ON d.title = a.division_title
) m JOIN public.tournaments t ON t.id = m.tournament_id JOIN public.players p ON p.id = m.player_id
GROUP BY t.id, t.name, p.id, p.name, p.region;

-- Maintenance through the dashboard / trusted SQL only. Public clients keep
-- their original tournament fields; editorial data is not a public API.
ALTER TABLE public.tournaments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournament_levels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournament_divisions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournament_rating_dates ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournament_awards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tournament_rating_links ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tournaments, public.tournament_levels, public.tournament_divisions,
  public.tournament_rating_dates, public.tournament_awards, public.tournament_rating_links,
  public.tournament_participants FROM PUBLIC, anon, authenticated;
GRANT SELECT (id, name, date, weight, series_name) ON public.tournaments TO anon, authenticated;
REVOKE ALL ON SEQUENCE public.tournament_rating_links_id_seq, public.tournaments_id_seq FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.tournament_levels, public.tournament_divisions,
  public.tournament_rating_dates, public.tournament_awards, public.tournament_rating_links TO service_role;
GRANT SELECT ON public.tournament_participants TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.tournament_rating_links_id_seq TO service_role;
