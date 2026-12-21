import { describe, expect, it } from "vitest";
import {
  canPerformWithdrawalAction,
  getAllowedWithdrawalActions,
  getWithdrawalStatusStyle,
} from "./withdrawalRules";

describe("withdrawalRules state transitions", () => {
  it("allows mark_paid, reject, and reverse on pending and approved requests", () => {
    expect(getAllowedWithdrawalActions("pending")).toEqual(["mark_paid", "reject", "reverse"]);
    expect(getAllowedWithdrawalActions("approved")).toEqual(["mark_paid", "reject", "reverse"]);
    expect(canPerformWithdrawalAction("pending", "reject")).toBe(true);
    expect(canPerformWithdrawalAction("pending", "reverse")).toBe(true);
  });

  it("allows only reverse on already-paid withdrawals (blocks reject and double-pay)", () => {
    expect(getAllowedWithdrawalActions("paid")).toEqual(["reverse"]);
    expect(canPerformWithdrawalAction("paid", "reverse")).toBe(true);
    expect(canPerformWithdrawalAction("paid", "reject")).toBe(false);
    expect(canPerformWithdrawalAction("paid", "mark_paid")).toBe(false);
  });

  it("blocks all mutations on already-rejected and already-reversed withdrawals", () => {
    expect(getAllowedWithdrawalActions("rejected")).toEqual([]);
    expect(getAllowedWithdrawalActions("reversed")).toEqual([]);
    expect(canPerformWithdrawalAction("rejected", "mark_paid")).toBe(false);
    expect(canPerformWithdrawalAction("reversed", "reverse")).toBe(false);
  });

  it("returns distinct visual styling for rejected and reversed statuses", () => {
    expect(getWithdrawalStatusStyle("rejected").label).toBe("Rejected");
    expect(getWithdrawalStatusStyle("rejected").className).toContain("rose");
    expect(getWithdrawalStatusStyle("reversed").label).toBe("Reversed");
    expect(getWithdrawalStatusStyle("reversed").className).toContain("purple");
  });
});
