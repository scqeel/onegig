import { Flame, Loader2, Medal, RefreshCw, Trophy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { SparLeaderboardEntry } from "@/lib/spar/sparMultiplayer";
import {
  DEFAULT_SPAR_LEVELS,
  getLevelColorClasses,
  resolvePlayerLevel,
  type SparLevelRow,
} from "@/lib/spar/sparSocial";

const RANK_BADGE_STYLES = [
  "bg-amber-400/20 text-amber-500 border-amber-400/40",
  "bg-slate-300/20 text-slate-400 border-slate-400/40",
  "bg-orange-400/20 text-orange-500 border-orange-400/40",
];

export function SparLeaderboardCard({
  entries,
  myPlayerKey,
  levels = DEFAULT_SPAR_LEVELS,
  loading,
  error,
  onRefresh,
  compact = false,
}: {
  entries: SparLeaderboardEntry[];
  myPlayerKey: string;
  levels?: SparLevelRow[];
  loading: boolean;
  error?: string | null;
  onRefresh: () => void;
  compact?: boolean;
}) {
  const visibleEntries = compact ? entries.slice(0, 5) : entries;

  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-card shadow-soft">
      <div className="flex items-center justify-between gap-2 border-b border-border bg-secondary/40 px-4 py-3">
        <div className="flex items-center gap-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-amber-500/15 text-amber-500">
            <Trophy className="h-4 w-4" />
          </div>
          <div>
            <h3 className="text-sm font-bold text-foreground">Top Players</h3>
            <p className="text-[11px] text-muted-foreground">Ranked by total Spar wins</p>
          </div>
        </div>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onRefresh}
          disabled={loading}
          aria-label="Refresh leaderboard"
          className="h-8 w-8 rounded-xl"
        >
          <RefreshCw className={cn("h-3.5 w-3.5", loading && "animate-spin")} />
        </Button>
      </div>

      <div className="p-3 sm:p-4">
        {loading && entries.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
            <Loader2 className="h-4 w-4 animate-spin" /> Loading leaderboard…
          </div>
        ) : error ? (
          <div className="rounded-xl border border-dashed border-border py-6 text-center text-xs text-muted-foreground">
            <p>{error}</p>
            <Button type="button" variant="outline" size="sm" onClick={onRefresh} className="mt-3 rounded-xl text-xs">
              Try again
            </Button>
          </div>
        ) : visibleEntries.length === 0 ? (
          <div className="rounded-xl border border-dashed border-border py-8 text-center">
            <Trophy className="mx-auto h-7 w-7 text-muted-foreground/40" />
            <p className="mt-2 text-sm font-semibold text-foreground">No ranked games yet</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Finish a match against the Computer, a friend, or online to claim #1 on the board!
            </p>
          </div>
        ) : (
          <ul className="divide-y divide-border/60">
            {visibleEntries.map((entry, idx) => {
              const lvl = resolvePlayerLevel(entry.wins, levels);
              const lvlStyle = getLevelColorClasses(lvl.current.badge_color);
              const isMe = entry.player_key === myPlayerKey;
              return (
                <li
                  key={entry.player_key}
                  className={cn(
                    "flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0",
                    isMe && "rounded-xl bg-primary/[0.06] px-2.5 -mx-2.5",
                  )}
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={cn(
                        "flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-xs font-extrabold tabular-nums",
                        RANK_BADGE_STYLES[idx] ?? "border-border bg-secondary text-muted-foreground",
                      )}
                    >
                      {idx < 3 ? <Medal className="h-3.5 w-3.5" /> : idx + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="flex items-center gap-1.5 truncate text-sm font-bold text-foreground">
                        <span className="truncate">{entry.display_name}</span>
                        {isMe && (
                          <span className="shrink-0 rounded-full bg-primary/15 px-1.5 py-0.5 text-[9px] font-bold uppercase text-primary">
                            You
                          </span>
                        )}
                      </p>
                      <p className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                        <span>#{idx + 1}</span>
                        <span>·</span>
                        <span className={cn("font-bold", lvlStyle.text)}>
                          Lv.{lvl.current.level_number} {lvl.current.name}
                        </span>
                        <span>·</span>
                        <span className="tabular-nums">
                          {entry.wins}W–{entry.losses}L
                        </span>
                        {entry.win_streak >= 2 && (
                          <span className="inline-flex items-center gap-0.5 font-semibold text-amber-500">
                            <Flame className="h-3 w-3" />
                            {entry.win_streak}
                          </span>
                        )}
                      </p>
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="text-sm font-extrabold tabular-nums text-foreground">{entry.wins}</p>
                    <p className="text-[9px] font-bold uppercase tracking-wider text-muted-foreground">Wins</p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
