import {
  createSparDeck,
  getLedSuit,
  getLegalCards,
  TRICKS_PER_HAND,
  type PlayingCard,
  type SparGameState,
  type RandomNumberGenerator,
} from "./sparEngine";

export type ComputerDifficulty = "easy" | "normal";

const FULL_SPAR_DECK = createSparDeck();

function pickLowestRankCard(candidateCards: PlayingCard[]): PlayingCard {
  return candidateCards.reduce((lowestCard, card) => (card.rank < lowestCard.rank ? card : lowestCard));
}

/** Cards the computer can see: its own hand plus everything already played this hand. */
function collectSeenCardIds(gameState: SparGameState): Set<string> {
  const seenCardIds = new Set(gameState.hands.computer.map((card) => card.id));
  for (const completedTrick of gameState.completedTricks) {
    seenCardIds.add(completedTrick.leadCard.card.id);
    seenCardIds.add(completedTrick.followCard.card.id);
  }
  for (const playedCard of gameState.cardsOnTable) seenCardIds.add(playedCard.card.id);
  return seenCardIds;
}

/** How many unseen cards could still beat this card if it were led. Lower means safer. */
function countUnseenHigherCards(card: PlayingCard, seenCardIds: Set<string>): number {
  return FULL_SPAR_DECK.filter(
    (deckCard) => deckCard.suit === card.suit && deckCard.rank > card.rank && !seenCardIds.has(deckCard.id),
  ).length;
}

/**
 * A 6 or 7 kept back to win the final trick is worth 3 or 2 points.
 * Reserve the one least likely to be beaten, but only while more than one card remains.
 */
function findReservedFinisherCard(computerHand: PlayingCard[], seenCardIds: Set<string>): PlayingCard | null {
  if (computerHand.length <= 1) return null;
  const bonusCards = computerHand.filter((card) => card.rank === 6 || card.rank === 7);
  if (bonusCards.length === 0) return null;
  return bonusCards.reduce((safestCard, card) =>
    countUnseenHigherCards(card, seenCardIds) < countUnseenHigherCards(safestCard, seenCardIds) ? card : safestCard,
  );
}

function chooseLeadCard(gameState: SparGameState, seenCardIds: Set<string>): PlayingCard {
  const computerHand = gameState.hands.computer;
  if (computerHand.length === 1) return computerHand[0];

  const reservedFinisherCard = findReservedFinisherCard(computerHand, seenCardIds);
  const leadCandidates = computerHand.filter((card) => card.id !== reservedFinisherCard?.id);

  // Lead the card most likely to hold the trick so the computer keeps the lead into the final trick.
  return leadCandidates.reduce((bestCard, card) => {
    const cardThreats = countUnseenHigherCards(card, seenCardIds);
    const bestCardThreats = countUnseenHigherCards(bestCard, seenCardIds);
    if (cardThreats !== bestCardThreats) return cardThreats < bestCardThreats ? card : bestCard;
    return card.rank > bestCard.rank ? card : bestCard;
  });
}

function chooseFollowCard(gameState: SparGameState, legalCards: PlayingCard[], seenCardIds: Set<string>): PlayingCard {
  const leadCard = gameState.cardsOnTable[0].card;
  const winningCards = legalCards.filter((card) => card.suit === leadCard.suit && card.rank > leadCard.rank);
  const isFinalTrick = gameState.completedTricks.length === TRICKS_PER_HAND - 1;
  const isSecondToLastTrick = gameState.completedTricks.length === TRICKS_PER_HAND - 2;

  if (isFinalTrick) return winningCards.length > 0 ? pickLowestRankCard(winningCards) : legalCards[0];

  if (isSecondToLastTrick) {
    const computerHand = gameState.hands.computer;
    const remainingCardAfterPlaying = (playedCard: PlayingCard) => computerHand.find((card) => card.id !== playedCard.id)!;
    const candidateCards = winningCards.length > 0 ? winningCards : legalCards;
    // Keep back whichever card has the best chance of winning the final trick.
    return candidateCards.reduce((bestCard, card) =>
      countUnseenHigherCards(remainingCardAfterPlaying(card), seenCardIds) <
      countUnseenHigherCards(remainingCardAfterPlaying(bestCard), seenCardIds)
        ? card
        : bestCard,
    );
  }

  if (winningCards.length > 0) return pickLowestRankCard(winningCards);

  const reservedFinisherCard = findReservedFinisherCard(gameState.hands.computer, seenCardIds);
  const discardCandidates = legalCards.filter((card) => card.id !== reservedFinisherCard?.id);
  return pickLowestRankCard(discardCandidates.length > 0 ? discardCandidates : legalCards);
}

export function chooseComputerCard(
  gameState: SparGameState,
  difficulty: ComputerDifficulty,
  randomNumberGenerator: RandomNumberGenerator = Math.random,
): PlayingCard {
  const legalCards = getLegalCards(gameState.hands.computer, getLedSuit(gameState));

  if (difficulty === "easy") {
    return legalCards[Math.floor(randomNumberGenerator() * legalCards.length)];
  }

  const seenCardIds = collectSeenCardIds(gameState);
  return gameState.cardsOnTable.length === 0
    ? chooseLeadCard(gameState, seenCardIds)
    : chooseFollowCard(gameState, legalCards, seenCardIds);
}
