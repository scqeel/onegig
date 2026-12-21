export type WithdrawalStatus = "pending" | "approved" | "paid" | "rejected" | "reversed";
export type WithdrawalAction = "approve" | "mark_paid" | "reject" | "reverse";

export function getAllowedWithdrawalActions(status: string): WithdrawalAction[] {
  switch (status) {
    case "pending":
      return ["mark_paid", "reject", "reverse"];
    case "approved":
      return ["mark_paid", "reject", "reverse"];
    case "paid":
      return ["reverse"];
    case "rejected":
    case "reversed":
    default:
      return [];
  }
}

export function canPerformWithdrawalAction(status: string, action: WithdrawalAction): boolean {
  return getAllowedWithdrawalActions(status).includes(action);
}

export function getWithdrawalStatusStyle(status: string): { label: string; className: string } {
  switch (status) {
    case "paid":
      return {
        label: "Paid",
        className: "border-emerald-500/25 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
      };
    case "approved":
      return {
        label: "Approved",
        className: "border-sky-500/25 bg-sky-500/10 text-sky-600 dark:text-sky-400",
      };
    case "rejected":
      return {
        label: "Rejected",
        className: "border-rose-500/25 bg-rose-500/10 text-rose-600 dark:text-rose-400",
      };
    case "reversed":
      return {
        label: "Reversed",
        className: "border-purple-500/25 bg-purple-500/10 text-purple-600 dark:text-purple-400",
      };
    case "pending":
    default:
      return {
        label: "Pending",
        className: "border-amber-500/25 bg-amber-500/10 text-amber-600 dark:text-amber-400",
      };
  }
}
