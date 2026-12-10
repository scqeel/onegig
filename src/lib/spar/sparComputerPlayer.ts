import {
  createSparDeck,
  getLedSuit,
  getLegalCards,
  TRICKS_PER_HAND,
  type CardSuit,
  type PlayingCard,
  type SparGameState,
  type RandomNumberGenerator,
} from "./sparEngine";

export type ComputerDifficulty = "easy" | "medium" | "hard" | "normal";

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

/** Suits the human has already proven void in by throwing off-suit earlier this hand. */
function collectHumanVoidSuits(gameState: SparGameState): Set<CardSuit> {
  const voidSuits = new Set<CardSuit>();
  for (const trick of gameState.completedTricks) {
    if (trick.followCard.player === "human" && trick.followCard.card.suit !== trick.leadCard.card.suit) {
      voidSuits.add(trick.leadCard.card.suit);
    }
  }
  return voidSuits;
}

/** How many unseen cards could still beat this card if it were led. Lower means safer. */
function countUnseenHigherCards(card: PlayingCard, seenCardIds: Set<string>, humanVoidSuits?: Set<CardSuit>): number {
  if (humanVoidSuits?.has(card.suit)) return 0;
  return FULL_SPAR_DECK.filter(
    (deckCard) => deckCard.suit === card.suit && deckCard.rank > card.rank && !seenCardIds.has(deckCard.id),
  ).length;
}

/**
 * A 6 or 7 kept back to win the final trick is worth 3 or 2 points.
 * Reserve the one least likely to be beaten, but only while more than one card remains.
 */
function findReservedFinisherCard(
  computerHand: PlayingCard[],
  seenCardIds: Set<string>,
  humanVoidSuits?: Set<CardSuit>,
): PlayingCard | null {
  if (computerHand.length <= 1) return null;
  const bonusCards = computerHand.filter((card) => card.rank === 6 || card.rank === 7);
  if (bonusCards.length === 0) return null;
  return bonusCards.reduce((safestCard, card) => {
    const cardThreats = countUnseenHigherCards(card, seenCardIds, humanVoidSuits);
    const safestThreats = countUnseenHigherCards(safestCard, seenCardIds, humanVoidSuits);
    if (cardThreats !== safestThreats) return cardThreats < safestThreats ? card : safestCard;
    return card.rank < safestCard.rank ? card : safestCard; // Prefer 6 (+3 pts) over 7 (+2 pts) if equally safe
  });
}

function chooseLeadCard(
  gameState: SparGameState,
  seenCardIds: Set<string>,
  isHard: boolean,
  humanVoidSuits: Set<CardSuit>,
): PlayingCard {
  const computerHand = gameState.hands.computer;
  if (computerHand.length === 1) return computerHand[0];

  const isTrickFour = gameState.completedTricks.length === TRICKS_PER_HAND - 2;
  const voidSet = isHard ? humanVoidSuits : undefined;

  // Hard AI on trick 4: pick whichever lead gives the strongest/highest-point finisher on trick 5.
  if (isHard && isTrickFour) {
    return computerHand.reduce((bestLead, candidate) => {
      const remainingBest = computerHand.find((c) => c.id !== bestLead.id)!;
      const remainingCand = computerHand.find((c) => c.id !== candidate.id)!;

      const candLeadThreats = countUnseenHigherCards(candidate, seenCardIds, voidSet);
      const bestLeadThreats = countUnseenHigherCards(bestLead, seenCardIds, voidSet);
      const candFinisherThreats = countUnseenHigherCards(remainingCand, seenCardIds, voidSet);
      const bestFinisherThreats = countUnseenHigherCards(remainingBest, seenCardIds, voidSet);

      // Score = prioritize winning trick 4 (to keep lead), then safe finisher, then 6/7 bonus points
      const score = (leadThreats: number, finThreats: number, finCard: PlayingCard) =>
        -leadThreats * 10 - finThreats * 6 + (finCard.rank === 6 ? 4 : finCard.rank === 7 ? 2 : 0);

      return score(candLeadThreats, candFinisherThreats, remainingCand) >
        score(bestLeadThreats, bestFinisherThreats, remainingBest)
        ? candidate
        : bestLead;
    });
  }

  const reservedFinisherCard = findReservedFinisherCard(computerHand, seenCardIds, voidSet);
  const leadCandidates = computerHand.filter((card) => card.id !== reservedFinisherCard?.id);

  // Hard AI early tricks: bleed out opponent's high cards in the suit of our reserved 6/7 finisher!
  if (isHard && reservedFinisherCard) {
    const sameSuitBait = leadCandidates.filter((c) => c.suit === reservedFinisherCard.suit && c.rank >= 11);
    if (sameSuitBait.length > 0) {
      return sameSuitBait.reduce((highest, card) => (card.rank > highest.rank ? card : highest));
    }
  }

  // Lead the card most likely to hold the trick so the computer keeps the lead into the final trick.
  return leadCandidates.reduce((bestCard, card) => {
    const cardThreats = countUnseenHigherCards(card, seenCardIds, voidSet);
    const bestCardThreats = countUnseenHigherCards(bestCard, seenCardIds, voidSet);
    if (cardThreats !== bestCardThreats) return cardThreats < bestCardThreats ? card : bestCard;
    return card.rank > bestCard.rank ? card : bestCard;
  });
}

function chooseFollowCard(
  gameState: SparGameState,
  legalCards: PlayingCard[],
  seenCardIds: Set<string>,
  isHard: boolean,
  humanVoidSuits: Set<CardSuit>,
): PlayingCard {
  const leadCard = gameState.cardsOnTable[0].card;
  const winningCards = legalCards.filter((card) => card.suit === leadCard.suit && card.rank > leadCard.rank);
  const isFinalTrick = gameState.completedTricks.length === TRICKS_PER_HAND - 1;
  const isSecondToLastTrick = gameState.completedTricks.length === TRICKS_PER_HAND - 2;
  const voidSet = isHard ? humanVoidSuits : undefined;

  if (isFinalTrick) return winningCards.length > 0 ? pickLowestRankCard(winningCards) : legalCards[0];

  if (isSecondToLastTrick) {
    const computerHand = gameState.hands.computer;
    const remainingCardAfterPlaying = (playedCard: PlayingCard) => computerHand.find((card) => card.id !== playedCard.id)!;
    const candidateCards = winningCards.length > 0 ? winningCards : legalCards;
    // Keep back whichever card has the best chance of winning the final trick (and highest bonus on Hard).
    return candidateCards.reduce((bestCard, card) => {
      const candRem = remainingCardAfterPlaying(card);
      const bestRem = remainingCardAfterPlaying(bestCard);
      const candThreats = countUnseenHigherCards(candRem, seenCardIds, voidSet);
      const bestThreats = countUnseenHigherCards(bestRem, seenCardIds, voidSet);
      if (candThreats !== bestThreats) return candThreats < bestThreats ? card : bestCard;
      if (isHard) {
        const bonus = (c: PlayingCard) => (c.rank === 6 ? 3 : c.rank === 7 ? 2 : 1);
        return bonus(candRem) > bonus(bestRem) ? card : bestCard;
      }
      return bestCard;
    });
  }

  if (winningCards.length > 0) return pickLowestRankCard(winningCards);

  const reservedFinisherCard = findReservedFinisherCard(gameState.hands.computer, seenCardIds, voidSet);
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

  const isHard = difficulty === "hard";
  const seenCardIds = collectSeenCardIds(gameState);
  const humanVoidSuits = isHard ? collectHumanVoidSuits(gameState) : new Set<CardSuit>();

  return gameState.cardsOnTable.length === 0
    ? chooseLeadCard(gameState, seenCardIds, isHard, humanVoidSuits)
    : chooseFollowCard(gameState, legalCards, seenCardIds, isHard, humanVoidSuits);
}
