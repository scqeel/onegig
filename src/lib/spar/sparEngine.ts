export type CardSuit = "spades" | "hearts" | "diamonds" | "clubs";
export type CardRank = 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13 | 14;
export type SparPlayer = "human" | "computer";
export type SparPhase = "playing" | "handOver" | "matchOver";

export interface PlayingCard {
  id: string;
  suit: CardSuit;
  rank: CardRank;
}

export interface PlayedCard {
  player: SparPlayer;
  card: PlayingCard;
}

export interface CompletedTrick {
  trickNumber: number;
  leadCard: PlayedCard;
  followCard: PlayedCard;
  winner: SparPlayer;
}

export interface HandResult {
  winner: SparPlayer;
  winningCard: PlayingCard;
  pointsAwarded: number;
}

export interface SparGameState {
  phase: SparPhase;
  targetScore: number;
  scores: Record<SparPlayer, number>;
  hands: Record<SparPlayer, PlayingCard[]>;
  initialHands?: Record<SparPlayer, PlayingCard[]>;
  handNumber: number;
  dealer: SparPlayer;
  handLeader: SparPlayer;
  currentTurn: SparPlayer;
  cardsOnTable: PlayedCard[];
  completedTricks: CompletedTrick[];
  lastCompletedTrick: CompletedTrick | null;
  lastHandResult: HandResult | null;
  matchWinner: SparPlayer | null;
  /** Optional multiplayer Shuffle -> Deal sync stage (defaults to "dealt" for older rooms / local CPU). */
  dealPhase?: "awaiting_shuffle" | "shuffled" | "dealt";
}

export type RandomNumberGenerator = () => number;

export const ALL_CARD_SUITS: CardSuit[] = ["spades", "hearts", "diamonds", "clubs"];
export const ALL_CARD_RANKS: CardRank[] = [6, 7, 8, 9, 10, 11, 12, 13, 14];
export const CARDS_PER_HAND = 5;
export const TRICKS_PER_HAND = 5;

export const SUIT_SYMBOLS: Record<CardSuit, string> = {
  spades: "♠",
  hearts: "♥",
  diamonds: "♦",
  clubs: "♣",
};

const RANK_LABELS: Record<CardRank, string> = {
  6: "6", 7: "7", 8: "8", 9: "9", 10: "10", 11: "J", 12: "Q", 13: "K", 14: "A",
};

export function getRankLabel(rank: CardRank): string {
  return RANK_LABELS[rank];
}

export function isRedSuit(suit: CardSuit): boolean {
  return suit === "hearts" || suit === "diamonds";
}

export function getOpponent(player: SparPlayer): SparPlayer {
  return player === "human" ? "computer" : "human";
}

/** 6 through Ace in every suit, minus the Ace of Spades: 35 cards. */
export function createSparDeck(): PlayingCard[] {
  const sparDeck: PlayingCard[] = [];
  for (const suit of ALL_CARD_SUITS) {
    for (const rank of ALL_CARD_RANKS) {
      if (suit === "spades" && rank === 14) continue;
      sparDeck.push({ id: `${rank}-${suit}`, suit, rank });
    }
  }
  return sparDeck;
}

/** Fisher–Yates shuffle; returns a new array and leaves the input untouched. */
export function shuffleDeck(deckToShuffle: PlayingCard[], randomNumberGenerator: RandomNumberGenerator = Math.random): PlayingCard[] {
  const shuffledDeck = [...deckToShuffle];
  for (let currentIndex = shuffledDeck.length - 1; currentIndex > 0; currentIndex--) {
    const swapIndex = Math.floor(randomNumberGenerator() * (currentIndex + 1));
    [shuffledDeck[currentIndex], shuffledDeck[swapIndex]] = [shuffledDeck[swapIndex], shuffledDeck[currentIndex]];
  }
  return shuffledDeck;
}

export function sortHandForDisplay(handToSort: PlayingCard[]): PlayingCard[] {
  return [...handToSort].sort((firstCard, secondCard) => {
    const suitDifference = ALL_CARD_SUITS.indexOf(firstCard.suit) - ALL_CARD_SUITS.indexOf(secondCard.suit);
    return suitDifference !== 0 ? suitDifference : firstCard.rank - secondCard.rank;
  });
}

export function dealNewHand(
  previousState: Pick<SparGameState, "targetScore" | "scores" | "handNumber">,
  handLeader: SparPlayer,
  randomNumberGenerator: RandomNumberGenerator = Math.random,
): SparGameState {
  const shuffledDeck = shuffleDeck(createSparDeck(), randomNumberGenerator);
  const humanHand = sortHandForDisplay(shuffledDeck.slice(0, CARDS_PER_HAND));
  const computerHand = sortHandForDisplay(shuffledDeck.slice(CARDS_PER_HAND, CARDS_PER_HAND * 2));
  return {
    phase: "playing",
    targetScore: previousState.targetScore,
    scores: { ...previousState.scores },
    hands: {
      human: humanHand,
      computer: computerHand,
    },
    initialHands: {
      human: [...humanHand],
      computer: [...computerHand],
    },
    handNumber: previousState.handNumber + 1,
    dealer: getOpponent(handLeader),
    handLeader,
    currentTurn: handLeader,
    cardsOnTable: [],
    completedTricks: [],
    lastCompletedTrick: null,
    lastHandResult: null,
    matchWinner: null,
  };
}

export function createNewMatch(
  targetScore: number,
  firstLeader: SparPlayer = "human",
  randomNumberGenerator: RandomNumberGenerator = Math.random,
): SparGameState {
  return dealNewHand({ targetScore, scores: { human: 0, computer: 0 }, handNumber: 0 }, firstLeader, randomNumberGenerator);
}

/** A player must follow the led suit when they hold it; otherwise any card may be played. */
export function getLegalCards(playerHand: PlayingCard[], ledSuit: CardSuit | null): PlayingCard[] {
  if (!ledSuit) return playerHand;
  const cardsOfLedSuit = playerHand.filter((handCard) => handCard.suit === ledSuit);
  return cardsOfLedSuit.length > 0 ? cardsOfLedSuit : playerHand;
}

/** No trumps: an off-suit card can never beat the lead card. */
export function resolveTrickWinner(leadCard: PlayedCard, followCard: PlayedCard): SparPlayer {
  const followerBeatsLead = followCard.card.suit === leadCard.card.suit && followCard.card.rank > leadCard.card.rank;
  return followerBeatsLead ? followCard.player : leadCard.player;
}

/** Winning the final trick with a 6 is worth 3 points, with a 7 it is worth 2, anything else 1. */
export function calculateHandPoints(winningCard: PlayingCard): number {
  if (winningCard.rank === 6) return 3;
  if (winningCard.rank === 7) return 2;
  return 1;
}

export function getCurrentTrickNumber(gameState: SparGameState): number {
  return Math.min(gameState.completedTricks.length + 1, TRICKS_PER_HAND);
}

export function getLedSuit(gameState: SparGameState): CardSuit | null {
  return gameState.cardsOnTable[0]?.card.suit ?? null;
}

/**
 * Returns every card played by `player` in the current hand in chronological order
 * (across all completed tricks plus any card currently on the table), so played
 * cards stay physically stacked on the felt and never disappear between tricks.
 */
export function getPlayedPileForPlayer(gameState: SparGameState, player: SparPlayer): PlayingCard[] {
  const pile: PlayingCard[] = [];
  for (const trick of gameState.completedTricks) {
    if (trick.leadCard.player === player) pile.push(trick.leadCard.card);
    else if (trick.followCard.player === player) pile.push(trick.followCard.card);
  }
  for (const played of gameState.cardsOnTable) {
    if (played.player === player) pile.push(played.card);
  }
  return pile;
}

export function isCardPlayable(gameState: SparGameState, player: SparPlayer, card: PlayingCard): boolean {
  if (gameState.phase !== "playing" || gameState.currentTurn !== player) return false;
  return getLegalCards(gameState.hands[player], getLedSuit(gameState)).some((legalCard) => legalCard.id === card.id);
}

/**
 * Applies one card play and advances the game: completes the trick once both players
 * have played, and ends the hand (and possibly the match) after the fifth trick.
 * Returns the same state object unchanged when the play is not allowed.
 */
export function applyCardPlay(gameState: SparGameState, player: SparPlayer, cardToPlay: PlayingCard): SparGameState {
  if (!isCardPlayable(gameState, player, cardToPlay)) return gameState;

  const updatedHands = {
    ...gameState.hands,
    [player]: gameState.hands[player].filter((handCard) => handCard.id !== cardToPlay.id),
  };
  const updatedCardsOnTable = [...gameState.cardsOnTable, { player, card: cardToPlay }];

  if (updatedCardsOnTable.length < 2) {
    return { ...gameState, hands: updatedHands, cardsOnTable: updatedCardsOnTable, currentTurn: getOpponent(player) };
  }

  const [leadCard, followCard] = updatedCardsOnTable;
  const trickWinner = resolveTrickWinner(leadCard, followCard);
  const completedTrick: CompletedTrick = {
    trickNumber: gameState.completedTricks.length + 1,
    leadCard,
    followCard,
    winner: trickWinner,
  };
  const updatedCompletedTricks = [...gameState.completedTricks, completedTrick];

  if (updatedCompletedTricks.length < TRICKS_PER_HAND) {
    return {
      ...gameState,
      hands: updatedHands,
      cardsOnTable: [],
      completedTricks: updatedCompletedTricks,
      lastCompletedTrick: completedTrick,
      currentTurn: trickWinner,
    };
  }

  const winningPlayedCard = leadCard.player === trickWinner ? leadCard : followCard;
  const pointsAwarded = calculateHandPoints(winningPlayedCard.card);
  const updatedScores = { ...gameState.scores, [trickWinner]: gameState.scores[trickWinner] + pointsAwarded };
  const matchIsWon = updatedScores[trickWinner] >= gameState.targetScore;

  return {
    ...gameState,
    phase: matchIsWon ? "matchOver" : "handOver",
    hands: updatedHands,
    cardsOnTable: [],
    completedTricks: updatedCompletedTricks,
    lastCompletedTrick: completedTrick,
    currentTurn: trickWinner,
    scores: updatedScores,
    lastHandResult: { winner: trickWinner, winningCard: winningPlayedCard.card, pointsAwarded },
    matchWinner: matchIsWon ? trickWinner : null,
  };
}

/**
 * Official Spar rule: the winner of the previous hand becomes the dealer for
 * the next hand and therefore plays last on trick 1 — the opponent leads.
 */
export function startNextHand(gameState: SparGameState, randomNumberGenerator: RandomNumberGenerator = Math.random): SparGameState {
  if (gameState.phase !== "handOver" || !gameState.lastHandResult) return gameState;
  const nextLeader = getOpponent(gameState.lastHandResult.winner);
  return dealNewHand(gameState, nextLeader, randomNumberGenerator);
}
