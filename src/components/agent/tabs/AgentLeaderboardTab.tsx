import { useQuery } from "@tanstack/react-query";
import { Award, Medal, Trophy, Zap } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { formatGHS } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  AdminBadge,
  AdminEmptyState,
  AdminListSkeleton,
  AdminPanel,
  AdminStatTile,
  adminTable,
  type AdminTone,
} from "@/components/admin/ui/AdminUi";

interface LeaderboardEntry {
  id: string;
  store_name: string;
  store_slug: string;
  count: number;
  volume: number;
}

interface ResellerTier {
  name: string;
  nextTierName: string;
  minimumSales: number;
  nextTierSales: number;
  tone: AdminTone;
}

const WEEKLY_BOOSTER_TARGET_SALES = 30;

const RESELLER_TIERS: ResellerTier[] = [
  { name: "Elite", nextTierName: "Elite", minimumSales: 1000, nextTierSales: 1000, tone: "danger" },
  { name: "Platinum", nextTierName: "Elite", minimumSales: 200, nextTierSales: 1000, tone: "info" },
  { name: "Gold", nextTierName: "Platinum", minimumSales: 50, nextTierSales: 200, tone: "warning" },
  { name: "Silver", nextTierName: "Gold", minimumSales: 10, nextTierSales: 50, tone: "neutral" },
  { name: "Bronze", nextTierName: "Silver", minimumSales: 0, nextTierSales: 10, tone: "neutral" },
];

function resellerTierForSales(salesCount: number) {
  return RESELLER_TIERS.find((resellerTier) => salesCount >= resellerTier.minimumSales) ?? RESELLER_TIERS[RESELLER_TIERS.length - 1];
}

function tierProgressPercent(salesCount: number, resellerTier: ResellerTier) {
  if (resellerTier.nextTierSales <= resellerTier.minimumSales) return 100;
  const progressRatio = (salesCount - resellerTier.minimumSales) / (resellerTier.nextTierSales - resellerTier.minimumSales);
  return Math.min(100, Math.max(0, Math.round(progressRatio * 100)));
}

function ProgressBar({ percent }: { percent: number }) {
  return (
    <div className="h-2 overflow-hidden rounded-full bg-secondary">
      <div className="h-full rounded-full bg-primary transition-[width] duration-700" style={{ width: `${percent}%` }} />
    </div>
  );
}

export function AgentLeaderboardTab({ agentProfile }: { agentProfile: any }) {
  const { data: leaderboardEntries, isLoading } = useQuery({
    queryKey: ["agent-leaderboard"],
    queryFn: async () => {
      // The RPC is missing from the generated Supabase types, so its result is typed here.
      const { data: leaderboardRows, error } = await (supabase.rpc as any)("get_agent_leaderboard");
      if (error) throw error;
      return ((leaderboardRows ?? []) as LeaderboardEntry[]).map((leaderboardRow) => ({
        ...leaderboardRow,
        count: Number(leaderboardRow.count ?? 0),
        volume: Number(leaderboardRow.volume ?? 0),
      }));
    },
  });

  const rankedAgents = leaderboardEntries ?? [];
  const myRankIndex = rankedAgents.findIndex((rankedAgent) => rankedAgent.id === agentProfile.id);
  const myStats = myRankIndex >= 0 ? rankedAgents[myRankIndex] : { count: 0, volume: 0 };
  const myTier = resellerTierForSales(myStats.count);
  const myTierProgress = tierProgressPercent(myStats.count, myTier);
  const salesToNextTier = Math.max(0, myTier.nextTierSales - myStats.count);
  const boosterProgress = Math.min(100, Math.round((myStats.count / WEEKLY_BOOSTER_TARGET_SALES) * 100));

  return (
    <div className="space-y-4 md:space-y-5">
      <div className="grid grid-cols-2 gap-3 md:gap-4 xl:grid-cols-4">
        <AdminStatTile label="Your rank" value={myRankIndex >= 0 ? `#${myRankIndex + 1}` : "—"} icon={Trophy} tone="warning" hint={`of ${rankedAgents.length.toLocaleString()} agents`} />
        <AdminStatTile label="Reseller tier" value={myTier.name} icon={Award} tone={myTier.tone} />
        <AdminStatTile label="Delivered sales" value={myStats.count.toLocaleString()} icon={Medal} />
        <AdminStatTile label="Sales volume" value={formatGHS(myStats.volume)} icon={Zap} tone="primary" />
      </div>

      <AdminPanel title="Tier progress" description="Tiers are based on your delivered sales." icon={Award}>
        <div className="px-5 pb-5">
          <div className="mb-2 flex items-center justify-between text-xs text-muted-foreground">
            <span className="font-medium text-foreground">{myTier.name}</span>
            <span className="tabular-nums">{myTierProgress}%</span>
            <span>{myTier.nextTierName}</span>
          </div>
          <ProgressBar percent={myTierProgress} />
          <p className="mt-2 text-xs text-muted-foreground">
            {salesToNextTier > 0
              ? `${salesToNextTier.toLocaleString()} more delivered sales to reach ${myTier.nextTierName}.`
              : "You're at the top tier."}
          </p>
        </div>
      </AdminPanel>

      <div className="grid gap-4 md:gap-5 lg:grid-cols-3">
        <AdminPanel divided className="lg:col-span-2" title="Top resellers" description="Ranked by delivered sales volume">
          {isLoading ? (
            <div className="p-5">
              <AdminListSkeleton rowCount={6} />
            </div>
          ) : rankedAgents.length === 0 ? (
            <AdminEmptyState icon={Trophy} title="No rankings yet" description="Rankings appear once agents complete sales." />
          ) : (
            <div className={adminTable.wrapper}>
              <table className={`${adminTable.table} min-w-[520px]`}>
                <thead>
                  <tr className={adminTable.headRow}>
                    <th className={`${adminTable.headCell} w-16`}>Rank</th>
                    <th className={adminTable.headCell}>Store</th>
                    <th className={`${adminTable.headCell} text-right`}>Sales</th>
                    <th className={`${adminTable.headCell} text-right`}>Volume</th>
                    <th className={adminTable.headCell}>Tier</th>
                  </tr>
                </thead>
                <tbody className={adminTable.body}>
                  {rankedAgents.map((rankedAgent, rankIndex) => {
                    const isCurrentAgent = rankedAgent.id === agentProfile.id;
                    const agentTier = resellerTierForSales(rankedAgent.count);
                    return (
                      <tr key={rankedAgent.id} className={cn(adminTable.row, isCurrentAgent && "bg-primary/[0.06] hover:bg-primary/10")}>
                        <td className={`${adminTable.cell} font-semibold tabular-nums text-foreground`}>
                          {rankIndex < 3 ? ["🥇", "🥈", "🥉"][rankIndex] : `#${rankIndex + 1}`}
                        </td>
                        <td className={adminTable.cell}>
                          <span className="flex items-center gap-1.5 font-medium text-foreground">
                            {rankedAgent.store_name}
                            {isCurrentAgent && <AdminBadge tone="primary">You</AdminBadge>}
                          </span>
                          <span className="block text-xs text-muted-foreground">/store/{rankedAgent.store_slug}</span>
                        </td>
                        <td className={`${adminTable.cell} text-right tabular-nums text-muted-foreground`}>{rankedAgent.count.toLocaleString()}</td>
                        <td className={`${adminTable.cell} text-right font-semibold tabular-nums text-foreground`}>{formatGHS(rankedAgent.volume)}</td>
                        <td className={adminTable.cell}>
                          <AdminBadge tone={agentTier.tone}>{agentTier.name}</AdminBadge>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </AdminPanel>

        <div className="space-y-4 md:space-y-5">
          <AdminPanel title="Weekly booster" description={`Reach ${WEEKLY_BOOSTER_TARGET_SALES} delivered sales for a GH₵50 wallet bonus.`} icon={Zap}>
            <div className="px-5 pb-5">
              <div className="mb-2 flex justify-between text-xs text-muted-foreground">
                <span>
                  {myStats.count.toLocaleString()} / {WEEKLY_BOOSTER_TARGET_SALES} sales
                </span>
                <span className="tabular-nums">{boosterProgress}%</span>
              </div>
              <ProgressBar percent={boosterProgress} />
            </div>
          </AdminPanel>

          <AdminPanel title="Monthly volume champion" icon={Trophy}>
            <p className="px-5 pb-5 text-xs leading-relaxed text-muted-foreground">
              The agent with the highest sales volume at month end is crowned Volume Champion and wins a{" "}
              <span className="font-semibold text-foreground">GH₵500</span> cash prize.
            </p>
          </AdminPanel>
        </div>
      </div>
    </div>
  );
}
