-- Spar Tournaments (Money & Data Bundle Prizes), Friends, Invitations, Spectating & Voice Notes

-- 1. Tournaments
CREATE TABLE IF NOT EXISTS public.spar_tournaments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  description text,
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('draft', 'open', 'in_progress', 'completed', 'cancelled')),
  prize_type text NOT NULL CHECK (prize_type IN ('money', 'data_bundle')),
  prize_amount numeric(10, 2),
  prize_bundle_id uuid REFERENCES public.bundles(id) ON DELETE SET NULL,
  prize_label text NOT NULL,
  target_score integer NOT NULL DEFAULT 5 CHECK (target_score IN (5, 10)),
  max_players integer NOT NULL DEFAULT 8 CHECK (max_players IN (4, 8, 16, 32)),
  current_round integer NOT NULL DEFAULT 0,
  starts_at timestamptz NOT NULL DEFAULT (now() + interval '1 day'),
  winner_key text,
  winner_name text,
  winner_phone text,
  prize_awarded_at timestamptz,
  prize_award_note text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_spar_tournaments_status_starts
  ON public.spar_tournaments (status, starts_at ASC);

CREATE TABLE IF NOT EXISTS public.spar_tournament_entries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tournament_id uuid NOT NULL REFERENCES public.spar_tournaments(id) ON DELETE CASCADE,
  player_key text NOT NULL,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  display_name text NOT NULL,
  phone text,
  seed integer,
  eliminated boolean NOT NULL DEFAULT false,
  joined_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tournament_id, player_key)
);

CREATE INDEX IF NOT EXISTS idx_spar_tournament_entries_tid
  ON public.spar_tournament_entries (tournament_id, seed ASC, joined_at ASC);

-- 2. Extend spar_rooms for spectators & tournament brackets
ALTER TABLE public.spar_rooms
  ADD COLUMN IF NOT EXISTS allow_spectators boolean NOT NULL DEFAULT true,
  ADD COLUMN IF NOT EXISTS tournament_id uuid REFERENCES public.spar_tournaments(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS tournament_round integer;

CREATE INDEX IF NOT EXISTS idx_spar_rooms_live_spectate
  ON public.spar_rooms (status, allow_spectators, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_spar_rooms_tournament
  ON public.spar_rooms (tournament_id, tournament_round, created_at ASC);

-- 3. Friends & Invitations
CREATE TABLE IF NOT EXISTS public.spar_friendships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requester_key text NOT NULL,
  requester_name text NOT NULL,
  addressee_key text NOT NULL,
  addressee_name text NOT NULL,
  pair_key text UNIQUE NOT NULL,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_spar_friendships_keys
  ON public.spar_friendships (requester_key, addressee_key, status);

CREATE TABLE IF NOT EXISTS public.spar_invitations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  inviter_key text NOT NULL,
  inviter_name text NOT NULL,
  invitee_key text,
  invitee_phone text,
  room_code text,
  invite_type text NOT NULL DEFAULT 'game_challenge' CHECK (invite_type IN ('game_challenge', 'new_user_invite')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'accepted', 'declined', 'expired')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_spar_invitations_invitee
  ON public.spar_invitations (invitee_key, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_spar_invitations_inviter_rate
  ON public.spar_invitations (inviter_key, created_at DESC);

-- 4. Live Table Comments, Reactions & Voice Notes
CREATE TABLE IF NOT EXISTS public.spar_room_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  room_id uuid NOT NULL REFERENCES public.spar_rooms(id) ON DELETE CASCADE,
  sender_key text NOT NULL,
  sender_name text NOT NULL,
  sender_role text NOT NULL DEFAULT 'spectator' CHECK (sender_role IN ('host', 'guest', 'spectator')),
  kind text NOT NULL DEFAULT 'comment' CHECK (kind IN ('comment', 'reaction', 'voice')),
  body text,
  audio_url text,
  duration_sec integer,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_spar_room_messages_room
  ON public.spar_room_messages (room_id, created_at ASC);

-- 5. Storage bucket for push-to-talk Voice Notes (spar-voice)
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'spar-voice',
  'spar-voice',
  true,
  1572864,
  ARRAY['audio/webm', 'audio/mp4', 'audio/ogg', 'audio/mpeg', 'audio/wav', 'audio/aac', 'audio/x-m4a']
)
ON CONFLICT (id) DO UPDATE
  SET public = true,
      file_size_limit = 1572864;

DROP POLICY IF EXISTS "Public read spar voice notes" ON storage.objects;
CREATE POLICY "Public read spar voice notes"
  ON storage.objects FOR SELECT
  TO anon, authenticated
  USING (bucket_id = 'spar-voice');

DROP POLICY IF EXISTS "Anyone can upload spar voice notes" ON storage.objects;
CREATE POLICY "Anyone can upload spar voice notes"
  ON storage.objects FOR INSERT
  TO anon, authenticated
  WITH CHECK (bucket_id = 'spar-voice');

-- 6. Row Level Security
ALTER TABLE public.spar_tournaments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.spar_tournament_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.spar_friendships ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.spar_invitations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.spar_room_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Public read spar tournaments" ON public.spar_tournaments;
CREATE POLICY "Public read spar tournaments"
  ON public.spar_tournaments FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Admins manage spar tournaments" ON public.spar_tournaments;
CREATE POLICY "Admins manage spar tournaments"
  ON public.spar_tournaments FOR ALL
  TO authenticated
  USING (public.has_role(auth.uid(), 'admin'))
  WITH CHECK (public.has_role(auth.uid(), 'admin'));

DROP POLICY IF EXISTS "Public read spar tournament entries" ON public.spar_tournament_entries;
CREATE POLICY "Public read spar tournament entries"
  ON public.spar_tournament_entries FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Public read spar friendships" ON public.spar_friendships;
CREATE POLICY "Public read spar friendships"
  ON public.spar_friendships FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Public read spar invitations" ON public.spar_invitations;
CREATE POLICY "Public read spar invitations"
  ON public.spar_invitations FOR SELECT
  TO anon, authenticated
  USING (true);

DROP POLICY IF EXISTS "Public read spar room messages" ON public.spar_room_messages;
CREATE POLICY "Public read spar room messages"
  ON public.spar_room_messages FOR SELECT
  TO anon, authenticated
  USING (true);

-- 7. Realtime publication
DO $$
DECLARE
  tbl text;
BEGIN
  FOREACH tbl IN ARRAY ARRAY[
    'spar_tournaments',
    'spar_tournament_entries',
    'spar_friendships',
    'spar_invitations',
    'spar_room_messages'
  ] LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = tbl
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
    END IF;
  END LOOP;
END $$;

-- 8. RPCs: Tournaments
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
  IF t.status <> 'open' THEN RAISE EXCEPTION 'Registration is closed for this tournament'; END IF;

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
    RAISE EXCEPTION 'Tournament is full (%/% players)', current_count, t.max_players;
  END IF;

  INSERT INTO public.spar_tournament_entries (tournament_id, player_key, user_id, display_name, phone)
  VALUES (p_tournament_id, p_player_key, auth.uid(), clean_name, clean_phone)
  RETURNING * INTO entry;

  RETURN entry;
END;
$$;

CREATE OR REPLACE FUNCTION public.spar_start_tournament_round(
  p_tournament_id uuid,
  p_round_matches jsonb
)
RETURNS public.spar_tournaments
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  t public.spar_tournaments;
  next_round integer;
  m jsonb;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Admin access required';
  END IF;

  SELECT * INTO t FROM public.spar_tournaments WHERE id = p_tournament_id FOR UPDATE;
  IF t.id IS NULL THEN RAISE EXCEPTION 'Tournament not found'; END IF;

  next_round := CASE WHEN t.status = 'open' THEN 1 ELSE t.current_round + 1 END;

  FOR m IN SELECT * FROM jsonb_array_elements(coalesce(p_round_matches, '[]'::jsonb)) LOOP
    INSERT INTO public.spar_rooms (
      code,
      mode,
      status,
      target_score,
      host_key,
      host_name,
      guest_key,
      guest_name,
      game_state,
      allow_spectators,
      tournament_id,
      tournament_round
    ) VALUES (
      public.spar_generate_room_code(),
      'online',
      'playing',
      t.target_score,
      m->>'host_key',
      coalesce(m->>'host_name', 'Player 1'),
      m->>'guest_key',
      coalesce(m->>'guest_name', 'Player 2'),
      m->'initial_state',
      true,
      p_tournament_id,
      next_round
    );
  END LOOP;

  UPDATE public.spar_tournaments
  SET status = 'in_progress',
      current_round = next_round,
      updated_at = now()
  WHERE id = p_tournament_id
  RETURNING * INTO t;

  RETURN t;
END;
$$;

-- 9. RPCs: Friends
CREATE OR REPLACE FUNCTION public.spar_send_friend_request(
  p_requester_key text,
  p_requester_name text,
  p_addressee_key text
)
RETURNS public.spar_friendships
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  clean_req_name text := left(trim(coalesce(p_requester_name, 'Player')), 24);
  addr_name text;
  pk text;
  existing public.spar_friendships;
BEGIN
  IF p_requester_key = p_addressee_key THEN
    RAISE EXCEPTION 'You cannot add yourself as a friend';
  END IF;
  IF clean_req_name = '' THEN clean_req_name := 'Player'; END IF;

  PERFORM public.spar_upsert_player(p_requester_key, clean_req_name);

  SELECT display_name INTO addr_name FROM public.spar_players WHERE player_key = p_addressee_key;
  IF addr_name IS NULL THEN
    RAISE EXCEPTION 'Player not found';
  END IF;

  pk := CASE WHEN p_requester_key < p_addressee_key
             THEN p_requester_key || '::' || p_addressee_key
             ELSE p_addressee_key || '::' || p_requester_key END;

  SELECT * INTO existing FROM public.spar_friendships WHERE pair_key = pk FOR UPDATE;
  IF existing.id IS NOT NULL THEN
    IF existing.status = 'declined' THEN
      UPDATE public.spar_friendships
      SET requester_key = p_requester_key,
          requester_name = clean_req_name,
          addressee_key = p_addressee_key,
          addressee_name = addr_name,
          status = 'pending',
          updated_at = now()
      WHERE id = existing.id
      RETURNING * INTO existing;
    END IF;
    RETURN existing;
  END IF;

  INSERT INTO public.spar_friendships (requester_key, requester_name, addressee_key, addressee_name, pair_key, status)
  VALUES (p_requester_key, clean_req_name, p_addressee_key, addr_name, pk, 'pending')
  RETURNING * INTO existing;

  RETURN existing;
END;
$$;

CREATE OR REPLACE FUNCTION public.spar_respond_friend_request(
  p_friendship_id uuid,
  p_player_key text,
  p_action text
)
RETURNS public.spar_friendships
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  row_f public.spar_friendships;
  next_status text := CASE WHEN p_action = 'accept' THEN 'accepted' ELSE 'declined' END;
BEGIN
  SELECT * INTO row_f FROM public.spar_friendships WHERE id = p_friendship_id FOR UPDATE;
  IF row_f.id IS NULL THEN RAISE EXCEPTION 'Friend request not found'; END IF;
  IF row_f.addressee_key <> p_player_key AND row_f.requester_key <> p_player_key THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  IF p_action = 'remove' THEN
    DELETE FROM public.spar_friendships WHERE id = p_friendship_id;
    RETURN row_f;
  END IF;

  UPDATE public.spar_friendships
  SET status = next_status, updated_at = now()
  WHERE id = p_friendship_id
  RETURNING * INTO row_f;

  RETURN row_f;
END;
$$;

-- 10. RPCs: Invitations
CREATE OR REPLACE FUNCTION public.spar_create_invitation(
  p_inviter_key text,
  p_inviter_name text,
  p_invitee_key text DEFAULT NULL,
  p_invitee_phone text DEFAULT NULL,
  p_room_code text DEFAULT NULL,
  p_invite_type text DEFAULT 'game_challenge'
)
RETURNS public.spar_invitations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  clean_name text := left(trim(coalesce(p_inviter_name, 'Player')), 24);
  clean_phone text := nullif(regexp_replace(trim(coalesce(p_invitee_phone, '')), '[^0-9+]', '', 'g'), '');
  safe_type text := CASE WHEN p_invite_type = 'new_user_invite' THEN 'new_user_invite' ELSE 'game_challenge' END;
  inv public.spar_invitations;
BEGIN
  IF clean_name = '' THEN clean_name := 'Player'; END IF;
  PERFORM public.spar_upsert_player(p_inviter_key, clean_name);

  INSERT INTO public.spar_invitations (
    inviter_key, inviter_name, invitee_key, invitee_phone, room_code, invite_type, status
  ) VALUES (
    p_inviter_key, clean_name, nullif(trim(coalesce(p_invitee_key, '')), ''), clean_phone,
    nullif(upper(trim(coalesce(p_room_code, ''))), ''), safe_type, 'pending'
  )
  RETURNING * INTO inv;

  RETURN inv;
END;
$$;

CREATE OR REPLACE FUNCTION public.spar_respond_invitation(
  p_invitation_id uuid,
  p_player_key text,
  p_status text
)
RETURNS public.spar_invitations
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  inv public.spar_invitations;
  safe_status text := CASE WHEN p_status IN ('accepted', 'declined', 'expired') THEN p_status ELSE 'declined' END;
BEGIN
  SELECT * INTO inv FROM public.spar_invitations WHERE id = p_invitation_id FOR UPDATE;
  IF inv.id IS NULL THEN RAISE EXCEPTION 'Invitation not found'; END IF;

  UPDATE public.spar_invitations
  SET status = safe_status, updated_at = now()
  WHERE id = p_invitation_id
  RETURNING * INTO inv;

  RETURN inv;
END;
$$;

-- 11. RPC: Post Live Table Comment / Reaction / Voice Note
CREATE OR REPLACE FUNCTION public.spar_post_room_message(
  p_room_id uuid,
  p_sender_key text,
  p_sender_name text,
  p_kind text DEFAULT 'comment',
  p_body text DEFAULT NULL,
  p_audio_url text DEFAULT NULL,
  p_duration_sec integer DEFAULT NULL
)
RETURNS public.spar_room_messages
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  r public.spar_rooms;
  computed_role text;
  clean_name text := left(trim(coalesce(p_sender_name, 'Player')), 24);
  clean_body text := nullif(left(trim(coalesce(p_body, '')), 240), '');
  safe_kind text := CASE WHEN p_kind IN ('comment', 'reaction', 'voice') THEN p_kind ELSE 'comment' END;
  msg public.spar_room_messages;
BEGIN
  SELECT * INTO r FROM public.spar_rooms WHERE id = p_room_id;
  IF r.id IS NULL THEN RAISE EXCEPTION 'Room not found'; END IF;
  IF clean_name = '' THEN clean_name := 'Player'; END IF;

  computed_role := CASE
    WHEN r.host_key = p_sender_key THEN 'host'
    WHEN coalesce(r.guest_key, '') = p_sender_key THEN 'guest'
    ELSE 'spectator'
  END;

  IF safe_kind = 'voice' AND nullif(trim(coalesce(p_audio_url, '')), '') IS NULL THEN
    RAISE EXCEPTION 'Audio URL required for voice note';
  END IF;
  IF safe_kind <> 'voice' AND clean_body IS NULL THEN
    RAISE EXCEPTION 'Message body cannot be empty';
  END IF;

  INSERT INTO public.spar_room_messages (
    room_id, sender_key, sender_name, sender_role, kind, body, audio_url, duration_sec
  ) VALUES (
    p_room_id, p_sender_key, clean_name, computed_role, safe_kind, clean_body,
    nullif(trim(coalesce(p_audio_url, '')), ''),
    CASE WHEN p_duration_sec IS NOT NULL THEN LEAST(GREATEST(p_duration_sec, 1), 30) ELSE NULL END
  )
  RETURNING * INTO msg;

  RETURN msg;
END;
$$;

GRANT EXECUTE ON FUNCTION public.spar_register_tournament(uuid, text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.spar_start_tournament_round(uuid, jsonb) TO authenticated;
GRANT EXECUTE ON FUNCTION public.spar_send_friend_request(text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.spar_respond_friend_request(uuid, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.spar_create_invitation(text, text, text, text, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.spar_respond_invitation(uuid, text, text) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.spar_post_room_message(uuid, text, text, text, text, text, integer) TO anon, authenticated;
