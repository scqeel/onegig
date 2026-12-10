import { useEffect, useState } from "react";
import { Bot, User } from "lucide-react";
import { cn } from "@/lib/utils";
import {
  getCurrentTrickNumber,
  getLedSuit,
  isCardPlayable,
  SUIT_SYMBOLS,
  TRICKS_PER_HAND,
  type CompletedTrick,
  type PlayingCard,
  type SparGameState,
} from "@/lib/spar/sparEngine";
import { SparCardBack, SparPlayingCard } from "./SparPlayingCard";

const KENTE_STRIPE =
  "bg-[linear-gradient(90deg,#f59e0b_0_25%,#b91c1c_25%_50%,#15803d_50%_75%,#111827_75%_100%)] bg-[length:48px_100%]";

function TrickProgressDots({
  completedTricks,
  currentTrickNumber,
}: {
  completedTricks: CompletedTrick[];
  currentTrickNumber: number;
}) {
  return (
    <div className="flex items-center gap-1.5" aria-label={`Trick ${currentTrickNumber} of ${TRICKS_PER_HAND}`}>
      {Array.from({ length: TRICKS_PER_HAND }, (_, trickIndex) => {
        const completedTrick = completedTricks[trickIndex];
        const isFinalTrickDot = trickIndex === TRICKS_PER_HAND - 1;
        return (
          <span
            key={trickIndex}
            className={cn(
              "h-2 rounded-full transition-all",
              isFinalTrickDot ? "w-4" : "w-2",
              completedTrick
                ? completedTrick.winner === "human"
                  ? "bg-emerald-300"
                  : "bg-rose-400"
                : trickIndex + 1 === currentTrickNumber
                  ? "bg-amber-300"
                  : "bg-white/25",
            )}
          />
        );
      })}
    </div>
  );
}

function PlayerBadge({
  name,
  score,
  targetScore,
  isTurn,
  isDealer,
  isBot = false,
}: {
  name: string;
  score: number;
  targetScore: number;
  isTurn: boolean;
  isDealer: boolean;
  isBot?: boolean;
}) {
  const initial = (name.trim()[0] || "P").toUpperCase();
  return (
    <div className="flex flex-col items-center gap-1">
      <div className="relative flex items-center gap-2">
        <div
          className={cn(
            "flex h-9 w-9 items-center justify-center rounded-full border-2 text-xs font-extrabold shadow-md transition-all",
            isTurn
              ? "border-amber-300 bg-amber-300/20 text-white ring-2 ring-amber-300/50"
              : "border-white/30 bg-black/25 text-white/90",
          )}
        >
          {isBot ? <Bot className="h-5 w-5 text-sky-300" /> : <span>{initial}</span>}
        </div>
        {isDealer && (
          <span
            title="Dealer (plays last on trick 1)"
            className="absolute -right-1.5 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-amber-400 text-[9px] font-black text-slate-950 shadow"
          >
            D
          </span>
        )}
      </div>
      <div className="flex items-center gap-1.5 text-center">
        <span className="max-w-[140px] truncate text-xs font-bold text-white drop-shadow-sm">{name}</span>
        <span
          className={cn(
            "rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums",
            isTurn ? "bg-amber-300 text-slate-950" : "bg-black/30 text-white/90",
          )}
        >
          {score}/{targetScore} pts
        </span>
      </div>
    </div>
  );
}

export function SparTable({
  gameState,
  trickOnDisplay,
  statusMessage,
  onHumanPlay,
  isHumanInputBlocked,
  playerName = "You",
  opponentName = "Computer",
  isOpponentBot = true,
}: {
  gameState: SparGameState;
  trickOnDisplay: CompletedTrick | null;
  statusMessage: string;
  onHumanPlay: (card: PlayingCard) => void;
  isHumanInputBlocked: boolean;
  playerName?: string;
  opponentName?: string;
  isOpponentBot?: boolean;
}) {
  const [followHint, setFollowHint] = useState<string | null>(null);

  useEffect(() => {
    setFollowHint(null);
  }, [gameState.currentTurn, gameState.cardsOnTable.length, gameState.handNumber]);

  useEffect(() => {
    if (!followHint) return;
    const t = window.setTimeout(() => setFollowHint(null), 1800);
    return () => window.clearTimeout(t);
  }, [followHint]);

  // Once the hand is over, the deciding last trick stays on the table.
  const completedTrickToShow = trickOnDisplay ?? (gameState.phase !== "playing" ? gameState.lastCompletedTrick : null);
  const currentTrickNumber = completedTrickToShow ? completedTrickToShow.trickNumber : getCurrentTrickNumber(gameState);
  const isFinalTrick = currentTrickNumber === TRICKS_PER_HAND && gameState.phase === "playing";
  const cardsToShowOnTable = completedTrickToShow
    ? [completedTrickToShow.leadCard, completedTrickToShow.followCard]
    : gameState.cardsOnTable;

  const isHumanTurn = !isHumanInputBlocked && gameState.currentTurn === "human" && gameState.phase === "playing";
  const ledSuit = getLedSuit(gameState);

  const handleBlockedCardClick = () => {
    if (!isHumanTurn || !ledSuit) return;
    setFollowHint(`You must follow ${ledSuit} ${SUIT_SYMBOLS[ledSuit]}`);
  };

  return (
    <div className="w-full min-w-0 max-w-full overflow-hidden rounded-2xl border border-emerald-950/50 shadow-xl">
      <div className={cn("h-1.5", KENTE_STRIPE)} />
      <div
        className="relative flex min-h-[430px] flex-col justify-between px-2.5 py-4 sm:min-h-[500px] sm:px-6 sm:py-5"
        style={{
          backgroundImage:
            "radial-gradient(ellipse at 50% 45%, #2f8f46 0%, #1e6f35 55%, #14532d 100%)",
        }}
      >
        {/* Subtle top bar: Hand & Trick progress */}
        <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-white/80">
          <span className="rounded-full bg-black/25 px-2.5 py-0.5">Hand {gameState.handNumber}</span>
          <TrickProgressDots completedTricks={gameState.completedTricks} currentTrickNumber={currentTrickNumber} />
        </div>

        {/* Opponent header + blue Bicycle card backs */}
        <div className="mt-2 flex flex-col items-center gap-2.5">
          <PlayerBadge
            name={opponentName}
            score={gameState.scores.computer}
            targetScore={gameState.targetScore}
            isTurn={gameState.currentTurn === "computer" && gameState.phase === "playing"}
            isDealer={gameState.dealer === "computer"}
            isBot={isOpponentBot}
          />
          <div
            className="flex min-h-[64px] items-center justify-center gap-1.5 sm:min-h-[76px] sm:gap-2"
            aria-label={`${opponentName} holds ${gameState.hands.computer.length} cards`}
          >
            {gameState.hands.computer.map((card) => (
              <SparCardBack key={card.id} size="small" />
            ))}
          </div>
        </div>

        {/* Center felt play arena */}
        <div className="my-5 flex min-h-[118px] flex-col items-center justify-center gap-2.5 sm:my-6 sm:min-h-[140px]">
          {isFinalTrick && (
            <span className="animate-pulse rounded-full bg-amber-300 px-3 py-0.5 text-[11px] font-black uppercase tracking-wider text-slate-950 shadow">
              Last trick decides!
            </span>
          )}

          <div className="flex min-h-[96px] items-center justify-center gap-4 sm:min-h-[116px] sm:gap-7">
            {cardsToShowOnTable.map((playedCard) => {
              const isWinner = completedTrickToShow?.winner === playedCard.player;
              return (
                <div key={`${playedCard.player}-${playedCard.card.id}`} className="flex flex-col items-center gap-1">
                  <SparPlayingCard
                    card={playedCard.card}
                    size="regular"
                    isHighlighted={isWinner}
                    className="animate-in fade-in zoom-in-95 duration-200"
                  />
                  <span className="text-[10px] font-semibold text-white/75">
                    {playedCard.player === "human" ? playerName : opponentName}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Turn banner + Your hand + Player badge */}
        <div className="flex flex-col items-center gap-2.5">
          <p
            role="status"
            aria-live="polite"
            className={cn(
              "min-h-6 rounded-full px-3.5 py-1 text-center text-xs font-bold tracking-wide transition-colors sm:text-sm",
              followHint
                ? "bg-rose-500 text-white shadow"
                : isHumanTurn
                  ? "bg-amber-300/95 text-slate-950 shadow"
                  : "bg-black/25 text-white/95",
            )}
          >
            {followHint || statusMessage}
          </p>

          <div
            className="flex min-h-[90px] w-full items-end justify-center gap-1.5 pt-2 sm:min-h-[116px] sm:gap-2.5"
            aria-label="Your hand"
          >
            {gameState.hands.human.map((card) => {
              const playable = !isHumanInputBlocked && isCardPlayable(gameState, "human", card);
              return (
                <SparPlayingCard
                  key={card.id}
                  card={card}
                  size="regular"
                  isPlayable={playable}
                  onPlay={onHumanPlay}
                  onBlockedClick={isHumanTurn ? handleBlockedCardClick : undefined}
                />
              );
            })}
          </div>

          <div className="mt-1 flex items-center gap-2">
            <div className="relative flex h-8 w-8 items-center justify-center rounded-full border-2 border-amber-300/80 bg-black/30 text-white shadow">
              <User className="h-4 w-4 text-amber-200" />
              {gameState.dealer === "human" && (
                <span
                  title="You dealt (play last on trick 1)"
                  className="absolute -right-1.5 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-amber-400 text-[9px] font-black text-slate-950 shadow"
                >
                  D
                </span>
              )}
            </div>
            <span className="max-w-[140px] truncate text-xs font-bold text-white">{playerName}</span>
            <span className="rounded-full bg-black/30 px-2 py-0.5 text-[11px] font-bold tabular-nums text-amber-200">
              {gameState.scores.human}/{gameState.targetScore} pts
            </span>
          </div>
        </div>
      </div>
      <div className={cn("h-1.5", KENTE_STRIPE)} />
    </div>
  );
}
