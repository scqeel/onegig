import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Award,
  Bell,
  CheckCircle2,
  Coins,
  Flame,
  Gift,
  Loader2,
  Lock,
  Medal,
  Megaphone,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Save,
  Send,
  Smartphone,
  Swords,
  Trash2,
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
  adminUpdatePlayerWins,
  awardTournamentPrize,
  cancelSparTournament,
  createSparLevel,
  createSparTournament,
  DEFAULT_SPAR_LEVELS,
  deleteSparLevel,
  fetchAllAdminTournaments,
  fetchAllSparPlayersRanked,
  fetchSparLevels,
  fetchTournamentEntries,
  fetchTournamentRooms,
  getEventRequiredWins,
  getLevelColorClasses,
  notifyTournamentLaunched,
  pairBracketRound,
  resolvePlayerLevel,
  startTournamentRound,
  updateSparLevel,
  updateSparTournament,
  type LevelBadgeColor,
  type SparEventType,
  type SparLevelRow,
  type SparTournamentEntryRow,
  type SparTournamentRow,
  type TournamentPrizeType,
} from "@/lib/spar/sparSocial";
import type { SparLeaderboardEntry, SparRoomRow } from "@/lib/spar/sparMultiplayer";

const MAX_PLAYERS_OPTIONS = [4, 8, 16, 32];
const LEVEL_COLORS: LevelBadgeColor[] = ["slate", "emerald", "sky", "violet", "amber", "rose"];

export function AdminTournamentsTab() {
  const { user } = useAuth();
  const { toast } = useToast();
  const qc = useQueryClient();

  const [subTab, setSubTab] = useState<"events" | "levels" | "rankings">("events");

  // Create form state
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [eventType, setEventType] = useState<SparEventType>("tournament");
  const [minLevelId, setMinLevelId] = useState<string>("");
  const [minWinsInput, setMinWinsInput] = useState("0");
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

  // Selected tournament for detail / edit / bracket / prize awarding
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [winnerKeyInput, setWinnerKeyInput] = useState("");
  const [winnerPhoneOverride, setWinnerPhoneOverride] = useState("");

  // Edit existing event state
  const [editingEventId, setEditingEventId] = useState<string | null>(null);
  const [editEventTitle, setEditEventTitle] = useState("");
  const [editEventDesc, setEditEventDesc] = useState("");
  const [editEventType, setEditEventType] = useState<SparEventType>("tournament");
  const [editEventMinLevelId, setEditEventMinLevelId] = useState("");
  const [editEventMinWins, setEditEventMinWins] = useState("0");
  const [editEventMaxPlayers, setEditEventMaxPlayers] = useState(8);

  // Levels CRUD state
  const [newLvlNum, setNewLvlNum] = useState("7");
  const [newLvlName, setNewLvlName] = useState("");
  const [newLvlMinWins, setNewLvlMinWins] = useState("150");
  const [newLvlColor, setNewLvlColor] = useState<LevelBadgeColor>("amber");
  const [newLvlDesc, setNewLvlDesc] = useState("");
  const [editingLevelId, setEditingLevelId] = useState<string | null>(null);
  const [editLvlDraft, setEditLvlDraft] = useState<{
    level_number: string;
    name: string;
    min_wins: string;
    badge_color: LevelBadgeColor;
    description: string;
  }>({ level_number: "1", name: "", min_wins: "0", badge_color: "emerald", description: "" });

  // Player Rankings win-adjustment state
  const [winDrafts, setWinDrafts] = useState<Record<string, string>>({});

  const { data: levels = DEFAULT_SPAR_LEVELS } = useQuery<SparLevelRow[]>({
    queryKey: ["admin-spar-levels"],
    queryFn: fetchSparLevels,
  });

  const { data: rankedPlayers = [], isLoading: rankingsLoading } = useQuery<SparLeaderboardEntry[]>({
    queryKey: ["admin-spar-rankings"],
    queryFn: () => fetchAllSparPlayersRanked(100),
  });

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
    const pickedLevel = levels.find((l) => l.id === minLevelId) ?? null;
    const effectiveMinWins = Math.max(0, Number(minWinsInput) || 0, pickedLevel ? pickedLevel.min_wins : 0);

    setCreating(true);
    try {
      const created = await createSparTournament({
        title,
        description,
        event_type: eventType,
        min_wins: effectiveMinWins,
        min_level_id: pickedLevel ? pickedLevel.id : null,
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

  const handleStartEditEvent = (t: SparTournamentRow) => {
    setEditingEventId(t.id);
    setEditEventTitle(t.title);
    setEditEventDesc(t.description || "");
    setEditEventType(t.event_type || "tournament");
    setEditEventMinLevelId(t.min_level_id || "");
    setEditEventMinWins(String(t.min_wins ?? 0));
    setEditEventMaxPlayers(t.max_players);
  };

  const handleSaveEditEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEventId || !editEventTitle.trim()) return;
    setBusyAction(`edit-event-${editingEventId}`);
    try {
      const pickedLevel = levels.find((l) => l.id === editEventMinLevelId) ?? null;
      const effectiveMinWins = Math.max(0, Number(editEventMinWins) || 0, pickedLevel ? pickedLevel.min_wins : 0);
      await updateSparTournament(editingEventId, {
        title: editEventTitle,
        description: editEventDesc,
        event_type: editEventType,
        min_wins: effectiveMinWins,
        min_level_id: pickedLevel ? pickedLevel.id : null,
        max_players: editEventMaxPlayers,
      });
      toast({ title: "Event updated!", description: "Players immediately see the updated win/level requirements." });
      setEditingEventId(null);
      qc.invalidateQueries({ queryKey: ["admin-spar-tournaments"] });
    } catch (err: any) {
      toast({ title: "Update failed", description: err?.message, variant: "destructive" });
    } finally {
      setBusyAction(null);
    }
  };

  const handleCreateLevel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newLvlName.trim()) {
      toast({ title: "Enter level name", variant: "destructive" });
      return;
    }
    setBusyAction("create-level");
    try {
      await createSparLevel({
        level_number: Number(newLvlNum) || levels.length + 1,
        name: newLvlName,
        min_wins: Number(newLvlMinWins) || 0,
        badge_color: newLvlColor,
        description: newLvlDesc,
      });
      toast({ title: "Level added!", description: `${newLvlName} is now live on /play.` });
      setNewLvlName("");
      setNewLvlDesc("");
      setNewLvlNum(String(levels.length + 2));
      qc.invalidateQueries({ queryKey: ["admin-spar-levels"] });
    } catch (err: any) {
      toast({ title: "Could not add level", description: err?.message, variant: "destructive" });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSaveLevelEdit = async (id: string) => {
    setBusyAction(`save-level-${id}`);
    try {
      await updateSparLevel(id, {
        level_number: Number(editLvlDraft.level_number) || 1,
        name: editLvlDraft.name,
        min_wins: Number(editLvlDraft.min_wins) || 0,
        badge_color: editLvlDraft.badge_color,
        description: editLvlDraft.description,
      });
      toast({ title: "Level updated!", description: "All players & challenge gates updated immediately." });
      setEditingLevelId(null);
      qc.invalidateQueries({ queryKey: ["admin-spar-levels"] });
    } catch (err: any) {
      toast({ title: "Could not update level", description: err?.message, variant: "destructive" });
    } finally {
      setBusyAction(null);
    }
  };

  const handleDeleteLevel = async (lvl: SparLevelRow) => {
    if (!confirm(`Delete level "Lv.${lvl.level_number} ${lvl.name}"?`)) return;
    setBusyAction(`del-level-${lvl.id}`);
    try {
      await deleteSparLevel(lvl.id);
      toast({ title: "Level deleted" });
      qc.invalidateQueries({ queryKey: ["admin-spar-levels"] });
    } catch (err: any) {
      toast({ title: "Delete failed", description: err?.message, variant: "destructive" });
    } finally {
      setBusyAction(null);
    }
  };

  const handleSavePlayerWins = async (player: SparLeaderboardEntry) => {
    const raw = winDrafts[player.player_key];
    const nextWins = Number(raw);
    if (!Number.isFinite(nextWins) || nextWins < 0) {
      toast({ title: "Enter a valid non-negative number of wins", variant: "destructive" });
      return;
    }
    setBusyAction(`wins-${player.player_key}`);
    try {
      await adminUpdatePlayerWins(player.player_key, nextWins);
      toast({ title: "Player wins updated", description: `${player.display_name} now has ${Math.floor(nextWins)} wins.` });
      setWinDrafts((prev) => {
        const copy = { ...prev };
        delete copy[player.player_key];
        return copy;
      });
      qc.invalidateQueries({ queryKey: ["admin-spar-rankings"] });
    } catch (err: any) {
      toast({ title: "Update failed", description: err?.message, variant: "destructive" });
    } finally {
      setBusyAction(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Admin Spar Sub-Tabs: Tournaments & Challenges | Win Levels | Player Rankings */}
      <div className="flex flex-wrap items-center gap-2 rounded-2xl border border-border bg-card p-2 shadow-soft">
        {(
          [
            { id: "events", label: `Tournaments & Challenges (${tournaments.length})`, icon: Trophy },
            { id: "levels", label: `Win Levels (${levels.length})`, icon: Award },
            { id: "rankings", label: `Player Rankings (${rankedPlayers.length})`, icon: Medal },
          ] as const
        ).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            type="button"
            onClick={() => setSubTab(id)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-bold transition-all",
              subTab === id
                ? "bg-primary text-primary-foreground shadow-soft"
                : "text-muted-foreground hover:bg-secondary hover:text-foreground",
            )}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
          </button>
        ))}
      </div>

      {/* ── SUB-TAB 2: ADMIN WIN LEVELS CRUD ── */}
      {subTab === "levels" && (
        <div className="space-y-5">
          <form onSubmit={handleCreateLevel} className="rounded-2xl border border-border bg-card p-5 shadow-soft sm:p-6">
            <div className="mb-4 flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-violet-500/15 text-violet-500">
                <Award className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-base font-bold text-foreground">Add Win-Based Level</h2>
                <p className="text-xs text-muted-foreground">
                  Define how many wins unlock each level. Challenges & tournaments can require any level below.
                </p>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-foreground">Level #</label>
                <Input type="number" min="1" value={newLvlNum} onChange={(e) => setNewLvlNum(e.target.value)} className="h-10 rounded-xl font-mono font-bold" />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-foreground">Level Name</label>
                <Input value={newLvlName} onChange={(e) => setNewLvlName(e.target.value)} placeholder="e.g. Spar King" className="h-10 rounded-xl" />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-foreground">Min Wins Required</label>
                <Input type="number" min="0" value={newLvlMinWins} onChange={(e) => setNewLvlMinWins(e.target.value)} className="h-10 rounded-xl font-mono font-bold" />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-foreground">Badge Color</label>
                <select
                  value={newLvlColor}
                  onChange={(e) => setNewLvlColor(e.target.value as LevelBadgeColor)}
                  className="h-10 w-full rounded-xl border border-border bg-background px-3 text-xs font-semibold capitalize"
                >
                  {LEVEL_COLORS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>
              <div className="space-y-1 sm:col-span-2 lg:col-span-4">
                <label className="text-xs font-semibold text-foreground">Short Description (Optional)</label>
                <Input value={newLvlDesc} onChange={(e) => setNewLvlDesc(e.target.value)} placeholder="Perks or status description shown to players…" className="h-10 rounded-xl" />
              </div>
            </div>

            <Button type="submit" disabled={busyAction === "create-level"} className="mt-4 h-10 rounded-xl px-5 text-xs font-bold">
              {busyAction === "create-level" ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Plus className="mr-1.5 h-3.5 w-3.5" />}
              Add Level
            </Button>
          </form>

          <div className="rounded-2xl border border-border bg-card p-5 shadow-soft">
            <h3 className="mb-3 text-sm font-bold text-foreground">Configured Spar Levels ({levels.length})</h3>
            <div className="space-y-2.5">
              {levels.map((lvl) => {
                const isEditing = editingLevelId === lvl.id;
                const style = getLevelColorClasses(lvl.badge_color);
                return (
                  <div key={lvl.id} className="rounded-xl border border-border bg-background p-3.5">
                    {isEditing ? (
                      <div className="space-y-3">
                        <div className="grid gap-2.5 sm:grid-cols-4">
                          <Input
                            type="number"
                            min="1"
                            value={editLvlDraft.level_number}
                            onChange={(e) => setEditLvlDraft((d) => ({ ...d, level_number: e.target.value }))}
                            placeholder="Lv #"
                            className="h-9 rounded-lg font-mono text-xs"
                          />
                          <Input
                            value={editLvlDraft.name}
                            onChange={(e) => setEditLvlDraft((d) => ({ ...d, name: e.target.value }))}
                            placeholder="Level name"
                            className="h-9 rounded-lg text-xs font-semibold"
                          />
                          <Input
                            type="number"
                            min="0"
                            value={editLvlDraft.min_wins}
                            onChange={(e) => setEditLvlDraft((d) => ({ ...d, min_wins: e.target.value }))}
                            placeholder="Min wins"
                            className="h-9 rounded-lg font-mono text-xs font-bold"
                          />
                          <select
                            value={editLvlDraft.badge_color}
                            onChange={(e) => setEditLvlDraft((d) => ({ ...d, badge_color: e.target.value as LevelBadgeColor }))}
                            className="h-9 rounded-lg border border-border bg-card px-2 text-xs font-semibold capitalize"
                          >
                            {LEVEL_COLORS.map((c) => (
                              <option key={c} value={c}>
                                {c}
                              </option>
                            ))}
                          </select>
                        </div>
                        <Input
                          value={editLvlDraft.description}
                          onChange={(e) => setEditLvlDraft((d) => ({ ...d, description: e.target.value }))}
                          placeholder="Description"
                          className="h-9 rounded-lg text-xs"
                        />
                        <div className="flex gap-2">
                          <Button
                            type="button"
                            size="sm"
                            disabled={busyAction === `save-level-${lvl.id}`}
                            onClick={() => void handleSaveLevelEdit(lvl.id)}
                            className="h-8 rounded-lg px-3 text-xs font-bold"
                          >
                            <Save className="mr-1 h-3 w-3" /> Save
                          </Button>
                          <Button type="button" size="sm" variant="ghost" onClick={() => setEditingLevelId(null)} className="h-8 rounded-lg text-xs">
                            Cancel
                          </Button>
                        </div>
                      </div>
                    ) : (
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="min-w-0 space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className={cn("inline-flex items-center rounded-full border px-2.5 py-0.5 text-xs font-extrabold", style.badge)}>
                              Lv.{lvl.level_number} {lvl.name}
                            </span>
                            <span className="font-mono text-xs font-bold text-foreground">
                              {lvl.min_wins}+ wins required
                            </span>
                          </div>
                          {lvl.description && <p className="text-xs text-muted-foreground">{lvl.description}</p>}
                        </div>
                        <div className="flex items-center gap-1.5">
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setEditingLevelId(lvl.id);
                              setEditLvlDraft({
                                level_number: String(lvl.level_number),
                                name: lvl.name,
                                min_wins: String(lvl.min_wins),
                                badge_color: lvl.badge_color,
                                description: lvl.description || "",
                              });
                            }}
                            className="h-8 rounded-lg px-2.5 text-xs font-semibold"
                          >
                            <Pencil className="mr-1 h-3 w-3" /> Edit
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            disabled={busyAction === `del-level-${lvl.id}`}
                            onClick={() => void handleDeleteLevel(lvl)}
                            className="h-8 rounded-lg px-2 text-rose-500 hover:text-rose-600"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* ── SUB-TAB 3: WIN-RANKED PLAYER LEADERBOARD ── */}
      {subTab === "rankings" && (
        <div className="rounded-2xl border border-border bg-card p-5 shadow-soft">
          <div className="mb-4 flex items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-bold text-foreground">Player Rankings (Sorted by Wins)</h2>
              <p className="text-xs text-muted-foreground">
                Players automatically level up as their wins grow. You can also adjust a player&apos;s wins if needed.
              </p>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => qc.invalidateQueries({ queryKey: ["admin-spar-rankings"] })}
              className="h-9 rounded-xl text-xs font-semibold"
            >
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> Refresh
            </Button>
          </div>

          {rankingsLoading ? (
            <div className="flex items-center justify-center py-10 text-xs text-muted-foreground">
              <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading rankings…
            </div>
          ) : rankedPlayers.length === 0 ? (
            <p className="py-10 text-center text-xs text-muted-foreground">No Spar players recorded yet.</p>
          ) : (
            <div className="space-y-2">
              {rankedPlayers.map((p, idx) => {
                const lvl = resolvePlayerLevel(p.wins, levels);
                const style = getLevelColorClasses(lvl.current.badge_color);
                const draftVal = winDrafts[p.player_key];
                const isEditingWins = draftVal !== undefined;
                return (
                  <div
                    key={p.player_key}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-background px-3.5 py-2.5"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-secondary font-mono text-xs font-extrabold">
                        #{idx + 1}
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="truncate text-sm font-bold text-foreground">{p.display_name}</span>
                          <span className={cn("inline-flex rounded-full border px-2 py-0.5 text-[10px] font-extrabold", style.badge)}>
                            Lv.{lvl.current.level_number} {lvl.current.name}
                          </span>
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                          <strong className="text-foreground">{p.wins}W</strong> – {p.losses}L · {p.games_played} games
                          {p.win_streak >= 2 && (
                            <span className="ml-1.5 inline-flex items-center gap-0.5 font-bold text-amber-500">
                              <Flame className="h-3 w-3" /> {p.win_streak} streak
                            </span>
                          )}
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {isEditingWins ? (
                        <>
                          <Input
                            type="number"
                            min="0"
                            value={draftVal}
                            onChange={(e) => setWinDrafts((prev) => ({ ...prev, [p.player_key]: e.target.value }))}
                            className="h-8 w-20 rounded-lg font-mono text-xs font-bold"
                          />
                          <Button
                            type="button"
                            size="sm"
                            disabled={busyAction === `wins-${p.player_key}`}
                            onClick={() => void handleSavePlayerWins(p)}
                            className="h-8 rounded-lg px-2.5 text-xs font-bold"
                          >
                            Save
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              setWinDrafts((prev) => {
                                const c = { ...prev };
                                delete c[p.player_key];
                                return c;
                              })
                            }
                            className="h-8 rounded-lg px-2 text-xs"
                          >
                            Cancel
                          </Button>
                        </>
                      ) : (
                        <>
                          <span className="font-mono text-sm font-extrabold text-foreground">{p.wins} Wins</span>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            onClick={() => setWinDrafts((prev) => ({ ...prev, [p.player_key]: String(p.wins) }))}
                            className="h-8 rounded-lg px-2.5 text-xs font-semibold"
                          >
                            <Pencil className="mr-1 h-3 w-3" /> Set Wins
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* ── SUB-TAB 1: TOURNAMENTS & GATED CHALLENGES ── */}
      {subTab === "events" && (
        <>
      {/* Create Tournament / Challenge Card */}
      <form onSubmit={handleCreateTournament} className="rounded-2xl border border-border bg-card p-5 shadow-soft sm:p-6">
        <div className="mb-5 flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-amber-500/15 text-amber-500">
            {eventType === "challenge" ? <Swords className="h-5 w-5 text-violet-500" /> : <Trophy className="h-5 w-5" />}
          </div>
          <div>
            <h2 className="text-lg font-bold text-foreground">Launch Spar Tournament or Challenge</h2>
            <p className="text-xs text-muted-foreground">
              Set a Money or Data Bundle prize, choose the required Win Level, and notify players via Web Push & SMS.
            </p>
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-foreground">Event Type</label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setEventType("tournament")}
                className={cn(
                  "flex h-11 items-center justify-center gap-2 rounded-xl border text-xs font-bold transition-all",
                  eventType === "tournament"
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-border bg-background text-muted-foreground hover:text-foreground",
                )}
              >
                <Trophy className="h-4 w-4" /> Tournament
              </button>
              <button
                type="button"
                onClick={() => setEventType("challenge")}
                className={cn(
                  "flex h-11 items-center justify-center gap-2 rounded-xl border text-xs font-bold transition-all",
                  eventType === "challenge"
                    ? "border-violet-600 bg-violet-600 text-white"
                    : "border-border bg-background text-muted-foreground hover:text-foreground",
                )}
              >
                <Swords className="h-4 w-4" /> Challenge
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-foreground">Title</label>
            <Input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={eventType === "challenge" ? "e.g. Challenger 10-Win Cash Duel" : "e.g. Friday Spar Championship"}
              className="h-11 rounded-xl"
            />
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-foreground">Required Level (Unlock Gate)</label>
            <select
              value={minLevelId}
              onChange={(e) => {
                const id = e.target.value;
                setMinLevelId(id);
                const found = levels.find((l) => l.id === id);
                setMinWinsInput(String(found ? found.min_wins : 0));
              }}
              className="h-11 w-full rounded-xl border border-border bg-background px-3 text-xs font-semibold text-foreground"
            >
              <option value="">Open to All Levels (or custom wins)</option>
              {levels.map((lvl) => (
                <option key={lvl.id} value={lvl.id}>
                  Lv.{lvl.level_number} {lvl.name} ({lvl.min_wins}+ wins)
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-foreground">Minimum Wins to Register</label>
            <Input
              type="number"
              min="0"
              value={minWinsInput}
              onChange={(e) => setMinWinsInput(e.target.value)}
              placeholder="0"
              className="h-11 rounded-xl font-mono font-bold"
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
                    <p className="mt-0.5 flex items-center gap-1.5 text-[10px] font-semibold text-muted-foreground">
                      <span className="uppercase">{t.event_type || "tournament"}</span>
                      <span>·</span>
                      {(() => {
                        const req = getEventRequiredWins(t, levels);
                        return req.minWins > 0 ? (
                          <span className="inline-flex items-center gap-0.5 text-amber-600 dark:text-amber-300">
                            <Lock className="h-2.5 w-2.5" />
                            {req.requiredLevel ? `Lv.${req.requiredLevel.level_number} ${req.requiredLevel.name}` : `${req.minWins}+ wins`}
                          </span>
                        ) : (
                          <span>Open to all</span>
                        );
                      })()}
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
                  {(() => {
                    const req = getEventRequiredWins(selectedTournament, levels);
                    return req.minWins > 0
                      ? ` · Requires ${req.requiredLevel ? `Lv.${req.requiredLevel.level_number} ${req.requiredLevel.name} (${req.minWins}+ wins)` : `${req.minWins}+ wins`}`
                      : " · Open to all levels";
                  })()}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {selectedTournament.status === "open" && (
                  <>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => handleStartEditEvent(selectedTournament)}
                      className="h-9 rounded-xl text-xs font-bold"
                    >
                      <Pencil className="mr-1.5 h-3.5 w-3.5" /> Edit Gate / Info
                    </Button>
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
                  </>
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

            {/* Inline Edit Event / Gate Requirements Form */}
            {editingEventId === selectedTournament.id && (
              <form
                onSubmit={handleSaveEditEvent}
                className="space-y-3 rounded-xl border border-primary/30 bg-primary/[0.04] p-4"
              >
                <p className="text-xs font-bold uppercase tracking-wider text-primary">
                  Update Event Details & Win Requirement
                </p>
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold">Title</label>
                    <Input value={editEventTitle} onChange={(e) => setEditEventTitle(e.target.value)} className="h-9 rounded-lg text-xs font-semibold" />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold">Type</label>
                    <select
                      value={editEventType}
                      onChange={(e) => setEditEventType(e.target.value as SparEventType)}
                      className="h-9 w-full rounded-lg border border-border bg-background px-2.5 text-xs font-semibold"
                    >
                      <option value="tournament">Tournament</option>
                      <option value="challenge">Challenge</option>
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold">Required Level</label>
                    <select
                      value={editEventMinLevelId}
                      onChange={(e) => {
                        const id = e.target.value;
                        setEditEventMinLevelId(id);
                        const found = levels.find((l) => l.id === id);
                        setEditEventMinWins(String(found ? found.min_wins : 0));
                      }}
                      className="h-9 w-full rounded-lg border border-border bg-background px-2.5 text-xs font-semibold"
                    >
                      <option value="">Open to All Levels</option>
                      {levels.map((lvl) => (
                        <option key={lvl.id} value={lvl.id}>
                          Lv.{lvl.level_number} {lvl.name} ({lvl.min_wins}+ wins)
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold">Min Wins Required</label>
                    <Input
                      type="number"
                      min="0"
                      value={editEventMinWins}
                      onChange={(e) => setEditEventMinWins(e.target.value)}
                      className="h-9 rounded-lg font-mono text-xs font-bold"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold">Max Players</label>
                    <select
                      value={editEventMaxPlayers}
                      onChange={(e) => setEditEventMaxPlayers(Number(e.target.value))}
                      className="h-9 w-full rounded-lg border border-border bg-background px-2.5 text-xs font-semibold"
                    >
                      {MAX_PLAYERS_OPTIONS.map((n) => (
                        <option key={n} value={n}>
                          {n} players
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1">
                    <label className="text-[11px] font-semibold">Description</label>
                    <Input value={editEventDesc} onChange={(e) => setEditEventDesc(e.target.value)} className="h-9 rounded-lg text-xs" />
                  </div>
                </div>
                <div className="flex gap-2">
                  <Button
                    type="submit"
                    size="sm"
                    disabled={busyAction === `edit-event-${selectedTournament.id}`}
                    className="h-8 rounded-lg px-3.5 text-xs font-bold"
                  >
                    <Save className="mr-1 h-3 w-3" /> Save Changes
                  </Button>
                  <Button type="button" size="sm" variant="ghost" onClick={() => setEditingEventId(null)} className="h-8 rounded-lg text-xs">
                    Cancel
                  </Button>
                </div>
              </form>
            )}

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
        </>
      )}
    </div>
  );
}
