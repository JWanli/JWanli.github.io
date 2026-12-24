-- Parameter $1 contains only reviewed TXT records (name, nick_name, region, title).
-- Preserve existing honors in the legacy profile field for older website builds.
WITH items AS (
  SELECT p.id, t.id AS tournament_id, i.title FROM jsonb_to_recordset($1::jsonb)
    AS i(name text,nick_name text,region text,title text)
  JOIN public.players p ON p.name=i.name AND coalesce(p.nick_name,'')=coalesce(i.nick_name,'')
    AND coalesce(p.region,'')=coalesce(i.region,'')
  JOIN public.tournaments t ON i.title=ANY(t.award_titles)
), inserted AS (
  INSERT INTO public.tournament_awards(tournament_id, division_title, player_id, kind)
  SELECT tournament_id,title,id,'top7' FROM items ON CONFLICT DO NOTHING RETURNING player_id
), updated AS (
  UPDATE public.players p SET achievements=jsonb_set(coalesce(p.achievements,'{}'::jsonb),'{top7}',
    coalesce(p.achievements->'top7','[]'::jsonb) || jsonb_build_array(i.title))
  FROM items i WHERE p.id=i.id AND NOT coalesce((p.achievements->'top7') ? i.title, false)
  RETURNING p.id
)
SELECT (SELECT count(*) FROM items) AS matched, (SELECT count(*) FROM inserted) AS awards,
       (SELECT count(*) FROM updated) AS profiles;
