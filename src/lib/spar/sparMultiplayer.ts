import { supabase } from "@/integrations/supabase/client";
import { safeLocalStorageGet, safeLocalStorageSet } from "@/lib/safeStorage";
import {
  applyCardPlay,
  createNewMatch,
  getOpponent,
  startNextHand,
  type CompletedTrick,
  type HandResult,
  type PlayedCard,
  type PlayingCard,
  type SparGameState,
  type SparPlayer,
} from "./sparEngine";

const GUEST_KEY_STORAGE = "onegig_spar_guest_key";
const PLAYER_NAME_STORAGE = "onegig_spar_player_name";

export type RoomRole = "host" | "guest";

export interface SparLeaderboardEntry {
  player_key: string;
  user_id: string | null;
  display_name: string;
  rating: number;
  wins: number;
  losses: number;
  games_played: number;
  win_streak: number;
  best_streak: number;
  updated_at: string;
}

export interface SparRoomRow {
  id: string;
  code: string;
  mode: "friends" | "online";
  status: "waiting" | "playing" | "finished" | "abandoned";
  target_score: number;
  host_key: string;
  host_name: string;
  guest_key: string | null;
  guest_name: string | null;
  game_state: SparGameState;
  winner_key: string | null;
  created_at: string;
  updated_at: string;
}

export function getRatingTier(rating: number): { label: string; colorClass: string } {
  if (rating >= 1400) return { label: "Strategist", colorClass: "text-amber-500" };
  if (rating >= 1200) return { label: "Contender", colorClass: "text-emerald-500" };
  if (rating >= 1050) return { label: "Challenger", colorClass: "text-sky-500" };
  return { label: "Rookie", colorClass: "text-muted-foreground" };
}

export function getOrCreateSparIdentity(user?: { id?: string } | null, profileName?: string | null): {
  playerKey: string;
  displayName: string;
} {
  let playerKey: string;
  if (user?.id) {
    playerKey = `user:${user.id}`;
  } else {
    let guestId = safeLocalStorageGet(GUEST_KEY_STORAGE);
    if (!guestId) {
      guestId =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      safeLocalStorageSet(GUEST_KEY_STORAGE, guestId);
    }
    playerKey = `guest:${guestId}`;
  }

  const savedName = safeLocalStorageGet(PLAYER_NAME_STORAGE)?.trim();
  const fallbackName =
    profileName?.trim() ||
    savedName ||
    `Player ${playerKey.slice(-4).toUpperCase()}`;

  return {
    playerKey,
    displayName: (savedName || fallbackName).slice(0, 24),
  };
}

export function saveLocalPlayerName(name: string): string {
  const clean = name.replace(/\s+/g, " ").trim().slice(0, 24) || "Player";
  safeLocalStorageSet(PLAYER_NAME_STORAGE, clean);
  return clean;
}

function swapPlayer(p: SparPlayer): SparPlayer {
  return getOpponent(p);
}

function swapPlayedCard(pc: PlayedCard): PlayedCard {
  return { ...pc, player: swapPlayer(pc.player) };
}

function swapCompletedTrick(trick: CompletedTrick): CompletedTrick {
  return {
    ...trick,
    leadCard: swapPlayedCard(trick.leadCard),
    followCard: swapPlayedCard(trick.followCard),
    winner: swapPlayer(trick.winner),
  };
}

function swapHandResult(res: HandResult): HandResult {
  return { ...res, winner: swapPlayer(res.winner) };
}

/**
 * Canonical room state stores Host in the `"human"` slot and Guest in `"computer"`.
 * This pure mapper flips the perspective for the Guest so `<SparTable>` always
 * puts the local player's hand at the bottom and their opponent at the top.
 */
export function toPlayerPerspective(canonicalState: SparGameState, role: RoomRole): SparGameState {
  if (role === "host") return canonicalState;
  const sourceInitialHands = canonicalState.initialHands ?? canonicalState.hands;
  return {
    ...canonicalState,
    scores: {
      human: canonicalState.scores.computer,
      computer: canonicalState.scores.human,
    },
    hands: {
      human: canonicalState.hands.computer,
      computer: canonicalState.hands.human,
    },
    initialHands: {
      human: sourceInitialHands.computer,
      computer: sourceInitialHands.human,
    },
    dealer: swapPlayer(canonicalState.dealer),
    handLeader: swapPlayer(canonicalState.handLeader),
    currentTurn: swapPlayer(canonicalState.currentTurn),
    cardsOnTable: canonicalState.cardsOnTable.map(swapPlayedCard),
    completedTricks: canonicalState.completedTricks.map(swapCompletedTrick),
    lastCompletedTrick: canonicalState.lastCompletedTrick ? swapCompletedTrick(canonicalState.lastCompletedTrick) : null,
    lastHandResult: canonicalState.lastHandResult ? swapHandResult(canonicalState.lastHandResult) : null,
    matchWinner: canonicalState.matchWinner ? swapPlayer(canonicalState.matchWinner) : null,
  };
}

export function applyMultiplayerCardPlay(
  canonicalState: SparGameState,
  role: RoomRole,
  card: PlayingCard,
): SparGameState {
  const canonicalPlayer: SparPlayer = role === "host" ? "human" : "computer";
  return applyCardPlay(canonicalState, canonicalPlayer, card);
}

export function startMultiplayerNextHand(canonicalState: SparGameState): SparGameState {
  return {
    ...startNextHand(canonicalState),
    dealPhase: "awaiting_shuffle",
  };
}

export function createInitialMultiplayerState(targetScore: number): SparGameState {
  // Hand 1 defaults to Host as dealer ("computer"/Guest plays first) so Host immediately gets Shuffle -> Deal.
  return {
    ...createNewMatch(targetScore, "computer"),
    dealPhase: "awaiting_shuffle",
  };
}

export function reshuffleMultiplayerHand(canonicalState: SparGameState): SparGameState {
  const fresh = createNewMatch(canonicalState.targetScore, canonicalState.handLeader);
  return {
    ...fresh,
    scores: { ...canonicalState.scores },
    handNumber: canonicalState.handNumber,
    dealPhase: "shuffled",
  };
}

export function markMultiplayerHandDealt(canonicalState: SparGameState): SparGameState {
  return {
    ...canonicalState,
    dealPhase: "dealt",
  };
}

// ── Supabase RPC & Query Wrappers ──

const rpc = supabase.rpc.bind(supabase) as (fn: string, params?: Record<string, unknown>) => Promise<{ data: any; error: any }>;

export async function fetchSparLeaderboard(limit = 20): Promise<SparLeaderboardEntry[]> {
  const { data, error } = await (supabase.from as any)("spar_players")
    .select("*")
    .gt("games_played", 0)
    .order("wins", { ascending: false })
    .order("win_streak", { ascending: false })
    .order("rating", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as SparLeaderboardEntry[];
}

export async function fetchMySparProfile(playerKey: string): Promise<SparLeaderboardEntry | null> {
  const { data, error } = await (supabase.from as any)("spar_players")
    .select("*")
    .eq("player_key", playerKey)
    .maybeSingle();
  if (error) throw error;
  return (data as SparLeaderboardEntry | null) ?? null;
}

export async function upsertSparPlayer(playerKey: string, displayName: string): Promise<SparLeaderboardEntry | null> {
  const { data, error } = await rpc("spar_upsert_player", {
    p_player_key: playerKey,
    p_display_name: displayName,
  });
  if (error) throw error;
  return (data as SparLeaderboardEntry) ?? null;
}

export async function recordSparMatchResult(
  playerKey: string,
  displayName: string,
  won: boolean,
  opponentRating = 1000,
): Promise<SparLeaderboardEntry | null> {
  const { data, error } = await rpc("spar_record_match_result", {
    p_player_key: playerKey,
    p_display_name: displayName,
    p_won: won,
    p_opponent_rating: opponentRating,
  });
  if (error) throw error;
  return (data as SparLeaderboardEntry) ?? null;
}

export async function createFriendRoom(
  hostKey: string,
  hostName: string,
  targetScore: number,
): Promise<SparRoomRow> {
  const initialState = createInitialMultiplayerState(targetScore);
  const { data, error } = await rpc("spar_create_room", {
    p_host_key: hostKey,
    p_host_name: hostName,
    p_mode: "friends",
    p_target_score: targetScore,
    p_initial_state: initialState,
  });
  if (error) throw error;
  return data as SparRoomRow;
}

export async function findOrCreateOnlineRoom(
  playerKey: string,
  playerName: string,
  targetScore: number,
): Promise<SparRoomRow> {
  const initialState = createInitialMultiplayerState(targetScore);
  const { data, error } = await rpc("spar_find_or_create_online_room", {
    p_player_key: playerKey,
    p_player_name: playerName,
    p_target_score: targetScore,
    p_initial_state: initialState,
  });
  if (error) throw error;
  return data as SparRoomRow;
}

export async function joinRoomByCode(
  code: string,
  guestKey: string,
  guestName: string,
): Promise<SparRoomRow> {
  const { data, error } = await rpc("spar_join_room_by_code", {
    p_code: code,
    p_guest_key: guestKey,
    p_guest_name: guestName,
  });
  if (error) throw error;
  return data as SparRoomRow;
}

export async function fetchSparRoomById(roomId: string): Promise<SparRoomRow | null> {
  const { data, error } = await (supabase.from as any)("spar_rooms")
    .select("*")
    .eq("id", roomId)
    .maybeSingle();
  if (error) throw error;
  return (data as SparRoomRow | null) ?? null;
}

export async function updateSparRoomState(
  roomId: string,
  playerKey: string,
  gameState: SparGameState,
  status: "waiting" | "playing" | "finished" | "abandoned",
  winnerKey?: string | null,
): Promise<SparRoomRow> {
  const { data, error } = await rpc("spar_update_room_state", {
    p_room_id: roomId,
    p_player_key: playerKey,
    p_game_state: gameState,
    p_status: status,
    p_winner_key: winnerKey ?? null,
  });
  if (error) throw error;
  return data as SparRoomRow;
}

export async function leaveSparRoom(roomId: string, playerKey: string): Promise<void> {
  await rpc("spar_leave_room", {
    p_room_id: roomId,
    p_player_key: playerKey,
  });
}
