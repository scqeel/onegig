import { describe, it, expect } from "vitest";
import {
  applyCardPlay,
  calculateHandPoints,
  createNewMatch,
  createSparDeck,
  getLegalCards,
  getPlayedPileForPlayer,
  resolveTrickWinner,
  shuffleDeck,
  startNextHand,
  type CardRank,
  type CardSuit,
  type PlayingCard,
  type SparGameState,
} from "./sparEngine";
import { chooseComputerCard } from "./sparComputerPlayer";

const makeCard = (rank: CardRank, suit: CardSuit): PlayingCard => ({ id: `${rank}-${suit}`, suit, rank });

function createSeededRandomNumberGenerator(seed: number) {
  let currentSeed = seed;
  return () => {
    currentSeed = (currentSeed * 1664525 + 1013904223) % 4294967296;
    return currentSeed / 4294967296;
  };
}

function createStateWithHands(humanHand: PlayingCard[], computerHand: PlayingCard[], overrides: Partial<SparGameState> = {}): SparGameState {
  return {
    ...createNewMatch(5, "human", createSeededRandomNumberGenerator(1)),
    hands: { human: humanHand, computer: computerHand },
    ...overrides,
  };
}

describe("createSparDeck", () => {
  it("builds 35 unique cards from 6 to Ace without the Ace of Spades", () => {
    const sparDeck = createSparDeck();
    expect(sparDeck).toHaveLength(35);
    expect(new Set(sparDeck.map((card) => card.id)).size).toBe(35);
    expect(sparDeck.some((card) => card.id === "14-spades")).toBe(false);
    expect(sparDeck.every((card) => card.rank >= 6 && card.rank <= 14)).toBe(true);
  });

  it("shuffles without losing or duplicating cards", () => {
    const shuffledDeck = shuffleDeck(createSparDeck(), createSeededRandomNumberGenerator(42));
    expect(shuffledDeck.map((card) => card.id).sort()).toEqual(createSparDeck().map((card) => card.id).sort());
  });
});

describe("dealing", () => {
  it("deals five different cards to each player", () => {
    const newMatch = createNewMatch(10, "human", createSeededRandomNumberGenerator(7));
    expect(newMatch.hands.human).toHaveLength(5);
    expect(newMatch.hands.computer).toHaveLength(5);
    const dealtCardIds = [...newMatch.hands.human, ...newMatch.hands.computer].map((card) => card.id);
    expect(new Set(dealtCardIds).size).toBe(10);
  });
});

describe("getLegalCards", () => {
  const playerHand = [makeCard(6, "hearts"), makeCard(13, "hearts"), makeCard(9, "clubs")];

  it("allows any card when leading", () => {
    expect(getLegalCards(playerHand, null)).toHaveLength(3);
  });

  it("forces the player to follow the led suit", () => {
    expect(getLegalCards(playerHand, "hearts").map((card) => card.id)).toEqual(["6-hearts", "13-hearts"]);
  });

  it("allows any card when the player has none of the led suit", () => {
    expect(getLegalCards(playerHand, "diamonds")).toHaveLength(3);
  });
});

describe("resolveTrickWinner", () => {
  it("gives the trick to the higher card of the led suit", () => {
    expect(resolveTrickWinner({ player: "human", card: makeCard(9, "clubs") }, { player: "computer", card: makeCard(12, "clubs") })).toBe("computer");
  });

  it("never lets an off-suit card win, however high", () => {
    expect(resolveTrickWinner({ player: "human", card: makeCard(6, "clubs") }, { player: "computer", card: makeCard(14, "hearts") })).toBe("human");
  });
});

describe("calculateHandPoints", () => {
  it("scores 3 for a six, 2 for a seven and 1 otherwise", () => {
    expect(calculateHandPoints(makeCard(6, "hearts"))).toBe(3);
    expect(calculateHandPoints(makeCard(7, "spades"))).toBe(2);
    expect(calculateHandPoints(makeCard(14, "diamonds"))).toBe(1);
  });
});

describe("applyCardPlay", () => {
  it("ignores a play made out of turn or against the follow-suit rule", () => {
    const gameState = createStateWithHands([makeCard(8, "hearts"), makeCard(9, "clubs")], [makeCard(10, "hearts"), makeCard(6, "spades")]);
    expect(applyCardPlay(gameState, "computer", makeCard(10, "hearts"))).toBe(gameState);

    const afterHumanLead = applyCardPlay(gameState, "human", makeCard(8, "hearts"));
    expect(applyCardPlay(afterHumanLead, "computer", makeCard(6, "spades"))).toBe(afterHumanLead);
  });

  it("hands the lead to the trick winner", () => {
    const gameState = createStateWithHands([makeCard(8, "hearts"), makeCard(9, "clubs")], [makeCard(10, "hearts"), makeCard(6, "spades")]);
    const afterTrick = applyCardPlay(applyCardPlay(gameState, "human", makeCard(8, "hearts")), "computer", makeCard(10, "hearts"));
    expect(afterTrick.completedTricks).toHaveLength(1);
    expect(afterTrick.currentTurn).toBe("computer");
    expect(afterTrick.cardsOnTable).toHaveLength(0);
  });

  it("awards bonus points for winning the last trick with a six and ends the match at the target", () => {
    const finalTrickState = createStateWithHands([makeCard(6, "clubs")], [makeCard(14, "hearts")], {
      completedTricks: Array.from({ length: 4 }, (_, trickIndex) => ({
        trickNumber: trickIndex + 1,
        leadCard: { player: "human" as const, card: makeCard(8, "diamonds") },
        followCard: { player: "computer" as const, card: makeCard(9, "diamonds") },
        winner: "human" as const,
      })),
      scores: { human: 3, computer: 0 },
    });
    const afterHand = applyCardPlay(applyCardPlay(finalTrickState, "human", makeCard(6, "clubs")), "computer", makeCard(14, "hearts"));
    expect(afterHand.lastHandResult).toEqual({ winner: "human", winningCard: makeCard(6, "clubs"), pointsAwarded: 3 });
    expect(afterHand.scores.human).toBe(6);
    expect(afterHand.phase).toBe("matchOver");
    expect(afterHand.matchWinner).toBe("human");
  });

  it("makes the hand winner the next dealer so the opponent leads trick 1 of the next hand", () => {
    const finalTrickState = createStateWithHands([makeCard(10, "clubs")], [makeCard(8, "clubs")], {
      targetScore: 10,
      completedTricks: Array.from({ length: 4 }, (_, trickIndex) => ({
        trickNumber: trickIndex + 1,
        leadCard: { player: "human" as const, card: makeCard(8, "diamonds") },
        followCard: { player: "computer" as const, card: makeCard(9, "diamonds") },
        winner: "human" as const,
      })),
      scores: { human: 0, computer: 0 },
    });
    const afterHand = applyCardPlay(applyCardPlay(finalTrickState, "human", makeCard(10, "clubs")), "computer", makeCard(8, "clubs"));
    expect(afterHand.phase).toBe("handOver");
    expect(afterHand.lastHandResult?.winner).toBe("human");

    const nextHand = startNextHand(afterHand, createSeededRandomNumberGenerator(99));
    expect(nextHand.dealer).toBe("human");
    expect(nextHand.handLeader).toBe("computer");
    expect(nextHand.currentTurn).toBe("computer");
  });

  it("keeps initialHands immutable and preserves all played cards cumulatively across tricks", () => {
    const h1 = makeCard(8, "hearts");
    const h2 = makeCard(11, "clubs");
    const c1 = makeCard(10, "hearts");
    const c2 = makeCard(9, "clubs");
    const state = createStateWithHands([h1, h2], [c1, c2], {
      initialHands: { human: [h1, h2], computer: [c1, c2] },
    });

    // Trick 1: human leads 8♥, computer wins with 10♥
    const afterT1 = applyCardPlay(applyCardPlay(state, "human", h1), "computer", c1);
    expect(afterT1.initialHands?.human).toEqual([h1, h2]);
    expect(getPlayedPileForPlayer(afterT1, "human")).toEqual([h1]);
    expect(getPlayedPileForPlayer(afterT1, "computer")).toEqual([c1]);

    // Trick 2: computer leads 9♣ -> trick 1 cards remain underneath in chronological order
    const midT2 = applyCardPlay(afterT1, "computer", c2);
    expect(getPlayedPileForPlayer(midT2, "human")).toEqual([h1]);
    expect(getPlayedPileForPlayer(midT2, "computer")).toEqual([c1, c2]);
  });
});

describe("full games", () => {
  it("plays complete matches between two computer strategies with only legal moves", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const randomNumberGenerator = createSeededRandomNumberGenerator(seed);
      let gameState = createNewMatch(10, seed % 2 === 0 ? "human" : "computer", randomNumberGenerator);
      let safetyCounter = 0;

      while (gameState.phase !== "matchOver" && safetyCounter < 1000) {
        safetyCounter++;
        if (gameState.phase === "handOver") {
          gameState = startNextHand(gameState, randomNumberGenerator);
          continue;
        }
        const playerToMove = gameState.currentTurn;
        // The strategy reads the computer's hand, so mirror the hands to let it play the human side too.
        const viewFromMover: SparGameState =
          playerToMove === "computer" ? gameState : { ...gameState, hands: { human: gameState.hands.computer, computer: gameState.hands.human } };
        const chosenCard = chooseComputerCard(
          viewFromMover,
          seed % 3 === 0 ? "easy" : seed % 3 === 1 ? "medium" : "hard",
          randomNumberGenerator,
        );
        const nextState = applyCardPlay(gameState, playerToMove, chosenCard);
        expect(nextState).not.toBe(gameState);
        gameState = nextState;
      }

      expect(gameState.phase).toBe("matchOver");
      expect(Math.max(gameState.scores.human, gameState.scores.computer)).toBeGreaterThanOrEqual(10);
    }
  });
});

describe("chooseComputerCard", () => {
  it("wins the final trick with the cheapest winning card", () => {
    const gameState = createStateWithHands([], [makeCard(12, "spades")], {
      currentTurn: "computer",
      cardsOnTable: [{ player: "human", card: makeCard(9, "spades") }],
      completedTricks: Array.from({ length: 4 }, (_, trickIndex) => ({
        trickNumber: trickIndex + 1,
        leadCard: { player: "human" as const, card: makeCard(8, "diamonds") },
        followCard: { player: "computer" as const, card: makeCard(9, "diamonds") },
        winner: "human" as const,
      })),
    });
    expect(chooseComputerCard(gameState, "normal").id).toBe("12-spades");
  });

  it("keeps a six back instead of discarding it early", () => {
    const gameState = createStateWithHands([], [makeCard(6, "clubs"), makeCard(8, "diamonds"), makeCard(12, "spades")], {
      currentTurn: "computer",
      cardsOnTable: [{ player: "human", card: makeCard(10, "hearts") }],
    });
    expect(chooseComputerCard(gameState, "normal").id).toBe("8-diamonds");
  });
});
