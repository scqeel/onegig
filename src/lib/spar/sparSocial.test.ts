import { describe, expect, it } from "vitest";
import {
  buildSparInviteUrl,
  canRegisterForEvent,
  DEFAULT_SPAR_LEVELS,
  formatCountdown,
  getEventRequiredWins,
  pairBracketRound,
  resolvePlayerLevel,
} from "./sparSocial";

describe("sparSocial helpers", () => {
  it("formats countdown timers cleanly for hours, days, and past timestamps", () => {
    const base = Date.parse("2026-12-10T12:00:00Z");
    expect(formatCountdown("2026-12-10T14:05:09Z", base)).toBe("02:05:09");
    expect(formatCountdown("2026-12-12T15:30:00Z", base)).toBe("2d 03:30:00");
    expect(formatCountdown("2026-12-10T11:59:00Z", base)).toBe("Starting soon");
  });

  it("builds invite and watch deep links cleanly", () => {
    expect(buildSparInviteUrl("https://onegig.shop/", { roomCode: "k7m4p2" })).toBe(
      "https://onegig.shop/play?room=K7M4P2",
    );
    expect(buildSparInviteUrl("https://onegig.shop", { watchCode: "ab12cd" })).toBe(
      "https://onegig.shop/play?watch=AB12CD",
    );
    expect(buildSparInviteUrl("https://onegig.shop", { inviterKey: "user:123" })).toBe(
      "https://onegig.shop/play?invite=user%3A123",
    );
  });

  it("pairs bracket rounds accurately and assigns bye when entrant count is odd", () => {
    const { matches, byePlayer } = pairBracketRound(
      [
        { player_key: "p1", display_name: "Ama" },
        { player_key: "p2", display_name: "Kwame" },
        { player_key: "p3", display_name: "Kojo" },
      ],
      5,
    );
    expect(matches).toHaveLength(1);
    expect(matches[0].host_key).toBe("p1");
    expect(matches[0].guest_key).toBe("p2");
    expect(matches[0].initial_state.targetScore).toBe(5);
    expect(byePlayer?.player_key).toBe("p3");
  });

  it("resolves win-based player levels and progress accurately", () => {
    const rookie = resolvePlayerLevel(0, DEFAULT_SPAR_LEVELS);
    expect(rookie.current.name).toBe("Rookie");
    expect(rookie.next?.name).toBe("Contender");
    expect(rookie.winsToNext).toBe(3);
    expect(rookie.progressPct).toBe(0);

    const contender = resolvePlayerLevel(6, DEFAULT_SPAR_LEVELS);
    expect(contender.current.name).toBe("Contender");
    expect(contender.next?.name).toBe("Challenger");
    expect(contender.winsToNext).toBe(4);
    expect(contender.progressPct).toBe(43);

    const legend = resolvePlayerLevel(140, DEFAULT_SPAR_LEVELS);
    expect(legend.current.name).toBe("Grandmaster");
    expect(legend.next).toBeNull();
    expect(legend.winsToNext).toBe(0);
    expect(legend.progressPct).toBe(100);
  });

  it("checks challenge/tournament registration eligibility by wins and level", () => {
    const challengerLvl = DEFAULT_SPAR_LEVELS.find((l) => l.name === "Challenger")!;
    const req = getEventRequiredWins({ min_wins: 5, min_level_id: challengerLvl.id }, DEFAULT_SPAR_LEVELS);
    expect(req.minWins).toBe(10);
    expect(req.requiredLevel?.name).toBe("Challenger");

    const locked = canRegisterForEvent(4, { min_wins: 0, min_level_id: challengerLvl.id }, DEFAULT_SPAR_LEVELS);
    expect(locked.eligible).toBe(false);
    expect(locked.winsNeeded).toBe(6);

    const unlocked = canRegisterForEvent(10, { min_wins: 0, min_level_id: challengerLvl.id }, DEFAULT_SPAR_LEVELS);
    expect(unlocked.eligible).toBe(true);
    expect(unlocked.winsNeeded).toBe(0);
  });
});
