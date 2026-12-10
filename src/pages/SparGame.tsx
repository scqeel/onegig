import { useEffect, useState } from "react";
import { BookOpen, RotateCcw, Trophy } from "lucide-react";
import { PublicLayout } from "@/components/PublicLayout";
import { SparTable } from "@/components/spar/SparTable";
import { SparPlayingCard } from "@/components/spar/SparPlayingCard";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { safeLocalStorageGet, safeLocalStorageSet } from "@/lib/safeStorage";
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

const MATCH_RECORD_STORAGE_KEY = "onegig_spar_match_record";
const COMPUTER_THINKING_DELAY_MS = 750;
const COMPLETED_TRICK_DISPLAY_MS = 1100;
const TARGET_SCORE_OPTIONS = [5, 10];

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

function buildStatusMessage(gameState: SparGameState, trickOnDisplay: CompletedTrick | null): string {
  if (trickOnDisplay) return trickOnDisplay.winner === "human" ? "You win the trick!" : "Computer wins the trick.";
  if (gameState.phase !== "playing") return "";
  if (gameState.currentTurn === "computer") return "Computer is thinking…";
  const ledSuit = getLedSuit(gameState);
  if (!ledSuit) return "Your lead: play any card.";
  const humanHoldsLedSuit = gameState.hands.human.some((card) => card.suit === ledSuit);
  return humanHoldsLedSuit ? `Follow ${ledSuit} ${SUIT_SYMBOLS[ledSuit]}` : `No ${ledSuit}? Throw any card.`;
}

function HowToPlayDialog() {
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" className="gap-1.5">
          <BookOpen className="h-4 w-4" /> How to play
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>How to play Spar</DialogTitle>
          <DialogDescription>The classic Ghanaian trick-taking card game.</DialogDescription>
        </DialogHeader>
        <ol className="list-decimal space-y-2 pl-5 text-sm text-foreground">
          <li>The deck has 35 cards: 6 up to Ace in every suit, with no Ace of Spades. Ace is high, 6 is low.</li>
          <li>Each player gets 5 cards, and there are 5 tricks in a hand.</li>
          <li>The leader plays any card. You must follow the same suit if you have it. If you don't, throw any card, but it can't win.</li>
          <li>The highest card of the led suit wins the trick, and the winner leads next.</li>
          <li>
            <strong>Only the last trick counts.</strong> Whoever wins trick 5 wins the hand.
          </li>
          <li>
            Points: win the last trick with a <strong>6 for 3 points</strong>, with a <strong>7 for 2 points</strong>, or with any other card for 1 point.
          </li>
          <li>The hand winner leads the next hand. First to the target score wins the match.</li>
        </ol>
        <p className="text-xs text-muted-foreground">Tip: save a 6 or 7 for the end and try to win trick 4 so that you lead the last trick.</p>
      </DialogContent>
    </Dialog>
  );
}

function OptionButton({ isSelected, onSelect, children }: { isSelected: boolean; onSelect: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={isSelected}
      className={cn(
        "flex-1 rounded-xl border px-4 py-3 text-sm font-bold transition-colors",
        isSelected ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background text-foreground hover:bg-muted",
      )}
    >
      {children}
    </button>
  );
}

function MatchSetupPanel({
  difficulty,
  onDifficultyChange,
  targetScore,
  onTargetScoreChange,
  matchRecord,
  onStartMatch,
}: {
  difficulty: ComputerDifficulty;
  onDifficultyChange: (difficulty: ComputerDifficulty) => void;
  targetScore: number;
  onTargetScoreChange: (targetScore: number) => void;
  matchRecord: SparMatchRecord;
  onStartMatch: () => void;
}) {
  const previewCards: PlayingCard[] = [
    { id: "6-hearts", suit: "hearts", rank: 6 },
    { id: "14-diamonds", suit: "diamonds", rank: 14 },
    { id: "7-clubs", suit: "clubs", rank: 7 },
  ];

  return (
    <section className="space-y-5 rounded-2xl border border-border bg-card p-5 shadow-sm md:p-6">
      <div className="flex flex-col items-center gap-4 text-center">
        <div className="flex -space-x-4">
          {previewCards.map((card, cardIndex) => (
            <SparPlayingCard key={card.id} card={card} className={cn(cardIndex === 0 && "-rotate-12", cardIndex === 2 && "rotate-12")} />
          ))}
        </div>
        <div>
          <h2 className="text-2xl font-black text-foreground">Spar</h2>
          <p className="mt-1 text-sm text-muted-foreground">Win the last trick to win the hand. Finish with a 6 or 7 for bonus points.</p>
        </div>
      </div>

      <div className="space-y-2">
        <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Opponent</p>
        <div className="flex gap-2">
          <OptionButton isSelected={difficulty === "easy"} onSelect={() => onDifficultyChange("easy")}>
            Easy
          </OptionButton>
          <OptionButton isSelected={difficulty === "normal"} onSelect={() => onDifficultyChange("normal")}>
            Normal
          </OptionButton>
        </div>
      </div>

      <div className="space-y-2">
        <p className="text-xs font-bold uppercase tracking-wide text-muted-foreground">Play to</p>
        <div className="flex gap-2">
          {TARGET_SCORE_OPTIONS.map((targetScoreOption) => (
            <OptionButton key={targetScoreOption} isSelected={targetScore === targetScoreOption} onSelect={() => onTargetScoreChange(targetScoreOption)}>
              {targetScoreOption} points
            </OptionButton>
          ))}
        </div>
      </div>

      <Button size="lg" className="w-full text-base font-bold" onClick={onStartMatch}>
        Deal cards
      </Button>

      <div className="flex items-center justify-between text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5">
          <Trophy className="h-3.5 w-3.5" /> Record: {matchRecord.wins} won · {matchRecord.losses} lost
        </span>
        <HowToPlayDialog />
      </div>
    </section>
  );
}

export default function SparGamePage() {
  const [difficulty, setDifficulty] = useState<ComputerDifficulty>("normal");
  const [targetScore, setTargetScore] = useState(TARGET_SCORE_OPTIONS[0]);
  const [gameState, setGameState] = useState<SparGameState | null>(null);
  const [trickOnDisplay, setTrickOnDisplay] = useState<CompletedTrick | null>(null);
  const [matchRecord, setMatchRecord] = useState<SparMatchRecord>(loadMatchRecord);

  const playCard = (player: SparPlayer, card: PlayingCard) => {
    if (!gameState) return;
    const nextGameState = applyCardPlay(gameState, player, card);
    if (nextGameState === gameState) return;

    if (nextGameState.completedTricks.length > gameState.completedTricks.length) {
      setTrickOnDisplay(nextGameState.lastCompletedTrick);
    }
    if (nextGameState.phase === "matchOver" && nextGameState.matchWinner) {
      const updatedRecord = {
        wins: matchRecord.wins + (nextGameState.matchWinner === "human" ? 1 : 0),
        losses: matchRecord.losses + (nextGameState.matchWinner === "computer" ? 1 : 0),
      };
      setMatchRecord(updatedRecord);
      safeLocalStorageSet(MATCH_RECORD_STORAGE_KEY, JSON.stringify(updatedRecord));
    }
    setGameState(nextGameState);
  };

  useEffect(() => {
    if (!trickOnDisplay) return;
    const clearTrickTimer = window.setTimeout(() => setTrickOnDisplay(null), COMPLETED_TRICK_DISPLAY_MS);
    return () => window.clearTimeout(clearTrickTimer);
  }, [trickOnDisplay]);

  useEffect(() => {
    if (!gameState || gameState.phase !== "playing" || gameState.currentTurn !== "computer" || trickOnDisplay) return;
    const computerTurnTimer = window.setTimeout(
      () => playCard("computer", chooseComputerCard(gameState, difficulty)),
      COMPUTER_THINKING_DELAY_MS,
    );
    return () => window.clearTimeout(computerTurnTimer);
  }, [gameState, trickOnDisplay, difficulty]);

  const startMatch = () => {
    setTrickOnDisplay(null);
    setGameState(createNewMatch(targetScore, Math.random() < 0.5 ? "human" : "computer"));
  };

  const leaveToSetup = () => {
    setTrickOnDisplay(null);
    setGameState(null);
  };

  const handResult = gameState?.lastHandResult;
  const isShowingHandResult = !!gameState && gameState.phase !== "playing" && !trickOnDisplay;

  return (
    <PublicLayout
      active="play"
      title="Play Spar"
      subtitle="The Ghanaian card game: you against the computer"
      topActions={gameState ? <HowToPlayDialog /> : undefined}
    >
      <div className="mx-auto w-full max-w-2xl space-y-4">
        {!gameState ? (
          <MatchSetupPanel
            difficulty={difficulty}
            onDifficultyChange={setDifficulty}
            targetScore={targetScore}
            onTargetScoreChange={setTargetScore}
            matchRecord={matchRecord}
            onStartMatch={startMatch}
          />
        ) : (
          <>
            <SparTable
              gameState={gameState}
              trickOnDisplay={trickOnDisplay}
              statusMessage={buildStatusMessage(gameState, trickOnDisplay)}
              onHumanPlay={(card) => playCard("human", card)}
              isHumanInputBlocked={!!trickOnDisplay}
            />

            {isShowingHandResult && gameState.phase === "handOver" && handResult && (
              <section
                className={cn(
                  "flex flex-col items-center gap-3 rounded-2xl border p-4 text-center sm:flex-row sm:justify-between sm:text-left",
                  handResult.winner === "human" ? "border-emerald-500/40 bg-emerald-500/10" : "border-rose-500/40 bg-rose-500/10",
                )}
              >
                <div>
                  <p className="text-base font-black text-foreground">
                    {handResult.winner === "human" ? "You win the hand!" : "Computer wins the hand."}
                  </p>
                  <p className="text-sm text-muted-foreground">
                    Last trick won with {describeCard(handResult.winningCard)}: +{handResult.pointsAwarded}{" "}
                    {handResult.pointsAwarded === 1 ? "point" : "points"}
                  </p>
                </div>
                <Button onClick={() => setGameState(startNextHand(gameState))} className="font-bold">
                  Next hand
                </Button>
              </section>
            )}

            <div className="flex justify-center">
              <Button variant="ghost" size="sm" onClick={leaveToSetup} className="gap-1.5 text-muted-foreground">
                <RotateCcw className="h-4 w-4" /> New match
              </Button>
            </div>
          </>
        )}
      </div>

      <Dialog open={isShowingHandResult && gameState?.phase === "matchOver"} onOpenChange={(isOpen) => !isOpen && leaveToSetup()}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle className="text-2xl">{gameState?.matchWinner === "human" ? "🏆 You won the match!" : "Computer wins this time"}</DialogTitle>
            <DialogDescription>
              Final score: You {gameState?.scores.human} · Computer {gameState?.scores.computer}
              {handResult && ` (last hand won with ${describeCard(handResult.winningCard)}, +${handResult.pointsAwarded})`}
            </DialogDescription>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">
            Your record: {matchRecord.wins} won · {matchRecord.losses} lost
          </p>
          <DialogFooter className="gap-2">
            <Button variant="outline" onClick={leaveToSetup}>
              Change settings
            </Button>
            <Button onClick={startMatch} className="font-bold">
              Play again
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </PublicLayout>
  );
}
