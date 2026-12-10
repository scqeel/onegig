import { useCallback, useEffect, useState } from "react";
import { Eye, Loader2, Radio, RefreshCw, Trophy } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import type { SparRoomRow } from "@/lib/spar/sparMultiplayer";
import { fetchLiveSpectatableRooms, fetchRoomByCode } from "@/lib/spar/sparSocial";

export function SparWatchLivePanel({
  onWatchRoom,
}: {
  onWatchRoom: (room: SparRoomRow) => void;
}) {
  const { toast } = useToast();
  const [rooms, setRooms] = useState<SparRoomRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [watchCode, setWatchCode] = useState("");
  const [finding, setFinding] = useState(false);

  const loadRooms = useCallback(async () => {
    setLoading(true);
    try {
      const list = await fetchLiveSpectatableRooms(20);
      setRooms(list);
    } catch {
      // Non-blocking
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRooms();
    const t = window.setInterval(() => void loadRooms(), 8000);
    return () => window.clearInterval(t);
  }, [loadRooms]);

  const handleWatchByCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (watchCode.trim().length < 4) return;
    setFinding(true);
    try {
      const room = await fetchRoomByCode(watchCode);
      if (!room) {
        toast({ title: "Room not found", description: "Check the room code and try again.", variant: "destructive" });
      } else {
        onWatchRoom(room);
      }
    } catch (err: any) {
      toast({ title: "Could not open room", description: err?.message, variant: "destructive" });
    } finally {
      setFinding(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="flex items-center gap-2 text-lg font-black text-foreground">
            <Radio className="h-4 w-4 text-rose-500 animate-pulse" /> Watch Live Games
          </h2>
          <p className="text-xs text-muted-foreground">
            Spectate ongoing matches in real time, drop comments, and send voice notes to the table!
          </p>
        </div>
        <Button type="button" variant="outline" size="sm" onClick={() => void loadRooms()} disabled={loading} className="h-9 rounded-xl text-xs font-semibold">
          <RefreshCw className={cn("mr-1.5 h-3.5 w-3.5", loading && "animate-spin")} /> Refresh
        </Button>
      </div>

      {/* Watch by Room Code */}
      <form onSubmit={handleWatchByCode} className="flex gap-2 rounded-2xl border border-border bg-card p-3.5 shadow-soft">
        <Input
          value={watchCode}
          onChange={(e) => setWatchCode(e.target.value.toUpperCase())}
          placeholder="Watch by room code (e.g. K7M4P2)"
          maxLength={8}
          className="h-10 rounded-xl font-mono text-sm font-bold uppercase tracking-widest"
        />
        <Button type="submit" disabled={finding || watchCode.trim().length < 4} className="h-10 rounded-xl px-4 text-xs font-bold">
          {finding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Eye className="mr-1.5 h-3.5 w-3.5" />}
          Watch
        </Button>
      </form>

      {loading && rooms.length === 0 ? (
        <div className="flex items-center justify-center gap-2 rounded-2xl border border-border bg-card py-12 text-xs text-muted-foreground">
          <Loader2 className="h-4 w-4 animate-spin" /> Scanning live tables…
        </div>
      ) : rooms.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-border bg-card px-5 py-10 text-center">
          <Eye className="mx-auto h-9 w-9 text-muted-foreground/40" />
          <h3 className="mt-3 text-base font-bold text-foreground">No live multiplayer matches right now</h3>
          <p className="mx-auto mt-1 max-w-sm text-xs text-muted-foreground">
            Challenge a friend, join Play Online, or enter a tournament—active tables appear right here for spectators!
          </p>
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          {rooms.map((r) => {
            const isTournament = Boolean((r as any).tournament_id);
            return (
              <article
                key={r.id}
                className="flex flex-col justify-between gap-3 rounded-2xl border border-border bg-card p-4 shadow-soft"
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-rose-500/15 px-2.5 py-0.5 text-[10px] font-extrabold uppercase text-rose-500">
                      <span className="h-1.5 w-1.5 rounded-full bg-rose-500 animate-pulse" /> LIVE
                    </span>
                    {isTournament ? (
                      <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-600 dark:text-amber-300">
                        <Trophy className="h-3 w-3" /> Tournament R{(r as any).tournament_round || 1}
                      </span>
                    ) : (
                      <span className="font-mono text-[11px] font-semibold text-muted-foreground">Room {r.code}</span>
                    )}
                  </div>

                  <div className="mt-3 flex items-center justify-between gap-2 text-sm font-extrabold text-foreground">
                    <span className="truncate">{r.host_name}</span>
                    <span className="shrink-0 rounded-lg bg-secondary px-2 py-0.5 font-mono text-xs tabular-nums">
                      {r.game_state?.scores?.human ?? 0} – {r.game_state?.scores?.computer ?? 0}
                    </span>
                    <span className="truncate text-right">{r.guest_name || "Guest"}</span>
                  </div>
                  <p className="mt-1 text-[11px] text-muted-foreground">
                    Hand {r.game_state?.handNumber ?? 1} · First to {r.target_score} pts
                  </p>
                </div>

                <Button type="button" onClick={() => onWatchRoom(r)} className="h-9 w-full rounded-xl text-xs font-bold">
                  <Eye className="mr-1.5 h-3.5 w-3.5" /> Watch & Chat Live
                </Button>
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
