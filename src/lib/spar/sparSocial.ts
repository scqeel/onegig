import { supabase } from "@/integrations/supabase/client";
import { createInitialMultiplayerState, type SparLeaderboardEntry, type SparRoomRow } from "./sparMultiplayer";

export type TournamentStatus = "draft" | "open" | "in_progress" | "completed" | "cancelled";
export type TournamentPrizeType = "money" | "data_bundle";
export type SparEventType = "tournament" | "challenge";
export type LevelBadgeColor = "slate" | "emerald" | "sky" | "violet" | "amber" | "rose";

export interface SparLevelRow {
  id: string;
  level_number: number;
  name: string;
  min_wins: number;
  badge_color: LevelBadgeColor;
  description: string | null;
  created_at?: string;
  updated_at?: string;
}

export const DEFAULT_SPAR_LEVELS: SparLevelRow[] = [
  { id: "default-lv-1", level_number: 1, name: "Rookie", min_wins: 0, badge_color: "slate", description: "Starting rank for every new Spar player." },
  { id: "default-lv-2", level_number: 2, name: "Contender", min_wins: 3, badge_color: "emerald", description: "Unlock beginner challenges & community brackets." },
  { id: "default-lv-3", level_number: 3, name: "Challenger", min_wins: 10, badge_color: "sky", description: "Proven table competitor eligible for mid-tier prizes." },
  { id: "default-lv-4", level_number: 4, name: "Strategist", min_wins: 25, badge_color: "violet", description: "Master of trick-5 control and 6/7 bonus finishes." },
  { id: "default-lv-5", level_number: 5, name: "Champion", min_wins: 50, badge_color: "amber", description: "Elite Spar veteran eligible for high-stakes tournaments." },
  { id: "default-lv-6", level_number: 6, name: "Grandmaster", min_wins: 100, badge_color: "rose", description: "Top-tier Ghanaian Spar legend." },
];

export interface SparTournamentRow {
  id: string;
  title: string;
  description: string | null;
  status: TournamentStatus;
  event_type: SparEventType;
  min_wins: number;
  min_level_id: string | null;
  prize_type: TournamentPrizeType;
  prize_amount: number | null;
  prize_bundle_id: string | null;
  prize_label: string;
  target_score: number;
  max_players: number;
  current_round: number;
  starts_at: string;
  winner_key: string | null;
  winner_name: string | null;
  winner_phone: string | null;
  prize_awarded_at: string | null;
  prize_award_note: string | null;
  created_at: string;
  updated_at: string;
}

export interface SparTournamentEntryRow {
  id: string;
  tournament_id: string;
  player_key: string;
  user_id: string | null;
  display_name: string;
  phone: string | null;
  seed: number | null;
  eliminated: boolean;
  joined_at: string;
}

export interface SparFriendshipRow {
  id: string;
  requester_key: string;
  requester_name: string;
  addressee_key: string;
  addressee_name: string;
  pair_key: string;
  status: "pending" | "accepted" | "declined";
  created_at: string;
}

export interface SparInvitationRow {
  id: string;
  inviter_key: string;
  inviter_name: string;
  invitee_key: string | null;
  invitee_phone: string | null;
  room_code: string | null;
  invite_type: "game_challenge" | "new_user_invite";
  status: "pending" | "accepted" | "declined" | "expired";
  created_at: string;
}

export interface SparRoomMessageRow {
  id: string;
  room_id: string;
  sender_key: string;
  sender_name: string;
  sender_role: "host" | "guest" | "spectator";
  kind: "comment" | "reaction" | "voice";
  body: string | null;
  audio_url: string | null;
  duration_sec: number | null;
  created_at: string;
}

// ── Pure helpers (tested) ──

export function formatCountdown(targetIso: string, nowMs: number = Date.now()): string {
  const targetMs = new Date(targetIso).getTime();
  if (!Number.isFinite(targetMs)) return "Soon";
  const diffSec = Math.floor((targetMs - nowMs) / 1000);
  if (diffSec <= 0) return "Starting soon";
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");
  if (days > 0) return `${days}d ${pad(hours)}:${pad(mins)}:${pad(secs)}`;
  return `${pad(hours)}:${pad(mins)}:${pad(secs)}`;
}

export function buildSparInviteUrl(
  origin: string,
  opts: { roomCode?: string; inviterKey?: string; inviterName?: string; watchCode?: string },
): string {
  const base = origin.replace(/\/$/, "");
  const params = new URLSearchParams();
  if (opts.roomCode) params.set("room", opts.roomCode.toUpperCase());
  if (opts.watchCode) params.set("watch", opts.watchCode.toUpperCase());
  if (opts.inviterKey) params.set("invite", opts.inviterKey);
  if (opts.inviterName) params.set("from", opts.inviterName.trim().slice(0, 24));
  const qs = params.toString();
  return `${base}/play${qs ? `?${qs}` : ""}`;
}

export function pairBracketRound(
  entrants: Array<{ player_key: string; display_name: string }>,
  targetScore: number,
): {
  matches: Array<{
    host_key: string;
    host_name: string;
    guest_key: string;
    guest_name: string;
    initial_state: ReturnType<typeof createInitialMultiplayerState>;
  }>;
  byePlayer: { player_key: string; display_name: string } | null;
} {
  const matches = [];
  for (let i = 0; i + 1 < entrants.length; i += 2) {
    matches.push({
      host_key: entrants[i].player_key,
      host_name: entrants[i].display_name,
      guest_key: entrants[i + 1].player_key,
      guest_name: entrants[i + 1].display_name,
      initial_state: createInitialMultiplayerState(targetScore),
    });
  }
  const byePlayer = entrants.length % 2 === 1 ? entrants[entrants.length - 1] : null;
  return { matches, byePlayer };
}

export function resolvePlayerLevel(
  wins: number,
  levels: SparLevelRow[] = DEFAULT_SPAR_LEVELS,
): {
  current: SparLevelRow;
  next: SparLevelRow | null;
  winsToNext: number;
  progressPct: number;
} {
  const safeWins = Math.max(0, Math.floor(Number(wins) || 0));
  const sorted = [...(levels.length > 0 ? levels : DEFAULT_SPAR_LEVELS)].sort(
    (a, b) => a.min_wins - b.min_wins || a.level_number - b.level_number,
  );

  let currentIndex = 0;
  for (let i = 0; i < sorted.length; i++) {
    if (safeWins >= sorted[i].min_wins) {
      currentIndex = i;
    } else {
      break;
    }
  }

  const current = sorted[currentIndex];
  const next = sorted[currentIndex + 1] ?? null;
  if (!next) {
    return { current, next: null, winsToNext: 0, progressPct: 100 };
  }

  const span = Math.max(1, next.min_wins - current.min_wins);
  const gained = Math.max(0, safeWins - current.min_wins);
  const winsToNext = Math.max(0, next.min_wins - safeWins);
  const progressPct = Math.min(100, Math.max(0, Math.round((gained / span) * 100)));
  return { current, next, winsToNext, progressPct };
}

export function getEventRequiredWins(
  event: Pick<SparTournamentRow, "min_wins" | "min_level_id">,
  levels: SparLevelRow[] = DEFAULT_SPAR_LEVELS,
): {
  minWins: number;
  requiredLevel: SparLevelRow | null;
} {
  const requiredLevel = event.min_level_id
    ? (levels.find((l) => l.id === event.min_level_id) ?? null)
    : null;
  const minWins = Math.max(0, Number(event.min_wins || 0), requiredLevel ? requiredLevel.min_wins : 0);
  return { minWins, requiredLevel };
}

export function canRegisterForEvent(
  playerWins: number,
  event: Pick<SparTournamentRow, "min_wins" | "min_level_id">,
  levels: SparLevelRow[] = DEFAULT_SPAR_LEVELS,
): {
  eligible: boolean;
  winsNeeded: number;
  minWins: number;
  requiredLevel: SparLevelRow | null;
} {
  const safeWins = Math.max(0, Math.floor(Number(playerWins) || 0));
  const { minWins, requiredLevel } = getEventRequiredWins(event, levels);
  const winsNeeded = Math.max(0, minWins - safeWins);
  return {
    eligible: winsNeeded === 0,
    winsNeeded,
    minWins,
    requiredLevel,
  };
}

export function getLevelColorClasses(color: string): {
  badge: string;
  text: string;
  bar: string;
} {
  switch (color) {
    case "emerald":
      return {
        badge: "border-emerald-500/35 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
        text: "text-emerald-600 dark:text-emerald-400",
        bar: "bg-emerald-500",
      };
    case "sky":
      return {
        badge: "border-sky-500/35 bg-sky-500/15 text-sky-700 dark:text-sky-300",
        text: "text-sky-600 dark:text-sky-400",
        bar: "bg-sky-500",
      };
    case "violet":
      return {
        badge: "border-violet-500/35 bg-violet-500/15 text-violet-700 dark:text-violet-300",
        text: "text-violet-600 dark:text-violet-400",
        bar: "bg-violet-500",
      };
    case "amber":
      return {
        badge: "border-amber-500/35 bg-amber-500/15 text-amber-700 dark:text-amber-300",
        text: "text-amber-600 dark:text-amber-400",
        bar: "bg-amber-500",
      };
    case "rose":
      return {
        badge: "border-rose-500/35 bg-rose-500/15 text-rose-700 dark:text-rose-300",
        text: "text-rose-600 dark:text-rose-400",
        bar: "bg-rose-500",
      };
    default:
      return {
        badge: "border-border bg-secondary text-muted-foreground",
        text: "text-muted-foreground",
        bar: "bg-slate-400",
      };
  }
}

// ── Supabase helpers ──

const rpc = supabase.rpc.bind(supabase) as (fn: string, params?: Record<string, unknown>) => Promise<{ data: any; error: any }>;
const fromTable = (name: string) => (supabase.from as any)(name);

// Win-Based Levels
export async function fetchSparLevels(): Promise<SparLevelRow[]> {
  const { data, error } = await fromTable("spar_levels")
    .select("*")
    .order("min_wins", { ascending: true })
    .order("level_number", { ascending: true });
  if (error) throw error;
  const rows = (data ?? []) as SparLevelRow[];
  return rows.length > 0 ? rows : DEFAULT_SPAR_LEVELS;
}

export async function createSparLevel(input: {
  level_number: number;
  name: string;
  min_wins: number;
  badge_color: LevelBadgeColor;
  description?: string;
}): Promise<SparLevelRow> {
  const { data, error } = await fromTable("spar_levels")
    .insert({
      level_number: Math.max(1, Math.floor(input.level_number)),
      name: input.name.trim(),
      min_wins: Math.max(0, Math.floor(input.min_wins)),
      badge_color: input.badge_color,
      description: input.description?.trim() || null,
    })
    .select("*")
    .single();
  if (error) throw error;
  return data as SparLevelRow;
}

export async function updateSparLevel(
  id: string,
  input: {
    level_number?: number;
    name?: string;
    min_wins?: number;
    badge_color?: LevelBadgeColor;
    description?: string | null;
  },
): Promise<SparLevelRow> {
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (input.level_number !== undefined) patch.level_number = Math.max(1, Math.floor(input.level_number));
  if (input.name !== undefined) patch.name = input.name.trim();
  if (input.min_wins !== undefined) patch.min_wins = Math.max(0, Math.floor(input.min_wins));
  if (input.badge_color !== undefined) patch.badge_color = input.badge_color;
  if (input.description !== undefined) patch.description = input.description?.trim() || null;

  const { data, error } = await fromTable("spar_levels")
    .update(patch)
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw error;
  return data as SparLevelRow;
}

export async function deleteSparLevel(id: string): Promise<void> {
  const { error } = await fromTable("spar_levels").delete().eq("id", id);
  if (error) throw error;
}

export async function adminUpdatePlayerWins(playerKey: string, wins: number): Promise<SparLeaderboardEntry> {
  const { data, error } = await rpc("spar_admin_update_player_wins", {
    p_player_key: playerKey,
    p_wins: Math.max(0, Math.floor(wins)),
  });
  if (error) throw error;
  return data as SparLeaderboardEntry;
}

export async function fetchAllSparPlayersRanked(limit = 100): Promise<SparLeaderboardEntry[]> {
  const { data, error } = await fromTable("spar_players")
    .select("*")
    .order("wins", { ascending: false })
    .order("win_streak", { ascending: false })
    .order("rating", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as SparLeaderboardEntry[];
}

// Tournaments
export async function fetchSparTournaments(): Promise<SparTournamentRow[]> {
  const { data, error } = await fromTable("spar_tournaments")
    .select("*")
    .neq("status", "draft")
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) throw error;
  return (data ?? []) as SparTournamentRow[];
}

export async function fetchAllAdminTournaments(): Promise<SparTournamentRow[]> {
  const { data, error } = await fromTable("spar_tournaments")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(40);
  if (error) throw error;
  return (data ?? []) as SparTournamentRow[];
}

export async function fetchTournamentEntries(tournamentId: string): Promise<SparTournamentEntryRow[]> {
  const { data, error } = await fromTable("spar_tournament_entries")
    .select("*")
    .eq("tournament_id", tournamentId)
    .order("joined_at", { ascending: true });
  if (error) throw error;
  return (data ?? []) as SparTournamentEntryRow[];
}

export async function fetchTournamentRooms(tournamentId: string): Promise<SparRoomRow[]> {
  const { data, error } = await fromTable("spar_rooms")
    .select("*")
    .eq("tournament_id", tournamentId)
    .order("tournament_round", { ascending: true })
    .order("created_at", { ascending: true });
  if (error) throw error;
  return (data ?? []) as SparRoomRow[];
}

export async function registerForTournament(
  tournamentId: string,
  playerKey: string,
  displayName: string,
  phone?: string,
): Promise<SparTournamentEntryRow> {
  const { data, error } = await rpc("spar_register_tournament", {
    p_tournament_id: tournamentId,
    p_player_key: playerKey,
    p_display_name: displayName,
    p_phone: phone || null,
  });
  if (error) throw error;
  return data as SparTournamentEntryRow;
}

export async function createSparTournament(input: {
  title: string;
  description?: string;
  event_type?: SparEventType;
  min_wins?: number;
  min_level_id?: string | null;
  prize_type: TournamentPrizeType;
  prize_amount?: number | null;
  prize_bundle_id?: string | null;
  prize_label: string;
  target_score: number;
  max_players: number;
  starts_at: string;
  created_by?: string | null;
}): Promise<SparTournamentRow> {
  const { data, error } = await fromTable("spar_tournaments")
    .insert({
      title: input.title.trim(),
      description: input.description?.trim() || null,
      status: "open",
      event_type: input.event_type === "challenge" ? "challenge" : "tournament",
      min_wins: Math.max(0, Math.floor(Number(input.min_wins || 0))),
      min_level_id: input.min_level_id || null,
      prize_type: input.prize_type,
      prize_amount: input.prize_type === "money" ? Number(input.prize_amount || 0) : null,
      prize_bundle_id: input.prize_type === "data_bundle" ? input.prize_bundle_id || null : null,
      prize_label: input.prize_label.trim(),
      target_score: input.target_score === 10 ? 10 : 5,
      max_players: input.max_players,
      starts_at: input.starts_at,
      created_by: input.created_by || null,
    })
    .select("*")
    .single();
  if (error) throw error;
  return data as SparTournamentRow;
}

export async function updateSparTournament(
  id: string,
  input: {
    title?: string;
    description?: string | null;
    event_type?: SparEventType;
    min_wins?: number;
    min_level_id?: string | null;
    max_players?: number;
    target_score?: number;
    starts_at?: string;
  },
): Promise<SparTournamentRow> {
  const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if (input.title !== undefined) patch.title = input.title.trim();
  if (input.description !== undefined) patch.description = input.description?.trim() || null;
  if (input.event_type !== undefined) patch.event_type = input.event_type === "challenge" ? "challenge" : "tournament";
  if (input.min_wins !== undefined) patch.min_wins = Math.max(0, Math.floor(Number(input.min_wins || 0)));
  if (input.min_level_id !== undefined) patch.min_level_id = input.min_level_id || null;
  if (input.max_players !== undefined) patch.max_players = input.max_players;
  if (input.target_score !== undefined) patch.target_score = input.target_score === 10 ? 10 : 5;
  if (input.starts_at !== undefined) patch.starts_at = input.starts_at;

  const { data, error } = await fromTable("spar_tournaments")
    .update(patch)
    .eq("id", id)
    .select("*")
    .single();
  if (error) throw error;
  return data as SparTournamentRow;
}

export async function startTournamentRound(
  tournamentId: string,
  roundMatches: ReturnType<typeof pairBracketRound>["matches"],
): Promise<SparTournamentRow> {
  const { data, error } = await rpc("spar_start_tournament_round", {
    p_tournament_id: tournamentId,
    p_round_matches: roundMatches,
  });
  if (error) throw error;
  return data as SparTournamentRow;
}

export async function cancelSparTournament(tournamentId: string): Promise<void> {
  const { error } = await fromTable("spar_tournaments")
    .update({ status: "cancelled", updated_at: new Date().toISOString() })
    .eq("id", tournamentId);
  if (error) throw error;
}

export async function notifyTournamentLaunched(params: {
  tournament_id: string;
  send_push: boolean;
  send_sms: boolean;
  audience: "spar_players" | "all" | "test";
  test_phone?: string;
}): Promise<{ ok: boolean; pushSent: number; smsSent: number; smsFailed: number; smsErrors?: string[] }> {
  const { data, error } = await supabase.functions.invoke("spar-notify", {
    body: { action: "tournament_launched", ...params },
  });
  if (error) throw error;
  if (data?.error) throw new Error(data.error);
  return data;
}

export async function awardTournamentPrize(params: {
  tournament_id: string;
  winner_key: string;
  winner_name?: string;
  winner_phone?: string;
}): Promise<{ ok: boolean; tournament: SparTournamentRow; awardNote: string }> {
  const { data, error } = await supabase.functions.invoke("spar-notify", {
    body: { action: "award_tournament_prize", ...params },
  });
  if (error) throw error;
  if (data?.error) throw new Error(data.error);
  return data;
}

// Friends
export async function searchSparPlayers(query: string, excludeKey: string): Promise<SparLeaderboardEntry[]> {
  const clean = query.trim();
  let q = fromTable("spar_players")
    .select("*")
    .neq("player_key", excludeKey)
    .order("wins", { ascending: false })
    .order("rating", { ascending: false })
    .limit(15);
  if (clean) {
    q = q.ilike("display_name", `%${clean}%`);
  }
  const { data, error } = await q;
  if (error) throw error;
  return (data ?? []) as SparLeaderboardEntry[];
}

export async function fetchMyFriendships(playerKey: string): Promise<SparFriendshipRow[]> {
  const { data, error } = await fromTable("spar_friendships")
    .select("*")
    .or(`requester_key.eq.${playerKey},addressee_key.eq.${playerKey}`)
    .neq("status", "declined")
    .order("updated_at", { ascending: false });
  if (error) throw error;
  return (data ?? []) as SparFriendshipRow[];
}

export async function sendFriendRequest(
  requesterKey: string,
  requesterName: string,
  addresseeKey: string,
): Promise<SparFriendshipRow> {
  const { data, error } = await rpc("spar_send_friend_request", {
    p_requester_key: requesterKey,
    p_requester_name: requesterName,
    p_addressee_key: addresseeKey,
  });
  if (error) throw error;
  return data as SparFriendshipRow;
}

export async function respondFriendRequest(
  friendshipId: string,
  playerKey: string,
  action: "accept" | "decline" | "remove",
): Promise<void> {
  const { error } = await rpc("spar_respond_friend_request", {
    p_friendship_id: friendshipId,
    p_player_key: playerKey,
    p_action: action,
  });
  if (error) throw error;
}

// Invitations
export async function fetchMyPendingInvitations(playerKey: string): Promise<SparInvitationRow[]> {
  const cutoff = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
  const { data, error } = await fromTable("spar_invitations")
    .select("*")
    .eq("invitee_key", playerKey)
    .eq("status", "pending")
    .gt("created_at", cutoff)
    .order("created_at", { ascending: false })
    .limit(10);
  if (error) throw error;
  return (data ?? []) as SparInvitationRow[];
}

export async function createAndSendInvitation(params: {
  inviterKey: string;
  inviterName: string;
  inviteeKey?: string | null;
  inviteePhone?: string | null;
  roomCode?: string | null;
  inviteType: "game_challenge" | "new_user_invite";
  sendSms?: boolean;
}): Promise<{ invitation: SparInvitationRow; pushSent: boolean; smsSent: boolean; smsError: string | null }> {
  const { data: inv, error } = await rpc("spar_create_invitation", {
    p_inviter_key: params.inviterKey,
    p_inviter_name: params.inviterName,
    p_invitee_key: params.inviteeKey || null,
    p_invitee_phone: params.inviteePhone || null,
    p_room_code: params.roomCode || null,
    p_invite_type: params.inviteType,
  });
  if (error) throw error;

  let pushSent = false;
  let smsSent = false;
  let smsError: string | null = null;

  try {
    const { data: notifyRes } = await supabase.functions.invoke("spar-notify", {
      body: {
        action: "send_invite",
        inviter_key: params.inviterKey,
        inviter_name: params.inviterName,
        invitee_key: params.inviteeKey || null,
        invitee_phone: params.inviteePhone || null,
        room_code: params.roomCode || null,
        invite_type: params.inviteType,
        send_sms: Boolean(params.sendSms),
      },
    });
    pushSent = Boolean(notifyRes?.pushSent);
    smsSent = Boolean(notifyRes?.smsSent);
    smsError = notifyRes?.smsError ?? null;
  } catch (err: any) {
    smsError = err?.message || null;
  }

  return { invitation: inv as SparInvitationRow, pushSent, smsSent, smsError };
}

export async function respondInvitation(
  invitationId: string,
  playerKey: string,
  status: "accepted" | "declined" | "expired",
): Promise<void> {
  const { error } = await rpc("spar_respond_invitation", {
    p_invitation_id: invitationId,
    p_player_key: playerKey,
    p_status: status,
  });
  if (error) throw error;
}

// Live Spectating & Table Chat / Voice Notes
export async function fetchLiveSpectatableRooms(limit = 20): Promise<SparRoomRow[]> {
  const cutoff = new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString();
  const { data, error } = await fromTable("spar_rooms")
    .select("*")
    .eq("status", "playing")
    .eq("allow_spectators", true)
    .gt("updated_at", cutoff)
    .order("updated_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as SparRoomRow[];
}

export async function fetchRoomByCode(code: string): Promise<SparRoomRow | null> {
  const clean = code.trim().toUpperCase();
  if (!clean) return null;
  const { data, error } = await fromTable("spar_rooms")
    .select("*")
    .eq("code", clean)
    .maybeSingle();
  if (error) throw error;
  return (data as SparRoomRow | null) ?? null;
}

export async function fetchOpenRoomByHost(hostKey: string): Promise<SparRoomRow | null> {
  const clean = hostKey.trim();
  if (!clean) return null;
  const cutoff = new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString();
  const { data, error } = await fromTable("spar_rooms")
    .select("*")
    .eq("host_key", clean)
    .eq("status", "waiting")
    .gt("updated_at", cutoff)
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return (data as SparRoomRow | null) ?? null;
}

export async function fetchRoomMessages(roomId: string, limit = 60): Promise<SparRoomMessageRow[]> {
  const { data, error } = await fromTable("spar_room_messages")
    .select("*")
    .eq("room_id", roomId)
    .order("created_at", { ascending: true })
    .limit(limit);
  if (error) throw error;
  return (data ?? []) as SparRoomMessageRow[];
}

export async function postRoomMessage(params: {
  roomId: string;
  senderKey: string;
  senderName: string;
  kind: "comment" | "reaction" | "voice";
  body?: string | null;
  audioUrl?: string | null;
  durationSec?: number | null;
}): Promise<SparRoomMessageRow> {
  const { data, error } = await rpc("spar_post_room_message", {
    p_room_id: params.roomId,
    p_sender_key: params.senderKey,
    p_sender_name: params.senderName,
    p_kind: params.kind,
    p_body: params.body || null,
    p_audio_url: params.audioUrl || null,
    p_duration_sec: params.durationSec ?? null,
  });
  if (error) throw error;
  return data as SparRoomMessageRow;
}

export async function uploadSparVoiceNote(roomId: string, blob: Blob): Promise<string> {
  const mime = blob.type || "audio/webm";
  const ext = mime.includes("mp4") || mime.includes("m4a") ? "m4a" : mime.includes("ogg") ? "ogg" : "webm";
  const filename = `${roomId}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.${ext}`;

  const { error } = await supabase.storage.from("spar-voice").upload(filename, blob, {
    contentType: mime,
    cacheControl: "3600",
    upsert: false,
  });
  if (error) throw error;

  const { data } = supabase.storage.from("spar-voice").getPublicUrl(filename);
  return data.publicUrl;
}
