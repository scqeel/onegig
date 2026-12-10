import { useEffect, useState, type CSSProperties } from "react";
import { Bot, RotateCw, Shuffle, Sparkles, User, Volume2, VolumeX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  getCurrentTrickNumber,
  getLedSuit,
  getRankLabel,
  isCardPlayable,
  SUIT_SYMBOLS,
  TRICKS_PER_HAND,
  type CompletedTrick,
  type HandResult,
  type PlayingCard,
  type SparGameState,
} from "@/lib/spar/sparEngine";
import { SparCardBack, SparPlayingCard } from "./SparPlayingCard";

const KENTE_STRIPE =
  "bg-[linear-gradient(90deg,#f59e0b_0_25%,#b91c1c_25%_50%,#15803d_50%_75%,#111827_75%_100%)] bg-[length:48px_100%]";

export type TableDealStage = "readyToDeal" | "shuffling" | "dealing" | "active";

const SUIT_NAMES: Record<string, string> = {
  spades: "Spades",
  hearts: "Hearts",
  diamonds: "Diamonds",
  clubs: "Clubs",
};

const RANK_FULL_NAMES: Record<number, string> = {
  6: "6",
  7: "7",
  8: "8",
  9: "9",
  10: "10",
  11: "Jack",
  12: "Queen",
  13: "King",
  14: "Ace",
};

function formatFullCardName(card: PlayingCard): string {
  return `${RANK_FULL_NAMES[card.rank] ?? getRankLabel(card.rank)} of ${SUIT_NAMES[card.suit] ?? card.suit}`;
}

function TrickProgressDots({
  completedTricks,
  currentTrickNumber,
}: {
  completedTricks: CompletedTrick[];
  currentTrickNumber: number;
}) {
  return (
    <div className="flex items-center gap-1" aria-label={`Trick ${currentTrickNumber} of ${TRICKS_PER_HAND}`}>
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

function CenterDeckStage({
  stage,
  canInteractiveDeal,
  hasShuffled,
  dealerLabel,
  onShuffle,
  onDeal,
}: {
  stage: Exclude<TableDealStage, "active">;
  canInteractiveDeal: boolean;
  hasShuffled: boolean;
  dealerLabel: string;
  onShuffle: () => void;
  onDeal: () => void;
}) {
  const riffleCards = [-36, -24, -12, 12, 24, 36];

  return (
    <div className="relative flex flex-col items-center justify-center gap-4 py-4">
      <div className="relative flex h-[96px] w-[180px] items-center justify-center sm:h-[116px]">
        {stage === "shuffling" ? (
          <>
            {riffleCards.map((offset, idx) => (
              <div
                key={idx}
                className="spar-anim-riffle-fan absolute"
                style={
                  {
                    "--spar-fan-x": `${offset}px`,
                    "--spar-fan-rot": `${offset * 0.16}deg`,
                    animationDelay: `${idx * 45}ms`,
                  } as CSSProperties
                }
              >
                <SparCardBack size="regular" />
              </div>
            ))}
            <div className="spar-anim-shuffle-left absolute">
              <SparCardBack size="regular" />
            </div>
            <div className="spar-anim-shuffle-right absolute">
              <SparCardBack size="regular" />
            </div>
          </>
        ) : (
          <div className="relative">
            {/* Stacked 3D deck layers */}
            <div className="absolute left-1 top-1 opacity-60">
              <SparCardBack size="regular" />
            </div>
            <div className="absolute left-0.5 top-0.5 opacity-85">
              <SparCardBack size="regular" />
            </div>
            <div className="relative">
              <SparCardBack size="regular" />
            </div>
          </div>
        )}
      </div>

      {stage === "readyToDeal" && canInteractiveDeal && (
        <div className="flex items-center justify-center gap-2.5">
          {hasShuffled && (
            <Button
              type="button"
              size="sm"
              onClick={onDeal}
              className="h-9 rounded-full bg-violet-600 px-5 text-xs font-bold text-white shadow-lg hover:bg-violet-500 active:scale-95"
            >
              <Sparkles className="mr-1.5 h-3.5 w-3.5" /> Deal
            </Button>
          )}
          <Button
            type="button"
            size="sm"
            onClick={onShuffle}
            className="h-9 rounded-full bg-emerald-500 px-5 text-xs font-bold text-slate-950 shadow-lg hover:bg-emerald-400 active:scale-95"
          >
            <Shuffle className="mr-1.5 h-3.5 w-3.5" /> Shuffle
          </Button>
          {!hasShuffled && (
            <Button
              type="button"
              size="sm"
              onClick={onDeal}
              className="h-9 rounded-full bg-violet-600 px-5 text-xs font-bold text-white shadow-lg hover:bg-violet-500 active:scale-95"
            >
              Deal
            </Button>
          )}
        </div>
      )}

      {stage === "shuffling" && (
        <p className="rounded-full bg-black/30 px-3.5 py-1 text-xs font-semibold text-white">
          {dealerLabel} shuffling the deck…
        </p>
      )}
      {stage === "dealing" && (
        <p className="rounded-full bg-black/30 px-3.5 py-1 text-xs font-semibold text-white">
          Dealing cards (3 + 2)…
        </p>
      )}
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
  dealStage = "active",
  dealtCardsCount = 5,
  hasShuffled = false,
  canInteractiveDeal = false,
  onShuffle,
  onDeal,
  turnSecondsLeft,
  isMuted = false,
  onToggleMute,
  sessionWins = { human: 0, opponent: 0 },
  handOverlayResult = null,
  onNextHand,
}: {
  gameState: SparGameState;
  trickOnDisplay: CompletedTrick | null;
  statusMessage: string;
  onHumanPlay: (card: PlayingCard) => void;
  isHumanInputBlocked: boolean;
  playerName?: string;
  opponentName?: string;
  isOpponentBot?: boolean;
  dealStage?: TableDealStage;
  dealtCardsCount?: number;
  hasShuffled?: boolean;
  canInteractiveDeal?: boolean;
  onShuffle?: () => void;
  onDeal?: () => void;
  turnSecondsLeft?: number;
  isMuted?: boolean;
  onToggleMute?: () => void;
  sessionWins?: { human: number; opponent: number };
  handOverlayResult?: HandResult | null;
  onNextHand?: () => void;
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

  const completedTrickToShow = trickOnDisplay ?? (gameState.phase !== "playing" ? gameState.lastCompletedTrick : null);
  const currentTrickNumber = completedTrickToShow ? completedTrickToShow.trickNumber : getCurrentTrickNumber(gameState);
  const isFinalTrick = dealStage === "active" && currentTrickNumber === TRICKS_PER_HAND && gameState.phase === "playing";
  const cardsToShowOnTable = completedTrickToShow
    ? [completedTrickToShow.leadCard, completedTrickToShow.followCard]
    : gameState.cardsOnTable;

  const opponentPlayedCard = cardsToShowOnTable.find((c) => c.player === "computer");
  const humanPlayedCard = cardsToShowOnTable.find((c) => c.player === "human");
  const leadPlayedCard = completedTrickToShow ? completedTrickToShow.leadCard : gameState.cardsOnTable[0];

  const isHumanTurn =
    dealStage === "active" &&
    !isHumanInputBlocked &&
    gameState.currentTurn === "human" &&
    gameState.phase === "playing";
  const ledSuit = getLedSuit(gameState);

  const visibleOpponentCards =
    dealStage === "readyToDeal" || dealStage === "shuffling"
      ? []
      : dealStage === "dealing"
        ? gameState.hands.computer.slice(0, dealtCardsCount)
        : gameState.hands.computer;

  const visibleHumanCards =
    dealStage === "readyToDeal" || dealStage === "shuffling"
      ? []
      : dealStage === "dealing"
        ? gameState.hands.human.slice(0, dealtCardsCount)
        : gameState.hands.human;

  const handleBlockedCardClick = () => {
    if (!isHumanTurn || !ledSuit) return;
    setFollowHint(`You must follow ${ledSuit} ${SUIT_SYMBOLS[ledSuit]}`);
  };

  const leadCaption = leadPlayedCard
    ? `${leadPlayedCard.player === "human" ? "You are" : `${opponentName}`} leading with ${formatFullCardName(leadPlayedCard.card)}`
    : null;

  const timerColor =
    turnSecondsLeft !== undefined && turnSecondsLeft <= 10
      ? "text-rose-300"
      : turnSecondsLeft !== undefined && turnSecondsLeft <= 20
        ? "text-amber-300"
        : "text-amber-200";

  return (
    <div className="w-full min-w-0 max-w-full overflow-hidden rounded-2xl border border-emerald-950/50 shadow-xl">
      <div className={cn("h-1.5", KENTE_STRIPE)} />
      <div
        className="relative flex min-h-[500px] flex-col justify-between px-2.5 py-3.5 sm:min-h-[560px] sm:px-6 sm:py-5"
        style={{
          backgroundImage:
            "radial-gradient(ellipse at 50% 48%, #2e8b44 0%, #1e6f35 55%, #14532d 100%)",
        }}
      >
        {/* Top Controls Strip: Hand + Mute (left), Progress (center), 60s Timer (right) */}
        <div className="flex items-center justify-between gap-2 text-[11px] font-semibold text-white/90">
          <div className="flex items-center gap-1.5">
            <span className="rounded-full bg-black/25 px-2.5 py-0.5">Hand {gameState.handNumber}</span>
            {onToggleMute && (
              <button
                type="button"
                onClick={onToggleMute}
                aria-label={isMuted ? "Unmute card sounds" : "Mute card sounds"}
                title={isMuted ? "Unmute card sounds" : "Mute card sounds"}
                className="flex h-6 w-6 items-center justify-center rounded-full bg-black/25 text-white/85 transition-colors hover:bg-black/40 hover:text-white"
              >
                {isMuted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
              </button>
            )}
          </div>

          <TrickProgressDots completedTricks={gameState.completedTricks} currentTrickNumber={currentTrickNumber} />

          <div className="min-w-[44px] text-right">
            {dealStage === "active" && gameState.phase === "playing" && turnSecondsLeft !== undefined && (
              <span className={cn("rounded-full bg-black/30 px-2.5 py-0.5 font-mono text-xs font-extrabold tabular-nums", timerColor)}>
                {turnSecondsLeft}s
              </span>
            )}
          </div>
        </div>

        {/* Opponent Header + Blue Card Backs */}
        <div className="mt-1 flex flex-col items-center gap-2">
          <div className="flex flex-col items-center gap-0.5">
            <div className="relative">
              <div
                className={cn(
                  "flex h-9 w-9 items-center justify-center rounded-full border-2 text-xs font-extrabold shadow-md transition-all",
                  dealStage === "active" && gameState.currentTurn === "computer" && gameState.phase === "playing"
                    ? "border-amber-300 bg-amber-300/20 text-white ring-2 ring-amber-300/50"
                    : "border-white/30 bg-black/25 text-white/90",
                )}
              >
                {isOpponentBot ? <Bot className="h-5 w-5 text-sky-300" /> : <span>{(opponentName[0] || "O").toUpperCase()}</span>}
              </div>
              {gameState.dealer === "computer" && (
                <span
                  title={`${opponentName} dealt (plays last on trick 1)`}
                  className="absolute -right-1.5 -top-1 flex h-4 w-4 items-center justify-center rounded-full bg-amber-400 text-[9px] font-black text-slate-950 shadow"
                >
                  D
                </span>
              )}
            </div>
            <p className="text-xs font-bold text-white drop-shadow-sm">{opponentName}</p>
            <p className="text-[11px] font-semibold tabular-nums text-white/80">
              {gameState.scores.computer} / {gameState.targetScore} pts
            </p>
          </div>

          <div
            className="flex min-h-[64px] items-center justify-center gap-1.5 sm:min-h-[76px] sm:gap-2"
            aria-label={`${opponentName} holds ${gameState.hands.computer.length} cards`}
          >
            {visibleOpponentCards.map((card, idx) => (
              <div
                key={card.id}
                className={cn(dealStage === "dealing" && "spar-anim-deal-top")}
                style={dealStage === "dealing" ? { animationDelay: `${(idx % 3) * 70}ms` } : undefined}
              >
                <SparCardBack size="small" />
              </div>
            ))}
          </div>
        </div>

        {/* Center Felt Arena: Either Shuffle/Deal Deck OR Vertical Played Card Face-Off */}
        <div className="my-2 flex min-h-[190px] flex-col items-center justify-center sm:min-h-[225px]">
          {dealStage !== "active" ? (
            <CenterDeckStage
              stage={dealStage}
              canInteractiveDeal={canInteractiveDeal}
              hasShuffled={hasShuffled}
              dealerLabel={gameState.dealer === "human" ? "You are" : `${opponentName} is`}
              onShuffle={() => onShuffle?.()}
              onDeal={() => onDeal?.()}
            />
          ) : (
            <div className="flex flex-col items-center justify-center gap-2">
              {isFinalTrick && (
                <span className="animate-pulse rounded-full bg-amber-300 px-3 py-0.5 text-[10px] font-black uppercase tracking-wider text-slate-950 shadow">
                  Last trick decides!
                </span>
              )}

              {/* Vertical Face-Off Stack (Opponent Card Above, Your Card Below) */}
              <div className="flex flex-col items-center justify-center gap-2.5 sm:gap-3">
                <div className="flex min-h-[82px] items-center justify-center sm:min-h-[110px]">
                  {opponentPlayedCard && (
                    <div key={`opp-${opponentPlayedCard.card.id}`} className="spar-anim-play-top">
                      <SparPlayingCard
                        card={opponentPlayedCard.card}
                        size="regular"
                        isHighlighted={completedTrickToShow?.winner === "computer"}
                      />
                    </div>
                  )}
                </div>
                <div className="flex min-h-[82px] items-center justify-center sm:min-h-[110px]">
                  {humanPlayedCard && (
                    <div key={`hum-${humanPlayedCard.card.id}`} className="spar-anim-play-bottom">
                      <SparPlayingCard
                        card={humanPlayedCard.card}
                        size="regular"
                        isHighlighted={completedTrickToShow?.winner === "human"}
                      />
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Bottom Section: Turn Banner, Your Hand, Player Badge + Corner Info */}
        <div className="flex flex-col items-center gap-2">
          {dealStage === "active" && (
            <p
              role="status"
              aria-live="polite"
              className={cn(
                "min-h-5 rounded-full px-3 py-0.5 text-center text-xs font-bold tracking-wide transition-colors",
                followHint
                  ? "bg-rose-500 text-white shadow"
                  : isHumanTurn
                    ? "bg-amber-300/95 text-slate-950 shadow"
                    : "bg-black/25 text-white/90",
              )}
            >
              {followHint || statusMessage}
            </p>
          )}

          <div
            className="flex min-h-[88px] w-full items-end justify-center gap-1.5 pt-1 sm:min-h-[116px] sm:gap-2.5"
            aria-label="Your hand"
          >
            {visibleHumanCards.map((card, idx) => {
              const playable = dealStage === "active" && !isHumanInputBlocked && isCardPlayable(gameState, "human", card);
              return (
                <div
                  key={card.id}
                  className={cn(dealStage === "dealing" && "spar-anim-deal-bottom")}
                  style={dealStage === "dealing" ? { animationDelay: `${(idx % 3) * 70}ms` } : undefined}
                >
                  <SparPlayingCard
                    card={card}
                    size="regular"
                    isPlayable={playable}
                    onPlay={onHumanPlay}
                    onBlockedClick={isHumanTurn ? handleBlockedCardClick : undefined}
                  />
                </div>
              );
            })}
          </div>

          {/* Bottom Bar: Mini Wins Table (left), Player Avatar (center), Live Lead Caption (right) */}
          <div className="mt-1 grid w-full grid-cols-[1fr_auto_1fr] items-end gap-2">
            <div className="min-w-0 text-[10px] leading-tight text-white/80 sm:text-[11px]">
              <p className="font-bold text-white/95">Score</p>
              <p className="truncate tabular-nums">
                You: <strong className="text-amber-200">{gameState.scores.human}</strong>
                {sessionWins.human > 0 && <span className="text-white/60"> ({sessionWins.human}W)</span>}
              </p>
              <p className="truncate tabular-nums">
                {opponentName}: <strong className="text-white">{gameState.scores.computer}</strong>
              </p>
            </div>

            <div className="flex flex-col items-center gap-0.5">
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
              <span className="max-w-[110px] truncate text-[11px] font-bold text-white">{playerName}</span>
            </div>

            <div className="min-w-0 text-right text-[10px] leading-tight text-white/85 sm:text-[11px]">
              {leadCaption && <p className="break-words font-semibold text-amber-100">{leadCaption}</p>}
            </div>
          </div>
        </div>

        {/* In-Table Hand Complete Overlay Card (like SparPlay) */}
        {handOverlayResult && gameState.phase === "handOver" && onNextHand && (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px] animate-in fade-in duration-200">
            <div className="w-full max-w-xs rounded-2xl border border-white/15 bg-slate-900/95 p-6 text-center text-white shadow-2xl animate-in zoom-in-95 duration-200">
              <p className="text-lg font-extrabold tracking-tight">Hand {gameState.handNumber} Complete!</p>
              <div
                className={cn(
                  "mx-auto mt-4 flex h-14 w-14 items-center justify-center rounded-full border-2",
                  handOverlayResult.winner === "human"
                    ? "border-amber-300 bg-amber-400/20 text-amber-300"
                    : "border-sky-400 bg-sky-500/20 text-sky-300",
                )}
              >
                {handOverlayResult.winner === "human" ? (
                  <User className="h-7 w-7" />
                ) : isOpponentBot ? (
                  <Bot className="h-7 w-7" />
                ) : (
                  <span className="text-lg font-black">{(opponentName[0] || "O").toUpperCase()}</span>
                )}
              </div>
              <h3 className="mt-3 text-xl font-black text-amber-300">
                {handOverlayResult.winner === "human" ? "You Won!" : `${opponentName} Won!`}
              </h3>
              <p className="mt-1.5 text-xs text-slate-300">
                Final trick: {formatFullCardName(handOverlayResult.winningCard)}
              </p>
              <p className="mt-1 text-sm font-semibold text-slate-200">
                Score: +{handOverlayResult.pointsAwarded} · Total:{" "}
                {handOverlayResult.winner === "human" ? gameState.scores.human : gameState.scores.computer}/
                {gameState.targetScore}
              </p>
              <p className="mt-1 text-[11px] text-slate-400">
                {handOverlayResult.winner === "human" ? "You deal next hand" : `${opponentName} deals next hand`}
              </p>
              <Button
                type="button"
                onClick={onNextHand}
                className="mt-5 h-11 w-full rounded-xl bg-emerald-500 text-sm font-bold text-slate-950 hover:bg-emerald-400"
              >
                <RotateCw className="mr-2 h-4 w-4" /> Play Next Hand
              </Button>
            </div>
          </div>
        )}
      </div>
      <div className={cn("h-1.5", KENTE_STRIPE)} />
    </div>
  );
}
