import { describe, expect, it } from "vitest";
import { createNewMatch } from "./sparEngine";
import {
  applyMultiplayerCardPlay,
  getRatingTier,
  toPlayerPerspective,
} from "./sparMultiplayer";

function seededRng(seed: number) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

describe("sparMultiplayer helpers", () => {
  it("maps canonical room state cleanly to host and guest perspectives", () => {
    const canonical = createNewMatch(5, "human", seededRng(12));

    const hostView = toPlayerPerspective(canonical, "host");
    expect(hostView.hands.human).toEqual(canonical.hands.human);
    expect(hostView.currentTurn).toBe("human");
    expect(hostView.dealer).toBe("computer");

    const guestView = toPlayerPerspective(canonical, "guest");
    expect(guestView.hands.human).toEqual(canonical.hands.computer);
    expect(guestView.hands.computer).toEqual(canonical.hands.human);
    expect(guestView.initialHands?.human).toEqual(canonical.initialHands?.computer);
    expect(guestView.initialHands?.computer).toEqual(canonical.initialHands?.human);
    expect(guestView.currentTurn).toBe("computer");
    expect(guestView.dealer).toBe("human");
  });

  it("applies plays from host and guest onto canonical state accurately", () => {
    const canonical = createNewMatch(5, "human", seededRng(21));
    const hostCard = canonical.hands.human[0];
    const afterHost = applyMultiplayerCardPlay(canonical, "host", hostCard);
    expect(afterHost.currentTurn).toBe("computer");
    expect(afterHost.cardsOnTable).toHaveLength(1);

    const guestView = toPlayerPerspective(afterHost, "guest");
    expect(guestView.currentTurn).toBe("human");
    expect(guestView.cardsOnTable[0].player).toBe("computer");
  });

  it("assigns the expected rating tiers", () => {
    expect(getRatingTier(1450).label).toBe("Strategist");
    expect(getRatingTier(1296).label).toBe("Contender");
    expect(getRatingTier(1100).label).toBe("Challenger");
    expect(getRatingTier(980).label).toBe("Rookie");
  });
});
