import { describe, expect, it } from "vitest";
import { buildSparInviteUrl, formatCountdown, pairBracketRound } from "./sparSocial";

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
});
