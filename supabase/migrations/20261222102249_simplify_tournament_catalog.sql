-- Run in one transaction after backing up the existing catalog. Keep the three
-- existing tables and their identities. Do not drop any dependent objects implicitly.
SET LOCAL lock_timeout = '4s';
LOCK TABLE public.tournaments, public.tournament_awards, public.tournament_rating_links,
  public.tournament_divisions, public.tournament_rating_dates, public.tournament_levels
  IN ACCESS EXCLUSIVE MODE;

DO $$
BEGIN
  IF EXISTS (SELECT FROM public.tournament_levels) THEN
    RAISE EXCEPTION 'Grade definitions changed since review. Map them before simplifying.';
  END IF;
  IF EXISTS (SELECT FROM (
    SELECT sort_order, row_number() OVER (PARTITION BY tournament_id ORDER BY sort_order,title) AS pos
      FROM public.tournament_divisions
  ) d WHERE d.pos <> d.sort_order) THEN
    RAISE EXCEPTION 'Non-sequential division order requires review';
  END IF;
END $$;

ALTER TABLE public.tournaments
  ADD COLUMN award_titles text[] NOT NULL DEFAULT '{}',
  ADD COLUMN rating_dates date[] NOT NULL DEFAULT '{}',
  ADD COLUMN division_levels jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(division_levels) = 'object'),
  DROP CONSTRAINT tournaments_level_id_fkey,
  ADD CHECK (level_id IN ('a','b','c'));

UPDATE public.tournaments t SET
  award_titles = ARRAY(SELECT title FROM public.tournament_divisions
                       WHERE tournament_id=t.id ORDER BY sort_order),
  rating_dates = ARRAY(SELECT rating_date FROM public.tournament_rating_dates
                       WHERE tournament_id=t.id ORDER BY rating_date),
  division_levels = COALESCE((SELECT jsonb_object_agg(title,level_id)
    FROM public.tournament_divisions WHERE tournament_id=t.id AND (ungraded OR level_id IS NOT NULL)), '{}');

ALTER TABLE public.tournament_awards ADD COLUMN tournament_id bigint;
UPDATE public.tournament_awards a SET tournament_id=d.tournament_id
  FROM public.tournament_divisions d WHERE d.title=a.division_title;
ALTER TABLE public.tournament_awards
  ALTER COLUMN tournament_id SET NOT NULL,
  ADD FOREIGN KEY (tournament_id) REFERENCES public.tournaments(id),
  DROP CONSTRAINT tournament_awards_division_title_fkey;
CREATE INDEX tournament_awards_event_idx ON public.tournament_awards(tournament_id);
ALTER TABLE public.tournament_rating_links
  ADD FOREIGN KEY (tournament_id) REFERENCES public.tournaments(id),
  DROP CONSTRAINT tournament_rating_links_tournament_id_rating_date_fkey;

-- Prove that every group, display position, date and association survived before
-- removing the old copies. The two arrays were built exclusively from those rows.
DO $$
BEGIN
  IF EXISTS (SELECT FROM public.tournament_divisions d JOIN public.tournaments t ON t.id=d.tournament_id
             WHERE t.award_titles[d.sort_order] IS DISTINCT FROM d.title
                OR (t.division_levels ? d.title) IS DISTINCT FROM d.ungraded)
     OR EXISTS (SELECT FROM public.tournament_rating_dates d JOIN public.tournaments t ON t.id=d.tournament_id
                WHERE NOT d.rating_date=ANY(t.rating_dates))
     OR EXISTS (SELECT FROM public.tournament_awards a JOIN public.tournaments t ON t.id=a.tournament_id
                WHERE NOT a.division_title=ANY(t.award_titles))
     OR EXISTS (SELECT FROM public.tournament_rating_links l JOIN public.tournaments t ON t.id=l.tournament_id
                WHERE NOT l.rating_date=ANY(t.rating_dates)) THEN
    RAISE EXCEPTION 'Tournament data does not match the source';
  END IF;
END $$;

DROP VIEW public.tournament_participants;
DROP TABLE public.tournament_divisions, public.tournament_rating_dates, public.tournament_levels;

-- Membership in an array cannot be a foreign key. Check edits in both directions
-- and hold the parent row while inserting dependent records.
CREATE FUNCTION public.check_tournament_references() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
  IF TG_TABLE_NAME = 'tournament_awards' THEN
    PERFORM 1 FROM public.tournaments WHERE id=NEW.tournament_id
      AND NEW.division_title=ANY(award_titles) FOR SHARE;
    IF NOT FOUND THEN RAISE EXCEPTION '获奖组别与赛事不符'; END IF;
  ELSIF TG_TABLE_NAME = 'tournament_rating_links' THEN
    IF NEW.tournament_id IS NOT NULL THEN
      PERFORM 1 FROM public.tournaments WHERE id=NEW.tournament_id
        AND NEW.rating_date=ANY(rating_dates) FOR SHARE;
      IF NOT FOUND THEN RAISE EXCEPTION '记分日期与赛事不符'; END IF;
    END IF;
  ELSE
    IF TG_OP = 'INSERT' AND cardinality(NEW.award_titles)=0 THEN
      NEW.award_titles := ARRAY[NEW.name];
    END IF;
    IF cardinality(NEW.award_titles)=0
       OR cardinality(NEW.award_titles) <> (SELECT count(DISTINCT v) FROM unnest(NEW.award_titles) v WHERE btrim(v)<>'')
       OR cardinality(NEW.rating_dates) <> (SELECT count(DISTINCT v) FROM unnest(NEW.rating_dates) v)
       OR EXISTS (SELECT FROM public.tournaments t WHERE t.id<>NEW.id AND t.award_titles && NEW.award_titles)
       OR EXISTS (SELECT FROM jsonb_each_text(NEW.division_levels)
                  WHERE NOT key=ANY(NEW.award_titles) OR value NOT IN ('a','b','c')) THEN
      RAISE EXCEPTION '赛事组别、分级或日期无效或重复';
    END IF;
    IF TG_OP='UPDATE' AND (
        EXISTS (SELECT FROM public.tournament_awards WHERE tournament_id=OLD.id AND NOT division_title=ANY(NEW.award_titles))
        OR EXISTS (SELECT FROM public.tournament_rating_links WHERE tournament_id=OLD.id AND NOT rating_date=ANY(NEW.rating_dates))
    ) THEN RAISE EXCEPTION '已有获奖或分数关联，不能移除对应组别或记分日期'; END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.check_tournament_references() FROM PUBLIC, anon, authenticated;

CREATE TRIGGER tournament_fields BEFORE INSERT OR UPDATE OF award_titles,rating_dates,division_levels
  ON public.tournaments FOR EACH ROW EXECUTE FUNCTION public.check_tournament_references();
CREATE TRIGGER award_membership BEFORE INSERT OR UPDATE OF tournament_id,division_title
  ON public.tournament_awards FOR EACH ROW EXECUTE FUNCTION public.check_tournament_references();
CREATE TRIGGER date_membership BEFORE INSERT OR UPDATE OF tournament_id,rating_date
  ON public.tournament_rating_links FOR EACH ROW EXECUTE FUNCTION public.check_tournament_references();

COMMENT ON COLUMN public.tournaments.date IS '开赛日期，记分日另填入 rating_dates。';
COMMENT ON COLUMN public.tournaments.award_titles IS '按展示顺序填写 TXT 完整荣誉名称。无组别时默认使用赛事名称。';
COMMENT ON COLUMN public.tournaments.rating_dates IS '等级分日期，可多日或留空数组。';
COMMENT ON COLUMN public.tournaments.level_id IS '本届认证等级 a、b、c，未评定留空。';
COMMENT ON COLUMN public.tournaments.division_levels IS '仅填覆盖本届等级的组别，以完整名称为键。null 表示该组未定级。';
