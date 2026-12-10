-- Spar Multiplayer Rooms (Play with Friends & Play Online) + ELO Leaderboard

CREATE TABLE IF NOT EXISTS public.spar_players (
  player_key text PRIMARY KEY,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  display_name text NOT NULL,
  rating integer NOT NULL DEFAULT 1000,
  wins integer NOT NULL DEFAULT 0,
  losses integer NOT NULL DEFAULT 0,
  games_played integer NOT NULL DEFAULT 0,
  win_streak integer NOT NULL DEFAULT 0,
  best_streak integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_spar_players_rating ON public.spar_players (rating DESC, wins DESC);

CREATE TABLE IF NOT EXISTS public.spar_rooms (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text UNIQUE NOT NULL,
  mode text NOT NULL CHECK (mode IN ('friends', 'online')),
  status text NOT NULL DEFAULT 'waiting' CHECK (status IN ('waiting', 'playing', 'finished', 'abandoned')),
  target_score integer NOT NULL DEFAULT 5 CHECK (target_score IN (5, 10)),
  host_key text NOT NULL,
  host_name text NOT NULL,
  guest_key text,
  guest_name text,
  game_state jsonb NOT NULL,
  winner_key text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_spar_rooms_online_waiting
  ON public.spar_rooms (mode, status, target_score, updated_at DESC);

-- Row Level Security: public read for leaderboard and realtime room sync;
-- all mutations go through validated SECURITY DEFINER RPCs below.
ALTER TABLE public.spar_players ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.spar_rooms ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public can read spar leaderboard" ON public.spar_players;
CREATE POLICY "Public can read spar leaderboard"
  ON public.spar_players FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Public can read spar rooms" ON public.spar_rooms;
CREATE POLICY "Public can read spar rooms"
  ON public.spar_rooms FOR SELECT
  TO anon, authenticated
  USING (true);

-- Enable Supabase Realtime for live room updates
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime'
      AND schemaname = 'public'
      AND tablename = 'spar_rooms'
  ) THEN
    ALTER PUBLICATION supabase_realtime ADD TABLE public.spar_rooms;
  END IF;
END $$;

-- Helper: generate a 6-char readable room code (no ambiguous 0/O/1/I)
CREATE OR REPLACE FUNCTION public.spar_generate_room_code()
RETURNS text
LANGUAGE plpgsql
AS $$
DECLARE
  alphabet constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  result text;
  i integer;
BEGIN
  LOOP
    result := '';
    FOR i IN 1..6 LOOP
      result := result || substr(alphabet, floor(random() * length(alphabet) + 1)::int, 1);
    END LOOP;
    EXIT WHEN NOT EXISTS (SELECT 1 FROM public.spar_rooms WHERE code = result);
  END LOOP;
  RETURN result;
END;
$$;

-- Upsert a player's leaderboard profile (guest or authenticated user)
CREATE OR REPLACE FUNCTION public.spar_upsert_player(
  p_player_key text,
  p_display_name text
)
RETURNS public.spar_players
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  clean_key text := trim(coalesce(p_player_key, ''));
  clean_name text := left(regexp_replace(trim(coalesce(p_display_name, '')), '\s+', ' ', 'g'), 24);
  result public.spar_players;
BEGIN
  IF length(clean_key) < 4 THEN
    RAISE EXCEPTION 'Invalid player key';
  END IF;
  IF clean_name = '' THEN
    clean_name := 'Player';
  END IF;

  INSERT INTO public.spar_players (player_key, user_id, display_name)
  VALUES (clean_key, auth.uid(), clean_name)
  ON CONFLICT (player_key) DO UPDATE
    SET display_name = EXCLUDED.display_name,
        user_id = COALESCE(public.spar_players.user_id, EXCLUDED.user_id),
        updated_at = now()
  RETURNING * INTO result;

  RETURN result;
END;
$$;

-- Atomically record a completed match and update ELO rating & streaks
CREATE OR REPLACE FUNCTION public.spar_record_match_result(
  p_player_key text,
  p_display_name text,
  p_won boolean,
  p_opponent_rating integer DEFAULT 1000
)
RETURNS public.spar_players
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  existing public.spar_players;
  expected_score numeric;
  k_factor constant numeric := 32;
  new_rating integer;
  new_streak integer;
  result public.spar_players;
BEGIN
  existing := public.spar_upsert_player(p_player_key, p_display_name);

  expected_score := 1.0 / (1.0 + power(10.0, (coalesce(p_opponent_rating, 1000) - existing.rating) / 400.0));
  new_rating := GREATEST(600, round(existing.rating + k_factor * ((CASE WHEN p_won THEN 1.0 ELSE 0.0 END) - expected_score))::int);
  new_streak := CASE WHEN p_won THEN existing.win_streak + 1 ELSE 0 END;

  UPDATE public.spar_players
  SET rating = new_rating,
      wins = wins + (CASE WHEN p_won THEN 1 ELSE 0 END),
      losses = losses + (CASE WHEN p_won THEN 0 ELSE 1 END),
      games_played = games_played + 1,
      win_streak = new_streak,
      best_streak = GREATEST(best_streak, new_streak),
      updated_at = now()
  WHERE player_key = existing.player_key
  RETURNING * INTO result;

  RETURN result;
END;
$$;

-- Create a private Friends room or an Online waiting room
CREATE OR REPLACE FUNCTION public.spar_create_room(
  p_host_key text,
  p_host_name text,
  p_mode text,
  p_target_score integer,
  p_initial_state jsonb
)
RETURNS public.spar_rooms
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  clean_name text := left(trim(coalesce(p_host_name, 'Player')), 24);
  safe_mode text := CASE WHEN p_mode = 'online' THEN 'online' ELSE 'friends' END;
  safe_target integer := CASE WHEN p_target_score = 10 THEN 10 ELSE 5 END;
  new_room public.spar_rooms;
BEGIN
  IF length(trim(coalesce(p_host_key, ''))) < 4 THEN
    RAISE EXCEPTION 'Invalid host key';
  END IF;
  IF clean_name = '' THEN clean_name := 'Player'; END IF;

  PERFORM public.spar_upsert_player(p_host_key, clean_name);

  INSERT INTO public.spar_rooms (code, mode, status, target_score, host_key, host_name, game_state)
  VALUES (public.spar_generate_room_code(), safe_mode, 'waiting', safe_target, p_host_key, clean_name, p_initial_state)
  RETURNING * INTO new_room;

  RETURN new_room;
END;
$$;

-- Atomically match with an open Online room or create a new waiting Online room
CREATE OR REPLACE FUNCTION public.spar_find_or_create_online_room(
  p_player_key text,
  p_player_name text,
  p_target_score integer,
  p_initial_state jsonb
)
RETURNS public.spar_rooms
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  clean_name text := left(trim(coalesce(p_player_name, 'Player')), 24);
  safe_target integer := CASE WHEN p_target_score = 10 THEN 10 ELSE 5 END;
  matched_room public.spar_rooms;
BEGIN
  IF length(trim(coalesce(p_player_key, ''))) < 4 THEN
    RAISE EXCEPTION 'Invalid player key';
  END IF;
  IF clean_name = '' THEN clean_name := 'Player'; END IF;

  PERFORM public.spar_upsert_player(p_player_key, clean_name);

  -- Expire stale waiting rooms older than 10 minutes
  UPDATE public.spar_rooms
  SET status = 'abandoned', updated_at = now()
  WHERE mode = 'online'
    AND status = 'waiting'
    AND updated_at < now() - interval '10 minutes';

  -- Lock & claim the oldest waiting online room from another player
  SELECT * INTO matched_room
  FROM public.spar_rooms
  WHERE mode = 'online'
    AND status = 'waiting'
    AND target_score = safe_target
    AND host_key <> p_player_key
  ORDER BY created_at ASC
  LIMIT 1
  FOR UPDATE SKIP LOCKED;

  IF matched_room.id IS NOT NULL THEN
    UPDATE public.spar_rooms
    SET guest_key = p_player_key,
        guest_name = clean_name,
        status = 'playing',
        updated_at = now()
    WHERE id = matched_room.id
    RETURNING * INTO matched_room;
    RETURN matched_room;
  END IF;

  -- Otherwise create a fresh waiting room
  RETURN public.spar_create_room(p_player_key, clean_name, 'online', safe_target, p_initial_state);
END;
$$;

-- Join a Friend room by its 6-character code
CREATE OR REPLACE FUNCTION public.spar_join_room_by_code(
  p_code text,
  p_guest_key text,
  p_guest_name text
)
RETURNS public.spar_rooms
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  clean_code text := upper(regexp_replace(trim(coalesce(p_code, '')), '[^A-Za-z0-9]', '', 'g'));
  clean_name text := left(trim(coalesce(p_guest_name, 'Player')), 24);
  room_row public.spar_rooms;
BEGIN
  IF length(clean_code) < 4 THEN
    RAISE EXCEPTION 'Please enter a valid room code';
  END IF;
  IF clean_name = '' THEN clean_name := 'Player'; END IF;

  PERFORM public.spar_upsert_player(p_guest_key, clean_name);

  SELECT * INTO room_row
  FROM public.spar_rooms
  WHERE code = clean_code
  FOR UPDATE;

  IF room_row.id IS NULL THEN
    RAISE EXCEPTION 'Room not found. Double-check the code and try again.';
  END IF;

  -- Allow host or guest to rejoin their active room
  IF room_row.host_key = p_guest_key OR room_row.guest_key = p_guest_key THEN
    RETURN room_row;
  END IF;

  IF room_row.status <> 'waiting' THEN
    RAISE EXCEPTION 'This room is already full or has ended.';
  END IF;

  UPDATE public.spar_rooms
  SET guest_key = p_guest_key,
      guest_name = clean_name,
      status = 'playing',
      updated_at = now()
  WHERE id = room_row.id
  RETURNING * INTO room_row;

  RETURN room_row;
END;
$$;

-- Update authoritative room game state (only host or guest may write)
CREATE OR REPLACE FUNCTION public.spar_update_room_state(
  p_room_id uuid,
  p_player_key text,
  p_game_state jsonb,
  p_status text DEFAULT 'playing',
  p_winner_key text DEFAULT NULL
)
RETURNS public.spar_rooms
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  room_row public.spar_rooms;
  safe_status text := CASE WHEN p_status IN ('waiting', 'playing', 'finished', 'abandoned') THEN p_status ELSE 'playing' END;
BEGIN
  SELECT * INTO room_row
  FROM public.spar_rooms
  WHERE id = p_room_id
  FOR UPDATE;

  IF room_row.id IS NULL THEN
    RAISE EXCEPTION 'Room not found';
  END IF;

  IF room_row.host_key <> p_player_key AND coalesce(room_row.guest_key, '') <> p_player_key THEN
    RAISE EXCEPTION 'Not a participant in this room';
  END IF;

  UPDATE public.spar_rooms
  SET game_state = p_game_state,
      status = safe_status,
      winner_key = COALESCE(p_winner_key, winner_key),
      updated_at = now()
  WHERE id = p_room_id
  RETURNING * INTO room_row;

  RETURN room_row;
END;
$$;

-- Leave / abandon an active or waiting room
CREATE OR REPLACE FUNCTION public.spar_leave_room(
  p_room_id uuid,
  p_player_key text
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  UPDATE public.spar_rooms
  SET status = 'abandoned', updated_at = now()
  WHERE id = p_room_id
    AND (host_key = p_player_key OR coalesce(guest_key, '') = p_player_key)
    AND status IN ('waiting', 'playing');
END;
$$;

GRANT EXECUTE ON FUNCTION public.spar_upsert_player(text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.spar_record_match_result(text, text, boolean, integer) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.spar_create_room(text, text, text, integer, jsonb) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.spar_find_or_create_online_room(text, text, integer, jsonb) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.spar_join_room_by_code(text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.spar_update_room_state(uuid, text, jsonb, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.spar_leave_room(uuid, text) TO anon, authenticated;
