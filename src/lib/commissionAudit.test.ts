import { describe, expect, it } from "vitest";
import {
  assessWithdrawalSafety,
  buildAgentStatementCsv,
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

  it("builds a complete Agent Statement of Account CSV with duplicate proof rows and recovery plan", () => {
    const csv = buildAgentStatementCsv({
      generated_at: "2026-12-21T17:20:00Z",
      profile: {
        user_id: "u1",
        full_name: "MR SQUASH",
        store_name: "Squash Data",
        phone: "+233506651913",
        current_balance: 0,
        recovery_balance: 117.45,
        recovery_initial_balance: 117.45,
        recovery_rate: 0.2,
      },
      summary: {
        valid_earning_count: 27,
        true_earned_ghs: 143.55,
        duplicate_rows_removed: 22,
        duplicate_ghs_removed: 121,
        failed_rows_removed: 0,
        failed_ghs_removed: 0,
        total_deposits_ghs: 0,
        total_wallet_purchases_ghs: 0,
        total_withdrawals_ghs: 261,
        total_recovered_ghs: 0,
      },
      duplicate_orders: [
        {
          order_ref: "OG-TEST1234",
          order_date: "2026-11-15T10:00:00Z",
          recipient_phone: "0241112222",
          total_credits_posted: 3,
          credits_kept: 1,
          duplicates_removed: 2,
          kept_ghs: 5.5,
          removed_ghs: 11,
        },
      ],
      withdrawals: [
        {
          created_at: "2026-12-11T10:30:00Z",
          amount: 84,
          momo_network: "MTN",
          momo_number: "0506651913",
          status: "paid",
          admin_note: "",
        },
      ],
    });
    expect(csv).toContain("ONEGIG AGENT STATEMENT OF ACCOUNT");
    expect(csv).toContain("Gradual Recovery Remaining,117.45");
    expect(csv).toContain('"OG-TEST1234"');
    expect(csv).toContain("3,1,2,5.50,11.00");
    expect(csv).toContain("84.00");
  });
});
