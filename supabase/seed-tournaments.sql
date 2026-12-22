-- $1 is the reviewed catalog projected by event_store.py. Never re-seed a
-- maintained catalog: there is deliberately no UPDATE or DELETE path here.
WITH input AS (SELECT $1::jsonb AS doc),
events AS (
  SELECT e, ordinal FROM input,
    jsonb_array_elements(doc->'events') WITH ORDINALITY AS s(e, ordinal)
), inserted AS (
  INSERT INTO public.tournaments(event_key, name, series_name, date, end_date,
                                 legacy_ids, txt_labels, review_note, sources)
  SELECT e->>'id', e->>'title', e->>'series', (e->>'date')::date, (e->>'endDate')::date,
    ARRAY(SELECT jsonb_array_elements_text(e->'legacyIds')),
    ARRAY(SELECT jsonb_array_elements_text(e->'labels')), e->>'note', e->'sources'
  FROM events ORDER BY ordinal RETURNING id, event_key
), mapped AS (
  SELECT i.id, e FROM events JOIN inserted i ON i.event_key = e->>'id'
), divisions AS (
  INSERT INTO public.tournament_divisions(tournament_id, title, sort_order)
  SELECT id, title, position FROM mapped,
    jsonb_array_elements_text(e->'awardTitles') WITH ORDINALITY AS d(title, position)
  RETURNING title
), dates AS (
  INSERT INTO public.tournament_rating_dates(tournament_id, rating_date)
  SELECT id, day::date FROM mapped, jsonb_array_elements_text(e->'ratingDates') day
  RETURNING tournament_id
), awards AS (
  INSERT INTO public.tournament_awards(division_title, player_id, kind)
  SELECT a->>'title', (a->>'playerId')::bigint, a->>'kind'
  FROM mapped, jsonb_array_elements(e->'awards') a RETURNING player_id
), links AS (
  INSERT INTO public.tournament_rating_links(tournament_id, history_id, rating_date, method, source)
  SELECT i.id, h.id, h.date, l->>'method', l->'source'
  FROM input CROSS JOIN jsonb_array_elements(doc->'links') l
    JOIN public.elo_history h ON h.id = (l->>'historyId')::bigint
      AND h.player_id = (l->>'playerId')::bigint AND h.date = (l->>'date')::date
    LEFT JOIN inserted i ON i.event_key = l->>'eventId'
  RETURNING method
)
SELECT (SELECT count(*) FROM inserted) AS events, (SELECT count(*) FROM divisions) AS divisions,
  (SELECT count(*) FROM dates) AS dates, (SELECT count(*) FROM awards) AS awards,
  count(*) FILTER (WHERE method <> 'exchange') AS links,
  count(*) FILTER (WHERE method = 'exchange') AS exchanges FROM links;
