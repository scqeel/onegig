import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  BookOpen,
  Bot,
  Check,
  Copy,
  Globe,
  Loader2,
  Pencil,
  RotateCcw,
  Share2,
  Trophy,
  Users,
  Zap,
} from "lucide-react";
import { PublicLayout } from "@/components/PublicLayout";
import { SparTable } from "@/components/spar/SparTable";
import { SparPlayingCard } from "@/components/spar/SparPlayingCard";
import { SparLeaderboardCard } from "@/components/spar/SparLeaderboardCard";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { supabase } from "@/integrations/supabase/client";
import { cn } from "@/lib/utils";
import { safeCopyToClipboard, safeLocalStorageGet, safeLocalStorageSet } from "@/lib/safeStorage";
import { chooseComputerCard, type ComputerDifficulty } from "@/lib/spar/sparComputerPlayer";
import {
  applyCardPlay,
  createNewMatch,
  getLedSuit,
  getRankLabel,
  startNextHand,
  SUIT_SYMBOLS,
  type CompletedTrick,
  type PlayingCard,
  type SparGameState,
  type SparPlayer,
} from "@/lib/spar/sparEngine";
import {
  applyMultiplayerCardPlay,
  createFriendRoom,
  createInitialMultiplayerState,
  fetchMySparProfile,
  fetchSparLeaderboard,
  fetchSparRoomById,
  findOrCreateOnlineRoom,
  getOrCreateSparIdentity,
  getRatingTier,
  joinRoomByCode,
  leaveSparRoom,
  recordSparMatchResult,
  saveLocalPlayerName,
  startMultiplayerNextHand,
  toPlayerPerspective,
  updateSparRoomState,
  upsertSparPlayer,
  type RoomRole,
  type SparLeaderboardEntry,
  type SparRoomRow,
} from "@/lib/spar/sparMultiplayer";

const MATCH_RECORD_STORAGE_KEY = "onegig_spar_match_record";
const COMPUTER_THINKING_DELAY_MS = 750;
const COMPLETED_TRICK_DISPLAY_MS = 1100;
const TARGET_SCORE_OPTIONS = [5, 10];

type LobbyTab = "computer" | "friends" | "online" | "leaderboard";

interface SparMatchRecord {
  wins: number;
  losses: number;
}

function loadMatchRecord(): SparMatchRecord {
  try {
    const storedRecord = JSON.parse(safeLocalStorageGet(MATCH_RECORD_STORAGE_KEY) ?? "null");
    if (typeof storedRecord?.wins === "number" && typeof storedRecord?.losses === "number") return storedRecord;
  } catch {
    // A corrupted record simply starts over.
  }
  return { wins: 0, losses: 0 };
}

function describeCard(card: PlayingCard): string {
  return `${getRankLabel(card.rank)}${SUIT_SYMBOLS[card.suit]}`;
}

function buildStatusMessage(
  gameState: SparGameState,
  trickOnDisplay: CompletedTrick | null,
  opponentLabel: string,
): string {
  if (trickOnDisplay) {
    return trickOnDisplay.winner === "human" ? "You win the trick!" : `${opponentLabel} wins the trick.`;
  }
  if (gameState.phase !== "playing") return "";
  if (gameState.currentTurn === "computer") {
    return opponentLabel === "Computer" ? "Computer is thinking…" : `Waiting for ${opponentLabel}…`;
  }
  const ledSuit = getLedSuit(gameState);
  if (!ledSuit) return "Your turn! Click to play";
  const humanHoldsLedSuit = gameState.hands.human.some((card) => card.suit === ledSuit);
  return humanHoldsLedSuit
    ? `Your turn · Follow ${ledSuit} ${SUIT_SYMBOLS[ledSuit]}`
    : `Your turn · No ${ledSuit}? Throw any card`;
}

function HowToPlayDialog() {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="h-9 gap-1.5 rounded-xl text-xs font-semibold">
          <BookOpen className="h-3.5 w-3.5" /> Rules
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>How to play Spar</DialogTitle>
          <DialogDescription>The classic Ghanaian trick-taking card game without trumps.</DialogDescription>
        </DialogHeader>
        <ol className="list-decimal space-y-2 pl-5 text-sm text-foreground">
          <li>The deck has 35 cards: 6 up to Ace in every suit, with no Ace of Spades. Ace is high (King in Spades), 6 is low.</li>
          <li>Each player receives 5 cards, and there are 5 tricks in a hand.</li>
          <li>The player after the dealer leads trick 1. You must follow the led suit if you have it; otherwise throw any card (off-suit cards cannot win).</li>
          <li>The highest card of the led suit wins the trick and leads the next trick.</li>
          <li>
            <strong>Only the 5th (final) trick decides the hand.</strong>
          </li>
          <li>
            Scoring: win trick 5 with a <strong>6 for 3 points</strong>, a <strong>7 for 2 points</strong>, or any other card for <strong>1 point</strong>.
          </li>
          <li>
            The winner of the hand becomes the <strong>dealer</strong> for the next hand and plays last on trick 1—so the opponent leads next.
          </li>
        </ol>
        <p className="text-xs text-muted-foreground">
          Tip: save a 6 or 7 for the end and try to win trick 4 so you control the lead on trick 5.
        </p>
      </DialogContent>
    </Dialog>
  );
}

function OptionButton({
  isSelected,
  onSelect,
  children,
}: {
  isSelected: boolean;
  onSelect: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={isSelected}
      className={cn(
        "flex-1 rounded-xl border px-3 py-2.5 text-xs font-bold transition-colors sm:text-sm",
        isSelected
          ? "border-primary bg-primary text-primary-foreground shadow-soft"
          : "border-border bg-background text-foreground hover:bg-muted",
      )}
    >
      {children}
    </button>
  );
}

export default function SparGamePage() {
  const { user, profile } = useAuth();
  const { toast } = useToast();
  const [searchParams, setSearchParams] = useSearchParams();

  const identity = useMemo(
    () => getOrCreateSparIdentity(user, profile?.full_name),
    [user, profile?.full_name],
  );

  const [playerName, setPlayerName] = useState(identity.displayName);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(identity.displayName);

  const [activeTab, setActiveTab] = useState<LobbyTab>(() => (searchParams.get("room") ? "friends" : "computer"));
  const [difficulty, setDifficulty] = useState<ComputerDifficulty>("normal");
  const [targetScore, setTargetScore] = useState(TARGET_SCORE_OPTIONS[0]);

  // Local vs Computer state
  const [localGameState, setLocalGameState] = useState<SparGameState | null>(null);
  const [trickOnDisplay, setTrickOnDisplay] = useState<CompletedTrick | null>(null);
  const [matchRecord, setMatchRecord] = useState<SparMatchRecord>(loadMatchRecord);

  // Multiplayer (Friends & Online) state
  const [activeRoom, setActiveRoom] = useState<SparRoomRow | null>(null);
  const [roomBusy, setRoomBusy] = useState(false);
  const [joinCode, setJoinCode] = useState(() => (searchParams.get("room") || "").toUpperCase());
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [onlinePlayersCount, setOnlinePlayersCount] = useState(1);

  // Leaderboard state
  const [leaderboard, setLeaderboard] = useState<SparLeaderboardEntry[]>([]);
  const [myStats, setMyStats] = useState<SparLeaderboardEntry | null>(null);
  const [leaderboardLoading, setLeaderboardLoading] = useState(false);
  const [leaderboardError, setLeaderboardError] = useState<string | null>(null);

  const recordedMatchIdRef = useRef<string | null>(null);
  const prevRoomTrickCountRef = useRef<number>(0);

  // Sync playerName when auth profile loads
  useEffect(() => {
    setPlayerName(identity.displayName);
    setNameDraft(identity.displayName);
  }, [identity.displayName]);

  const refreshLeaderboard = useCallback(async () => {
    setLeaderboardLoading(true);
    setLeaderboardError(null);
    try {
      const [entries, me] = await Promise.all([
        fetchSparLeaderboard(20),
        fetchMySparProfile(identity.playerKey),
      ]);
      setLeaderboard(entries);
      setMyStats(me);
    } catch (err: any) {
      setLeaderboardError(err?.message || "Could not load leaderboard.");
    } finally {
      setLeaderboardLoading(false);
    }
  }, [identity.playerKey]);

  useEffect(() => {
    void refreshLeaderboard();
  }, [refreshLeaderboard]);

  // Presence channel for live "Players Online" count
  useEffect(() => {
    let channel: ReturnType<typeof supabase.channel> | null = null;
    try {
      channel = supabase.channel("spar-lobby-online", {
        config: { presence: { key: identity.playerKey } },
      });
      channel
        .on("presence", { event: "sync" }, () => {
          const state = channel?.presenceState() ?? {};
          setOnlinePlayersCount(Math.max(1, Object.keys(state).length));
        })
        .subscribe(async (status) => {
          if (status === "SUBSCRIBED") {
            await channel?.track({ name: playerName, online_at: new Date().toISOString() }).catch(() => {});
          }
        });
    } catch {
      // Ignore if WebSocket is blocked in restricted WebViews.
    }
    return () => {
      try {
        if (channel) supabase.removeChannel(channel);
      } catch {
        // Ignore cleanup errors.
      }
    };
  }, [identity.playerKey, playerName]);

  // Clear trick display timer
  useEffect(() => {
    if (!trickOnDisplay) return;
    const timer = window.setTimeout(() => setTrickOnDisplay(null), COMPLETED_TRICK_DISPLAY_MS);
    return () => window.clearTimeout(timer);
  }, [trickOnDisplay]);

  const recordMatchToLeaderboard = useCallback(
    async (matchKey: string, won: boolean, opponentRating = 1000) => {
      if (recordedMatchIdRef.current === matchKey) return;
      recordedMatchIdRef.current = matchKey;

      const updatedLocal = {
        wins: matchRecord.wins + (won ? 1 : 0),
        losses: matchRecord.losses + (won ? 0 : 1),
      };
      setMatchRecord(updatedLocal);
      safeLocalStorageSet(MATCH_RECORD_STORAGE_KEY, JSON.stringify(updatedLocal));

      try {
        const updatedProfile = await recordSparMatchResult(identity.playerKey, playerName, won, opponentRating);
        if (updatedProfile) setMyStats(updatedProfile);
        void refreshLeaderboard();
      } catch {
        // Offline / transient network errors won't disrupt gameplay.
      }
    },
    [identity.playerKey, matchRecord.losses, matchRecord.wins, playerName, refreshLeaderboard],
  );

  // ── Local vs Computer play ──
  const playLocalCard = useCallback(
    (player: SparPlayer, card: PlayingCard) => {
      if (!localGameState) return;
      const next = applyCardPlay(localGameState, player, card);
      if (next === localGameState) return;

      if (next.completedTricks.length > localGameState.completedTricks.length) {
        setTrickOnDisplay(next.lastCompletedTrick);
      }
      if (next.phase === "matchOver" && next.matchWinner) {
        const opponentRating = difficulty === "normal" ? 1080 : 920;
        void recordMatchToLeaderboard(
          `cpu-${next.handNumber}-${next.scores.human}-${next.scores.computer}`,
          next.matchWinner === "human",
          opponentRating,
        );
      }
      setLocalGameState(next);
    },
    [difficulty, localGameState, recordMatchToLeaderboard],
  );

  useEffect(() => {
    if (!localGameState || localGameState.phase !== "playing" || localGameState.currentTurn !== "computer" || trickOnDisplay) {
      return;
    }
    const timer = window.setTimeout(
      () => playLocalCard("computer", chooseComputerCard(localGameState, difficulty)),
      COMPUTER_THINKING_DELAY_MS,
    );
    return () => window.clearTimeout(timer);
  }, [difficulty, localGameState, playLocalCard, trickOnDisplay]);

  // ── Multiplayer room realtime sync + polling fallback ──
  const roomRole: RoomRole | null = useMemo(() => {
    if (!activeRoom) return null;
    if (activeRoom.host_key === identity.playerKey) return "host";
    if (activeRoom.guest_key === identity.playerKey) return "guest";
    return null;
  }, [activeRoom, identity.playerKey]);

  const applyIncomingRoomUpdate = useCallback(
    (incoming: SparRoomRow) => {
      setActiveRoom((prev) => {
        const role: RoomRole = incoming.host_key === identity.playerKey ? "host" : "guest";
        const newTricks = incoming.game_state?.completedTricks?.length ?? 0;
        const handChanged = prev && incoming.game_state?.handNumber !== prev.game_state?.handNumber;
        if (handChanged) {
          prevRoomTrickCountRef.current = newTricks;
          setTrickOnDisplay(null);
        } else if (newTricks > prevRoomTrickCountRef.current && incoming.game_state?.lastCompletedTrick) {
          prevRoomTrickCountRef.current = newTricks;
          const mappedState = toPlayerPerspective(incoming.game_state, role);
          setTrickOnDisplay(mappedState.lastCompletedTrick);
        } else if (newTricks < prevRoomTrickCountRef.current) {
          prevRoomTrickCountRef.current = newTricks;
        }
        return incoming;
      });
    },
    [identity.playerKey],
  );

  useEffect(() => {
    if (!activeRoom?.id) return;
    const roomId = activeRoom.id;
    let channel: ReturnType<typeof supabase.channel> | null = null;

    try {
      channel = supabase
        .channel(`spar-room-${roomId}`)
        .on(
          "postgres_changes",
          { event: "UPDATE", schema: "public", table: "spar_rooms", filter: `id=eq.${roomId}` },
          (payload) => {
            const updated = payload?.new as SparRoomRow | undefined;
            if (updated?.id) applyIncomingRoomUpdate(updated);
          },
        )
        .subscribe();
    } catch {
      // Fall back to polling below
    }

    const poll = window.setInterval(async () => {
      try {
        const latest = await fetchSparRoomById(roomId);
        if (latest) applyIncomingRoomUpdate(latest);
      } catch {
        // Ignore transient poll errors
      }
    }, 2500);

    return () => {
      window.clearInterval(poll);
      try {
        if (channel) supabase.removeChannel(channel);
      } catch {
        // Ignore cleanup errors
      }
    };
  }, [activeRoom?.id, applyIncomingRoomUpdate]);

  // Record multiplayer match result once when matchOver is reached
  useEffect(() => {
    if (!activeRoom || !roomRole || activeRoom.status !== "finished") return;
    const won = activeRoom.winner_key === identity.playerKey;
    void recordMatchToLeaderboard(`room-${activeRoom.id}-${activeRoom.game_state.handNumber}`, won, 1050);
  }, [activeRoom, identity.playerKey, recordMatchToLeaderboard, roomRole]);

  // Handle playing a card in a multiplayer room
  const playMultiplayerCard = async (card: PlayingCard) => {
    if (!activeRoom || !roomRole || activeRoom.status !== "playing") return;
    const canonical = activeRoom.game_state;
    const nextCanonical = applyMultiplayerCardPlay(canonical, roomRole, card);
    if (nextCanonical === canonical) return;

    const newTricks = nextCanonical.completedTricks.length;
    if (newTricks > canonical.completedTricks.length) {
      prevRoomTrickCountRef.current = newTricks;
      const perspective = toPlayerPerspective(nextCanonical, roomRole);
      setTrickOnDisplay(perspective.lastCompletedTrick);
    }

    const nextStatus = nextCanonical.phase === "matchOver" ? "finished" : "playing";
    const winnerKey =
      nextCanonical.phase === "matchOver" && nextCanonical.matchWinner
        ? nextCanonical.matchWinner === "human"
          ? activeRoom.host_key
          : activeRoom.guest_key
        : null;

    // Optimistic update
    setActiveRoom((prev) => (prev ? { ...prev, game_state: nextCanonical, status: nextStatus, winner_key: winnerKey } : prev));

    try {
      const saved = await updateSparRoomState(activeRoom.id, identity.playerKey, nextCanonical, nextStatus, winnerKey);
      setActiveRoom(saved);
    } catch (err: any) {
      toast({ title: "Sync issue", description: err?.message || "Could not send move. Retrying…", variant: "destructive" });
    }
  };

  const handleMultiplayerNextHand = async () => {
    if (!activeRoom) return;
    const nextCanonical = startMultiplayerNextHand(activeRoom.game_state);
    if (nextCanonical === activeRoom.game_state) return;
    prevRoomTrickCountRef.current = 0;
    setTrickOnDisplay(null);
    setActiveRoom((prev) => (prev ? { ...prev, game_state: nextCanonical } : prev));
    try {
      const saved = await updateSparRoomState(activeRoom.id, identity.playerKey, nextCanonical, "playing");
      setActiveRoom(saved);
    } catch (err: any) {
      toast({ title: "Could not start next hand", description: err?.message, variant: "destructive" });
    }
  };

  const handleMultiplayerRematch = async () => {
    if (!activeRoom) return;
    const fresh = createInitialMultiplayerState(activeRoom.target_score);
    recordedMatchIdRef.current = null;
    prevRoomTrickCountRef.current = 0;
    setTrickOnDisplay(null);
    try {
      const saved = await updateSparRoomState(activeRoom.id, identity.playerKey, fresh, "playing", null);
      setActiveRoom(saved);
    } catch (err: any) {
      toast({ title: "Could not start rematch", description: err?.message, variant: "destructive" });
    }
  };

  // Lobby actions
  const startComputerMatch = () => {
    recordedMatchIdRef.current = null;
    setTrickOnDisplay(null);
    setActiveRoom(null);
    setLocalGameState(createNewMatch(targetScore, Math.random() < 0.5 ? "human" : "computer"));
  };

  const handleCreateFriendRoom = async () => {
    setRoomBusy(true);
    try {
      recordedMatchIdRef.current = null;
      prevRoomTrickCountRef.current = 0;
      const room = await createFriendRoom(identity.playerKey, playerName, targetScore);
      setLocalGameState(null);
      setTrickOnDisplay(null);
      setActiveRoom(room);
      setSearchParams({ room: room.code }, { replace: true });
    } catch (err: any) {
      toast({ title: "Could not create room", description: err?.message || "Please try again.", variant: "destructive" });
    } finally {
      setRoomBusy(false);
    }
  };

  const handleJoinFriendRoom = async (codeToJoin?: string) => {
    const clean = (codeToJoin ?? joinCode).trim().toUpperCase();
    if (clean.length < 4) {
      toast({ title: "Enter room code", description: "Ask your friend for their 6-character room code.", variant: "destructive" });
      return;
    }
    setRoomBusy(true);
    try {
      recordedMatchIdRef.current = null;
      prevRoomTrickCountRef.current = 0;
      const room = await joinRoomByCode(clean, identity.playerKey, playerName);
      setLocalGameState(null);
      setTrickOnDisplay(null);
      setActiveRoom(room);
      setSearchParams({ room: room.code }, { replace: true });
    } catch (err: any) {
      toast({ title: "Unable to join room", description: err?.message || "Room not found or already full.", variant: "destructive" });
    } finally {
      setRoomBusy(false);
    }
  };

  const handleFindOnlineMatch = async () => {
    setRoomBusy(true);
    try {
      recordedMatchIdRef.current = null;
      prevRoomTrickCountRef.current = 0;
      const room = await findOrCreateOnlineRoom(identity.playerKey, playerName, targetScore);
      setLocalGameState(null);
      setTrickOnDisplay(null);
      setActiveRoom(room);
    } catch (err: any) {
      toast({ title: "Matchmaking failed", description: err?.message || "Please try again.", variant: "destructive" });
    } finally {
      setRoomBusy(false);
    }
  };

  const handleLeaveActiveMatch = async () => {
    const roomToLeave = activeRoom;
    setTrickOnDisplay(null);
    setLocalGameState(null);
    setActiveRoom(null);
    if (searchParams.get("room")) {
      setSearchParams({}, { replace: true });
    }
    if (roomToLeave && (roomToLeave.status === "waiting" || roomToLeave.status === "playing")) {
      try {
        await leaveSparRoom(roomToLeave.id, identity.playerKey);
      } catch {
        // Ignore leave errors
      }
    }
  };

  const handleSaveNickname = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = saveLocalPlayerName(nameDraft);
    setPlayerName(cleaned);
    setNameDraft(cleaned);
    setEditingName(false);
    try {
      const updated = await upsertSparPlayer(identity.playerKey, cleaned);
      if (updated) setMyStats(updated);
      void refreshLeaderboard();
    } catch {
      // Name still saved locally
    }
  };

  // Compute active display game state (either local vs computer or multiplayer perspective)
  const isMultiplayerPlaying = Boolean(activeRoom && roomRole && activeRoom.status !== "waiting");
  const activePerspectiveState: SparGameState | null = useMemo(() => {
    if (localGameState) return localGameState;
    if (activeRoom && roomRole && activeRoom.status !== "waiting") {
      return toPlayerPerspective(activeRoom.game_state, roomRole);
    }
    return null;
  }, [activeRoom, localGameState, roomRole]);

  const opponentLabel = useMemo(() => {
    if (localGameState) return "Computer";
    if (activeRoom && roomRole) {
      return roomRole === "host" ? activeRoom.guest_name || "Opponent" : activeRoom.host_name || "Opponent";
    }
    return "Computer";
  }, [activeRoom, localGameState, roomRole]);

  const handResult = activePerspectiveState?.lastHandResult ?? null;
  const isShowingHandResult = Boolean(activePerspectiveState && activePerspectiveState.phase !== "playing" && !trickOnDisplay);
  const myTier = getRatingTier(myStats?.rating ?? 1000);

  const inviteUrl = activeRoom ? `${window.location.origin}/play?room=${activeRoom.code}` : "";

  const previewCards: PlayingCard[] = [
    { id: "6-diamonds", suit: "diamonds", rank: 6 },
    { id: "12-hearts", suit: "hearts", rank: 12 },
    { id: "13-hearts", suit: "hearts", rank: 13 },
    { id: "7-clubs", suit: "clubs", rank: 7 },
  ];

  return (
    <PublicLayout
      active="play"
      title="Play Spar"
      subtitle="Ghana's classic trick-taking card game — play vs Computer, challenge friends, or climb the leaderboard."
      topActions={
        <div className="flex items-center gap-2">
          <span className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 text-xs font-bold text-emerald-600 dark:text-emerald-400">
            <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
            {onlinePlayersCount} Online
          </span>
          <HowToPlayDialog />
        </div>
      }
    >
      {/* ── Waiting Room Screen (Friends or Online Matchmaking) ── */}
      {activeRoom && activeRoom.status === "waiting" ? (
        <div className="mx-auto w-full max-w-xl">
          <section className="space-y-5 rounded-2xl border border-border bg-card p-5 text-center shadow-soft sm:p-7">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              {activeRoom.mode === "friends" ? (
                <Users className="h-7 w-7" />
              ) : (
                <Loader2 className="h-7 w-7 animate-spin" />
              )}
            </div>

            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                {activeRoom.mode === "friends" ? "Private Friend Room" : "Online Matchmaking"} · First to {activeRoom.target_score} pts
              </p>
              <h2 className="mt-1 text-xl font-black text-foreground sm:text-2xl">
                {activeRoom.mode === "friends" ? "Share this code with your friend" : "Searching for an opponent…"}
              </h2>
              <p className="mt-1.5 text-xs text-muted-foreground sm:text-sm">
                {activeRoom.mode === "friends"
                  ? "The game starts automatically the moment they join."
                  : "Stay on this page—you'll be seated automatically as soon as another player matches."}
              </p>
            </div>

            {activeRoom.mode === "friends" && (
              <div className="space-y-3">
                <div className="mx-auto flex max-w-xs items-center justify-between gap-2 rounded-2xl border-2 border-dashed border-primary/40 bg-secondary/40 px-4 py-3">
                  <span className="font-mono text-2xl font-black tracking-[0.22em] text-foreground">
                    {activeRoom.code}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="h-8 rounded-xl text-xs font-bold"
                    onClick={() => {
                      void safeCopyToClipboard(activeRoom.code);
                      setCopiedCode(true);
                      setTimeout(() => setCopiedCode(false), 2000);
                    }}
                  >
                    {copiedCode ? <Check className="mr-1 h-3.5 w-3.5 text-emerald-500" /> : <Copy className="mr-1 h-3.5 w-3.5" />}
                    {copiedCode ? "Copied" : "Copy"}
                  </Button>
                </div>

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  <Button
                    type="button"
                    variant="outline"
                    className="h-10 rounded-xl text-xs font-bold"
                    onClick={() => {
                      void safeCopyToClipboard(inviteUrl);
                      setCopiedLink(true);
                      setTimeout(() => setCopiedLink(false), 2000);
                    }}
                  >
                    {copiedLink ? <Check className="mr-1.5 h-3.5 w-3.5 text-emerald-500" /> : <Copy className="mr-1.5 h-3.5 w-3.5" />}
                    {copiedLink ? "Invite Link Copied" : "Copy Invite Link"}
                  </Button>
                  <Button asChild className="h-10 rounded-xl bg-emerald-600 text-xs font-bold text-white hover:bg-emerald-700">
                    <a
                      href={`https://wa.me/?text=${encodeURIComponent(
                        `Come play Spar with me on OneGig! Join my room (${activeRoom.code}): ${inviteUrl}`,
                      )}`}
                      target="_blank"
                      rel="noopener noreferrer"
                    >
                      <Share2 className="mr-1.5 h-3.5 w-3.5" /> Share on WhatsApp
                    </a>
                  </Button>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
              {activeRoom.mode === "online" && (
                <Button type="button" variant="outline" size="sm" onClick={startComputerMatch} className="rounded-xl text-xs font-semibold">
                  <Bot className="mr-1.5 h-3.5 w-3.5" /> Play vs Computer instead
                </Button>
              )}
              <Button type="button" variant="ghost" size="sm" onClick={handleLeaveActiveMatch} className="rounded-xl text-xs text-muted-foreground">
                Cancel
              </Button>
            </div>
          </section>
        </div>
      ) : activePerspectiveState ? (
        /* ── Active Match Table (vs Computer or Live Multiplayer) ── */
        <div className="mx-auto w-full max-w-2xl space-y-4">
          {activeRoom && (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3.5 py-2 text-xs shadow-soft">
              <span className="flex items-center gap-2 font-semibold text-foreground">
                <span className="h-2 w-2 rounded-full bg-emerald-500" />
                {activeRoom.mode === "friends" ? `Room ${activeRoom.code}` : "Live Online Match"} · Playing vs {opponentLabel}
              </span>
              {activeRoom.status === "abandoned" && (
                <span className="rounded-full bg-rose-500/15 px-2.5 py-0.5 font-bold text-rose-500">
                  Opponent left the table
                </span>
              )}
            </div>
          )}

          <SparTable
            gameState={activePerspectiveState}
            trickOnDisplay={trickOnDisplay}
            statusMessage={buildStatusMessage(activePerspectiveState, trickOnDisplay, opponentLabel)}
            onHumanPlay={(card) => {
              if (localGameState) playLocalCard("human", card);
              else void playMultiplayerCard(card);
            }}
            isHumanInputBlocked={Boolean(trickOnDisplay) || activeRoom?.status === "abandoned"}
            playerName={playerName}
            opponentName={opponentLabel}
            isOpponentBot={Boolean(localGameState)}
          />

          {isShowingHandResult && activePerspectiveState.phase === "handOver" && handResult && (
            <section
              className={cn(
                "flex flex-col items-center gap-3 rounded-2xl border p-4 text-center sm:flex-row sm:justify-between sm:text-left",
                handResult.winner === "human"
                  ? "border-emerald-500/40 bg-emerald-500/10"
                  : "border-rose-500/40 bg-rose-500/10",
              )}
            >
              <div>
                <p className="text-base font-black text-foreground">
                  {handResult.winner === "human" ? "You win the hand!" : `${opponentLabel} wins the hand.`}
                </p>
                <p className="text-xs text-muted-foreground sm:text-sm">
                  Final trick won with {describeCard(handResult.winningCard)}: +{handResult.pointsAwarded}{" "}
                  {handResult.pointsAwarded === 1 ? "point" : "points"} ·{" "}
                  {handResult.winner === "human" ? "You deal next" : `${opponentLabel} deals next`}
                </p>
              </div>
              <Button
                onClick={() => {
                  if (localGameState) setLocalGameState(startNextHand(localGameState));
                  else void handleMultiplayerNextHand();
                }}
                className="w-full rounded-xl font-bold sm:w-auto"
              >
                Deal next hand
              </Button>
            </section>
          )}

          <div className="flex justify-center">
            <Button variant="ghost" size="sm" onClick={handleLeaveActiveMatch} className="gap-1.5 text-muted-foreground">
              <RotateCcw className="h-4 w-4" /> {isMultiplayerPlaying ? "Leave match" : "Back to lobby"}
            </Button>
          </div>
        </div>
      ) : (
        /* ── Spar Lobby (vs Computer, Friends, Online, Leaderboard) ── */
        <div className="grid w-full min-w-0 grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_320px] xl:gap-5">
          <div className="min-w-0 space-y-4">
            {/* Player Identity & Rating Strip */}
            <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3 shadow-soft">
              {editingName ? (
                <form onSubmit={handleSaveNickname} className="flex w-full items-center gap-2 sm:w-auto">
                  <Input
                    value={nameDraft}
                    onChange={(e) => setNameDraft(e.target.value)}
                    maxLength={24}
                    placeholder="Your Spar nickname"
                    className="h-9 rounded-xl text-sm font-semibold sm:w-48"
                    autoFocus
                  />
                  <Button type="submit" size="sm" className="h-9 rounded-xl text-xs font-bold">
                    Save
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => setEditingName(false)} className="h-9 rounded-xl text-xs">
                    Cancel
                  </Button>
                </form>
              ) : (
                <div className="flex min-w-0 items-center gap-2.5">
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-sm font-black text-primary">
                    {(playerName[0] || "P").toUpperCase()}
                  </div>
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="truncate text-sm font-bold text-foreground">{playerName}</span>
                      <button
                        type="button"
                        onClick={() => setEditingName(true)}
                        aria-label="Edit nickname"
                        className="rounded-md p-1 text-muted-foreground hover:bg-secondary hover:text-foreground"
                      >
                        <Pencil className="h-3 w-3" />
                      </button>
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      <span className={cn("font-bold", myTier.colorClass)}>{myTier.label}</span> ·{" "}
                      <span className="font-semibold tabular-nums text-foreground">{myStats?.rating ?? 1000} Rating</span> ·{" "}
                      <span className="tabular-nums">
                        {myStats ? `${myStats.wins}W–${myStats.losses}L` : `${matchRecord.wins}W–${matchRecord.losses}L`}
                      </span>
                    </p>
                  </div>
                </div>
              )}

              <div className="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
                <Trophy className="h-3.5 w-3.5 text-amber-500" />
                <span>Ranked matches update the live board</span>
              </div>
            </section>

            {/* Mode Switcher Tabs */}
            <div className="grid grid-cols-2 gap-1.5 rounded-2xl border border-border bg-card p-1.5 shadow-soft sm:grid-cols-4">
              {[
                { id: "computer" as const, label: "vs Computer", icon: Bot },
                { id: "friends" as const, label: "With Friends", icon: Users },
                { id: "online" as const, label: "Play Online", icon: Globe },
                { id: "leaderboard" as const, label: "Leaderboard", icon: Trophy },
              ].map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className={cn(
                    "flex items-center justify-center gap-1.5 rounded-xl px-2.5 py-2.5 text-xs font-bold transition-all",
                    activeTab === id
                      ? "bg-primary text-primary-foreground shadow-soft"
                      : "text-muted-foreground hover:bg-secondary hover:text-foreground",
                  )}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{label}</span>
                </button>
              ))}
            </div>

            {/* Tab 1: vs Computer */}
            {activeTab === "computer" && (
              <section className="space-y-5 rounded-2xl border border-border bg-card p-5 shadow-soft md:p-6">
                <div className="flex flex-col items-center gap-4 text-center">
                  <div className="flex items-center justify-center gap-1.5 sm:gap-2">
                    {previewCards.map((card, i) => (
                      <SparPlayingCard
                        key={card.id}
                        card={card}
                        size="small"
                        className={cn(
                          i === 0 && "-rotate-6",
                          i === 1 && "-rotate-2 -translate-y-1",
                          i === 2 && "rotate-2 -translate-y-1",
                          i === 3 && "rotate-6",
                        )}
                      />
                    ))}
                  </div>
                  <div>
                    <h2 className="text-xl font-black text-foreground sm:text-2xl">Play Spar vs Computer</h2>
                    <p className="mt-1 text-xs text-muted-foreground sm:text-sm">
                      Win trick 5 to take the hand. Finish with a 6 (+3 pts) or 7 (+2 pts) to climb the rating board faster.
                    </p>
                  </div>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-2">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Difficulty</p>
                    <div className="flex gap-2">
                      <OptionButton isSelected={difficulty === "easy"} onSelect={() => setDifficulty("easy")}>
                        Easy
                      </OptionButton>
                      <OptionButton isSelected={difficulty === "normal"} onSelect={() => setDifficulty("normal")}>
                        Normal
                      </OptionButton>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Play to</p>
                    <div className="flex gap-2">
                      {TARGET_SCORE_OPTIONS.map((opt) => (
                        <OptionButton key={opt} isSelected={targetScore === opt} onSelect={() => setTargetScore(opt)}>
                          {opt} points
                        </OptionButton>
                      ))}
                    </div>
                  </div>
                </div>

                <Button size="lg" className="h-12 w-full rounded-xl text-base font-bold" onClick={startComputerMatch}>
                  Deal cards
                </Button>
              </section>
            )}

            {/* Tab 2: Play with Friends */}
            {activeTab === "friends" && (
              <section className="space-y-5 rounded-2xl border border-border bg-card p-5 shadow-soft md:p-6">
                <div>
                  <h2 className="text-lg font-black text-foreground sm:text-xl">Play with Friends</h2>
                  <p className="mt-1 text-xs text-muted-foreground sm:text-sm">
                    Create a private table and send the 6-character code or WhatsApp link, or join a friend's room below.
                  </p>
                </div>

                <div className="space-y-3 rounded-2xl border border-border bg-secondary/30 p-4">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Create a private room</p>
                  <div className="flex gap-2">
                    {TARGET_SCORE_OPTIONS.map((opt) => (
                      <OptionButton key={opt} isSelected={targetScore === opt} onSelect={() => setTargetScore(opt)}>
                        First to {opt} pts
                      </OptionButton>
                    ))}
                  </div>
                  <Button
                    type="button"
                    disabled={roomBusy}
                    onClick={handleCreateFriendRoom}
                    className="h-11 w-full rounded-xl text-sm font-bold"
                  >
                    {roomBusy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Users className="mr-2 h-4 w-4" />}
                    Create Friend Room
                  </Button>
                </div>

                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void handleJoinFriendRoom();
                  }}
                  className="space-y-2.5 rounded-2xl border border-border bg-background p-4"
                >
                  <label htmlFor="spar-room-code" className="block text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                    Join with a room code
                  </label>
                  <div className="flex gap-2">
                    <Input
                      id="spar-room-code"
                      value={joinCode}
                      onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                      placeholder="e.g. K7M4P2"
                      maxLength={8}
                      className="h-11 rounded-xl font-mono text-base font-bold uppercase tracking-widest"
                    />
                    <Button type="submit" disabled={roomBusy || joinCode.trim().length < 4} className="h-11 rounded-xl px-5 font-bold">
                      {roomBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Join"}
                    </Button>
                  </div>
                </form>
              </section>
            )}

            {/* Tab 3: Play Online */}
            {activeTab === "online" && (
              <section className="space-y-5 rounded-2xl border border-border bg-card p-5 shadow-soft md:p-6">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-black text-foreground sm:text-xl">Play Online</h2>
                    <p className="mt-1 text-xs text-muted-foreground sm:text-sm">
                      Get matched instantly with another online Spar player and compete for ELO rating points.
                    </p>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-bold text-emerald-600 dark:text-emerald-400">
                    <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                    {onlinePlayersCount} Online
                  </span>
                </div>

                <div className="space-y-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Match target</p>
                  <div className="flex gap-2">
                    {TARGET_SCORE_OPTIONS.map((opt) => (
                      <OptionButton key={opt} isSelected={targetScore === opt} onSelect={() => setTargetScore(opt)}>
                        {opt} points
                      </OptionButton>
                    ))}
                  </div>
                </div>

                <Button
                  type="button"
                  size="lg"
                  disabled={roomBusy}
                  onClick={handleFindOnlineMatch}
                  className="h-12 w-full rounded-xl text-base font-bold"
                >
                  {roomBusy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Zap className="mr-2 h-4 w-4" />}
                  Find Opponent Now
                </Button>
              </section>
            )}

            {/* Tab 4: Full Leaderboard */}
            {activeTab === "leaderboard" && (
              <SparLeaderboardCard
                entries={leaderboard}
                myPlayerKey={identity.playerKey}
                loading={leaderboardLoading}
                error={leaderboardError}
                onRefresh={() => void refreshLeaderboard()}
              />
            )}
          </div>

          {/* Right Sidebar on Desktop (Top 5 Leaderboard always handy) */}
          {activeTab !== "leaderboard" && (
            <aside className="min-w-0 space-y-4 xl:sticky xl:top-5">
              <SparLeaderboardCard
                entries={leaderboard}
                myPlayerKey={identity.playerKey}
                loading={leaderboardLoading}
                error={leaderboardError}
                onRefresh={() => void refreshLeaderboard()}
                compact
              />
            </aside>
          )}
        </div>
      )}

      {/* ── Match Over Dialog ── */}
      <Dialog
        open={Boolean(isShowingHandResult && activePerspectiveState?.phase === "matchOver")}
        onOpenChange={(isOpen) => !isOpen && void handleLeaveActiveMatch()}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="text-2xl">
              {activePerspectiveState?.matchWinner === "human"
                ? "🏆 You won the match!"
                : `${opponentLabel} wins this time`}
            </DialogTitle>
            <DialogDescription>
              Final score: {playerName} {activePerspectiveState?.scores.human} · {opponentLabel}{" "}
              {activePerspectiveState?.scores.computer}
              {handResult &&
                ` (last hand won with ${describeCard(handResult.winningCard)}, +${handResult.pointsAwarded})`}
            </DialogDescription>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Your rating: <strong className="text-foreground">{myStats?.rating ?? 1000}</strong> ({myTier.label}) ·{" "}
            {myStats ? `${myStats.wins} won · ${myStats.losses} lost` : `${matchRecord.wins} won · ${matchRecord.losses} lost`}
          </p>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={() => void handleLeaveActiveMatch()}>
              Back to lobby
            </Button>
            <Button
              onClick={() => {
                if (localGameState) startComputerMatch();
                else void handleMultiplayerRematch();
              }}
              className="font-bold"
            >
              Play again
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PublicLayout>
  );
}
