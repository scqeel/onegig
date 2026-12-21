import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Activity, CheckCircle2, Code, RefreshCw, Terminal, X, XCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { formatGHS, timeAgo } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  AdminBadge,
  AdminEmptyState,
  AdminListSkeleton,
  AdminPanel,
  AdminSearchInput,
  AdminSegmentedControl,
  ADMIN_TONE_STYLES,
} from "@/components/admin/ui/AdminUi";

type AuditEventSource = "admin" | "ledger" | "fulfillment";
type AuditEventStatus = "success" | "error" | "processing" | "pending";
type AuditSourceFilter = "all" | AuditEventSource;

interface AuditEvent {
  id: string;
  source: AuditEventSource;
  event: string;
  status: AuditEventStatus;
  details: string;
  amount?: number;
  timestamp: string;
  payload: unknown;
}

const AUDIT_REFRESH_INTERVAL_MS = 15_000;

function AuditStatusIcon({ eventStatus }: { eventStatus: AuditEventStatus }) {
  const toneClassName =
    eventStatus === "success" ? ADMIN_TONE_STYLES.success : eventStatus === "error" ? ADMIN_TONE_STYLES.danger : ADMIN_TONE_STYLES.info;
  const StatusIcon = eventStatus === "success" ? CheckCircle2 : eventStatus === "error" ? XCircle : Activity;
  return (
    <span className={cn("flex h-8 w-8 shrink-0 items-center justify-center rounded-lg", toneClassName)}>
      <StatusIcon className="h-4 w-4" />
    </span>
  );
}

export function AdminAuditLogsTab() {
  const [searchText, setSearchText] = useState("");
  const [sourceFilter, setSourceFilter] = useState<AuditSourceFilter>("all");
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);

  const { data: auditEvents, isLoading, isFetching, refetch } = useQuery({
    queryKey: ["admin-audit-logs"],
    queryFn: async (): Promise<AuditEvent[]> => {
      // Admin actions, wallet transactions, and order status changes together make up the audit stream.
      const [adminAuditResponse, walletTransactionsResponse, ordersResponse] = await Promise.all([
        (async () => {
          try {
            const res = await (supabase.from as any)("admin_audit_logs")
              .select("id, admin_user_id, admin_name, action, entity_type, entity_id, summary, metadata, created_at")
              .order("created_at", { ascending: false })
              .limit(40);
            return res?.error ? { data: [] } : res;
          } catch {
            return { data: [] };
          }
        })(),
        supabase
          .from("wallet_transactions")
          .select("id, user_id, type, amount, status, description, created_at")
          .order("created_at", { ascending: false })
          .limit(40),
        supabase
          .from("orders")
          .select("id, reference, status, sell_price, recipient_phone, notes, updated_at, created_at, network:networks(name)")
          .order("updated_at", { ascending: false })
          .limit(40),
      ]);

      const combinedEvents: AuditEvent[] = [];

      (adminAuditResponse.data || []).forEach((logRow: any) => {
        const actionStr = String(logRow.action || "admin_action");
        const isDanger = actionStr.includes("reject") || actionStr.includes("reverse") || actionStr.includes("delete");
        combinedEvents.push({
          id: logRow.id,
          source: "admin",
          event: actionStr.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase()),
          status: isDanger ? "error" : "success",
          details: logRow.summary || `${logRow.admin_name || "Admin"} · ${actionStr}`,
          amount: typeof logRow.metadata?.amount === "number" ? logRow.metadata.amount : undefined,
          timestamp: logRow.created_at,
          payload: logRow,
        });
      });

      (walletTransactionsResponse.data || []).forEach((walletTransaction: any) => {
        combinedEvents.push({
          id: walletTransaction.id,
          source: "ledger",
          event: `Wallet ${walletTransaction.type.toUpperCase()}`,
          status: walletTransaction.status === "completed" ? "success" : "pending",
          details: walletTransaction.description || `${walletTransaction.type} of GHS ${walletTransaction.amount}`,
          amount: walletTransaction.amount,
          timestamp: walletTransaction.created_at,
          payload: walletTransaction,
        });
      });

      (ordersResponse.data || []).forEach((orderRow: any) => {
        combinedEvents.push({
          id: orderRow.id,
          source: "fulfillment",
          event: `Order ${orderRow.reference || orderRow.id.slice(0, 8)}`,
          status: orderRow.status === "delivered" ? "success" : orderRow.status === "failed" ? "error" : "processing",
          details: `${orderRow.network?.name || "Network"} · ${orderRow.recipient_phone} · ${orderRow.notes || orderRow.status}`,
          amount: orderRow.sell_price,
          timestamp: orderRow.updated_at || orderRow.created_at,
          payload: orderRow,
        });
      });

      combinedEvents.sort((firstEvent, secondEvent) => new Date(secondEvent.timestamp).getTime() - new Date(firstEvent.timestamp).getTime());
      return combinedEvents;
    },
    refetchInterval: AUDIT_REFRESH_INTERVAL_MS,
  });

  if (isLoading) return <AdminListSkeleton rowCount={8} />;

  const allEvents = auditEvents ?? [];
  const normalizedSearch = searchText.toLowerCase();
  const visibleEvents = allEvents.filter((auditEvent) => {
    if (sourceFilter !== "all" && auditEvent.source !== sourceFilter) return false;
    if (!normalizedSearch) return true;
    return (
      auditEvent.event.toLowerCase().includes(normalizedSearch) ||
      auditEvent.details.toLowerCase().includes(normalizedSearch) ||
      auditEvent.id.toLowerCase().includes(normalizedSearch)
    );
  });
  const selectedEvent = allEvents.find((auditEvent) => auditEvent.id === selectedEventId) ?? null;

  return (
    <div className="grid gap-4 md:gap-5 xl:grid-cols-[minmax(0,1fr)_400px]">
      <AdminPanel
        divided
        title="Event stream"
        description={
          <span className="flex items-center gap-1.5">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
            Live · refreshes every {AUDIT_REFRESH_INTERVAL_MS / 1000}s · {visibleEvents.length} events
          </span>
        }
        actions={
          <>
            <AdminSegmentedControl
              ariaLabel="Filter by source"
              value={sourceFilter}
              onChange={setSourceFilter}
              options={[
                { value: "all", label: "All" },
                { value: "admin", label: "Admin" },
                { value: "fulfillment", label: "Orders" },
                { value: "ledger", label: "Wallets" },
              ]}
            />
            <AdminSearchInput value={searchText} onChange={setSearchText} placeholder="Event, reference, detail…" className="sm:w-56" />
            <Button
              size="sm"
              variant="outline"
              onClick={() => refetch()}
              aria-label="Refresh events"
              className="h-9 w-9 rounded-lg p-0"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", isFetching && "animate-spin")} />
            </Button>
          </>
        }
      >
        {visibleEvents.length === 0 ? (
          <AdminEmptyState icon={Terminal} title="No matching events" />
        ) : (
          <ul className="max-h-[640px] divide-y divide-border overflow-y-auto">
            {visibleEvents.map((auditEvent) => {
              const isSelected = auditEvent.id === selectedEventId;
              return (
                <li key={`${auditEvent.source}-${auditEvent.id}`}>
                  <button
                    type="button"
                    onClick={() => setSelectedEventId(isSelected ? null : auditEvent.id)}
                    aria-pressed={isSelected}
                    className={cn(
                      "flex w-full items-center gap-3 px-5 py-3 text-left transition-colors",
                      isSelected ? "bg-primary/5" : "hover:bg-accent/40",
                    )}
                  >
                    <AuditStatusIcon eventStatus={auditEvent.status} />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="truncate text-sm font-medium text-foreground">{auditEvent.event}</span>
                        <AdminBadge className="font-mono uppercase">
                          {auditEvent.source === "admin" ? "admin" : auditEvent.source === "ledger" ? "wallet" : "order"}
                        </AdminBadge>
                      </span>
                      <span className="mt-0.5 block truncate text-xs text-muted-foreground">{auditEvent.details}</span>
                    </span>
                    <span className="shrink-0 text-right">
                      {auditEvent.amount !== undefined && (
                        <span className="block text-sm font-semibold tabular-nums text-foreground">{formatGHS(auditEvent.amount)}</span>
                      )}
                      <span className="block text-xs text-muted-foreground">{timeAgo(auditEvent.timestamp)}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        )}
      </AdminPanel>

      <AdminPanel
        divided
        className="xl:sticky xl:top-24 xl:self-start"
        icon={Code}
        title="Payload inspector"
        description={selectedEvent ? selectedEvent.event : "Select an event to see its raw record"}
        actions={
          selectedEvent && (
            <Button size="sm" variant="ghost" onClick={() => setSelectedEventId(null)} aria-label="Clear selection" className="h-8 w-8 rounded-lg p-0">
              <X className="h-4 w-4" />
            </Button>
          )
        }
      >
        {selectedEvent ? (
          <pre className="max-h-[560px] overflow-auto bg-secondary/40 p-4 font-mono text-xs leading-relaxed text-foreground">
            {JSON.stringify(selectedEvent.payload, null, 2)}
          </pre>
        ) : (
          <AdminEmptyState icon={Code} title="Nothing selected" description="Click an event in the stream to inspect its JSON." />
        )}
      </AdminPanel>
    </div>
  );
}
