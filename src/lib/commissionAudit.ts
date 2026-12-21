export interface CommissionAuditSummary {
  active_duplicate_groups: number;
  total_expected_delivered_profit: number;
  total_credited_order_earnings: number;
  total_variance_ghs: number;
  total_reversed_order_earnings: number;
  total_reversed_duplicate_rows: number;
  negative_balance_agents: number;
  agents_on_recovery_plan?: number;
  total_recovery_balance_ghs?: number;
  total_agents_audited: number;
}

export interface AgentCommissionAuditRow {
  agent_id: string;
  user_id: string;
  store_name: string;
  full_name: string;
  phone: string;
  expected_delivered_profit: number;
  pending_processing_profit: number;
  credited_order_earnings: number;
  variance_ghs: number;
  reversed_order_earnings: number;
  reversed_duplicate_count: number;
  total_deposits: number;
  total_withdrawn: number;
  current_balance: number;
  recovery_balance?: number;
  recovery_initial_balance?: number;
  recovery_rate?: number;
  total_recovered_ghs?: number;
}

export interface AgentStatementDuplicateRow {
  order_ref: string;
  order_date: string;
  recipient_phone: string;
  total_credits_posted: number;
  credits_kept: number;
  duplicates_removed: number;
  kept_ghs: number;
  removed_ghs: number;
}

export interface AgentStatementWithdrawalRow {
  created_at: string;
  amount: number;
  momo_network: string;
  momo_number: string;
  status: string;
  admin_note: string;
}

export interface AgentStatementReport {
  generated_at: string;
  profile: {
    user_id: string;
    full_name: string;
    store_name: string;
    phone: string;
    current_balance: number;
    recovery_balance: number;
    recovery_initial_balance: number;
    recovery_rate: number;
  };
  summary: {
    valid_earning_count: number;
    true_earned_ghs: number;
    duplicate_rows_removed: number;
    duplicate_ghs_removed: number;
    failed_rows_removed: number;
    failed_ghs_removed: number;
    total_deposits_ghs: number;
    total_wallet_purchases_ghs: number;
    total_withdrawals_ghs: number;
    total_recovered_ghs: number;
  };
  duplicate_orders: AgentStatementDuplicateRow[];
  withdrawals: AgentStatementWithdrawalRow[];
}

export interface CommissionAuditReport {
  summary: CommissionAuditSummary;
  agents: AgentCommissionAuditRow[];
}

export type PayoutRiskLevel = "safe" | "warning" | "high_risk";

export interface PayoutSafetyAssessment {
  level: PayoutRiskLevel;
  reason: string;
  varianceGhs: number;
  verifiedMaxBalance: number;
}

/**
 * Evaluates whether a pending withdrawal request is financially backed by
 * verified delivered profits + deposits minus prior withdrawals.
 */
export function assessWithdrawalSafety(
  requestedAmount: number,
  agentAudit: Pick<
    AgentCommissionAuditRow,
    "expected_delivered_profit" | "credited_order_earnings" | "total_deposits" | "total_withdrawn" | "current_balance" | "variance_ghs"
  > | null | undefined,
): PayoutSafetyAssessment {
  if (!agentAudit) {
    return {
      level: "warning",
      reason: "No audit record yet — verify wallet ledger before paying.",
      varianceGhs: 0,
      verifiedMaxBalance: 0,
    };
  }

  const varianceGhs = Number((Number(agentAudit.credited_order_earnings) - Number(agentAudit.expected_delivered_profit)).toFixed(2));
  const verifiedMaxBalance = Number(
    (
      Number(agentAudit.expected_delivered_profit) +
      Number(agentAudit.total_deposits) -
      Number(agentAudit.total_withdrawn)
    ).toFixed(2),
  );

  if (Number(agentAudit.current_balance) < 0) {
    return {
      level: "high_risk",
      reason: `Negative balance (GHS ${Number(agentAudit.current_balance).toFixed(2)}) after duplicate clawback`,
      varianceGhs,
      verifiedMaxBalance,
    };
  }

  if (varianceGhs > 0.05) {
    return {
      level: "high_risk",
      reason: `Wallet has GHS ${varianceGhs.toFixed(2)} more order earnings than delivered orders`,
      varianceGhs,
      verifiedMaxBalance,
    };
  }

  if (requestedAmount > Math.max(0, Number(agentAudit.current_balance)) + 0.01) {
    return {
      level: "warning",
      reason: `Requested GHS ${requestedAmount.toFixed(2)} exceeds synced balance (GHS ${Number(agentAudit.current_balance).toFixed(2)})`,
      varianceGhs,
      verifiedMaxBalance,
    };
  }

  return {
    level: "safe",
    reason: "Ledger balanced (GHS 0.00 variance)",
    varianceGhs,
    verifiedMaxBalance,
  };
}

/**
 * Computes exact 1-tier, 2-tier, or 3-tier commission split without over-allocating
 * beyond the total margin (sellPrice - basePrice).
 */
export function computeTieredCommissionSplit(params: {
  basePrice: number;
  sellPrice: number;
  parentWholesalePrice?: number | null;
  hasParent: boolean;
  hasGrandparent: boolean;
}): { agentProfit: number; parentAgentProfit: number; grandparentAgentProfit: number; totalPool: number } {
  const totalPool = Math.max(0, Number((params.sellPrice - params.basePrice).toFixed(2)));
  if (totalPool <= 0) {
    return { agentProfit: 0, parentAgentProfit: 0, grandparentAgentProfit: 0, totalPool: 0 };
  }

  if (params.hasParent && params.hasGrandparent) {
    const parentAgentProfit = Number((totalPool * 0.25).toFixed(2));
    const grandparentAgentProfit = Number((totalPool * 0.1).toFixed(2));
    const agentProfit = Number((totalPool - parentAgentProfit - grandparentAgentProfit).toFixed(2));
    return { agentProfit, parentAgentProfit, grandparentAgentProfit, totalPool };
  }

  if (params.hasParent) {
    const wholesale = Math.min(params.sellPrice, Math.max(params.basePrice, Number(params.parentWholesalePrice ?? params.basePrice)));
    const agentProfit = Number(Math.max(0, params.sellPrice - wholesale).toFixed(2));
    const parentAgentProfit = Number(Math.max(0, wholesale - params.basePrice).toFixed(2));
    return { agentProfit, parentAgentProfit, grandparentAgentProfit: 0, totalPool };
  }

  return { agentProfit: totalPool, parentAgentProfit: 0, grandparentAgentProfit: 0, totalPool };
}

export function buildCommissionAuditCsv(agents: AgentCommissionAuditRow[]): string {
  const header = [
    "Store Name",
    "Agent Name",
    "Phone",
    "Expected Delivered Profit (GHS)",
    "Wallet Credited Earnings (GHS)",
    "Variance (GHS)",
    "Pending Processing Profit (GHS)",
    "Reversed Duplicates Count",
    "Reversed Earnings (GHS)",
    "Total Deposits (GHS)",
    "Total Withdrawn (GHS)",
    "Current Balance (GHS)",
  ].join(",");

  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;

  const lines = agents.map((a) =>
    [
      esc(a.store_name),
      esc(a.full_name),
      esc(a.phone),
      Number(a.expected_delivered_profit).toFixed(2),
      Number(a.credited_order_earnings).toFixed(2),
      Number(a.variance_ghs).toFixed(2),
      Number(a.pending_processing_profit).toFixed(2),
      Number(a.reversed_duplicate_count),
      Number(a.reversed_order_earnings).toFixed(2),
      Number(a.total_deposits).toFixed(2),
      Number(a.total_withdrawn).toFixed(2),
      Number(a.current_balance).toFixed(2),
    ].join(","),
  );

  return [header, ...lines].join("\n");
}

export function buildAgentStatementCsv(statement: AgentStatementReport): string {
  const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const fmt = (n: number | undefined | null) => Number(n ?? 0).toFixed(2);
  const p = statement.profile;
  const s = statement.summary;
  const ratePct = Math.round(Number(p.recovery_rate ?? 0.2) * 100);

  const lines: string[] = [
    "ONEGIG AGENT STATEMENT OF ACCOUNT",
    `Generated At,${esc(statement.generated_at)}`,
    `Agent Name,${esc(p.full_name)}`,
    `Store Name,${esc(p.store_name)}`,
    `Phone,${esc(p.phone)}`,
    "",
    "ACCOUNT SUMMARY,AMOUNT (GHS),NOTES",
    `Withdrawable Wallet Balance,${fmt(p.current_balance)},Available immediately for withdrawal`,
    `Gradual Recovery Remaining,${fmt(p.recovery_balance)},${esc(`${ratePct}% per delivered sale (${100 - ratePct}% goes straight to wallet)`)}`,
    `Initial Recovery Balance,${fmt(p.recovery_initial_balance)},Moved from overpaid duplicate credits`,
    `Recovered So Far,${fmt(s.total_recovered_ghs)},Automatically paid down from new delivered sales`,
    "",
    "LEDGER RECONCILIATION,COUNT,AMOUNT (GHS)",
    `Valid Delivered Order Commissions,${s.valid_earning_count},${fmt(s.true_earned_ghs)}`,
    `Duplicate Credits Removed (2x/3x bug),${s.duplicate_rows_removed},${fmt(s.duplicate_ghs_removed)}`,
    `Failed/Refunded Order Credits Removed,${s.failed_rows_removed},${fmt(s.failed_ghs_removed)}`,
    `Total Wallet Deposits,,${fmt(s.total_deposits_ghs)}`,
    `Total Wallet Purchases,,${fmt(s.total_wallet_purchases_ghs)}`,
    `Total MoMo Withdrawals Paid,,${fmt(s.total_withdrawals_ghs)}`,
    "",
    "PROOF OF DUPLICATE CREDITS REMOVED (BY ORDER)",
    "Order Ref,Date,Recipient Phone,Times Credited,Kept (1x),Duplicates Removed,True Profit Kept (GHS),Duplicate Removed (GHS)",
  ];

  if (statement.duplicate_orders.length === 0) {
    lines.push("None — no duplicate credits were found on this account.");
  } else {
    for (const d of statement.duplicate_orders) {
      lines.push(
        [
          esc(d.order_ref),
          esc(d.order_date),
          esc(d.recipient_phone),
          d.total_credits_posted,
          d.credits_kept,
          d.duplicates_removed,
          fmt(d.kept_ghs),
          fmt(d.removed_ghs),
        ].join(","),
      );
    }
  }

  lines.push("", "WITHDRAWAL PAYOUT HISTORY", "Date,Amount (GHS),MoMo Network,MoMo Number,Status,Note");
  if (statement.withdrawals.length === 0) {
    lines.push("No withdrawal requests yet.");
  } else {
    for (const w of statement.withdrawals) {
      lines.push(
        [esc(w.created_at), fmt(w.amount), esc(w.momo_network), esc(w.momo_number), esc(w.status), esc(w.admin_note)].join(","),
      );
    }
  }

  return lines.join("\n");
}
