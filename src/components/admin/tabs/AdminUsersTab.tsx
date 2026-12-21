import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Loader2, ShieldCheck, Store, Trash2, UserCog, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { AdminUserDetailsModal } from "@/components/dashboard/AdminUserDetailsModal";
import {
  AdminBadge,
  AdminEmptyState,
  AdminListSkeleton,
  AdminPanel,
  AdminSearchInput,
  AdminSegmentedControl,
  AdminStatGrid,
  AdminStatTile,
  type AdminTone,
} from "@/components/admin/ui/AdminUi";

const AVATAR_COLORS = [
  "bg-sky-600",
  "bg-emerald-600",
  "bg-amber-600",
  "bg-rose-600",
  "bg-teal-600",
  "bg-cyan-600",
  "bg-orange-600",
];

const ROLE_TONES: Record<string, AdminTone> = {
  admin: "danger",
  agent: "warning",
  user: "neutral",
};

type RoleFilter = "all" | "user" | "agent" | "admin";

function getInitials(displayName: string) {
  const nameParts = displayName.trim().split(/\s+/);
  return nameParts.length >= 2
    ? (nameParts[0][0] + nameParts[1][0]).toUpperCase()
    : displayName.slice(0, 2).toUpperCase();
}

function getAvatarColor(seed: string) {
  const characterSum = seed.split("").reduce((runningSum, character) => runningSum + character.charCodeAt(0), 0);
  return AVATAR_COLORS[characterSum % AVATAR_COLORS.length];
}

function UserAvatar({ displayName }: { displayName: string }) {
  return (
    <div
      className={cn(
        "flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white",
        getAvatarColor(displayName),
      )}
    >
      {getInitials(displayName)}
    </div>
  );
}

function detectNetworkFromPhone(phoneNumber: string) {
  let localNumber = phoneNumber.replace(/\D/g, "");
  if (localNumber.startsWith("233")) localNumber = "0" + localNumber.substring(3);
  const networkPrefix = localNumber.substring(0, 3);
  if (["024", "054", "055", "059", "025", "053"].includes(networkPrefix)) return "MTN";
  if (["020", "050"].includes(networkPrefix)) return "TELECEL";
  if (["027", "057", "026", "056"].includes(networkPrefix)) return "AIRTELTIGO";
  return "MTN";
}

export function AdminUsersTab() {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [searchText, setSearchText] = useState("");
  const [roleFilter, setRoleFilter] = useState<RoleFilter>("all");
  const [selectedUser, setSelectedUser] = useState<any | null>(null);
  const [verifyingUserId, setVerifyingUserId] = useState<string | null>(null);
  const [verifiedMomoNames, setVerifiedMomoNames] = useState<Record<string, string>>({});

  const verifyUserMomoName = async (userId: string, phoneNumber: string) => {
    setVerifyingUserId(userId);
    let localNumber = phoneNumber.replace(/\D/g, "");
    if (localNumber.startsWith("233")) localNumber = "0" + localNumber.substring(3);
    const momoNetwork = detectNetworkFromPhone(localNumber);
    try {
      const { data: resolveResult } = await supabase.functions.invoke("paystack-resolve", {
        body: { momo_number: localNumber, momo_network: momoNetwork },
      });
      if (resolveResult?.ok && resolveResult?.account_name) {
        setVerifiedMomoNames((previousNames) => ({ ...previousNames, [userId]: resolveResult.account_name }));
        toast({ title: "Name Verified", description: `${resolveResult.account_name}` });
      } else {
        setVerifiedMomoNames((previousNames) => ({ ...previousNames, [userId]: "Not Found" }));
        toast({ title: "Verification Failed", description: resolveResult?.error || "Could not resolve name", variant: "destructive" });
      }
    } catch (verificationError: any) {
      setVerifiedMomoNames((previousNames) => ({ ...previousNames, [userId]: "Error" }));
      toast({ title: "Verification Error", description: verificationError.message, variant: "destructive" });
    } finally {
      setVerifyingUserId(null);
    }
  };

  const { data: platformUsers, isLoading } = useQuery({
    queryKey: ["admin-users"],
    queryFn: async () => {
      const [profilesResponse, rolesResponse, agentProfilesResponse] = await Promise.all([
        supabase.from("profiles").select("id, full_name, username, email, phone").order("created_at", { ascending: false }),
        supabase.from("user_roles").select("user_id, role"),
        supabase.from("agent_profiles").select("id, user_id, store_name, store_slug, activation_paid"),
      ]);

      const rolesByUserId = new Map<string, string[]>();
      (rolesResponse.data ?? []).forEach((roleRow: any) => {
        const existingRoles = rolesByUserId.get(roleRow.user_id) ?? [];
        rolesByUserId.set(roleRow.user_id, [...existingRoles, roleRow.role]);
      });

      const agentProfileByUserId = new Map<string, any>();
      (agentProfilesResponse.data ?? []).forEach((agentProfile: any) => {
        agentProfileByUserId.set(agentProfile.user_id, agentProfile);
      });

      return (profilesResponse.data ?? []).map((profileRow: any) => ({
        ...profileRow,
        roles: rolesByUserId.get(profileRow.id) ?? ["user"],
        agentProfile: agentProfileByUserId.get(profileRow.id) ?? null,
      }));
    },
  });

  const refreshUserQueries = () => {
    queryClient.invalidateQueries({ queryKey: ["admin-users"] });
    queryClient.invalidateQueries({ queryKey: ["admin-overview"] });
  };

  const removeUser = async (userId: string) => {
    if (!confirm("Are you sure you want to permanently delete this user?")) return;
    setBusyUserId(userId);
    const { error } = await supabase.functions.invoke("admin-delete-user", { body: { user_id: userId } });
    setBusyUserId(null);
    if (error) { toast({ title: "Delete failed", description: error.message, variant: "destructive" }); return; }
    toast({ title: "User deleted successfully" });
    refreshUserQueries();
  };

  const makeAgent = async (userId: string) => {
    setBusyUserId(userId);
    const { error } = await supabase.functions.invoke("admin-convert-agent", { body: { user_id: userId } });
    setBusyUserId(null);
    if (error) { toast({ title: "Conversion failed", description: error.message, variant: "destructive" }); return; }
    toast({ title: "Account promoted to agent" });
    refreshUserQueries();
  };

  const makeAdmin = async (userId: string) => {
    const securityCode = window.prompt("Enter the 4-digit security code to grant admin access:");
    if (!securityCode) return;
    setBusyUserId(userId);
    const { error } = await supabase.functions.invoke("admin-make-admin", { body: { user_id: userId, code: securityCode.trim() } });
    setBusyUserId(null);
    if (error) { toast({ title: "Conversion failed", description: error.message, variant: "destructive" }); return; }
    toast({ title: "Account promoted to admin!" });
    refreshUserQueries();
  };

  if (isLoading) return <AdminListSkeleton rowCount={6} />;

  const allUsers = platformUsers ?? [];
  const agentCount = allUsers.filter((platformUser: any) => platformUser.roles.includes("agent")).length;
  const adminCount = allUsers.filter((platformUser: any) => platformUser.roles.includes("admin")).length;
  const activeStoreCount = allUsers.filter((platformUser: any) => platformUser.agentProfile?.activation_paid).length;
  const customerCount = allUsers.filter(
    (platformUser: any) => !platformUser.roles.includes("agent") && !platformUser.roles.includes("admin"),
  ).length;

  const normalizedSearch = searchText.trim().toLowerCase();
  const visibleUsers = allUsers.filter((platformUser: any) => {
    const matchesRole =
      roleFilter === "all" ||
      (roleFilter === "user"
        ? !platformUser.roles.includes("agent") && !platformUser.roles.includes("admin")
        : platformUser.roles.includes(roleFilter));
    const matchesSearch =
      !normalizedSearch ||
      (platformUser.full_name ?? "").toLowerCase().includes(normalizedSearch) ||
      (platformUser.username ?? "").toLowerCase().includes(normalizedSearch) ||
      (platformUser.email ?? "").toLowerCase().includes(normalizedSearch) ||
      (platformUser.phone ?? "").includes(normalizedSearch);
    return matchesRole && matchesSearch;
  });

  const actionButtonClassName = "h-8 rounded-lg text-xs font-medium";

  return (
    <div className="space-y-4 md:space-y-5">
      <AdminStatGrid>
        <AdminStatTile label="All accounts" value={allUsers.length.toLocaleString()} icon={Users} />
        <AdminStatTile label="Customers" value={customerCount.toLocaleString()} icon={Users} tone="info" />
        <AdminStatTile label="Agents" value={agentCount.toLocaleString()} icon={UserCog} tone="warning" hint={`${activeStoreCount} with an active store`} />
        <AdminStatTile label="Admins" value={adminCount.toLocaleString()} icon={ShieldCheck} tone="danger" />
      </AdminStatGrid>

      <AdminPanel
        divided
        title="Accounts"
        description={`${visibleUsers.length.toLocaleString()} of ${allUsers.length.toLocaleString()} shown`}
        actions={
          <>
            <AdminSegmentedControl
              ariaLabel="Filter by role"
              value={roleFilter}
              onChange={setRoleFilter}
              options={[
                { value: "all", label: "All" },
                { value: "user", label: "Customers" },
                { value: "agent", label: "Agents" },
                { value: "admin", label: "Admins" },
              ]}
            />
            <AdminSearchInput value={searchText} onChange={setSearchText} placeholder="Name, email or phone" />
          </>
        }
      >
        {visibleUsers.length === 0 ? (
          <AdminEmptyState
            icon={Users}
            title={searchText || roleFilter !== "all" ? "No accounts match these filters" : "No accounts yet"}
            description={searchText || roleFilter !== "all" ? "Try another search or role." : undefined}
          />
        ) : (
          <ul className="divide-y divide-border">
            {visibleUsers.map((platformUser: any) => {
              const displayName = platformUser.full_name || platformUser.username || "Anonymous User";
              const isBusy = busyUserId === platformUser.id;
              const verifiedMomoName = verifiedMomoNames[platformUser.id];
              const momoLookupFailed = verifiedMomoName === "Not Found" || verifiedMomoName === "Error";
              const isAgent = platformUser.roles.includes("agent");

              return (
                <li
                  key={platformUser.id}
                  className="flex flex-col gap-3 px-5 py-4 transition-colors hover:bg-accent/40 lg:flex-row lg:items-center lg:justify-between"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <UserAvatar displayName={displayName} />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setSelectedUser(platformUser)}
                          className="truncate text-sm font-semibold text-foreground hover:text-primary"
                        >
                          {displayName}
                        </button>
                        {platformUser.roles.map((roleName: string) => (
                          <AdminBadge key={roleName} tone={ROLE_TONES[roleName] ?? "neutral"} className="capitalize">
                            {roleName}
                          </AdminBadge>
                        ))}
                        {isAgent && (
                          <AdminBadge tone={platformUser.agentProfile?.activation_paid ? "success" : "danger"}>
                            <Store className="h-3 w-3" />
                            {platformUser.agentProfile?.activation_paid ? "Store active" : "Store inactive"}
                          </AdminBadge>
                        )}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        {platformUser.email && <span className="truncate">{platformUser.email}</span>}
                        {platformUser.phone && <span className="font-mono">{platformUser.phone}</span>}
                        {platformUser.phone &&
                          (verifyingUserId === platformUser.id ? (
                            <span className="flex items-center gap-1 text-primary">
                              <Loader2 className="h-3 w-3 animate-spin" /> Verifying…
                            </span>
                          ) : verifiedMomoName ? (
                            <AdminBadge tone={momoLookupFailed ? "danger" : "success"}>
                              {momoLookupFailed ? `MoMo name: ${verifiedMomoName}` : `MoMo: ${verifiedMomoName}`}
                            </AdminBadge>
                          ) : (
                            <button
                              type="button"
                              onClick={() => verifyUserMomoName(platformUser.id, platformUser.phone)}
                              className="font-medium text-primary hover:underline"
                            >
                              Verify MoMo name
                            </button>
                          ))}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2 pl-12 lg:pl-0">
                    <Button variant="outline" size="sm" className={actionButtonClassName} onClick={() => setSelectedUser(platformUser)}>
                      Details
                    </Button>
                    {!isAgent && (
                      <Button variant="outline" size="sm" className={actionButtonClassName} disabled={isBusy} onClick={() => makeAgent(platformUser.id)}>
                        {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <><UserCog className="mr-1.5 h-3.5 w-3.5" />Make agent</>}
                      </Button>
                    )}
                    {isAgent && !platformUser.agentProfile?.activation_paid && (
                      <Button
                        variant="outline"
                        size="sm"
                        className={cn(actionButtonClassName, "text-emerald-600 hover:text-emerald-700 dark:text-emerald-400")}
                        disabled={isBusy}
                        onClick={() => makeAgent(platformUser.id)}
                      >
                        {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <><CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />Activate store</>}
                      </Button>
                    )}
                    {!platformUser.roles.includes("admin") && (
                      <Button variant="outline" size="sm" className={actionButtonClassName} disabled={isBusy} onClick={() => makeAdmin(platformUser.id)}>
                        {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <><ShieldCheck className="mr-1.5 h-3.5 w-3.5" />Make admin</>}
                      </Button>
                    )}
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label={`Delete ${displayName}`}
                      title="Delete user"
                      className="h-8 w-8 rounded-lg p-0 text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                      disabled={isBusy}
                      onClick={() => removeUser(platformUser.id)}
                    >
                      {isBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </AdminPanel>

      <AdminUserDetailsModal user={selectedUser} isOpen={!!selectedUser} onClose={() => setSelectedUser(null)} />
    </div>
  );
}
