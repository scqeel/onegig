import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bell,
  CheckCircle2,
  Coins,
  Gift,
  Loader2,
  Megaphone,
  Play,
  Plus,
  RefreshCw,
  Send,
  Smartphone,
  Trophy,
  Users,
  XCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { formatGHS } from "@/lib/format";
import { cn } from "@/lib/utils";
import {
  awardTournamentPrize,
  cancelSparTournament,
  createSparTournament,
  fetchAllAdminTournaments,
  fetchTournamentEntries,
  fetchTournamentRooms,
  notifyTournamentLaunched,
  pairBracketRound,
  startTournamentRound,
  type SparTournamentEntryRow,
  type SparTournamentRow,
  type TournamentPrizeType,
} from "@/lib/spar/sparSocial";
import type { SparRoomRow } from "@/lib/spar/sparMultiplayer";

const MAX_PLAYERS_OPTIONS = [4, 8, 16, 32];

export function AdminTournamentsTab() {
  const { user } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();

  // Create form state
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [prizeType, setPrizeType] = useState<TournamentPrizeType>("data_bundle");
  const [prizeAmount, setPrizeAmount] = useState("50");
  const [prizeBundleId, setPrizeBundleId] = useState("");
  const [targetScore, setTargetScore] = useState<5 | 10>(5);
  const [maxPlayers, setMaxPlayers] = useState<number>(8);
  const [startsInHours, setStartsInHours] = useState("24");
  const [sendPushOnCreate, setSendPushOnCreate] = useState(true);
  const [sendSmsOnCreate, setSendSmsOnCreate] = useState(false);
  const [smsAudience, setSmsAudience] = useState<"spar_players" | "all" | "test">("spar_players");
  const [testPhone, setTestPhone] = useState("");
  const [creating, setCreating] = useState(false);

  // Selected tournament for detail / bracket / prize awarding
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [winnerKeyInput, setWinnerKeyInput] = useState("");
  const [winnerPhoneOverride, setWinnerPhoneOverride] = useState("");

  const { data: bundles = [] } = useQuery({
    queryKey: ["admin-spar-prize-bundles"],
    queryFn: async () => {
      const { data, error } = await supabase
        .from("bundles")
        .select("id, size_label, size_mb, user_price, network:networks(name, code)")
        .eq("active", true)
        .order("size_mb", { ascending: true });
      if (error) throw error;
      return (data ?? []) as any[];
    },
  });

  const { data: tournaments = [], isLoading } = useQuery({
    queryKey: ["admin-spar-tournaments"],
    queryFn: fetchAllAdminTournaments,
  });

  const selectedTournament: SparTournamentRow | null =
    tournaments.find((t) => t.id === selectedId) ?? tournaments[0] ?? null;

  const { data: entries = [], refetch: refetchEntries } = useQuery({
    queryKey: ["admin-spar-entries", selectedTournament?.id],
    enabled: Boolean(selectedTournament?.id),
    queryFn: () => fetchTournamentEntries(selectedTournament!.id),
  });

  const { data: rooms = [], refetch: refetchRooms } = useQuery({
    queryKey: ["admin-spar-rooms", selectedTournament?.id],
    enabled: Boolean(selectedTournament?.id),
    queryFn: () => fetchTournamentRooms(selectedTournament!.id),
  });

  const handleCreateTournament = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      toast({ title: "Enter tournament title", variant: "destructive" });
      return;
    }

    let computedPrizeLabel = "";
    let numericAmount: number | null = null;
    let chosenBundleId: string | null = null;

    if (prizeType === "money") {
      numericAmount = Number(prizeAmount);
      if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
        toast({ title: "Enter a valid cash prize amount", variant: "destructive" });
        return;
      }
      computedPrizeLabel = formatGHS(numericAmount);
    } else {
      const picked = bundles.find((b: any) => b.id === prizeBundleId);
      if (!picked) {
        toast({ title: "Select a Data Bundle prize", variant: "destructive" });
        return;
      }
      chosenBundleId = picked.id;
      const netName = Array.isArray(picked.network) ? picked.network[0]?.name : picked.network?.name;
      computedPrizeLabel = `${picked.size_label}${netName && !String(picked.size_label).toLowerCase().includes(String(netName).toLowerCase()) ? ` (${netName})` : ""}`;
    }

    const hours = Math.max(0.25, Number(startsInHours) || 24);
    const startsAt = new Date(Date.now() + hours * 60 * 60 * 1000).toISOString();

    setCreating(true);
    try {
      const created = await createSparTournament({
        title,
        description,
        prize_type: prizeType,
        prize_amount: numericAmount,
        prize_bundle_id: chosenBundleId,
        prize_label: computedPrizeLabel,
        target_score: targetScore,
        max_players: maxPlayers,
        starts_at: startsAt,
        created_by: user?.id ?? null,
      });

      setSelectedId(created.id);
      qc.invalidateQueries({ queryKey: ["admin-spar-tournaments"] });

      let notifySummary = "";
      if (sendPushOnCreate || sendSmsOnCreate) {
        try {
          const notifyRes = await notifyTournamentLaunched({
            tournament_id: created.id,
            send_push: sendPushOnCreate,
            send_sms: sendSmsOnCreate,
            audience: smsAudience,
            test_phone: smsAudience === "test" ? testPhone : undefined,
          });
          notifySummary = ` Alerts sent: ${notifyRes.pushSent} Push, ${notifyRes.smsSent} SMS.`;
        } catch (nErr: any) {
          notifySummary = ` Created, but notification failed: ${nErr?.message || "check logs"}`;
        }
      }

      toast({
        title: "Tournament Launched! 🏆",
        description: `${created.title} (${created.prize_label}) is live on /play.${notifySummary}`,
      });
      setTitle("");
      setDescription("");
    } catch (err: any) {
      toast({ title: "Failed to create tournament", description: err?.message, variant: "destructive" });
    } finally {
      setCreating(false);
    }
  };

  const handleBroadcastLaunch = async (t: SparTournamentRow) => {
    setBusyAction(`notify-${t.id}`);
    try {
      const res = await notifyTournamentLaunched({
        tournament_id: t.id,
        send_push: true,
        send_sms: sendSmsOnCreate,
        audience: smsAudience,
        test_phone: smsAudience === "test" ? testPhone : undefined,
      });
      toast({
        title: "Notifications Dispatched",
        description: `Sent ${res.pushSent} Web Push and ${res.smsSent} SMS alerts.`,
      });
    } catch (err: any) {
      toast({ title: "Broadcast failed", description: err?.message, variant: "destructive" });
    } finally {
      setBusyAction(null);
    }
  };

  const handleStartBracket = async (t: SparTournamentRow, currentEntries: SparTournamentEntryRow[], currentRooms: SparRoomRow[]) => {
    setBusyAction(`start-${t.id}`);
    try {
      let pool: Array<{ player_key: string; display_name: string }> = [];
      if (t.status === "open") {
        pool = currentEntries.map((e) => ({ player_key: e.player_key, display_name: e.display_name }));
      } else {
        // Gather winners of current round
        const roundRooms = currentRooms.filter((r) => (r as any).tournament_round === t.current_round);
        const unfinished = roundRooms.filter((r) => r.status !== "finished" || !r.winner_key);
        if (unfinished.length > 0) {
          toast({
            title: "Round still in progress",
            description: `${unfinished.length} match(es) in Round ${t.current_round} haven't finished yet.`,
            variant: "destructive",
          });
          setBusyAction(null);
          return;
        }
        pool = roundRooms.map((r) => ({
          player_key: r.winner_key!,
          display_name: r.winner_key === r.host_key ? r.host_name : r.guest_name || "Winner",
        }));
      }

      if (pool.length < 2) {
        toast({
          title: "Need at least 2 players",
          description: pool.length === 1 ? `${pool[0].display_name} is the final champion! Award their prize below.` : "Wait for more players to register.",
          variant: "destructive",
        });
        setBusyAction(null);
        return;
      }

      // Shuffle seeds on Round 1
      const shuffled = [...pool].sort(() => Math.random() - 0.5);
      const { matches, byePlayer } = pairBracketRound(shuffled, t.target_score);
      await startTournamentRound(t.id, matches);

      toast({
        title: t.status === "open" ? "Tournament Started!" : `Round ${t.current_round + 1} Started!`,
        description: `Created ${matches.length} live Spar room(s)${byePlayer ? ` (${byePlayer.display_name} gets a bye)` : ""}.`,
      });
      qc.invalidateQueries({ queryKey: ["admin-spar-tournaments"] });
      void refetchRooms();
    } catch (err: any) {
      toast({ title: "Could not start round", description: err?.message, variant: "destructive" });
    } finally {
      setBusyAction(null);
    }
  };

  const handleAwardPrize = async (t: SparTournamentRow) => {
    const chosenKey = winnerKeyInput || entries[0]?.player_key;
    if (!chosenKey) {
      toast({ title: "Select the tournament winner first", variant: "destructive" });
      return;
    }
    const winnerEntry = entries.find((e) => e.player_key === chosenKey);
    const phone = winnerPhoneOverride.trim() || winnerEntry?.phone || "";
    if (t.prize_type === "data_bundle" && phone.replace(/\D/g, "").length < 9) {
      toast({
        title: "Winner phone required",
        description: "Enter the winner's phone number to deliver their Data Bundle prize.",
        variant: "destructive",
      });
      return;
    }

    if (!confirm(`Award ${t.prize_label} to ${winnerEntry?.display_name || chosenKey}?`)) return;

    setBusyAction(`award-${t.id}`);
    try {
      const res = await awardTournamentPrize({
        tournament_id: t.id,
        winner_key: chosenKey,
        winner_name: winnerEntry?.display_name,
        winner_phone: phone || undefined,
      });
      toast({
        title: "Prize Awarded & Champion Notified! 🏆",
        description: res.awardNote,
      });
      setWinnerPhoneOverride("");
      qc.invalidateQueries({ queryKey: ["admin-spar-tournaments"] });
    } catch (err: any) {
      toast({ title: "Prize award failed", description: err?.message, variant: "destructive" });
    } finally {
      setBusyAction(null);
    }
  };

  const handleCancel = async (t: SparTournamentRow) => {
    if (!confirm(`Cancel tournament "${t.title}"?`)) return;
    setBusyAction(`cancel-${t.id}`);
    try {
      await cancelSparTournament(t.id);
      toast({ title: "Tournament cancelled" });
      qc.invalidateQueries({ queryKey: ["admin-spar-tournaments"] });
    } catch (err: any) {
      toast({ title: "Cancel failed", description: err?.message, variant: "destructive" });
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Create Tournament Card */}
      <form onSubmit={handleCreateTournament} className="rounded-2xl border border-border bg-card p-5 shadow-soft sm:p-6">
        <div className="mb-5 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-500">
            <Trophy className="h-5 w-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-foreground">Launch Spar Tournament</h2>
            <p className="text-xs text-muted-foreground">
              Set a Money (wallet credit) or Data Bundle prize and automatically notify players via Web Push & SMS.
            </p>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-foreground">Tournament Title</label>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Friday Spar Challenge"
              className="h-11 rounded-xl"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-foreground">Prize Type</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPrizeType("data_bundle")}
                className={cn(
                  "flex h-11 items-center justify-center gap-2 rounded-xl border text-xs font-bold transition-all",
                  prizeType === "data_bundle"
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background text-muted-foreground hover:text-foreground",
                )}
              >
                <Gift className="h-4 w-4" /> Data Bundle
              </button>
              <button
                type="button"
                onClick={() => setPrizeType("money")}
                className={cn(
                  "flex h-11 items-center justify-center gap-2 rounded-xl border text-xs font-bold transition-all",
                  prizeType === "money"
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background text-muted-foreground hover:text-foreground",
                )}
              >
                <Coins className="h-4 w-4" /> Cash / Money
              </button>
            </div>
          </div>

          {prizeType === "money" ? (
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground">Cash Prize Amount (GH₵)</label>
              <Input
                type="number"
                min="1"
                step="0.5"
                value={prizeAmount}
                onChange={(e) => setPrizeAmount(e.target.value)}
                placeholder="50"
                className="h-11 rounded-xl font-mono font-bold"
              />
            </div>
          ) : (
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground">Select Data Bundle Prize</label>
              <select
                value={prizeBundleId}
                onChange={(e) => setPrizeBundleId(e.target.value)}
                className="h-11 w-full rounded-xl border border-input bg-background px-3 text-sm font-medium text-foreground"
              >
                <option value="">Choose a bundle…</option>
                {bundles.map((b: any) => {
                  const netName = Array.isArray(b.network) ? b.network[0]?.name : b.network?.name;
                  return (
                    <option key={b.id} value={b.id}>
                      {netName ? `${netName} · ` : ""}
                      {b.size_label} ({formatGHS(b.user_price)})
                    </option>
                  );
                })}
              </select>
            </div>
          )}

          <div className="grid grid-cols-3 gap-2">
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground">Max Players</label>
              <select
                value={maxPlayers}
                onChange={(e) => setMaxPlayers(Number(e.target.value))}
                className="h-11 w-full rounded-xl border border-input bg-background px-2.5 text-sm font-bold text-foreground"
              >
                {MAX_PLAYERS_OPTIONS.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground">Play To</label>
              <select
                value={targetScore}
                onChange={(e) => setTargetScore(Number(e.target.value) as 5 | 10)}
                className="h-11 w-full rounded-xl border border-input bg-background px-2.5 text-sm font-bold text-foreground"
              >
                <option value={5}>5 pts</option>
                <option value={10}>10 pts</option>
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground">Starts In (hrs)</label>
              <Input
                type="number"
                min="0.5"
                step="0.5"
                value={startsInHours}
                onChange={(e) => setStartsInHours(e.target.value)}
                className="h-11 rounded-xl font-bold"
              />
            </div>
          </div>

          <div className="space-y-1.5 md:col-span-2">
            <label className="text-xs font-semibold text-foreground">Description (Optional)</label>
            <Textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Step into the arena and test your Spar skills against the best!"
              rows={2}
              className="rounded-xl"
            />
          </div>
        </div>

        {/* Launch Alert Channels */}
        <div className="mt-4 rounded-xl border border-border bg-secondary/35 p-4">
          <p className="mb-2.5 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
            <Megaphone className="h-3.5 w-3.5" /> Launch Notifications
          </p>
          <div className="flex flex-wrap items-center gap-4">
            <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-foreground">
              <input
                type="checkbox"
                checked={sendPushOnCreate}
                onChange={(e) => setSendPushOnCreate(e.target.checked)}
                className="h-4 w-4 rounded"
              />
              <Bell className="h-3.5 w-3.5 text-primary" /> Web Push + In-App Alert
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-xs font-semibold text-foreground">
              <input
                type="checkbox"
                checked={sendSmsOnCreate}
                onChange={(e) => setSendSmsOnCreate(e.target.checked)}
                className="h-4 w-4 rounded"
              />
              <Smartphone className="h-3.5 w-3.5 text-emerald-500" /> Send SMS Broadcast
            </label>

            {sendSmsOnCreate && (
              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={smsAudience}
                  onChange={(e) => setSmsAudience(e.target.value as any)}
                  className="h-8 rounded-lg border border-input bg-background px-2 text-xs font-semibold"
                >
                  <option value="spar_players">Spar Players Only</option>
                  <option value="all">All OneGig Users</option>
                  <option value="test">Test Phone Number</option>
                </select>
                {smsAudience === "test" && (
                  <Input
                    value={testPhone}
                    onChange={(e) => setTestPhone(e.target.value)}
                    placeholder="024xxxxxxx"
                    className="h-8 w-36 rounded-lg text-xs"
                  />
                )}
              </div>
            )}
          </div>
        </div>

        <Button type="submit" disabled={creating} className="mt-4 h-11 rounded-xl px-6 text-sm font-bold">
          {creating ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Plus className="mr-2 h-4 w-4" />}
          Create & Launch Tournament
        </Button>
      </form>

      {/* Manage Tournaments */}
      <div className="grid gap-5 lg:grid-cols-[340px_minmax(0,1fr)]">
        <div className="rounded-2xl border border-border bg-card p-4 shadow-soft">
          <div className="mb-3 flex items-center justify-between">
            <h3 className="text-sm font-bold text-foreground">All Tournaments ({tournaments.length})</h3>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              onClick={() => qc.invalidateQueries({ queryKey: ["admin-spar-tournaments"] })}
              className="h-8 w-8 rounded-xl"
            >
              <RefreshCw className="h-3.5 w-3.5" />
            </Button>
          </div>
          {isLoading ? (
            <div className="flex items-center justify-center py-8 text-xs text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading…
            </div>
          ) : tournaments.length === 0 ? (
            <p className="py-8 text-center text-xs text-muted-foreground">No tournaments created yet.</p>
          ) : (
            <div className="space-y-2">
              {tournaments.map((t) => {
                const active = selectedTournament?.id === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setSelectedId(t.id);
                      setWinnerKeyInput("");
                    }}
                    className={cn(
                      "w-full rounded-xl border p-3 text-left transition-all",
                      active ? "border-primary bg-primary/[0.07]" : "border-border bg-background hover:bg-secondary/40",
                    )}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="truncate text-sm font-bold text-foreground">{t.title}</p>
                      <span
                        className={cn(
                          "shrink-0 rounded-full px-2 py-0.5 text-[10px] font-bold uppercase",
                          t.status === "open"
                            ? "bg-emerald-500/15 text-emerald-600"
                            : t.status === "in_progress"
                              ? "bg-amber-500/15 text-amber-600"
                              : t.status === "completed"
                                ? "bg-sky-500/15 text-sky-600"
                                : "bg-rose-500/15 text-rose-500",
                        )}
                      >
                        {t.status.replace("_", " ")}
                      </span>
                    </div>
                    <p className="mt-1 text-xs font-semibold text-amber-600 dark:text-amber-400">
                      Prize: {t.prize_label} ({t.prize_type === "money" ? "Cash" : "Data"})
                    </p>
                  </button>
                );
              })}
            </div>
          )}
        </div>

        {/* Selected Tournament Controls */}
        {selectedTournament && (
          <div className="space-y-4 rounded-2xl border border-border bg-card p-5 shadow-soft">
            <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
              <div>
                <h3 className="text-lg font-extrabold text-foreground">{selectedTournament.title}</h3>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Prize: <strong className="text-foreground">{selectedTournament.prize_label}</strong> · First to{" "}
                  {selectedTournament.target_score} pts · {entries.length}/{selectedTournament.max_players} players
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {selectedTournament.status === "open" && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busyAction === `notify-${selectedTournament.id}`}
                    onClick={() => handleBroadcastLaunch(selectedTournament)}
                    className="h-9 rounded-xl text-xs font-bold"
                  >
                    <Send className="mr-1.5 h-3.5 w-3.5" /> Re-Notify Players
                  </Button>
                )}
                {(selectedTournament.status === "open" || selectedTournament.status === "in_progress") && (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      disabled={busyAction === `start-${selectedTournament.id}`}
                      onClick={() => handleStartBracket(selectedTournament, entries, rooms)}
                      className="h-9 rounded-xl text-xs font-bold"
                    >
                      <Play className="mr-1.5 h-3.5 w-3.5" />
                      {selectedTournament.status === "open"
                        ? "Start Round 1"
                        : `Advance Round ${selectedTournament.current_round + 1}`}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      disabled={busyAction === `cancel-${selectedTournament.id}`}
                      onClick={() => handleCancel(selectedTournament)}
                      className="h-9 rounded-xl text-xs text-rose-500 hover:text-rose-600"
                    >
                      <XCircle className="mr-1 h-3.5 w-3.5" /> Cancel
                    </Button>
                  </>
                )}
              </div>
            </div>

            {/* Registered Players */}
            <div>
              <p className="mb-2 flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                <Users className="h-3.5 w-3.5" /> Registered Players ({entries.length})
              </p>
              {entries.length === 0 ? (
                <p className="rounded-xl border border-dashed border-border py-4 text-center text-xs text-muted-foreground">
                  No players registered yet.
                </p>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  {entries.map((e, i) => (
                    <div
                      key={e.id}
                      className="flex items-center justify-between rounded-xl border border-border bg-background px-3 py-2 text-xs"
                    >
                      <span className="font-bold text-foreground">
                        #{i + 1} {e.display_name}
                      </span>
                      <span className="font-mono text-muted-foreground">{e.phone || "No phone"}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Active / Completed Bracket Matches */}
            {rooms.length > 0 && (
              <div>
                <p className="mb-2 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Bracket Matches ({rooms.length})
                </p>
                <div className="space-y-2">
                  {rooms.map((r) => (
                    <div
                      key={r.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-background px-3 py-2 text-xs"
                    >
                      <span className="font-semibold text-foreground">
                        R{(r as any).tournament_round || 1} · {r.host_name} ({r.game_state?.scores?.human ?? 0}) vs{" "}
                        {r.guest_name} ({r.game_state?.scores?.computer ?? 0})
                      </span>
                      <span className="font-mono text-[11px] text-muted-foreground">
                        {r.status === "finished"
                          ? `Winner: ${r.winner_key === r.host_key ? r.host_name : r.guest_name}`
                          : `Live (${r.code})`}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Award Prize Section */}
            {selectedTournament.prize_awarded_at ? (
              <div className="flex items-start gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-3.5 text-xs text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-bold">
                    Champion: {selectedTournament.winner_name} — Prize Awarded!
                  </p>
                  <p className="mt-0.5">{selectedTournament.prize_award_note}</p>
                </div>
              </div>
            ) : (
              selectedTournament.status !== "cancelled" &&
              entries.length > 0 && (
                <div className="space-y-3 rounded-xl border border-amber-500/30 bg-amber-500/[0.06] p-4">
                  <p className="text-xs font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                    Crown Champion & Award {selectedTournament.prize_label}
                  </p>
                  <div className="grid gap-2 sm:grid-cols-2">
                    <select
                      value={winnerKeyInput}
                      onChange={(e) => setWinnerKeyInput(e.target.value)}
                      className="h-10 rounded-xl border border-input bg-background px-3 text-xs font-semibold"
                    >
                      <option value="">Select Champion…</option>
                      {entries.map((e) => (
                        <option key={e.id} value={e.player_key}>
                          {e.display_name} {e.phone ? `(${e.phone})` : ""}
                        </option>
                      ))}
                    </select>
                    <Input
                      value={winnerPhoneOverride}
                      onChange={(e) => setWinnerPhoneOverride(e.target.value)}
                      placeholder="Recipient phone (optional override)"
                      className="h-10 rounded-xl text-xs"
                    />
                  </div>
                  <Button
                    type="button"
                    disabled={busyAction === `award-${selectedTournament.id}` || !winnerKeyInput}
                    onClick={() => handleAwardPrize(selectedTournament)}
                    className="h-10 rounded-xl bg-amber-500 text-xs font-bold text-slate-950 hover:bg-amber-400"
                  >
                    {busyAction === `award-${selectedTournament.id}` ? (
                      <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
                    ) : (
                      <Trophy className="mr-1.5 h-4 w-4" />
                    )}
                    Award {selectedTournament.prize_type === "money" ? "Cash Prize" : "Data Bundle"} & Notify Winner
                  </Button>
                </div>
              )
            )}
          </div>
        )}
      </div>
    </div>
  );
}
