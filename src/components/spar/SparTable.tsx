import { cn } from "@/lib/utils";
import {
  getCurrentTrickNumber,
  isCardPlayable,
  TRICKS_PER_HAND,
  type CompletedTrick,
  type PlayedCard,
  type PlayingCard,
  type SparGameState,
} from "@/lib/spar/sparEngine";
import { SparCardBack, SparPlayingCard } from "./SparPlayingCard";

const KENTE_STRIPE = "bg-[linear-gradient(90deg,#f59e0b_0_25%,#b91c1c_25%_50%,#15803d_50%_75%,#111827_75%_100%)] bg-[length:48px_100%]";

function ScorePill({ label, score, targetScore, isActive }: { label: string; score: number; targetScore: number; isActive: boolean }) {
  return (
    <div
      className={cn(
        "flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-bold transition-colors",
        isActive ? "border-amber-300 bg-amber-300 text-slate-900" : "border-white/25 bg-black/25 text-white",
      )}
    >
      <span>{label}</span>
      <span className="tabular-nums">
        {score}/{targetScore}
      </span>
    </div>
  );
}

function TrickProgressDots({ completedTricks, currentTrickNumber }: { completedTricks: CompletedTrick[]; currentTrickNumber: number }) {
  return (
    <div className="flex items-center gap-1.5" aria-label={`Trick ${currentTrickNumber} of ${TRICKS_PER_HAND}`}>
      {Array.from({ length: TRICKS_PER_HAND }, (_, trickIndex) => {
        const completedTrick = completedTricks[trickIndex];
        const isFinalTrickDot = trickIndex === TRICKS_PER_HAND - 1;
        return (
          <span
            key={trickIndex}
            className={cn(
              "h-2.5 rounded-full transition-all",
              isFinalTrickDot ? "w-5" : "w-2.5",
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

function TableCardSlot({ playedCard, label, isWinner }: { playedCard?: PlayedCard; label: string; isWinner: boolean }) {
  return (
    <div className="flex flex-col items-center gap-1.5">
      <div className="flex h-24 w-16 items-center justify-center rounded-lg border-2 border-dashed border-white/20 sm:h-28 sm:w-20">
        {playedCard && <SparPlayingCard card={playedCard.card} isHighlighted={isWinner} className="animate-in fade-in zoom-in-95" />}
      </div>
      <span className="text-[11px] font-semibold uppercase tracking-wide text-white/60">{label}</span>
    </div>
  );
}

export function SparTable({
  gameState,
  trickOnDisplay,
  statusMessage,
  onHumanPlay,
  isHumanInputBlocked,
}: {
  gameState: SparGameState;
  trickOnDisplay: CompletedTrick | null;
  statusMessage: string;
  onHumanPlay: (card: PlayingCard) => void;
  isHumanInputBlocked: boolean;
}) {
  // Once the hand is over, the deciding last trick stays on the table.
  const completedTrickToShow = trickOnDisplay ?? (gameState.phase !== "playing" ? gameState.lastCompletedTrick : null);
  const currentTrickNumber = completedTrickToShow ? completedTrickToShow.trickNumber : getCurrentTrickNumber(gameState);
  const isFinalTrick = currentTrickNumber === TRICKS_PER_HAND && gameState.phase === "playing";
  const cardsToShowOnTable = completedTrickToShow
    ? [completedTrickToShow.leadCard, completedTrickToShow.followCard]
    : gameState.cardsOnTable;
  const computerTableCard = cardsToShowOnTable.find((playedCard) => playedCard.player === "computer");
  const humanTableCard = cardsToShowOnTable.find((playedCard) => playedCard.player === "human");

  return (
    <div className="overflow-hidden rounded-2xl border border-emerald-950/40 shadow-xl">
      <div className={cn("h-1.5", KENTE_STRIPE)} />
      <div className="relative bg-[radial-gradient(ellipse_at_center,#16a34a_0%,#166534_55%,#14532d_100%)] px-3 py-4 sm:px-6 sm:py-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap gap-2">
            <ScorePill label="You" score={gameState.scores.human} targetScore={gameState.targetScore} isActive={gameState.currentTurn === "human" && gameState.phase === "playing"} />
            <ScorePill label="Computer" score={gameState.scores.computer} targetScore={gameState.targetScore} isActive={gameState.currentTurn === "computer" && gameState.phase === "playing"} />
          </div>
          <div className="flex items-center gap-2 text-xs font-semibold text-white/80">
            <span>Hand {gameState.handNumber}</span>
            <TrickProgressDots completedTricks={gameState.completedTricks} currentTrickNumber={currentTrickNumber} />
          </div>
        </div>

        <div className="mt-5 flex justify-center -space-x-6 sm:-space-x-4" aria-label={`Computer holds ${gameState.hands.computer.length} cards`}>
          {gameState.hands.computer.map((card) => (
            <SparCardBack key={card.id} size="small" />
          ))}
          {gameState.hands.computer.length === 0 && <div className="h-16" />}
        </div>

        <div className="my-5 flex flex-col items-center gap-3">
          {isFinalTrick && (
            <span className="animate-pulse rounded-full bg-amber-300 px-3 py-1 text-xs font-black uppercase tracking-wider text-slate-900">
              Last trick decides!
            </span>
          )}
          <div className="flex items-end gap-6 sm:gap-10">
            <TableCardSlot playedCard={computerTableCard} label="Computer" isWinner={completedTrickToShow?.winner === "computer"} />
            <TableCardSlot playedCard={humanTableCard} label="You" isWinner={completedTrickToShow?.winner === "human"} />
          </div>
          <p className="min-h-5 text-center text-sm font-semibold text-white" role="status" aria-live="polite">
            {statusMessage}
          </p>
        </div>

        <div className="flex justify-center -space-x-3 pb-2 pt-3 sm:space-x-2" aria-label="Your hand">
          {gameState.hands.human.map((card) => {
            const isPlayable = !isHumanInputBlocked && isCardPlayable(gameState, "human", card);
            const isHumanTurn = !isHumanInputBlocked && gameState.currentTurn === "human" && gameState.phase === "playing";
            return (
              <SparPlayingCard key={card.id} card={card} isPlayable={isPlayable} isDimmed={isHumanTurn && !isPlayable} onPlay={onHumanPlay} />
            );
          })}
        </div>
      </div>
      <div className={cn("h-1.5", KENTE_STRIPE)} />
    </div>
  );
}
