-- Preserve the source placement, which is distinct from both top six and top eight.
ALTER TABLE public.tournament_awards
  DROP CONSTRAINT tournament_awards_kind_check,
  ADD CONSTRAINT tournament_awards_kind_check
    CHECK (kind IN ('champion','runner_up','third_place','top4','top6','top7','top8'));
