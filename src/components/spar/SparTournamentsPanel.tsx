import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Clock,
  Coins,
  Eye,
  Gift,
  Loader2,
  Lock,
  Play,
  RefreshCw,
  ShieldCheck,
  Swords,
  Trophy,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import type { SparRoomRow } from "@/lib/spar/sparMultiplayer";
import {
  canRegisterForEvent,
  DEFAULT_SPAR_LEVELS,
  fetchSparTournaments,
  fetchTournamentEntries,
  fetchTournamentRooms,
  formatCountdown,
  getLevelColorClasses,
  registerForTournament,
  type SparLevelRow,
  type SparTournamentEntryRow,
  type SparTournamentRow,
} from "@/lib/spar/sparSocial";

export function SparTournamentsPanel({
  playerKey,
  playerName,
  playerWins = 0,
  levels = DEFAULT_SPAR_LEVELS,
  defaultPhone,
  onJoinMatchRoom,
  onWatchRoom,
}: {
  playerKey: string;
  playerName: string;
  playerWins?: number;
  levels?: SparLevelRow[];
  defaultPhone?: string | null;
  onJoinMatchRoom: (room: SparRoomRow) => void;
  onWatchRoom: (room: SparRoomRow) => void;
}) {
  const { toast } = useToast();
  const [tournaments, setTournaments] = useState<SparTournamentRow[]>([]);
  const [filterType, setFilterType] = useState<"all" | "tournament" | "challenge">("all");
  const [entriesMap, setEntriesMap] = useState<Record<string, SparTournamentEntryRow[]>>({});
  const [roomsMap, setRoomsMap] = useState<Record<string, SparRoomRow[]>>({});
  const [loading, setLoading] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const [regTarget, setRegTarget] = useState<SparTournamentRow | null>(null);
  const [regPhone, setRegPhone] = useState(defaultPhone || "");
  const [regBusy, setRegBusy] = useState(false);

  useEffect(() => {
    if (defaultPhone && !regPhone) setRegPhone(defaultPhone);
  }, [defaultPhone, regPhone]);

  useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const list = await fetchSparTournaments();
      setTournaments(list);
      const entriesRes = await Promise.all(
        list.slice(0, 8).map(async (t) => [t.id, await fetchTournamentEntries(t.id)] as const),
      );
      setEntriesMap(Object.fromEntries(entriesRes));

      const activeOnes = list.filter((t) => t.status === "in_progress" || t.status === "completed").slice(0, 6);
      const roomsRes = await Promise.all(
        activeOnes.map(async (t) => [t.id, await fetchTournamentRooms(t.id)] as const),
      );
      setRoomsMap(Object.fromEntries(roomsRes));
    } catch (err: any) {
      toast({ title: "Could not load tournaments", description: err?.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  const handleConfirmRegister = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!regTarget) return;
    const cleanDigits = regPhone.replace(/\D/g, "");
    if (regTarget.prize_type === "data_bundle" && cleanDigits.length < 9) {
      toast({
        title: "Phone number needed",
        description: "Enter your phone number so we can deliver your Data Bundle if you win!",
        variant: "destructive",
      });
      return;
    }
    setRegBusy(true);
    try {
      await registerForTournament(regTarget.id, playerKey, playerName, regPhone.trim() || undefined);
      toast({
        title: "Registered! 🏆",
        description: `You're in for ${regTarget.title}. We'll notify you when Round 1 starts!`,
      });
      setRegTarget(null);
      void loadAll();
    } catch (err: any) {
      toast({ title: "Registration failed", description: err?.message, variant: "destructive" });
    } finally {
      setRegBusy(false);
    }
  };

  const visibleEvents = tournaments.filter((t) => {
    if (filterType === "all") return true;
    return (t.event_type || "tournament") === filterType;
  });

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-lg font-black text-foreground">Tournaments & Challenges</h2>
          <p className="text-xs text-muted-foreground">
            Win matches to level up and unlock higher-tier cash & data bundle challenges.
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => void loadAll()} disabled={loading} className="h-9 rounded-xl text-xs font-semibold">
          <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5", loading && "animate-spin")} /> Refresh
        </Button>
      </div>

      {/* Filter pills: All / Tournaments / Challenges */}
      <div className="flex flex-wrap items-center gap-1.5">
        {(
          [
            { id: "all", label: "All Events" },
            { id: "tournament", label: "Tournaments" },
            { id: "challenge", label: "Challenges" },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilterType(tab.id)}
            className={cn(
              "rounded-xl border px-3 py-1.5 text-xs font-bold transition-colors",
              filterType === tab.id
                ? "border-primary bg-primary text-primary-foreground shadow-soft"
                : "border-border bg-card text-muted-foreground hover:text-foreground",
            )}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {loading && tournaments.length === 0 ? (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-border bg-card py-12 text-xs text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Loading tournaments & challenges…
        </div>
      ) : visibleEvents.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card px-5 py-10 text-center">
          <Trophy className="mx-auto h-9 w-9 text-amber-500/60" />
          <h3 className="mt-3 text-base font-bold text-foreground">
            No active {filterType === "challenge" ? "challenges" : "tournaments"} right now
          </h3>
          <p className="mx-auto mt-1 max-w-sm text-xs text-muted-foreground">
            Keep winning matches to level up, and enable push alerts above to get notified the instant an Admin launches the next cash or data bundle event!
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {visibleEvents.map((t) => {
            const entries = entriesMap[t.id] ?? [];
            const rooms = roomsMap[t.id] ?? [];
            const isRegistered = entries.some((e) => e.player_key === playerKey);
            const myActiveMatch = rooms.find(
              (r) => r.status === "playing" && (r.host_key === playerKey || r.guest_key === playerKey),
            );
            const spotsLeft = Math.max(0, t.max_players - entries.length);
            const eligibility = canRegisterForEvent(playerWins, t, levels);
            const reqColor = eligibility.requiredLevel
              ? getLevelColorClasses(eligibility.requiredLevel.badge_color)
              : null;
            const isChallenge = (t.event_type || "tournament") === "challenge";
            const unlockPct =
              eligibility.minWins > 0
                ? Math.min(100, Math.round((Math.min(playerWins, eligibility.minWins) / eligibility.minWins) * 100))
                : 100;

            return (
              <article
                key={t.id}
                className="overflow-hidden rounded-2xl border border-border bg-card shadow-soft"
              >
                <div
                  className={cn(
                    "h-1",
                    isChallenge
                      ? "bg-gradient-to-r from-sky-400 via-violet-500 to-rose-500"
                      : "bg-gradient-to-r from-amber-400 via-emerald-500 to-violet-500",
                  )}
                />
                <div className="space-y-4 p-4 sm:p-5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="flex min-w-0 items-start gap-3">
                      <div
                        className={cn(
                          "flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl",
                          isChallenge ? "bg-violet-500/15 text-violet-500" : "bg-amber-500/15 text-amber-500",
                        )}
                      >
                        {isChallenge ? <Swords className="h-5 w-5" /> : <Trophy className="h-5 w-5" />}
                      </div>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            className={cn(
                              "rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider",
                              isChallenge ? "bg-violet-500/15 text-violet-600 dark:text-violet-300" : "bg-primary/15 text-primary",
                            )}
                          >
                            {isChallenge ? "Challenge" : "Tournament"}
                          </span>
                          <span className="rounded-full bg-secondary px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                            {t.status === "open"
                              ? "Open"
                              : t.status === "in_progress"
                                ? `Live · Round ${t.current_round}`
                                : t.status === "completed"
                                  ? "Completed"
                                  : "Cancelled"}
                          </span>
                          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2.5 py-0.5 text-[10px] font-extrabold text-amber-600 dark:text-amber-300">
                            {t.prize_type === "money" ? <Coins className="h-3 w-3" /> : <Gift className="h-3 w-3" />}
                            Prize: {t.prize_label}
                          </span>
                        </div>
                        <h3 className="mt-1.5 text-lg font-black text-foreground">{t.title}</h3>
                        {t.description && (
                          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">{t.description}</p>
                        )}
                      </div>
                    </div>

                    {t.status === "open" && (
                      <div className="flex shrink-0 flex-row items-center justify-between gap-2.5 sm:flex-col sm:items-end">
                        <div className="rounded-xl border border-border bg-secondary/50 px-3 py-1.5 text-center">
                          <p className="flex items-center justify-center gap-1 text-[9px] font-bold uppercase tracking-wider text-muted-foreground">
                            <Clock className="h-2.5 w-2.5" /> Starts In
                          </p>
                          <p className="font-mono text-sm font-extrabold tabular-nums text-foreground">
                            {formatCountdown(t.starts_at, nowMs)}
                          </p>
                        </div>

                        {isRegistered ? (
                          <span className="inline-flex h-10 items-center gap-1.5 rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 text-xs font-bold text-emerald-600 dark:text-emerald-400">
                            <CheckCircle2 className="h-4 w-4" /> Registered
                          </span>
                        ) : !eligibility.eligible ? (
                          <Button
                            type="button"
                            disabled
                            variant="outline"
                            className="h-10 rounded-xl border-amber-500/35 bg-amber-500/10 px-4 text-xs font-bold text-amber-700 opacity-100 dark:text-amber-300"
                          >
                            <Lock className="mr-1.5 h-3.5 w-3.5" />
                            Need {eligibility.winsNeeded} more {eligibility.winsNeeded === 1 ? "win" : "wins"}
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            disabled={spotsLeft === 0}
                            onClick={() => setRegTarget(t)}
                            className="h-10 rounded-xl bg-emerald-500 px-5 text-xs font-extrabold text-slate-950 hover:bg-emerald-400"
                          >
                            {spotsLeft === 0 ? "Event Full" : "Register Now"}
                          </Button>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Win / Level Requirement Bar */}
                  {eligibility.minWins > 0 && (
                    <div
                      className={cn(
                        "rounded-xl border px-3 py-2.5 text-xs",
                        eligibility.eligible
                          ? "border-emerald-500/30 bg-emerald-500/10"
                          : "border-amber-500/30 bg-amber-500/10",
                      )}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 font-bold text-foreground">
                          {eligibility.eligible ? (
                            <ShieldCheck className="h-3.5 w-3.5 text-emerald-500" />
                          ) : (
                            <Lock className="h-3.5 w-3.5 text-amber-500" />
                          )}
                          <span>
                            Requires{" "}
                            {eligibility.requiredLevel ? (
                              <span className={cn("font-extrabold", reqColor?.text)}>
                                Lv.{eligibility.requiredLevel.level_number} {eligibility.requiredLevel.name}
                              </span>
                            ) : (
                              `${eligibility.minWins}+ Wins`
                            )}{" "}
                            ({eligibility.minWins}+ wins)
                          </span>
                        </span>
                        <span className="font-mono text-[11px] font-bold tabular-nums text-muted-foreground">
                          {eligibility.eligible
                            ? `Unlocked (${playerWins} wins)`
                            : `${playerWins} / ${eligibility.minWins} wins`}
                        </span>
                      </div>
                      {!eligibility.eligible && (
                        <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-background/70">
                          <div
                            className="h-full rounded-full bg-amber-500 transition-all"
                            style={{ width: `${unlockPct}%` }}
                          />
                        </div>
                      )}
                    </div>
                  )}

                  {/* Metadata Badges */}
                  <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-muted-foreground">
                    <span className="inline-flex items-center gap-1 rounded-lg bg-secondary/60 px-2.5 py-1">
                      <Users className="h-3 w-3" /> {entries.length}/{t.max_players} Players
                    </span>
                    <span className="rounded-lg bg-secondary/60 px-2.5 py-1">Single Elimination</span>
                    <span className="rounded-lg bg-secondary/60 px-2.5 py-1">First to {t.target_score} pts</span>
                    {eligibility.minWins === 0 && (
                      <span className="rounded-lg bg-sky-500/15 px-2.5 py-1 font-bold text-sky-600 dark:text-sky-300">
                        Open to All Levels
                      </span>
                    )}
                    <span className="rounded-lg bg-emerald-500/15 px-2.5 py-1 font-bold text-emerald-600 dark:text-emerald-400">
                      Entry FREE
                    </span>
                  </div>

                  {/* My Active Match Callout */}
                  {myActiveMatch && (
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3">
                      <div className="text-xs">
                        <p className="font-extrabold text-foreground">Your Round {t.current_round} match is LIVE!</p>
                        <p className="text-muted-foreground">
                          {myActiveMatch.host_name} vs {myActiveMatch.guest_name} (Room {myActiveMatch.code})
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => onJoinMatchRoom(myActiveMatch)}
                        className="h-9 rounded-xl bg-amber-400 px-4 text-xs font-extrabold text-slate-950 hover:bg-amber-300"
                      >
                        <Play className="mr-1.5 h-3.5 w-3.5 fill-current" /> Play My Match
                      </Button>
                    </div>
                  )}

                  {/* Champion Banner */}
                  {t.status === "completed" && t.winner_name && (
                    <div className="flex items-center gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2.5 text-xs font-bold text-emerald-700 dark:text-emerald-300">
                      <Trophy className="h-4 w-4 shrink-0 text-amber-500" />
                      <span>
                        Champion: {t.winner_name} · Won {t.prize_label}
                      </span>
                    </div>
                  )}

                  {/* Live Bracket Matches (Spectatable!) */}
                  {rooms.length > 0 && (
                    <div className="space-y-2 border-t border-border pt-3">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-muted-foreground">
                        Tournament Matches
                      </p>
                      <div className="grid gap-2 sm:grid-cols-2">
                        {rooms.map((r) => (
                          <div
                            key={r.id}
                            className="flex items-center justify-between gap-2 rounded-xl border border-border bg-background px-3 py-2 text-xs"
                          >
                            <div className="min-w-0">
                              <p className="truncate font-bold text-foreground">
                                {r.host_name} ({r.game_state?.scores?.human ?? 0}) vs {r.guest_name} (
                                {r.game_state?.scores?.computer ?? 0})
                              </p>
                              <p className="text-[10px] text-muted-foreground">
                                Round {(r as any).tournament_round || 1} ·{" "}
                                {r.status === "finished" ? "Finished" : "Playing now"}
                              </p>
                            </div>
                            {r.status === "playing" && (
                              <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                onClick={() => onWatchRoom(r)}
                                className="h-7 shrink-0 rounded-lg px-2.5 text-[11px] font-bold"
                              >
                                <Eye className="mr-1 h-3 w-3" /> Watch
                              </Button>
                            )}
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Registration Modal */}
      <Dialog open={Boolean(regTarget)} onOpenChange={(open) => !open && setRegTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Register for {regTarget?.title}</DialogTitle>
            <DialogDescription>
              Prize: <strong>{regTarget?.prize_label}</strong>. Enter your phone number so we can send SMS match alerts and deliver your prize if you win!
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleConfirmRegister} className="space-y-3">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground">Phone Number (Ghana)</label>
              <Input
                type="tel"
                value={regPhone}
                onChange={(e) => setRegPhone(e.target.value)}
                placeholder="024xxxxxxx"
                className="h-11 rounded-xl text-base font-semibold"
              />
            </div>
            <DialogFooter className="gap-2">
              <Button type="button" variant="outline" onClick={() => setRegTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" disabled={regBusy} className="font-bold">
                {regBusy && <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />}
                Confirm Free Entry
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
