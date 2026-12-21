import { describe, expect, it } from "vitest";
import {
  assessWithdrawalSafety,
  buildCommissionAuditCsv,
  computeTieredCommissionSplit,
} from "./commissionAudit";

describe("commissionAudit helpers", () => {
  it("computes 1-tier, 2-tier, and 3-tier profit splits without ever exceeding total margin", () => {
    const single = computeTieredCommissionSplit({
      basePrice: 10,
      sellPrice: 14,
      hasParent: false,
      hasGrandparent: false,
    });
    expect(single).toEqual({ agentProfit: 4, parentAgentProfit: 0, grandparentAgentProfit: 0, totalPool: 4 });

    const twoTier = computeTieredCommissionSplit({
      basePrice: 10,
      sellPrice: 15,
      parentWholesalePrice: 12,
      hasParent: true,
      hasGrandparent: false,
    });
    expect(twoTier).toEqual({ agentProfit: 3, parentAgentProfit: 2, grandparentAgentProfit: 0, totalPool: 5 });

    const threeTier = computeTieredCommissionSplit({
      basePrice: 10,
      sellPrice: 20,
      hasParent: true,
      hasGrandparent: true,
    });
    expect(threeTier.agentProfit + threeTier.parentAgentProfit + threeTier.grandparentAgentProfit).toBe(10);
    expect(threeTier).toEqual({ agentProfit: 6.5, parentAgentProfit: 2.5, grandparentAgentProfit: 1, totalPool: 10 });
  });

  it("flags doubled/inflated wallet earnings and negative balances as high risk on payout check", () => {
    const doubled = assessWithdrawalSafety(100, {
      expected_delivered_profit: 60,
      credited_order_earnings: 120,
      total_deposits: 0,
      total_withdrawn: 0,
      current_balance: 120,
      variance_ghs: 60,
    });
    expect(doubled.level).toBe("high_risk");
    expect(doubled.varianceGhs).toBe(60);

    const negative = assessWithdrawalSafety(50, {
      expected_delivered_profit: 50,
      credited_order_earnings: 50,
      total_deposits: 0,
      total_withdrawn: 80,
      current_balance: -30,
      variance_ghs: 0,
    });
    expect(negative.level).toBe("high_risk");

    const clean = assessWithdrawalSafety(50, {
      expected_delivered_profit: 80,
      credited_order_earnings: 80,
      total_deposits: 20,
      total_withdrawn: 30,
      current_balance: 70,
      variance_ghs: 0,
    });
    expect(clean.level).toBe("safe");
    expect(clean.varianceGhs).toBe(0);
  });

  it("builds valid CSV export for Admin accounting", () => {
    const csv = buildCommissionAuditCsv([
      {
        agent_id: "a1",
        user_id: "u1",
        store_name: 'Ama "Fast" Data',
        full_name: "Ama Mensah",
        phone: "0240000000",
        expected_delivered_profit: 45,
        pending_processing_profit: 5,
        credited_order_earnings: 45,
        variance_ghs: 0,
        reversed_order_earnings: 45,
        reversed_duplicate_count: 9,
        total_deposits: 10,
        total_withdrawn: 20,
        current_balance: 35,
      },
    ]);
    expect(csv).toContain('"Ama ""Fast"" Data"');
    expect(csv).toContain("45.00,45.00,0.00");
  });
});
