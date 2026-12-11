-- Win-Based Spar Levels, Level/Win-Gated Challenges & Win-Ranked Leaderboard

-- 1. Admin-Managed Win-Based Levels
CREATE TABLE IF NOT EXISTS public.spar_levels (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  level_number integer NOT NULL UNIQUE CHECK (level_number >= 1),
  name text NOT NULL,
  min_wins integer NOT NULL DEFAULT 0 CHECK (min_wins >= 0),
  badge_color text NOT NULL DEFAULT 'emerald' CHECK (badge_color IN ('slate', 'emerald', 'sky', 'violet', 'amber', 'rose')),
  description text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_spar_levels_min_wins
  ON public.spar_levels (min_wins ASC, level_number ASC);

INSERT INTO public.spar_levels (level_number, name, min_wins, badge_color, description)
VALUES
  (1, 'Rookie', 0, 'slate', 'Starting rank for every new Spar player.'),
  (2, 'Contender', 3, 'emerald', 'Unlock beginner challenges & community brackets.'),
  (3, 'Challenger', 10, 'sky', 'Proven table competitor eligible for mid-tier prizes.'),
  (4, 'Strategist', 25, 'violet', 'Master of trick-5 control and 6/7 bonus finishes.'),
  (5, 'Champion', 50, 'amber', 'Elite Spar veteran eligible for high-stakes tournaments.'),
  (6, 'Grandmaster', 100, 'rose', 'Top-tier Ghanaian Spar legend.')
ON CONFLICT (level_number) DO NOTHING;

-- 2. Extend spar_tournaments for Challenges + Win / Level Gating
ALTER TABLE public.spar_tournaments
  ADD COLUMN IF NOT EXISTS event_type text NOT NULL DEFAULT 'tournament' CHECK (event_type IN ('tournament', 'challenge')),
  ADD COLUMN IF NOT EXISTS min_wins integer NOT NULL DEFAULT 0 CHECK (min_wins >= 0),
  ADD COLUMN IF NOT EXISTS min_level_id uuid NULL REFERENCES public.spar_levels(id) ON DELETE SET NULL;

-- 3. Win-First Leaderboard Index
CREATE INDEX IF NOT EXISTS idx_spar_players_wins_rank
  ON public.spar_players (wins DESC, win_streak DESC, rating DESC);

-- 4. RLS for spar_levels
ALTER TABLE public.spar_levels ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read spar levels" ON public.spar_levels;
CREATE POLICY "Public read spar levels"
  ON public.spar_levels FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Admins manage spar levels" ON public.spar_levels;
CREATE POLICY "Admins manage spar levels"
  ON public.spar_levels FOR ALL
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

-- 5. Realtime publication for live level updates
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'spar_levels'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.spar_levels;
  END IF;
END $$;

-- 6. Server-side win/level eligibility enforcement in spar_register_tournament
CREATE OR REPLACE FUNCTION public.spar_register_tournament(
  p_tournament_id uuid,
  p_player_key text,
  p_display_name text,
  p_phone text DEFAULT NULL
)
RETURNS public.spar_tournament_entries
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  t public.spar_tournaments;
  lvl public.spar_levels;
  player_wins integer := 0;
  required_wins integer := 0;
  required_label text := '';
  current_count integer;
  clean_name text := left(trim(coalesce(p_display_name, 'Player')), 24);
  clean_phone text := nullif(regexp_replace(trim(coalesce(p_phone, '')), '[^0-9+]', '', 'g'), '');
  entry public.spar_tournament_entries;
BEGIN
  IF length(trim(coalesce(p_player_key, ''))) < 4 THEN
    RAISE EXCEPTION 'Invalid player key';
  END IF;
  IF clean_name = '' THEN clean_name := 'Player'; END IF;

  PERFORM public.spar_upsert_player(p_player_key, clean_name);

  SELECT * INTO t FROM public.spar_tournaments WHERE id = p_tournament_id FOR UPDATE;
  IF t.id IS NULL THEN RAISE EXCEPTION 'Tournament not found'; END IF;
  IF t.status <> 'open' THEN RAISE EXCEPTION 'Registration is closed for this event'; END IF;

  -- Check win/level requirement
  IF t.min_level_id IS NOT NULL THEN
    SELECT * INTO lvl FROM public.spar_levels WHERE id = t.min_level_id;
  END IF;

  required_wins := GREATEST(coalesce(t.min_wins, 0), coalesce(lvl.min_wins, 0));

  SELECT coalesce(wins, 0) INTO player_wins
  FROM public.spar_players
  WHERE player_key = p_player_key;

  IF player_wins < required_wins THEN
    required_label := CASE
      WHEN lvl.id IS NOT NULL THEN format('Lv.%s %s (%s+ wins)', lvl.level_number, lvl.name, required_wins)
      ELSE format('%s+ wins', required_wins)
    END;
    RAISE EXCEPTION 'Locked: Requires % to register. You currently have % wins.', required_label, player_wins;
  END IF;

  -- Already registered? Update display_name / phone and return
  SELECT * INTO entry FROM public.spar_tournament_entries
  WHERE tournament_id = p_tournament_id AND player_key = p_player_key;

  IF entry.id IS NOT NULL THEN
    UPDATE public.spar_tournament_entries
    SET display_name = clean_name,
        phone = COALESCE(clean_phone, phone),
        user_id = COALESCE(user_id, auth.uid())
    WHERE id = entry.id
    RETURNING * INTO entry;
    RETURN entry;
  END IF;

  SELECT count(*) INTO current_count FROM public.spar_tournament_entries WHERE tournament_id = p_tournament_id;
  IF current_count >= t.max_players THEN
    RAISE EXCEPTION 'Event is full (%/% players)', current_count, t.max_players;
  END IF;

  INSERT INTO public.spar_tournament_entries (tournament_id, player_key, user_id, display_name, phone)
  VALUES (p_tournament_id, p_player_key, auth.uid(), clean_name, clean_phone)
  RETURNING * INTO entry;

  RETURN entry;
END;
$$;

-- 7. Admin RPC to adjust a player's wins (for moderation or manual awards)
CREATE OR REPLACE FUNCTION public.spar_admin_update_player_wins(
  p_player_key text,
  p_wins integer
)
RETURNS public.spar_players
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  updated public.spar_players;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;
  IF p_wins IS NULL OR p_wins < 0 THEN
    RAISE EXCEPTION 'Wins must be 0 or greater';
  END IF;

  UPDATE public.spar_players
  SET wins = p_wins,
      games_played = GREATEST(games_played, p_wins + losses),
      updated_at = now()
  WHERE player_key = p_player_key
  RETURNING * INTO updated;

  IF updated.player_key IS NULL THEN
    RAISE EXCEPTION 'Player not found';
  END IF;

  RETURN updated;
END;
$$;

GRANT EXECUTE ON FUNCTION public.spar_register_tournament(uuid, text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.spar_admin_update_player_wins(text, integer) TO authenticated;
