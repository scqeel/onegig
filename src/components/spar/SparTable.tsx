import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Bot, Eye, MessageSquare, Mic, MicOff, RotateCw, Shuffle, Sparkles, User, Volume2, VolumeX } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  getCurrentTrickNumber,
  getLedSuit,
  getPlayedPileForPlayer,
  getRankLabel,
  isCardPlayable,
  SUIT_SYMBOLS,
  TRICKS_PER_HAND,
  type CompletedTrick,
  type HandResult,
  type PlayingCard,
  type SparGameState,
  type SparPlayer,
} from "@/lib/spar/sparEngine";
import { SparCardBack, SparPlayingCard } from "./SparPlayingCard";

const KENTE_STRIPE =
  "bg-[linear-gradient(90deg,#f59e0b_0_25%,#b91c1c_25%_50%,#15803d_50%_75%,#111827_75%_100%)] bg-[length:48px_100%]";

export type TableDealStage = "readyToDeal" | "shuffling" | "dealing" | "active";

export interface TrickFeedback {
  winner: SparPlayer;
  trickNumber: number;
}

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

const PILE_TILTS = [-2.2, 1.8, -1.4, 2.0, 0];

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

/**
 * Center 3D Deck for the strict 2-step Shuffle -> Deal flow:
 * 1. Before shuffling: ONLY the "Shuffle" button is shown.
 * 2. Clicking Shuffle runs the split-and-riffle animation + audio.
 * 3. After shuffling: "Deal" appears alongside "Shuffle" (re-shuffle anytime).
 * 4. Clicking Deal deals 3 + 2 batches out of the center deck into fixed 5-card slots.
 */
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
  const riffleCards = [-42, -30, -18, -6, 6, 18, 30, 42];

  return (
    <div className="relative flex flex-col items-center justify-center gap-4 py-3">
      <div className="relative flex h-[96px] w-[200px] items-center justify-center sm:h-[120px]">
        {stage === "shuffling" ? (
          <>
            {riffleCards.map((offset, idx) => (
              <div
                key={idx}
                className="spar-anim-riffle-fan absolute"
                style={
                  {
                    "--spar-fan-x": `${offset}px`,
                    "--spar-fan-rot": `${offset * 0.14}deg`,
                    animationDelay: `${idx * 40}ms`,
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
          <div className={cn("relative transition-opacity duration-300", stage === "dealing" && "opacity-90")}>
            {/* Stacked 3D deck thickness */}
            <div className="absolute left-1.5 top-1.5 opacity-55">
              <SparCardBack size="regular" />
            </div>
            <div className="absolute left-1 top-1 opacity-75">
              <SparCardBack size="regular" />
            </div>
            <div className="absolute left-0.5 top-0.5 opacity-90">
              <SparCardBack size="regular" />
            </div>
            <div className="relative">
              <SparCardBack size="regular" />
            </div>
          </div>
        )}
      </div>

      {stage === "readyToDeal" && canInteractiveDeal && (
        <div className="flex flex-col items-center gap-2">
          <div className="flex items-center justify-center gap-2.5">
            {hasShuffled && (
              <Button
                type="button"
                size="sm"
                onClick={onDeal}
                className="h-9 rounded-full bg-violet-600 px-5 text-xs font-bold text-white shadow-lg transition-transform hover:bg-violet-500 active:scale-95"
              >
                <Sparkles className="mr-1.5 h-3.5 w-3.5" /> Deal
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              onClick={onShuffle}
              className="h-9 rounded-full bg-emerald-500 px-5 text-xs font-bold text-slate-950 shadow-lg transition-transform hover:bg-emerald-400 active:scale-95"
            >
              <Shuffle className="mr-1.5 h-3.5 w-3.5" /> Shuffle
            </Button>
          </div>
          <p className="text-[11px] font-semibold text-white/85">
            {hasShuffled ? "Deck shuffled! Tap Deal to share 5 cards each." : "You are the dealer — tap Shuffle first."}
          </p>
        </div>
      )}

      {stage === "readyToDeal" && !canInteractiveDeal && (
        <p className="rounded-full bg-black/35 px-3.5 py-1 text-xs font-semibold text-amber-100">
          {hasShuffled
            ? `${dealerLabel.replace(/ is$/, "")} shuffled! Waiting for Deal…`
            : `Waiting for ${dealerLabel.replace(/ is$/, "")} to shuffle…`}
        </p>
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

/**
 * Physical stacked pile of every card played by one player during the current hand.
 * Cards NEVER disappear between tricks—new plays land directly on top of the stack.
 */
function PlayedCardPile({
  cards,
  direction,
  highlightTop,
  ariaLabel,
}: {
  cards: PlayingCard[];
  direction: "fromTop" | "fromBottom";
  highlightTop: boolean;
  ariaLabel: string;
}) {
  return (
    <div
      aria-label={ariaLabel}
      data-pile-count={cards.length}
      className="relative flex h-[86px] w-[66px] items-center justify-center min-[390px]:h-[94px] min-[390px]:w-[72px] sm:h-[114px] sm:w-[86px] md:h-[124px] md:w-[92px]"
    >
      {cards.map((card, idx) => {
        const isTop = idx === cards.length - 1;
        const depthOffset = idx * 1.5;
        const tilt = isTop ? 0 : PILE_TILTS[idx % PILE_TILTS.length];
        return (
          <div
            key={card.id}
            style={{
              zIndex: idx + 1,
              transform: `translate(${depthOffset}px, ${-depthOffset * 0.7}px) rotate(${tilt}deg)`,
            }}
            className="absolute inset-0 flex items-center justify-center"
          >
            <div className={cn(isTop && (direction === "fromTop" ? "spar-anim-play-top" : "spar-anim-play-bottom"))}>
              <SparPlayingCard card={card} size="regular" isHighlighted={isTop && highlightTop} />
            </div>
          </div>
        );
      })}
    </div>
  );
}

export function SparTable({
  gameState,
  trickFeedback,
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
  isSpectator = false,
  spectatorCount = 0,
  liveSpeakerNames = [],
  floatingBubble = null,
  isMicActive = false,
  onToggleOpenMic,
  onFocusChat,
  chatCount = 0,
  footerSlot,
}: {
  gameState: SparGameState;
  trickFeedback: TrickFeedback | null;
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
  isSpectator?: boolean;
  spectatorCount?: number;
  liveSpeakerNames?: string[];
  floatingBubble?: { sender: string; text: string; isReaction?: boolean } | null;
  isMicActive?: boolean;
  onToggleOpenMic?: () => void;
  onFocusChat?: () => void;
  chatCount?: number;
  footerSlot?: ReactNode;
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

  const currentTrickNumber = trickFeedback ? trickFeedback.trickNumber : getCurrentTrickNumber(gameState);
  const isFinalTrick = dealStage === "active" && currentTrickNumber === TRICKS_PER_HAND && gameState.phase === "playing";

  // Persistent piles of EVERY card played this hand (never cleared between tricks!)
  const opponentPile = getPlayedPileForPlayer(gameState, "computer");
  const humanPile = getPlayedPileForPlayer(gameState, "human");

  const leadPlayedCard =
    gameState.cardsOnTable[0] ?? (trickFeedback ? gameState.lastCompletedTrick?.leadCard : undefined);

  const isHumanTurn =
    !isSpectator &&
    dealStage === "active" &&
    !isHumanInputBlocked &&
    gameState.currentTurn === "human" &&
    gameState.phase === "playing";
  const ledSuit = getLedSuit(gameState);

  // Fixed 5-slot hands driven by initialHands so played cards leave their slot without shifting remaining cards!
  const opponentSlots = gameState.initialHands?.computer ?? gameState.hands.computer;
  const humanSlots = gameState.initialHands?.human ?? gameState.hands.human;
  const activeOpponentIds = new Set(gameState.hands.computer.map((c) => c.id));
  const activeHumanIds = new Set(gameState.hands.human.map((c) => c.id));

  const showSlots = dealStage === "dealing" || dealStage === "active";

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

  const highlightOpponentTop = Boolean(
    (trickFeedback?.winner === "computer") ||
      (gameState.phase !== "playing" && gameState.lastHandResult?.winner === "computer"),
  );
  const highlightHumanTop = Boolean(
    (trickFeedback?.winner === "human") ||
      (gameState.phase !== "playing" && gameState.lastHandResult?.winner === "human"),
  );

  return (
    <div className="w-full min-w-0 max-w-full overflow-hidden rounded-2xl border border-emerald-950/50 shadow-xl">
      <div className={cn("h-1.5", KENTE_STRIPE)} />
      <div
        className="relative flex min-h-[465px] flex-col justify-between px-2.5 py-3 sm:min-h-[560px] sm:px-6 sm:py-5"
        style={{
          backgroundImage:
            "radial-gradient(ellipse at 50% 48%, #2e8b44 0%, #1e6f35 55%, #14532d 100%)",
        }}
      >
        {/* Top Controls Strip: Hand + Open Mic + Chat + Mute (left), Progress (center), 60s Timer (right) */}
        <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] font-semibold text-white/90">
          <div className="flex items-center gap-1.5">
            <span className="rounded-full bg-black/25 px-2.5 py-0.5">Hand {gameState.handNumber}</span>
            {onToggleOpenMic && (
              <button
                type="button"
                onClick={onToggleOpenMic}
                aria-label={isMicActive ? "Turn off Open Mic" : "Turn on Open Mic"}
                title={isMicActive ? "Open Mic ON — tap to mute" : "Tap to talk live with Open Mic"}
                className={cn(
                  "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-extrabold transition-all active:scale-95",
                  isMicActive
                    ? "bg-emerald-400 text-slate-950 shadow ring-2 ring-emerald-300/60"
                    : "bg-black/30 text-white/90 hover:bg-black/45",
                )}
              >
                {isMicActive ? <Mic className="h-3 w-3 animate-pulse" /> : <MicOff className="h-3 w-3" />}
                <span>{isMicActive ? "Mic Live" : "Mic"}</span>
              </button>
            )}
            {onFocusChat && (
              <button
                type="button"
                onClick={onFocusChat}
                aria-label="Open table chat"
                title="Jump to Table Chat & Voice"
                className="inline-flex items-center gap-1 rounded-full bg-black/30 px-2 py-0.5 text-[10px] font-bold text-white/90 transition-colors hover:bg-black/45"
              >
                <MessageSquare className="h-3 w-3 text-amber-300" />
                <span>Chat{chatCount > 0 ? ` (${chatCount})` : ""}</span>
              </button>
            )}
            {spectatorCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full bg-black/30 px-2 py-0.5 text-[10px] font-bold text-sky-200">
                <Eye className="h-3 w-3" /> {spectatorCount}
              </span>
            )}
            {liveSpeakerNames.length > 0 && (
              <span className="hidden items-center gap-1 rounded-full bg-emerald-400/20 px-2 py-0.5 text-[10px] font-bold text-emerald-200 ring-1 ring-emerald-300/40 sm:inline-flex">
                <Mic className="h-3 w-3 animate-pulse text-emerald-300" />
                <span className="max-w-[90px] truncate">{liveSpeakerNames.join(", ")}</span>
              </span>
            )}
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

        {/* Opponent Header + Fixed 5-Slot Blue Card Backs */}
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
            {showSlots &&
              opponentSlots.map((card, idx) => {
                const isDealt = dealStage === "active" || idx < dealtCardsCount;
                const stillInHand = activeOpponentIds.has(card.id);
                return (
                  <div
                    key={card.id}
                    className={cn(
                      "flex h-[64px] w-[46px] items-center justify-center sm:h-[76px] sm:w-[54px]",
                      dealStage === "dealing" && isDealt && "spar-anim-deal-top",
                    )}
                    style={dealStage === "dealing" && isDealt ? { animationDelay: `${(idx % 3) * 70}ms` } : undefined}
                  >
                    {isDealt && stillInHand && <SparCardBack size="small" />}
                  </div>
                );
              })}
          </div>
        </div>

        {/* Center Felt Arena: Strict Shuffle -> Deal Deck OR Persistent Vertical Card Piles */}
        <div className="my-2 flex min-h-[205px] flex-col items-center justify-center sm:min-h-[245px]">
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
            <div className="relative flex flex-col items-center justify-center gap-2">
              {isFinalTrick && (
                <span className="animate-pulse rounded-full bg-amber-300 px-3 py-0.5 text-[10px] font-black uppercase tracking-wider text-slate-950 shadow">
                  Final Trick · 6 = +3 pts · 7 = +2 pts
                </span>
              )}

              {/* Persistent Vertical Piles: Played cards NEVER disappear between tricks */}
              <div className="flex flex-col items-center justify-center gap-2.5 sm:gap-3">
                <PlayedCardPile
                  cards={opponentPile}
                  direction="fromTop"
                  highlightTop={highlightOpponentTop}
                  ariaLabel={`${opponentName} played cards`}
                />
                <PlayedCardPile
                  cards={humanPile}
                  direction="fromBottom"
                  highlightTop={highlightHumanTop}
                  ariaLabel="Your played cards"
                />
              </div>

              {trickFeedback && (
                <div className="spar-trick-badge-pop pointer-events-none absolute top-1/2 z-20 -translate-y-1/2 rounded-full border border-white/25 bg-slate-950/90 px-3.5 py-1 text-xs font-extrabold text-amber-300 shadow-xl backdrop-blur">
                  {trickFeedback.winner === "human"
                    ? `You took Trick ${trickFeedback.trickNumber}!`
                    : `${opponentName} took Trick ${trickFeedback.trickNumber}`}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Bottom Section: Turn Banner, Fixed 5-Slot Hand, Player Badge + Corner Info */}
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
            {showSlots &&
              humanSlots.map((card, idx) => {
                const isDealt = dealStage === "active" || idx < dealtCardsCount;
                const stillInHand = activeHumanIds.has(card.id);
                const playable =
                  dealStage === "active" &&
                  stillInHand &&
                  !isHumanInputBlocked &&
                  isCardPlayable(gameState, "human", card);
                return (
                  <div
                    key={card.id}
                    className={cn(
                      "flex h-[82px] w-[58px] shrink-0 items-center justify-center min-[390px]:h-[90px] min-[390px]:w-[64px] sm:h-[110px] sm:w-[78px] md:h-[120px] md:w-[86px]",
                      dealStage === "dealing" && isDealt && "spar-anim-deal-bottom",
                    )}
                    style={dealStage === "dealing" && isDealt ? { animationDelay: `${(idx % 3) * 70}ms` } : undefined}
                  >
                    {isDealt && stillInHand && (
                      isSpectator ? (
                        <SparCardBack size="regular" />
                      ) : (
                        <SparPlayingCard
                          card={card}
                          size="regular"
                          isPlayable={playable}
                          onPlay={onHumanPlay}
                          onBlockedClick={isHumanTurn ? handleBlockedCardClick : undefined}
                        />
                      )
                    )}
                  </div>
                );
              })}
          </div>

          {/* Bottom Bar: Mini Wins Table (left), Player Avatar (center), Live Lead Caption (right) */}
          <div className="mt-1 grid w-full grid-cols-[1fr_auto_1fr] items-end gap-2">
            <div className="min-w-0 text-[10px] leading-tight text-white/80 sm:text-[11px]">
              <p className="font-bold text-white/95">Score</p>
              <p className="truncate tabular-nums">
                {isSpectator ? playerName : "You"}: <strong className="text-amber-200">{gameState.scores.human}</strong>
                {!isSpectator && sessionWins.human > 0 && <span className="text-white/60"> ({sessionWins.human}W)</span>}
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

        {/* Floating Live Chat / Reaction Bubble directly on the playground felt */}
        {floatingBubble && (
          <div className="pointer-events-none absolute left-3 top-12 z-20 max-w-[78%] animate-in fade-in slide-in-from-bottom-2 duration-200">
            <div className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/55 px-3 py-1 text-[11px] text-white shadow-lg backdrop-blur-sm">
              <span className="font-bold text-amber-300">{floatingBubble.sender}:</span>
              <span className={cn("truncate", floatingBubble.isReaction ? "text-base leading-none" : "font-medium")}>
                {floatingBubble.text}
              </span>
            </div>
          </div>
        )}

        {/* In-Table Hand Complete Overlay Card */}
        {handOverlayResult && gameState.phase === "handOver" && onNextHand && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-black/45 p-4 backdrop-blur-[2px] animate-in fade-in duration-200">
            <div className="w-full max-w-xs rounded-2xl border border-white/15 bg-slate-900/95 p-6 text-center text-white shadow-2xl animate-in zoom-in-95 duration-200">
              <p className="text-lg font-extrabold tracking-tight">Hand {gameState.handNumber} Complete!</p>

              <div className="mt-4 flex items-center justify-center gap-3">
                <SparPlayingCard card={handOverlayResult.winningCard} size="small" isHighlighted />
                <div className="text-left">
                  <h3 className="text-xl font-black text-amber-300">
                    {handOverlayResult.winner === "human" ? "You Won!" : `${opponentName} Won!`}
                  </h3>
                  <span
                    className={cn(
                      "mt-1 inline-block rounded-full px-2.5 py-0.5 text-[11px] font-extrabold",
                      handOverlayResult.pointsAwarded >= 2
                        ? "bg-amber-400 text-slate-950"
                        : "bg-emerald-500/20 text-emerald-300",
                    )}
                  >
                    +{handOverlayResult.pointsAwarded}{" "}
                    {handOverlayResult.pointsAwarded === 3
                      ? "PTS · SIX BONUS!"
                      : handOverlayResult.pointsAwarded === 2
                        ? "PTS · SEVEN BONUS!"
                        : "POINT"}
                  </span>
                </div>
              </div>

              <p className="mt-3 text-xs text-slate-300">
                Final trick: {formatFullCardName(handOverlayResult.winningCard)}
              </p>
              <p className="mt-1 text-sm font-semibold text-slate-200">
                Total Score:{" "}
                {handOverlayResult.winner === "human" ? gameState.scores.human : gameState.scores.computer} /{" "}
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
      {footerSlot}
    </div>
  );
}
