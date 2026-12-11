import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useParams, useSearchParams } from "react-router-dom";
import {
  Bell,
  BellRing,
  BookOpen,
  Bot,
  Check,
  Copy,
  Eye,
  Flame,
  Globe,
  Loader2,
  LogIn,
  MessageSquare,
  Mic,
  MicOff,
  Pencil,
  RotateCcw,
  Share2,
  ShieldCheck,
  Sprout,
  Trophy,
  UserPlus,
  Users,
  Zap,
} from "lucide-react";
import { PublicLayout } from "@/components/PublicLayout";
import { SparTable, type TableDealStage, type TrickFeedback } from "@/components/spar/SparTable";
import { SparPlayingCard } from "@/components/spar/SparPlayingCard";
import { SparLeaderboardCard } from "@/components/spar/SparLeaderboardCard";
import { SparTournamentsPanel } from "@/components/spar/SparTournamentsPanel";
import { SparFriendsPanel } from "@/components/spar/SparFriendsPanel";
import { SparWatchLivePanel } from "@/components/spar/SparWatchLivePanel";
import { SparTableChat } from "@/components/spar/SparTableChat";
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
import { subscribeToPushNotifications } from "@/lib/push";
import { cn } from "@/lib/utils";
import { safeCopyToClipboard, safeLocalStorageGet, safeLocalStorageSet } from "@/lib/safeStorage";
import { chooseComputerCard, type ComputerDifficulty } from "@/lib/spar/sparComputerPlayer";
import {
  applyCardPlay,
  createNewMatch,
  getLedSuit,
  getLegalCards,
  getRankLabel,
  startNextHand,
  SUIT_SYMBOLS,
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
  joinRoomByCode,
  leaveSparRoom,
  markMultiplayerHandDealt,
  recordSparMatchResult,
  reshuffleMultiplayerHand,
  saveLocalPlayerName,
  startMultiplayerNextHand,
  toPlayerPerspective,
  updateSparRoomState,
  upsertSparPlayer,
  type RoomRole,
  type SparLeaderboardEntry,
  type SparRoomRow,
} from "@/lib/spar/sparMultiplayer";
import {
  buildSparInviteUrl,
  createAndSendInvitation,
  DEFAULT_SPAR_LEVELS,
  fetchMyPendingInvitations,
  fetchOpenRoomByHost,
  fetchRoomByCode,
  fetchSparLevels,
  getLevelColorClasses,
  postRoomMessage,
  resolvePlayerLevel,
  respondInvitation,
  sendFriendRequest,
  type SparInvitationRow,
  type SparLevelRow,
  type SparRoomMessageRow,
} from "@/lib/spar/sparSocial";
import { useSparOpenMic } from "@/lib/spar/useSparOpenMic";
import {
  isSparMuted,
  playBonusWinSound,
  playCardSlapSound,
  playDealCardSound,
  playLoseSound,
  playShuffleSound,
  playTrickWinSound,
  playWinSound,
  setSparMuted,
  triggerCardHaptic,
} from "@/lib/spar/sparSounds";

const MATCH_RECORD_STORAGE_KEY = "onegig_spar_match_record";
const COMPUTER_THINKING_DELAY_MS = 700;
const TRICK_FEEDBACK_MS = 900;
const TURN_DURATION_SECONDS = 60;
const TARGET_SCORE_OPTIONS = [5, 10];

type LobbyTab = "computer" | "friends" | "online" | "tournaments" | "watch" | "leaderboard";

interface SparMatchRecord {
  wins: number;
  losses: number;
}

const DIFFICULTY_OPTIONS: {
  id: Exclude<ComputerDifficulty, "normal">;
  label: string;
  desc: string;
  icon: typeof Sprout;
  badgeClass: string;
}[] = [
  {
    id: "easy",
    label: "Easy",
    desc: "Perfect for learning the basics",
    icon: Sprout,
    badgeClass: "bg-emerald-500/15 text-emerald-500",
  },
  {
    id: "medium",
    label: "Medium",
    desc: "For experienced players",
    icon: Zap,
    badgeClass: "bg-amber-500/15 text-amber-500",
  },
  {
    id: "hard",
    label: "Hard",
    desc: "Advanced AI card-counting",
    icon: Flame,
    badgeClass: "bg-rose-500/15 text-rose-500",
  },
];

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
  trickFeedback: TrickFeedback | null,
  opponentLabel: string,
  bottomLabel: string,
  isSpectator: boolean,
): string {
  if (isSpectator) {
    if (trickFeedback) {
      return `${trickFeedback.winner === "human" ? bottomLabel : opponentLabel} won Trick ${trickFeedback.trickNumber}!`;
    }
    if (gameState.phase !== "playing") return "Hand complete";
    return `${gameState.currentTurn === "human" ? bottomLabel : opponentLabel}'s turn to play`;
  }

  if (trickFeedback) {
    return trickFeedback.winner === "human" ? "You win the trick!" : `${opponentLabel} wins the trick.`;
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
          <li>Each player receives 5 cards (dealt 3 then 2), and there are 5 tricks in a hand.</li>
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

function resolveInitialTab(params: URLSearchParams): LobbyTab {
  const t = params.get("tab")?.toLowerCase();
  if (t === "tournaments" || t === "friends" || t === "online" || t === "watch" || t === "leaderboard") return t;
  if (params.get("room") || params.get("invite")) return "friends";
  if (params.get("watch")) return "watch";
  return "computer";
}

export default function SparGamePage() {
  const { user, profile, loading: authLoading } = useAuth();
  const { toast } = useToast();
  const location = useLocation();
  const { code: routeRoomCode } = useParams<{ code?: string }>();
  const [searchParams, setSearchParams] = useSearchParams();

  const identity = useMemo(
    () => getOrCreateSparIdentity(user, profile?.full_name),
    [user, profile?.full_name],
  );

  const [playerName, setPlayerName] = useState(identity.displayName);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState(identity.displayName);

  const [activeTab, setActiveTab] = useState<LobbyTab>(() => resolveInitialTab(searchParams));
  const [difficulty, setDifficulty] = useState<Exclude<ComputerDifficulty, "normal">>("medium");
  const [targetScore, setTargetScore] = useState(TARGET_SCORE_OPTIONS[0]);
  const [muted, setMuted] = useState<boolean>(isSparMuted);
  const [pushEnabled, setPushEnabled] = useState<boolean>(() => {
    if (typeof window === "undefined" || !("Notification" in window)) return false;
    return Notification.permission === "granted";
  });

  // Local vs Computer state
  const [localGameState, setLocalGameState] = useState<SparGameState | null>(null);
  const [trickFeedback, setTrickFeedback] = useState<TrickFeedback | null>(null);
  const [matchRecord, setMatchRecord] = useState<SparMatchRecord>(loadMatchRecord);

  // Shuffle & 3+2 Deal sequence state
  const [dealStage, setDealStage] = useState<TableDealStage>("active");
  const [dealtCardsCount, setDealtCardsCount] = useState(5);
  const [hasShuffled, setHasShuffled] = useState(false);
  const [turnSecondsLeft, setTurnSecondsLeft] = useState(TURN_DURATION_SECONDS);
  const dealTimersRef = useRef<number[]>([]);

  // Multiplayer (Friends, Online, Tournaments) & Spectating state
  const [activeRoom, setActiveRoom] = useState<SparRoomRow | null>(null);
  const [isSpectatingRoom, setIsSpectatingRoom] = useState(false);
  const [spectatorCount, setSpectatorCount] = useState(0);
  const [roomBusy, setRoomBusy] = useState(false);
  const [joinCode, setJoinCode] = useState(() => (searchParams.get("room") || "").toUpperCase());
  const [copiedCode, setCopiedCode] = useState(false);
  const [copiedLink, setCopiedLink] = useState(false);
  const [onlineKeys, setOnlineKeys] = useState<Set<string>>(() => new Set([identity.playerKey]));
  const [pendingInvitations, setPendingInvitations] = useState<SparInvitationRow[]>([]);
  const [joiningFromLink, setJoiningFromLink] = useState<string | null>(null);
  const [inviterBanner, setInviterBanner] = useState<{ key: string; name: string; added?: boolean } | null>(null);
  const [floatingBubble, setFloatingBubble] = useState<{ sender: string; text: string; isReaction?: boolean } | null>(null);
  const [chatUnreadCount, setChatUnreadCount] = useState(0);
  const floatingBubbleTimerRef = useRef<number | null>(null);
  const chatAsideRef = useRef<HTMLElement | null>(null);

  const openMic = useSparOpenMic({
    roomId: user ? activeRoom?.id ?? null : null,
    playerKey: identity.playerKey,
    playerName,
    speakerMuted: muted,
  });

  const handleLatestChatMessage = useCallback((msg: SparRoomMessageRow) => {
    setChatUnreadCount((c) => c + 1);
    const label = msg.kind === "voice" ? "🎙 Sent a voice note" : msg.body || "";
    if (!label) return;
    setFloatingBubble({
      sender: msg.sender_name,
      text: label,
      isReaction: msg.kind === "reaction",
    });
    if (floatingBubbleTimerRef.current) window.clearTimeout(floatingBubbleTimerRef.current);
    floatingBubbleTimerRef.current = window.setTimeout(() => setFloatingBubble(null), 4500);
  }, []);

  const handleFocusTableChat = useCallback(() => {
    setChatUnreadCount(0);
    chatAsideRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    const input = chatAsideRef.current?.querySelector("input");
    if (input instanceof HTMLInputElement) {
      window.setTimeout(() => input.focus(), 250);
    }
  }, []);

  useEffect(() => {
    setChatUnreadCount(0);
  }, [activeRoom?.id]);

  useEffect(() => {
    return () => {
      if (floatingBubbleTimerRef.current) window.clearTimeout(floatingBubbleTimerRef.current);
    };
  }, []);

  // Leaderboard & Win-Based Levels state
  const [leaderboard, setLeaderboard] = useState<SparLeaderboardEntry[]>([]);
  const [sparLevels, setSparLevels] = useState<SparLevelRow[]>(DEFAULT_SPAR_LEVELS);
  const [myStats, setMyStats] = useState<SparLeaderboardEntry | null>(null);
  const [leaderboardLoading, setLeaderboardLoading] = useState(false);
  const [leaderboardError, setLeaderboardError] = useState<string | null>(null);

  const recordedMatchIdRef = useRef<string | null>(null);
  const prevRoomTrickCountRef = useRef<number>(0);
  const autoEnteredLinkRef = useRef<string | null>(null);

  const clearDealTimers = useCallback(() => {
    dealTimersRef.current.forEach((id) => window.clearTimeout(id));
    dealTimersRef.current = [];
  }, []);

  useEffect(() => clearDealTimers, [clearDealTimers]);

  // Run the 3+2 card deal sequence with crisp deal sounds
  const runThreePlusTwoDeal = useCallback(() => {
    clearDealTimers();
    setDealStage("dealing");
    setDealtCardsCount(0);

    playDealCardSound(0.02);
    playDealCardSound(0.11);
    playDealCardSound(0.2);
    const t1 = window.setTimeout(() => setDealtCardsCount(3), 60);

    const t2 = window.setTimeout(() => {
      playDealCardSound(0.02);
      playDealCardSound(0.11);
      setDealtCardsCount(5);
    }, 460);

    const t3 = window.setTimeout(() => {
      setDealStage("active");
      setTurnSecondsLeft(TURN_DURATION_SECONDS);
    }, 900);

    dealTimersRef.current = [t1, t2, t3];
  }, [clearDealTimers]);

  const beginHandPresentation = useCallback(
    (state: SparGameState, isLocalCpu: boolean) => {
      clearDealTimers();

      if (!isLocalCpu) {
        if (state.dealPhase === "awaiting_shuffle") {
          setHasShuffled(false);
          setDealtCardsCount(0);
          setDealStage("readyToDeal");
          return;
        }
        if (state.dealPhase === "shuffled") {
          setHasShuffled(true);
          setDealtCardsCount(0);
          setDealStage("readyToDeal");
          return;
        }
        setHasShuffled(true);
        runThreePlusTwoDeal();
        return;
      }

      setHasShuffled(false);
      if (state.dealer === "human") {
        setDealtCardsCount(0);
        setDealStage("readyToDeal");
        return;
      }

      setDealtCardsCount(0);
      setDealStage("shuffling");
      playShuffleSound();
      const t = window.setTimeout(() => runThreePlusTwoDeal(), 920);
      dealTimersRef.current = [t];
    },
    [clearDealTimers, runThreePlusTwoDeal],
  );

  const syncStageForExistingRoom = useCallback(
    (room: SparRoomRow) => {
      clearDealTimers();
      const phase = room.game_state?.dealPhase;
      if (room.status === "playing" && phase === "awaiting_shuffle") {
        setHasShuffled(false);
        setDealtCardsCount(0);
        setDealStage("readyToDeal");
        return;
      }
      if (room.status === "playing" && phase === "shuffled") {
        setHasShuffled(true);
        setDealtCardsCount(0);
        setDealStage("readyToDeal");
        return;
      }
      setHasShuffled(true);
      setDealtCardsCount(5);
      setDealStage("active");
    },
    [clearDealTimers],
  );

  // Deep-link ?watch=CODE auto-spectate, ?room=CODE (or /play/:code) auto-join, and ?invite=KEY auto-connect
  useEffect(() => {
    const watchCode = (searchParams.get("watch") || "").trim().toUpperCase();
    const roomCode = (searchParams.get("room") || routeRoomCode || "").trim().toUpperCase();
    const inviteKey = (searchParams.get("invite") || "").trim();
    const inviteFromName = (searchParams.get("from") || "").trim().slice(0, 24);

    if (authLoading || !user || activeRoom) return;

    if (watchCode) {
      const token = `watch:${watchCode}`;
      if (autoEnteredLinkRef.current === token) return;
      autoEnteredLinkRef.current = token;
      setJoiningFromLink(`Opening live match ${watchCode}…`);
      void fetchRoomByCode(watchCode)
        .then((room) => {
          if (room) {
            const amParticipant = room.host_key === identity.playerKey || room.guest_key === identity.playerKey;
            setLocalGameState(null);
            setTrickFeedback(null);
            setIsSpectatingRoom(!amParticipant);
            syncStageForExistingRoom(room);
            prevRoomTrickCountRef.current = room.game_state?.completedTricks?.length ?? 0;
            setActiveRoom(room);
          } else {
            toast({ title: "Room not found", description: `Could not find live room ${watchCode}.`, variant: "destructive" });
          }
        })
        .catch(() => {})
        .finally(() => setJoiningFromLink(null));
      return;
    }

    if (roomCode.length >= 4) {
      const token = `room:${roomCode}:${identity.playerKey}`;
      if (autoEnteredLinkRef.current === token) return;
      autoEnteredLinkRef.current = token;
      setJoinCode(roomCode);
      setJoiningFromLink(`Entering room ${roomCode}…`);

      void (async () => {
        try {
          const existing = await fetchRoomByCode(roomCode);
          if (!existing) {
            toast({
              title: "Invite link expired",
              description: `Room ${roomCode} was not found. Create a new room below to play!`,
              variant: "destructive",
            });
            setSearchParams({}, { replace: true });
            return;
          }

          const amParticipant =
            existing.host_key === identity.playerKey || existing.guest_key === identity.playerKey;

          if (amParticipant) {
            setLocalGameState(null);
            setTrickFeedback(null);
            setIsSpectatingRoom(false);
            prevRoomTrickCountRef.current = existing.game_state?.completedTricks?.length ?? 0;
            setActiveRoom(existing);
            syncStageForExistingRoom(existing);
            return;
          }

          if (existing.status === "waiting") {
            recordedMatchIdRef.current = null;
            prevRoomTrickCountRef.current = 0;
            const joined = await joinRoomByCode(roomCode, identity.playerKey, playerName);
            setLocalGameState(null);
            setTrickFeedback(null);
            setIsSpectatingRoom(false);
            setActiveRoom(joined);
            if (joined.status === "playing") beginHandPresentation(joined.game_state, false);
            toast({
              title: `Joined ${joined.host_name}'s table!`,
              description: "Match is live — cards are being dealt now.",
            });
            return;
          }

          if (existing.status === "playing") {
            setLocalGameState(null);
            setTrickFeedback(null);
            setIsSpectatingRoom(true);
            prevRoomTrickCountRef.current = existing.game_state?.completedTricks?.length ?? 0;
            setActiveRoom(existing);
            syncStageForExistingRoom(existing);
            toast({
              title: "Room is full — Watching Live!",
              description: `${existing.host_name} vs ${existing.guest_name || "Opponent"} is already underway.`,
            });
            return;
          }

          toast({
            title: "Match already ended",
            description: `Room ${roomCode} has finished. Create a new room to play a fresh match!`,
          });
          setSearchParams({}, { replace: true });
        } catch (err: any) {
          toast({
            title: "Could not join room",
            description: err?.message || "Try entering the room code manually below.",
            variant: "destructive",
          });
        } finally {
          setJoiningFromLink(null);
        }
      })();
      return;
    }

    if (inviteKey && inviteKey !== identity.playerKey) {
      const token = `invite:${inviteKey}:${identity.playerKey}`;
      if (autoEnteredLinkRef.current === token) return;
      autoEnteredLinkRef.current = token;
      setJoiningFromLink("Connecting to your friend's invite…");

      void (async () => {
        try {
          const [inviterProfile, openRoom] = await Promise.all([
            fetchMySparProfile(inviteKey).catch(() => null),
            fetchOpenRoomByHost(inviteKey).catch(() => null),
          ]);

          const inviterName =
            inviterProfile?.display_name || openRoom?.host_name || inviteFromName || "Your friend";

          // If the inviter is currently waiting at an open table, seat the invited user immediately!
          if (openRoom && openRoom.status === "waiting" && openRoom.host_key !== identity.playerKey) {
            recordedMatchIdRef.current = null;
            prevRoomTrickCountRef.current = 0;
            const joined = await joinRoomByCode(openRoom.code, identity.playerKey, playerName);
            setLocalGameState(null);
            setTrickFeedback(null);
            setIsSpectatingRoom(false);
            setActiveRoom(joined);
            if (joined.status === "playing") beginHandPresentation(joined.game_state, false);
            setSearchParams({ room: joined.code }, { replace: true });
            toast({
              title: `Seated at ${inviterName}'s table!`,
              description: "The game starts now — good luck!",
            });
            return;
          }

          setInviterBanner({ key: inviteKey, name: inviterName });
        } finally {
          setJoiningFromLink(null);
        }
      })();
    }
  }, [activeRoom, authLoading, beginHandPresentation, identity.playerKey, playerName, routeRoomCode, searchParams, setSearchParams, syncStageForExistingRoom, toast, user]);

  const handleInteractiveShuffle = async () => {
    if (dealStage !== "readyToDeal") return;
    clearDealTimers();
    setDealStage("shuffling");
    playShuffleSound();

    if (localGameState) {
      const reshuffled = createNewMatch(localGameState.targetScore, localGameState.handLeader);
      setLocalGameState({
        ...reshuffled,
        scores: { ...localGameState.scores },
        handNumber: localGameState.handNumber,
      });
      const t = window.setTimeout(() => {
        setHasShuffled(true);
        setDealStage("readyToDeal");
      }, 880);
      dealTimersRef.current = [t];
      return;
    }

    if (activeRoom && !isSpectatingRoom) {
      const reshuffled = reshuffleMultiplayerHand(activeRoom.game_state);
      setActiveRoom((prev) => (prev ? { ...prev, game_state: reshuffled } : prev));
      const t = window.setTimeout(() => {
        setHasShuffled(true);
        setDealStage("readyToDeal");
      }, 880);
      dealTimersRef.current = [t];

      try {
        await updateSparRoomState(activeRoom.id, identity.playerKey, reshuffled, "playing");
      } catch (err: any) {
        toast({ title: "Shuffle sync error", description: err?.message, variant: "destructive" });
      }
    }
  };

  const handleInteractiveDeal = async () => {
    if (dealStage !== "readyToDeal" || !hasShuffled) return;
    if (localGameState) {
      runThreePlusTwoDeal();
      return;
    }
    if (activeRoom && !isSpectatingRoom) {
      const dealt = markMultiplayerHandDealt(activeRoom.game_state);
      setActiveRoom((prev) => (prev ? { ...prev, game_state: dealt } : prev));
      runThreePlusTwoDeal();
      try {
        await updateSparRoomState(activeRoom.id, identity.playerKey, dealt, "playing");
      } catch (err: any) {
        toast({ title: "Deal sync error", description: err?.message, variant: "destructive" });
      }
    }
  };

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    setSparMuted(next);
  };

  const handleEnablePush = async () => {
    if (!user?.id) {
      toast({
        title: "Sign in for Push Alerts",
        description: "Sign in to your OneGig account to receive instant tournament & challenge alerts.",
      });
      return;
    }
    const ok = await subscribeToPushNotifications(user.id);
    if (ok) {
      setPushEnabled(true);
      toast({ title: "Push Alerts Enabled! 🔔", description: "You'll be notified for invites & new tournaments." });
    } else {
      toast({
        title: "Notifications blocked",
        description: "Enable notifications in your browser settings to receive alerts.",
        variant: "destructive",
      });
    }
  };

  useEffect(() => {
    setPlayerName(identity.displayName);
    setNameDraft(identity.displayName);
  }, [identity.displayName]);

  const refreshLeaderboard = useCallback(async () => {
    setLeaderboardLoading(true);
    setLeaderboardError(null);
    try {
      const [entries, me, lvls] = await Promise.all([
        fetchSparLeaderboard(25),
        fetchMySparProfile(identity.playerKey),
        fetchSparLevels().catch(() => DEFAULT_SPAR_LEVELS),
      ]);
      setLeaderboard(entries);
      setMyStats(me);
      setSparLevels(lvls);
    } catch (err: any) {
      setLeaderboardError(err?.message || "Could not load leaderboard.");
    } finally {
      setLeaderboardLoading(false);
    }
  }, [identity.playerKey]);

  // Realtime sync whenever Admin updates spar_levels
  useEffect(() => {
    let channel: ReturnType<typeof supabase.channel> | null = null;
    try {
      channel = supabase
        .channel("spar-levels-live")
        .on("postgres_changes", { event: "*", schema: "public", table: "spar_levels" }, () => {
          void fetchSparLevels()
            .then(setSparLevels)
            .catch(() => {});
        })
        .subscribe();
    } catch {
      // Non-blocking
    }
    return () => {
      try {
        if (channel) supabase.removeChannel(channel);
      } catch {
        // Ignore
      }
    };
  }, []);

  const refreshInvitations = useCallback(async () => {
    try {
      const rows = await fetchMyPendingInvitations(identity.playerKey);
      setPendingInvitations(rows);
    } catch {
      // Non-blocking
    }
  }, [identity.playerKey]);

  useEffect(() => {
    void refreshLeaderboard();
    void refreshInvitations();
  }, [refreshInvitations, refreshLeaderboard]);

  // Presence channel for live "Players Online" count + Friend online status dots
  useEffect(() => {
    let channel: ReturnType<typeof supabase.channel> | null = null;
    try {
      channel = supabase.channel("spar-lobby-online", {
        config: { presence: { key: identity.playerKey } },
      });
      channel
        .on("presence", { event: "sync" }, () => {
          const state = channel?.presenceState() ?? {};
          const keys = new Set(Object.keys(state));
          keys.add(identity.playerKey);
          setOnlineKeys(keys);
        })
        .subscribe(async (status) => {
          if (status === "SUBSCRIBED") {
            await channel?.track({ name: playerName, online_at: new Date().toISOString() }).catch(() => {});
          }
        });
    } catch {
      // Ignore if WebSocket is blocked
    }
    return () => {
      try {
        if (channel) supabase.removeChannel(channel);
      } catch {
        // Ignore cleanup errors
      }
    };
  }, [identity.playerKey, playerName]);

  // Realtime incoming invitations listener
  useEffect(() => {
    let channel: ReturnType<typeof supabase.channel> | null = null;
    try {
      channel = supabase
        .channel(`spar-invites-${identity.playerKey}`)
        .on(
          "postgres_changes",
          {
            event: "INSERT",
            schema: "public",
            table: "spar_invitations",
            filter: `invitee_key=eq.${identity.playerKey}`,
          },
          (payload) => {
            const inv = payload?.new as SparInvitationRow | undefined;
            if (inv?.id) {
              setPendingInvitations((prev) => [inv, ...prev.filter((p) => p.id !== inv.id)]);
              toast({
                title: `🃏 ${inv.inviter_name} challenged you to Spar!`,
                description: inv.room_code ? `Room ${inv.room_code} is waiting. Open Friends tab to join.` : "Open Friends tab to respond.",
              });
            }
          },
        )
        .subscribe();
    } catch {
      // Ignore if realtime blocked
    }
    return () => {
      try {
        if (channel) supabase.removeChannel(channel);
      } catch {
        // Ignore cleanup
      }
    };
  }, [identity.playerKey, toast]);

  // Room spectators presence counter
  useEffect(() => {
    if (!activeRoom?.id) {
      setSpectatorCount(0);
      return;
    }
    const roomId = activeRoom.id;
    let channel: ReturnType<typeof supabase.channel> | null = null;
    try {
      channel = supabase.channel(`spar-room-viewers-${roomId}`, {
        config: { presence: { key: identity.playerKey } },
      });
      channel
        .on("presence", { event: "sync" }, () => {
          const state = channel?.presenceState() ?? {};
          let viewers = 0;
          Object.values(state).forEach((entries: any) => {
            if (Array.isArray(entries) && entries.some((e) => e?.role === "spectator")) viewers++;
          });
          setSpectatorCount(viewers);
        })
        .subscribe(async (status) => {
          if (status === "SUBSCRIBED") {
            await channel
              ?.track({
                name: playerName,
                role: isSpectatingRoom ? "spectator" : "player",
              })
              .catch(() => {});
          }
        });
    } catch {
      // Ignore presence failure
    }
    return () => {
      try {
        if (channel) supabase.removeChannel(channel);
      } catch {
        // Ignore cleanup
      }
    };
  }, [activeRoom?.id, identity.playerKey, isSpectatingRoom, playerName]);

  useEffect(() => {
    if (!trickFeedback) return;
    const timer = window.setTimeout(() => setTrickFeedback(null), TRICK_FEEDBACK_MS);
    return () => window.clearTimeout(timer);
  }, [trickFeedback]);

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
      if (!localGameState || dealStage !== "active") return;
      const next = applyCardPlay(localGameState, player, card);
      if (next === localGameState) return;

      playCardSlapSound();
      if (player === "human") triggerCardHaptic(12);

      if (next.completedTricks.length > localGameState.completedTricks.length && next.lastCompletedTrick) {
        setTrickFeedback({
          winner: next.lastCompletedTrick.winner,
          trickNumber: next.lastCompletedTrick.trickNumber,
        });
        if (next.phase === "playing" && next.lastCompletedTrick.winner === "human") {
          playTrickWinSound();
        }
      }
      if (next.phase !== "playing" && next.lastHandResult) {
        if (next.lastHandResult.winner === "human") {
          triggerCardHaptic(24);
          if (next.lastHandResult.pointsAwarded >= 2) playBonusWinSound();
          else playWinSound();
        } else {
          playLoseSound();
        }
      }
      if (next.phase === "matchOver" && next.matchWinner) {
        const opponentRating = difficulty === "hard" ? 1220 : difficulty === "medium" ? 1080 : 920;
        void recordMatchToLeaderboard(
          `cpu-${next.handNumber}-${next.scores.human}-${next.scores.computer}`,
          next.matchWinner === "human",
          opponentRating,
        );
      }
      setLocalGameState(next);
    },
    [dealStage, difficulty, localGameState, recordMatchToLeaderboard],
  );

  useEffect(() => {
    if (
      dealStage !== "active" ||
      !localGameState ||
      localGameState.phase !== "playing" ||
      localGameState.currentTurn !== "computer" ||
      trickFeedback
    ) {
      return;
    }
    const timer = window.setTimeout(
      () => playLocalCard("computer", chooseComputerCard(localGameState, difficulty)),
      COMPUTER_THINKING_DELAY_MS,
    );
    return () => window.clearTimeout(timer);
  }, [dealStage, difficulty, localGameState, playLocalCard, trickFeedback]);

  // ── Multiplayer & Spectator realtime sync ──
  const roomRole: RoomRole | null = useMemo(() => {
    if (!activeRoom || isSpectatingRoom) return null;
    if (activeRoom.host_key === identity.playerKey) return "host";
    if (activeRoom.guest_key === identity.playerKey) return "guest";
    return null;
  }, [activeRoom, identity.playerKey, isSpectatingRoom]);

  const applyIncomingRoomUpdate = useCallback(
    (incoming: SparRoomRow) => {
      setActiveRoom((prev) => {
        const effectiveRole: RoomRole =
          !isSpectatingRoom && incoming.guest_key === identity.playerKey ? "guest" : "host";
        const newTricks = incoming.game_state?.completedTricks?.length ?? 0;
        const justStartedPlaying = prev?.status === "waiting" && incoming.status === "playing";
        const handChanged = prev && incoming.game_state?.handNumber !== prev.game_state?.handNumber;
        const prevDealPhase = prev?.game_state?.dealPhase;
        const nextDealPhase = incoming.game_state?.dealPhase;
        const dealPhaseChanged = Boolean(prev && prevDealPhase !== nextDealPhase);
        const tableCardsIncreased =
          prev && (incoming.game_state?.cardsOnTable?.length ?? 0) > (prev.game_state?.cardsOnTable?.length ?? 0);

        if (justStartedPlaying || handChanged) {
          prevRoomTrickCountRef.current = newTricks;
          setTrickFeedback(null);
          beginHandPresentation(incoming.game_state, false);
        } else if (dealPhaseChanged && nextDealPhase === "shuffled") {
          clearDealTimers();
          setDealtCardsCount(0);
          setDealStage("shuffling");
          playShuffleSound();
          const t = window.setTimeout(() => {
            setHasShuffled(true);
            setDealStage("readyToDeal");
          }, 880);
          dealTimersRef.current = [t];
        } else if (dealPhaseChanged && nextDealPhase === "dealt") {
          setHasShuffled(true);
          runThreePlusTwoDeal();
        } else if (newTricks > prevRoomTrickCountRef.current && incoming.game_state?.lastCompletedTrick) {
          prevRoomTrickCountRef.current = newTricks;
          playCardSlapSound();
          const mappedState = toPlayerPerspective(incoming.game_state, effectiveRole);
          if (mappedState.lastCompletedTrick) {
            setTrickFeedback({
              winner: mappedState.lastCompletedTrick.winner,
              trickNumber: mappedState.lastCompletedTrick.trickNumber,
            });
          }
          if (mappedState.phase !== "playing" && mappedState.lastHandResult && !isSpectatingRoom) {
            if (mappedState.lastHandResult.winner === "human") {
              triggerCardHaptic(24);
              if (mappedState.lastHandResult.pointsAwarded >= 2) playBonusWinSound();
              else playWinSound();
            } else {
              playLoseSound();
            }
          }
        } else if (tableCardsIncreased) {
          playCardSlapSound();
        } else if (newTricks < prevRoomTrickCountRef.current) {
          prevRoomTrickCountRef.current = newTricks;
        }
        return incoming;
      });
    },
    [beginHandPresentation, clearDealTimers, identity.playerKey, isSpectatingRoom, runThreePlusTwoDeal],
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

  useEffect(() => {
    if (!activeRoom || !roomRole || isSpectatingRoom || activeRoom.status !== "finished") return;
    const won = activeRoom.winner_key === identity.playerKey;
    void recordMatchToLeaderboard(`room-${activeRoom.id}-${activeRoom.game_state.handNumber}`, won, 1050);
  }, [activeRoom, identity.playerKey, isSpectatingRoom, recordMatchToLeaderboard, roomRole]);

  const playMultiplayerCard = useCallback(
    async (card: PlayingCard) => {
      if (!activeRoom || !roomRole || isSpectatingRoom || activeRoom.status !== "playing" || dealStage !== "active") {
        return;
      }
      const canonical = activeRoom.game_state;
      const nextCanonical = applyMultiplayerCardPlay(canonical, roomRole, card);
      if (nextCanonical === canonical) return;

      playCardSlapSound();
      triggerCardHaptic(12);

      const newTricks = nextCanonical.completedTricks.length;
      if (newTricks > canonical.completedTricks.length) {
        prevRoomTrickCountRef.current = newTricks;
        const perspective = toPlayerPerspective(nextCanonical, roomRole);
        if (perspective.lastCompletedTrick) {
          setTrickFeedback({
            winner: perspective.lastCompletedTrick.winner,
            trickNumber: perspective.lastCompletedTrick.trickNumber,
          });
          if (perspective.phase === "playing" && perspective.lastCompletedTrick.winner === "human") {
            playTrickWinSound();
          }
        }
        if (perspective.phase !== "playing" && perspective.lastHandResult) {
          if (perspective.lastHandResult.winner === "human") {
            triggerCardHaptic(24);
            if (perspective.lastHandResult.pointsAwarded >= 2) playBonusWinSound();
            else playWinSound();
          } else {
            playLoseSound();
          }
        }
      }

      const nextStatus = nextCanonical.phase === "matchOver" ? "finished" : "playing";
      const winnerKey =
        nextCanonical.phase === "matchOver" && nextCanonical.matchWinner
          ? nextCanonical.matchWinner === "human"
            ? activeRoom.host_key
            : activeRoom.guest_key
          : null;

      setActiveRoom((prev) => (prev ? { ...prev, game_state: nextCanonical, status: nextStatus, winner_key: winnerKey } : prev));

      try {
        const saved = await updateSparRoomState(activeRoom.id, identity.playerKey, nextCanonical, nextStatus, winnerKey);
        setActiveRoom(saved);
      } catch (err: any) {
        toast({ title: "Sync issue", description: err?.message || "Could not send move. Retrying…", variant: "destructive" });
      }
    },
    [activeRoom, dealStage, identity.playerKey, isSpectatingRoom, roomRole, toast],
  );

  // Active display game state
  const isMultiplayerTable = Boolean(activeRoom && (roomRole || isSpectatingRoom) && activeRoom.status !== "waiting");
  const activePerspectiveState: SparGameState | null = useMemo(() => {
    if (localGameState) return localGameState;
    if (activeRoom && activeRoom.status !== "waiting") {
      if (isSpectatingRoom) return activeRoom.game_state;
      if (roomRole) return toPlayerPerspective(activeRoom.game_state, roomRole);
    }
    return null;
  }, [activeRoom, isSpectatingRoom, localGameState, roomRole]);

  // 60s countdown timer
  const turnSignature = activePerspectiveState
    ? `${activePerspectiveState.handNumber}-${activePerspectiveState.completedTricks.length}-${activePerspectiveState.cardsOnTable.length}-${activePerspectiveState.currentTurn}`
    : "";

  useEffect(() => {
    setTurnSecondsLeft(TURN_DURATION_SECONDS);
  }, [turnSignature, dealStage]);

  useEffect(() => {
    if (
      dealStage !== "active" ||
      !activePerspectiveState ||
      activePerspectiveState.phase !== "playing" ||
      trickFeedback ||
      activeRoom?.status === "abandoned"
    ) {
      return;
    }

    const interval = window.setInterval(() => {
      setTurnSecondsLeft((prev) => {
        if (prev <= 1) {
          if (!isSpectatingRoom && activePerspectiveState.currentTurn === "human") {
            const legal = getLegalCards(activePerspectiveState.hands.human, getLedSuit(activePerspectiveState));
            if (legal.length > 0) {
              const autoCard = legal[0];
              if (localGameState) playLocalCard("human", autoCard);
              else void playMultiplayerCard(autoCard);
            }
          }
          return TURN_DURATION_SECONDS;
        }
        return prev - 1;
      });
    }, 1000);

    return () => window.clearInterval(interval);
  }, [activePerspectiveState, activeRoom?.status, dealStage, isSpectatingRoom, localGameState, playLocalCard, playMultiplayerCard, trickFeedback]);

  const handleMultiplayerNextHand = async () => {
    if (!activeRoom || isSpectatingRoom) return;
    const nextCanonical = startMultiplayerNextHand(activeRoom.game_state);
    if (nextCanonical === activeRoom.game_state) return;
    prevRoomTrickCountRef.current = 0;
    setTrickFeedback(null);
    setActiveRoom((prev) => (prev ? { ...prev, game_state: nextCanonical } : prev));
    beginHandPresentation(nextCanonical, false);
    try {
      const saved = await updateSparRoomState(activeRoom.id, identity.playerKey, nextCanonical, "playing");
      setActiveRoom(saved);
    } catch (err: any) {
      toast({ title: "Could not start next hand", description: err?.message, variant: "destructive" });
    }
  };

  const handleMultiplayerRematch = async () => {
    if (!activeRoom || isSpectatingRoom) return;
    const fresh = createInitialMultiplayerState(activeRoom.target_score);
    recordedMatchIdRef.current = null;
    prevRoomTrickCountRef.current = 0;
    setTrickFeedback(null);
    beginHandPresentation(fresh, false);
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
    setTrickFeedback(null);
    setActiveRoom(null);
    setIsSpectatingRoom(false);
    const fresh = createNewMatch(targetScore, "computer");
    setLocalGameState(fresh);
    beginHandPresentation(fresh, true);
  };

  const handleNextLocalHand = () => {
    if (!localGameState) return;
    const nextHand = startNextHand(localGameState);
    setTrickFeedback(null);
    setLocalGameState(nextHand);
    beginHandPresentation(nextHand, true);
  };

  const handleCreateFriendRoom = async () => {
    setRoomBusy(true);
    try {
      recordedMatchIdRef.current = null;
      prevRoomTrickCountRef.current = 0;
      const room = await createFriendRoom(identity.playerKey, playerName, targetScore);
      setLocalGameState(null);
      setTrickFeedback(null);
      setIsSpectatingRoom(false);
      setActiveRoom(room);
      setSearchParams({ room: room.code }, { replace: true });
    } catch (err: any) {
      toast({ title: "Could not create room", description: err?.message || "Please try again.", variant: "destructive" });
    } finally {
      setRoomBusy(false);
    }
  };

  const handleChallengeFriend = async (friendKey: string, friendName: string, sendSms: boolean) => {
    setRoomBusy(true);
    try {
      recordedMatchIdRef.current = null;
      prevRoomTrickCountRef.current = 0;
      const room = await createFriendRoom(identity.playerKey, playerName, targetScore);
      setLocalGameState(null);
      setTrickFeedback(null);
      setIsSpectatingRoom(false);
      setActiveRoom(room);
      setSearchParams({ room: room.code }, { replace: true });

      const notify = await createAndSendInvitation({
        inviterKey: identity.playerKey,
        inviterName: playerName,
        inviteeKey: friendKey,
        roomCode: room.code,
        inviteType: "game_challenge",
        sendSms,
      });

      toast({
        title: `Challenge sent to ${friendName}!`,
        description: `Room ${room.code} is open.${notify.pushSent ? " Push alert sent." : ""}${notify.smsSent ? " SMS sent." : ""}`,
      });
    } catch (err: any) {
      toast({ title: "Could not send challenge", description: err?.message, variant: "destructive" });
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
      setTrickFeedback(null);
      setIsSpectatingRoom(false);
      setActiveRoom(room);
      if (room.status === "playing") beginHandPresentation(room.game_state, false);
      setSearchParams({ room: room.code }, { replace: true });
    } catch (err: any) {
      toast({ title: "Unable to join room", description: err?.message || "Room not found or already full.", variant: "destructive" });
    } finally {
      setRoomBusy(false);
    }
  };

  const handleAcceptInvitationRoom = async (inv: SparInvitationRow) => {
    try {
      await respondInvitation(inv.id, identity.playerKey, "accepted");
      void refreshInvitations();
    } catch {
      // Proceed to join
    }
    if (inv.room_code) {
      await handleJoinFriendRoom(inv.room_code);
    }
  };

  const handleWatchRoom = (room: SparRoomRow) => {
    clearDealTimers();
    setLocalGameState(null);
    setTrickFeedback(null);
    const amParticipant = room.host_key === identity.playerKey || room.guest_key === identity.playerKey;
    setIsSpectatingRoom(!amParticipant);
    syncStageForExistingRoom(room);
    prevRoomTrickCountRef.current = room.game_state?.completedTricks?.length ?? 0;
    setActiveRoom(room);
    setSearchParams({ watch: room.code }, { replace: true });
  };

  const handleJoinTournamentMatch = (room: SparRoomRow) => {
    clearDealTimers();
    setLocalGameState(null);
    setTrickFeedback(null);
    setIsSpectatingRoom(false);
    prevRoomTrickCountRef.current = room.game_state?.completedTricks?.length ?? 0;
    setActiveRoom(room);
    syncStageForExistingRoom(room);
    setSearchParams({ room: room.code }, { replace: true });
  };

  const handleFindOnlineMatch = async () => {
    setRoomBusy(true);
    try {
      recordedMatchIdRef.current = null;
      prevRoomTrickCountRef.current = 0;
      const room = await findOrCreateOnlineRoom(identity.playerKey, playerName, targetScore);
      setLocalGameState(null);
      setTrickFeedback(null);
      setIsSpectatingRoom(false);
      setActiveRoom(room);
      if (room.status === "playing") beginHandPresentation(room.game_state, false);
    } catch (err: any) {
      toast({ title: "Matchmaking failed", description: err?.message || "Please try again.", variant: "destructive" });
    } finally {
      setRoomBusy(false);
    }
  };

  const handleLeaveActiveMatch = async () => {
    const roomToLeave = activeRoom;
    const wasSpectating = isSpectatingRoom;
    clearDealTimers();
    setDealStage("active");
    setTrickFeedback(null);
    setLocalGameState(null);
    setActiveRoom(null);
    setIsSpectatingRoom(false);
    autoEnteredLinkRef.current = null;
    setSearchParams({}, { replace: true });
    if (roomToLeave && !wasSpectating && (roomToLeave.status === "waiting" || roomToLeave.status === "playing")) {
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

  const bottomPlayerLabel = useMemo(() => {
    if (localGameState) return playerName;
    if (activeRoom) {
      if (isSpectatingRoom) return activeRoom.host_name || "Player 1";
      return playerName;
    }
    return playerName;
  }, [activeRoom, isSpectatingRoom, localGameState, playerName]);

  const opponentLabel = useMemo(() => {
    if (localGameState) return "Computer";
    if (activeRoom) {
      if (isSpectatingRoom) return activeRoom.guest_name || "Player 2";
      if (roomRole) {
        return roomRole === "host" ? activeRoom.guest_name || "Opponent" : activeRoom.host_name || "Opponent";
      }
    }
    return "Computer";
  }, [activeRoom, isSpectatingRoom, localGameState, roomRole]);

  const handResult = activePerspectiveState?.lastHandResult ?? null;
  const isShowingHandResult = Boolean(activePerspectiveState && activePerspectiveState.phase !== "playing" && !trickFeedback);
  const myWins = myStats?.wins ?? matchRecord.wins;
  const myLevelInfo = useMemo(() => resolvePlayerLevel(myWins, sparLevels), [myWins, sparLevels]);
  const myLevelStyle = getLevelColorClasses(myLevelInfo.current.badge_color);
  const inviteUrl = activeRoom && typeof window !== "undefined" ? buildSparInviteUrl(window.location.origin, { roomCode: activeRoom.code }) : "";
  const watchUrl = activeRoom && typeof window !== "undefined" ? buildSparInviteUrl(window.location.origin, { watchCode: activeRoom.code }) : "";

  const previewCards: PlayingCard[] = [
    { id: "6-diamonds", suit: "diamonds", rank: 6 },
    { id: "12-hearts", suit: "hearts", rank: 12 },
    { id: "13-hearts", suit: "hearts", rank: 13 },
    { id: "7-clubs", suit: "clubs", rank: 7 },
  ];

  const returnPath = `${location.pathname}${location.search}`;
  const signInUrl = `/auth?redirect=${encodeURIComponent(returnPath)}`;
  const signUpUrl = `/auth?tab=signup&redirect=${encodeURIComponent(returnPath)}`;
  const gateRoomCode = (searchParams.get("room") || routeRoomCode || "").trim().toUpperCase();
  const gateWatchCode = (searchParams.get("watch") || "").trim().toUpperCase();
  const gateInviteFrom = (searchParams.get("from") || "").trim();
  const gateTab = (searchParams.get("tab") || "").toLowerCase();

  return (
    <PublicLayout
      active="play"
      title="Play Spar"
      subtitle="Ghana's classic trick-taking card game — play vs Computer, challenge friends, join tournaments, or watch live."
      topActions={
        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex h-9 items-center gap-1.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3 text-xs font-bold text-emerald-600 dark:text-emerald-400">
            <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
            {onlineKeys.size} Online
          </span>
          {user && !pushEnabled && (
            <Button type="button" variant="outline" size="sm" onClick={() => void handleEnablePush()} className="h-9 gap-1.5 rounded-xl text-xs font-semibold">
              <Bell className="h-3.5 w-3.5 text-amber-500" /> Alerts
            </Button>
          )}
          {user && pushEnabled && (
            <span className="hidden h-9 items-center gap-1 rounded-xl border border-border bg-card px-2.5 text-[11px] font-semibold text-muted-foreground sm:inline-flex">
              <BellRing className="h-3.5 w-3.5 text-emerald-500" /> Alerts On
            </span>
          )}
          <HowToPlayDialog />
        </div>
      }
    >
      {/* ── Sign-In Gate: Users must sign in for verified participation, tournaments, prizes, Open Mic & Friends ── */}
      {authLoading ? (
        <div className="mx-auto flex max-w-md flex-col items-center justify-center gap-3 rounded-2xl border border-border bg-card px-6 py-16 text-center shadow-soft">
          <Loader2 className="h-7 w-7 animate-spin text-primary" />
          <p className="text-sm font-semibold text-muted-foreground">Loading Spar playground…</p>
        </div>
      ) : !user ? (
        <div className="mx-auto w-full max-w-xl pb-24 lg:pb-6">
          <section className="overflow-hidden rounded-3xl border border-border bg-card shadow-xl">
            <div
              className="relative px-5 py-7 text-center text-white sm:px-8"
              style={{
                backgroundImage:
                  "radial-gradient(ellipse at 50% 40%, #2e8b44 0%, #1e6f35 55%, #14532d 100%)",
              }}
            >
              <div className="mx-auto mb-4 flex items-center justify-center -space-x-3">
                {previewCards.map((c, idx) => (
                  <div
                    key={c.id}
                    style={{ transform: `rotate(${(idx - 1.5) * 8}deg)` }}
                    className="drop-shadow-lg"
                  >
                    <SparPlayingCard card={c} size="small" />
                  </div>
                ))}
              </div>

              <span className="inline-flex items-center gap-1.5 rounded-full bg-black/30 px-3 py-1 text-[11px] font-bold text-amber-200">
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-300" />
                OneGig Verified Spar Arena
              </span>

              <h2 className="mt-3 text-xl font-black tracking-tight sm:text-2xl">
                {gateRoomCode
                  ? `Sign in to join Room ${gateRoomCode}`
                  : gateWatchCode
                    ? `Sign in to watch Room ${gateWatchCode} live`
                    : gateInviteFrom
                      ? `${gateInviteFrom} invited you to Play Spar!`
                      : gateTab === "tournaments"
                        ? "Sign in to Enter Spar Tournaments"
                        : "Sign in to Play Spar & Win Prizes"}
              </h2>
              <p className="mx-auto mt-1.5 max-w-md text-xs text-emerald-100/90 sm:text-sm">
                Sign in with your OneGig account so your tournament wins, Cash/Data prizes, ELO rating, Friends, and live Open Mic work seamlessly.
              </p>
            </div>

            <div className="space-y-5 p-5 sm:p-7">
              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                <div className="rounded-2xl border border-border bg-secondary/40 p-3 text-center">
                  <Trophy className="mx-auto h-5 w-5 text-amber-500" />
                  <p className="mt-1.5 text-xs font-bold text-foreground">Cash & Data Prizes</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">Instant wallet credit or bundle delivery</p>
                </div>
                <div className="rounded-2xl border border-border bg-secondary/40 p-3 text-center">
                  <Mic className="mx-auto h-5 w-5 text-emerald-500" />
                  <p className="mt-1.5 text-xs font-bold text-foreground">Live Open Mic & Chat</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">Talk live during matches & spectating</p>
                </div>
                <div className="rounded-2xl border border-border bg-secondary/40 p-3 text-center">
                  <MessageSquare className="mx-auto h-5 w-5 text-primary" />
                  <p className="mt-1.5 text-xs font-bold text-foreground">Friends & Alerts</p>
                  <p className="mt-0.5 text-[11px] text-muted-foreground">Push & SMS alerts for invites & brackets</p>
                </div>
              </div>

              <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <Button asChild size="lg" className="h-12 rounded-xl text-sm font-bold">
                  <Link to={signInUrl}>
                    <LogIn className="mr-2 h-4 w-4" /> Sign In to Play
                  </Link>
                </Button>
                <Button asChild size="lg" variant="outline" className="h-12 rounded-xl text-sm font-bold">
                  <Link to={signUpUrl}>
                    <UserPlus className="mr-2 h-4 w-4" /> Create Free Account
                  </Link>
                </Button>
              </div>
            </div>
          </section>
        </div>
      ) : activeRoom && activeRoom.status === "waiting" ? (
        <div className="mx-auto grid w-full max-w-4xl gap-4 xl:grid-cols-[minmax(0,1fr)_340px]">
          <section className="space-y-5 rounded-2xl border border-border bg-card p-5 text-center shadow-soft sm:p-7">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-primary/10 text-primary">
              {isSpectatingRoom ? (
                <Eye className="h-7 w-7 text-sky-500" />
              ) : activeRoom.mode === "friends" ? (
                <Users className="h-7 w-7" />
              ) : (
                <Loader2 className="h-7 w-7 animate-spin" />
              )}
            </div>

            <div>
              <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                {isSpectatingRoom
                  ? `Watching Live · Room ${activeRoom.code}`
                  : activeRoom.mode === "friends"
                    ? "Private Friend Room"
                    : "Online Matchmaking"}{" "}
                · First to {activeRoom.target_score} pts
              </p>
              <h2 className="mt-1 text-xl font-black text-foreground sm:text-2xl">
                {isSpectatingRoom
                  ? `Waiting for ${activeRoom.host_name}'s opponent…`
                  : activeRoom.mode === "friends"
                    ? "Share this code with your friend"
                    : "Searching for an opponent…"}
              </h2>
              <p className="mt-1.5 text-xs text-muted-foreground sm:text-sm">
                {isSpectatingRoom
                  ? "The live table opens automatically the moment both players are seated. Drop a comment or voice note while you wait!"
                  : activeRoom.mode === "friends"
                    ? "The game starts automatically the moment they join."
                    : "Stay on this page—you'll be seated automatically as soon as another player matches."}
              </p>
            </div>

            {!isSpectatingRoom && activeRoom.mode === "friends" && (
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
              {!isSpectatingRoom && activeRoom.mode === "online" && (
                <Button type="button" variant="outline" size="sm" onClick={startComputerMatch} className="rounded-xl text-xs font-semibold">
                  <Bot className="mr-1.5 h-3.5 w-3.5" /> Play vs Computer instead
                </Button>
              )}
              <Button type="button" variant="ghost" size="sm" onClick={handleLeaveActiveMatch} className="rounded-xl text-xs text-muted-foreground">
                {isSpectatingRoom ? "Back to Lobby" : "Cancel"}
              </Button>
            </div>
          </section>

          <SparTableChat
            roomId={activeRoom.id}
            senderKey={identity.playerKey}
            senderName={playerName}
            openMic={openMic}
            onLatestMessage={handleLatestChatMessage}
          />
        </div>
      ) : activePerspectiveState ? (
        /* ── Active Match Table (vs Computer, Live Multiplayer, or Spectating + Open Mic & Docked Chat) ── */
        <div
          className={cn(
            "mx-auto grid w-full min-w-0 items-stretch gap-3 pb-24 lg:pb-4",
            activeRoom ? "max-w-5xl lg:grid-cols-[minmax(0,1fr)_330px]" : "max-w-2xl",
          )}
        >
          <div className="min-w-0 space-y-2.5">
            {activeRoom && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-card px-3.5 py-2 text-xs shadow-soft">
                <span className="flex items-center gap-2 font-semibold text-foreground">
                  <span className={cn("h-2 w-2 rounded-full", isSpectatingRoom ? "bg-sky-500 animate-pulse" : "bg-emerald-500")} />
                  {isSpectatingRoom
                    ? `Watching Live · ${bottomPlayerLabel} vs ${opponentLabel}`
                    : activeRoom.mode === "friends"
                      ? `Room ${activeRoom.code} · vs ${opponentLabel}`
                      : `Live Match · vs ${opponentLabel}`}
                </span>
                <div className="flex items-center gap-2">
                  {activeRoom.status === "abandoned" && (
                    <span className="rounded-full bg-rose-500/15 px-2.5 py-0.5 font-bold text-rose-500">
                      Opponent left
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      void safeCopyToClipboard(watchUrl);
                      toast({ title: "Spectator link copied!", description: "Share it so friends can watch & comment live." });
                    }}
                    className="inline-flex items-center gap-1 rounded-lg border border-border bg-background px-2 py-1 text-[11px] font-semibold text-muted-foreground hover:text-foreground"
                  >
                    <Eye className="h-3 w-3" /> Share Watch Link
                  </button>
                </div>
              </div>
            )}

            <SparTable
              gameState={activePerspectiveState}
              trickFeedback={trickFeedback}
              statusMessage={buildStatusMessage(
                activePerspectiveState,
                trickFeedback,
                opponentLabel,
                bottomPlayerLabel,
                isSpectatingRoom,
              )}
              onHumanPlay={(card) => {
                if (localGameState) playLocalCard("human", card);
                else void playMultiplayerCard(card);
              }}
              isHumanInputBlocked={isSpectatingRoom || Boolean(trickFeedback) || activeRoom?.status === "abandoned"}
              playerName={bottomPlayerLabel}
              opponentName={opponentLabel}
              isOpponentBot={Boolean(localGameState)}
              dealStage={dealStage}
              dealtCardsCount={dealtCardsCount}
              hasShuffled={hasShuffled}
              canInteractiveDeal={Boolean(!isSpectatingRoom && activePerspectiveState.dealer === "human")}
              onShuffle={() => void handleInteractiveShuffle()}
              onDeal={() => void handleInteractiveDeal()}
              turnSecondsLeft={turnSecondsLeft}
              isMuted={muted}
              onToggleMute={handleToggleMute}
              sessionWins={{ human: matchRecord.wins, opponent: matchRecord.losses }}
              handOverlayResult={
                !isSpectatingRoom && isShowingHandResult && activePerspectiveState.phase === "handOver" ? handResult : null
              }
              onNextHand={
                !isSpectatingRoom
                  ? () => {
                      if (localGameState) handleNextLocalHand();
                      else void handleMultiplayerNextHand();
                    }
                  : undefined
              }
              isSpectator={isSpectatingRoom}
              spectatorCount={spectatorCount}
              liveSpeakerNames={activeRoom ? openMic.liveSpeakers.map((s) => s.playerName) : []}
              floatingBubble={activeRoom ? floatingBubble : null}
              isMicActive={Boolean(activeRoom && openMic.micActive)}
              onToggleOpenMic={activeRoom ? openMic.toggleOpenMic : undefined}
              onFocusChat={activeRoom ? handleFocusTableChat : undefined}
              chatCount={chatUnreadCount}
              footerSlot={
                activeRoom ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 bg-emerald-950/95 px-3 py-2 text-white">
                    {/* Live Open Mic Button directly on the Playground */}
                    <button
                      type="button"
                      disabled={openMic.connecting}
                      onClick={openMic.toggleOpenMic}
                      className={cn(
                        "inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-extrabold transition-all active:scale-95",
                        openMic.micActive
                          ? "bg-emerald-400 text-slate-950 shadow-md ring-2 ring-emerald-300/60"
                          : "bg-white/15 text-white hover:bg-white/25",
                      )}
                    >
                      {openMic.connecting ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : openMic.micActive ? (
                        <Mic className="h-3.5 w-3.5 animate-pulse" />
                      ) : (
                        <MicOff className="h-3.5 w-3.5" />
                      )}
                      <span>{openMic.micActive ? "Mic Live" : "Open Mic"}</span>
                      {openMic.micActive && (
                        <span className="ml-0.5 flex items-end gap-0.5" aria-hidden="true">
                          {[0.25, 0.55, 0.85].map((lvl, idx) => (
                            <span
                              key={idx}
                              className={cn(
                                "w-0.5 rounded-full transition-all duration-100",
                                openMic.micLevel >= lvl * 0.6 ? "bg-slate-950" : "bg-slate-950/30",
                              )}
                              style={{ height: `${5 + idx * 3}px` }}
                            />
                          ))}
                        </span>
                      )}
                    </button>

                    {/* Quick Reactions right around the felt */}
                    <div className="flex items-center gap-0.5">
                      {["🔥", "👏", "😂", "😱", "6️⃣"].map((emoji) => (
                        <button
                          key={emoji}
                          type="button"
                          onClick={() =>
                            void postRoomMessage({
                              roomId: activeRoom.id,
                              senderKey: identity.playerKey,
                              senderName: playerName,
                              kind: "reaction",
                              body: emoji,
                            })
                              .then(handleLatestChatMessage)
                              .catch(() => {})
                          }
                          className="flex h-8 w-8 items-center justify-center rounded-full bg-white/10 text-sm transition-transform hover:bg-white/20 active:scale-90"
                          aria-label={`React ${emoji}`}
                        >
                          {emoji}
                        </button>
                      ))}
                    </div>
                  </div>
                ) : undefined
              }
            />

            <div className="flex justify-center">
              <Button variant="ghost" size="sm" onClick={handleLeaveActiveMatch} className="gap-1.5 text-muted-foreground">
                <RotateCcw className="h-4 w-4" />
                {isSpectatingRoom ? "Stop watching" : isMultiplayerTable ? "Leave match" : "Back to lobby"}
              </Button>
            </div>
          </div>

          {/* Docked Chat Table Wrapped Directly Around the Playground (for Players & Spectators) */}
          {activeRoom && (
            <aside ref={chatAsideRef} className="min-w-0 lg:sticky lg:top-4">
              <SparTableChat
                roomId={activeRoom.id}
                senderKey={identity.playerKey}
                senderName={playerName}
                openMic={openMic}
                onLatestMessage={handleLatestChatMessage}
                className="lg:h-[620px]"
              />
            </aside>
          )}
        </div>
      ) : (
        /* ── Spar Lobby ── */
        <div className="grid w-full min-w-0 grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_320px] xl:gap-5">
          <div className="min-w-0 space-y-4">
            {/* Deep-link loading banner while auto-entering an invite/room link */}
            {joiningFromLink && (
              <div className="flex items-center gap-2.5 rounded-2xl border border-primary/30 bg-primary/10 px-4 py-3 text-xs font-bold text-primary">
                <Loader2 className="h-4 w-4 animate-spin shrink-0" />
                <span>{joiningFromLink}</span>
              </div>
            )}

            {/* Friend / New-User Invite Welcome Banner (?invite=KEY) */}
            {inviterBanner && (
              <section className="space-y-3 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 p-4 shadow-soft">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-extrabold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                      Spar Game Invitation
                    </p>
                    <h2 className="text-base font-black text-foreground">
                      🃏 {inviterBanner.name} invited you to Play Spar!
                    </h2>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Add {inviterBanner.name} as a friend & challenge them, or jump straight onto the playground now.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button
                    type="button"
                    size="sm"
                    disabled={roomBusy}
                    onClick={async () => {
                      try {
                        await sendFriendRequest(identity.playerKey, playerName, inviterBanner.key);
                      } catch {
                        // Already friends or pending
                      }
                      setInviterBanner((prev) => (prev ? { ...prev, added: true } : null));
                      await handleChallengeFriend(inviterBanner.key, inviterBanner.name, false);
                    }}
                    className="h-9 rounded-xl bg-emerald-600 px-3.5 text-xs font-bold text-white hover:bg-emerald-700"
                  >
                    <Users className="mr-1.5 h-3.5 w-3.5" />
                    Add & Challenge {inviterBanner.name}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => {
                      setInviterBanner(null);
                      setSearchParams({}, { replace: true });
                      startComputerMatch();
                    }}
                    className="h-9 rounded-xl text-xs font-bold"
                  >
                    <Bot className="mr-1.5 h-3.5 w-3.5" /> Play vs Computer Now
                  </Button>
                </div>
              </section>
            )}

            {/* Global Incoming Challenge Alert Strip */}
            {pendingInvitations.length > 0 && activeTab !== "friends" && (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs">
                <span className="font-bold text-foreground">
                  🃏 {pendingInvitations[0].inviter_name} challenged you to Spar!
                </span>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="sm"
                    onClick={() => void handleAcceptInvitationRoom(pendingInvitations[0])}
                    className="h-8 rounded-lg bg-emerald-500 px-3 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                  >
                    Accept & Play
                  </Button>
                  <Button type="button" size="sm" variant="outline" onClick={() => setActiveTab("friends")} className="h-8 rounded-lg text-xs">
                    View All ({pendingInvitations.length})
                  </Button>
                </div>
              </div>
            )}

            {/* Player Identity, Win Level & Progress Strip */}
            <section className="space-y-3 rounded-2xl border border-border bg-card px-4 py-3.5 shadow-soft">
              <div className="flex flex-wrap items-center justify-between gap-3">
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
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-sm font-black text-primary">
                      {(playerName[0] || "P").toUpperCase()}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-sm font-bold text-foreground">{playerName}</span>
                        <span
                          className={cn(
                            "inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-extrabold",
                            myLevelStyle.badge,
                          )}
                        >
                          Lv.{myLevelInfo.current.level_number} {myLevelInfo.current.name}
                        </span>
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
                        <span className="font-extrabold tabular-nums text-foreground">
                          {myWins} {myWins === 1 ? "Win" : "Wins"}
                        </span>{" "}
                        ·{" "}
                        <span className="tabular-nums">
                          {myStats ? `${myStats.wins}W–${myStats.losses}L` : `${matchRecord.wins}W–${matchRecord.losses}L`}
                        </span>
                        {myStats && myStats.win_streak >= 2 && (
                          <>
                            {" "}·{" "}
                            <span className="font-bold text-amber-500">🔥 {myStats.win_streak} streak</span>
                          </>
                        )}
                      </p>
                    </div>
                  </div>
                )}

                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-muted-foreground">
                  <Trophy className="h-3.5 w-3.5 text-amber-500" />
                  <span>Win matches to unlock higher challenges</span>
                </div>
              </div>

              {/* Progress to Next Win Level */}
              <div className="space-y-1">
                <div className="flex items-center justify-between text-[11px] font-semibold">
                  <span className="text-muted-foreground">
                    {myLevelInfo.next ? (
                      <>
                        <strong className="text-foreground">{myLevelInfo.winsToNext}</strong> more{" "}
                        {myLevelInfo.winsToNext === 1 ? "win" : "wins"} to unlock{" "}
                        <span className={cn("font-bold", getLevelColorClasses(myLevelInfo.next.badge_color).text)}>
                          Lv.{myLevelInfo.next.level_number} {myLevelInfo.next.name}
                        </span>
                      </>
                    ) : (
                      <span className="font-bold text-amber-500">
                        Max Level Reached · All Challenges Unlocked! 🏆
                      </span>
                    )}
                  </span>
                  <span className="font-mono text-[10px] font-bold tabular-nums text-muted-foreground">
                    {myLevelInfo.next ? `${myWins} / ${myLevelInfo.next.min_wins} wins` : `${myWins} wins`}
                  </span>
                </div>
                <div className="h-2 w-full overflow-hidden rounded-full bg-secondary">
                  <div
                    className={cn("h-full rounded-full transition-all duration-300", myLevelStyle.bar)}
                    style={{ width: `${myLevelInfo.progressPct}%` }}
                  />
                </div>
              </div>
            </section>

            {/* 6 Mode Switcher Tabs */}
            <div className="grid grid-cols-3 gap-1.5 rounded-2xl border border-border bg-card p-1.5 shadow-soft sm:grid-cols-6">
              {[
                { id: "computer" as const, label: "vs CPU", icon: Bot },
                { id: "friends" as const, label: "Friends", icon: Users, badge: pendingInvitations.length },
                { id: "online" as const, label: "Online", icon: Globe },
                { id: "tournaments" as const, label: "Tourneys", icon: Trophy },
                { id: "watch" as const, label: "Watch", icon: Eye },
                { id: "leaderboard" as const, label: "Ranks", icon: Flame },
              ].map(({ id, label, icon: Icon, badge }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setActiveTab(id)}
                  className={cn(
                    "relative flex items-center justify-center gap-1 rounded-xl px-2 py-2.5 text-[11px] font-bold transition-all sm:text-xs",
                    activeTab === id
                      ? "bg-primary text-primary-foreground shadow-soft"
                      : "text-muted-foreground hover:bg-secondary hover:text-foreground",
                  )}
                >
                  <Icon className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{label}</span>
                  {badge ? (
                    <span className="ml-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-rose-500 px-1 text-[9px] font-extrabold text-white">
                      {badge}
                    </span>
                  ) : null}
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
                      Shuffle, deal 3+2, and outplay the AI. Finish trick 5 with a 6 (+3 pts) or 7 (+2 pts) to climb faster.
                    </p>
                  </div>
                </div>

                <div className="space-y-2">
                  <p className="text-[11px] font-bold uppercase tracking-wider text-muted-foreground">Select Difficulty</p>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                    {DIFFICULTY_OPTIONS.map(({ id, label, desc, icon: Icon, badgeClass }) => {
                      const active = difficulty === id;
                      return (
                        <button
                          key={id}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setDifficulty(id)}
                          className={cn(
                            "flex items-center gap-3 rounded-xl border p-3 text-left transition-all sm:flex-col sm:items-start sm:gap-2",
                            active
                              ? "border-primary bg-primary/[0.08] ring-2 ring-primary/30"
                              : "border-border bg-background hover:bg-secondary/50",
                          )}
                        >
                          <span className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-xl", badgeClass)}>
                            <Icon className="h-4 w-4" />
                          </span>
                          <div className="min-w-0">
                            <p className="text-sm font-bold text-foreground">{label}</p>
                            <p className="text-[11px] leading-snug text-muted-foreground">{desc}</p>
                          </div>
                        </button>
                      );
                    })}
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

                <Button size="lg" className="h-12 w-full rounded-xl text-base font-bold" onClick={startComputerMatch}>
                  Start Game
                </Button>
              </section>
            )}

            {/* Tab 2: Friends & Invitations */}
            {activeTab === "friends" && (
              <SparFriendsPanel
                playerKey={identity.playerKey}
                playerName={playerName}
                isSignedIn={Boolean(user)}
                onlineKeys={onlineKeys}
                targetScore={targetScore}
                onTargetScoreChange={setTargetScore}
                pendingInvitations={pendingInvitations}
                onRefreshInvitations={() => void refreshInvitations()}
                onAcceptInvitationRoom={(inv) => void handleAcceptInvitationRoom(inv)}
                onCreatePrivateRoom={() => void handleCreateFriendRoom()}
                onJoinPrivateRoom={(c) => void handleJoinFriendRoom(c)}
                onChallengeFriend={handleChallengeFriend}
                joinCode={joinCode}
                onJoinCodeChange={setJoinCode}
                roomBusy={roomBusy}
              />
            )}

            {/* Tab 3: Play Online */}
            {activeTab === "online" && (
              <section className="space-y-5 rounded-2xl border border-border bg-card p-5 shadow-soft md:p-6">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-lg font-black text-foreground sm:text-xl">Play Online</h2>
                    <p className="mt-1 text-xs text-muted-foreground sm:text-sm">
                      Get matched instantly with another online Spar player, chat with voice notes, and earn ELO rating points.
                    </p>
                  </div>
                  <span className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-emerald-500/15 px-3 py-1 text-xs font-bold text-emerald-600 dark:text-emerald-400">
                    <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
                    {onlineKeys.size} Online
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

            {/* Tab 4: Tournaments & Challenges */}
            {activeTab === "tournaments" && (
              <SparTournamentsPanel
                playerKey={identity.playerKey}
                playerName={playerName}
                playerWins={myWins}
                levels={sparLevels}
                defaultPhone={profile?.phone}
                onJoinMatchRoom={handleJoinTournamentMatch}
                onWatchRoom={handleWatchRoom}
              />
            )}

            {/* Tab 5: Watch Live Games */}
            {activeTab === "watch" && <SparWatchLivePanel onWatchRoom={handleWatchRoom} />}

            {/* Tab 6: Full Leaderboard */}
            {activeTab === "leaderboard" && (
              <SparLeaderboardCard
                entries={leaderboard}
                myPlayerKey={identity.playerKey}
                levels={sparLevels}
                loading={leaderboardLoading}
                error={leaderboardError}
                onRefresh={() => void refreshLeaderboard()}
              />
            )}
          </div>

          {/* Right Sidebar on Desktop */}
          {activeTab !== "leaderboard" && (
            <aside className="min-w-0 space-y-4 xl:sticky xl:top-5">
              <SparLeaderboardCard
                entries={leaderboard}
                myPlayerKey={identity.playerKey}
                levels={sparLevels}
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
        open={Boolean(!isSpectatingRoom && isShowingHandResult && activePerspectiveState?.phase === "matchOver")}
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
            Your Level:{" "}
            <strong className={cn("font-extrabold", myLevelStyle.text)}>
              Lv.{myLevelInfo.current.level_number} {myLevelInfo.current.name}
            </strong>{" "}
            ·{" "}
            {myStats ? `${myStats.wins} won · ${myStats.losses} lost` : `${matchRecord.wins} won · ${matchRecord.losses} lost`}
            {myLevelInfo.next && (
              <span className="ml-1 text-xs">
                ({myLevelInfo.winsToNext} more {myLevelInfo.winsToNext === 1 ? "win" : "wins"} to {myLevelInfo.next.name})
              </span>
            )}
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
