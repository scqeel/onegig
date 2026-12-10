import { useCallback, useEffect, useState } from "react";
import {
  Check,
  Copy,
  Loader2,
  Search,
  Send,
  Share2,
  Swords,
  UserMinus,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { safeCopyToClipboard } from "@/lib/safeStorage";
import { cn } from "@/lib/utils";
import { getRatingTier, type SparLeaderboardEntry } from "@/lib/spar/sparMultiplayer";
import {
  buildSparInviteUrl,
  createAndSendInvitation,
  fetchMyFriendships,
  respondFriendRequest,
  respondInvitation,
  searchSparPlayers,
  sendFriendRequest,
  type SparFriendshipRow,
  type SparInvitationRow,
} from "@/lib/spar/sparSocial";

export function SparFriendsPanel({
  playerKey,
  playerName,
  isSignedIn,
  onlineKeys,
  targetScore,
  onTargetScoreChange,
  pendingInvitations,
  onRefreshInvitations,
  onAcceptInvitationRoom,
  onCreatePrivateRoom,
  onJoinPrivateRoom,
  onChallengeFriend,
  joinCode,
  onJoinCodeChange,
  roomBusy,
}: {
  playerKey: string;
  playerName: string;
  isSignedIn: boolean;
  onlineKeys: Set<string>;
  targetScore: number;
  onTargetScoreChange: (score: number) => void;
  pendingInvitations: SparInvitationRow[];
  onRefreshInvitations: () => void;
  onAcceptInvitationRoom: (inv: SparInvitationRow) => void;
  onCreatePrivateRoom: () => void;
  onJoinPrivateRoom: (code?: string) => void;
  onChallengeFriend: (friendKey: string, friendName: string, sendSms: boolean) => Promise<void>;
  joinCode: string;
  onJoinCodeChange: (v: string) => void;
  roomBusy: boolean;
}) {
  const { toast } = useToast();
  const [friendships, setFriendships] = useState<SparFriendshipRow[]>([]);
  const [loadingFriends, setLoadingFriends] = useState(true);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<SparLeaderboardEntry[]>([]);
  const [searching, setSearching] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Invite new user by phone
  const [invitePhone, setInvitePhone] = useState("");
  const [sendingInvite, setSendingInvite] = useState(false);
  const [copiedPersonalLink, setCopiedPersonalLink] = useState(false);

  const loadFriendships = useCallback(async () => {
    setLoadingFriends(true);
    try {
      const rows = await fetchMyFriendships(playerKey);
      setFriendships(rows);
    } catch {
      // Non-blocking
    } finally {
      setLoadingFriends(false);
    }
  }, [playerKey]);

  useEffect(() => {
    void loadFriendships();
  }, [loadFriendships]);

  const handleSearch = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    setSearching(true);
    try {
      const res = await searchSparPlayers(searchQuery, playerKey);
      setSearchResults(res);
    } catch (err: any) {
      toast({ title: "Search failed", description: err?.message, variant: "destructive" });
    } finally {
      setSearching(false);
    }
  };

  useEffect(() => {
    void handleSearch();
  }, []);

  const acceptedFriends = friendships.filter((f) => f.status === "accepted");
  const incomingRequests = friendships.filter((f) => f.status === "pending" && f.addressee_key === playerKey);
  const outgoingRequests = friendships.filter((f) => f.status === "pending" && f.requester_key === playerKey);
  const linkedKeys = new Set(
    friendships.map((f) => (f.requester_key === playerKey ? f.addressee_key : f.requester_key)),
  );

  const handleAddFriend = async (target: SparLeaderboardEntry) => {
    setBusyKey(target.player_key);
    try {
      await sendFriendRequest(playerKey, playerName, target.player_key);
      toast({ title: "Friend Request Sent!", description: `Sent to ${target.display_name}.` });
      void loadFriendships();
    } catch (err: any) {
      toast({ title: "Could not add friend", description: err?.message, variant: "destructive" });
    } finally {
      setBusyKey(null);
    }
  };

  const handleRespondRequest = async (id: string, action: "accept" | "decline" | "remove") => {
    setBusyKey(id);
    try {
      await respondFriendRequest(id, playerKey, action);
      toast({
        title: action === "accept" ? "Friend Added!" : action === "remove" ? "Friend Removed" : "Request Declined",
      });
      void loadFriendships();
    } catch (err: any) {
      toast({ title: "Action failed", description: err?.message, variant: "destructive" });
    } finally {
      setBusyKey(null);
    }
  };

  const handleInviteNewUserSms = async (e: React.FormEvent) => {
    e.preventDefault();
    const digits = invitePhone.replace(/\D/g, "");
    if (digits.length < 9) {
      toast({ title: "Enter a valid phone number", variant: "destructive" });
      return;
    }
    setSendingInvite(true);
    try {
      const res = await createAndSendInvitation({
        inviterKey: playerKey,
        inviterName: playerName,
        inviteePhone: invitePhone.trim(),
        inviteType: "new_user_invite",
        sendSms: true,
      });
      if (res.smsSent) {
        toast({ title: "SMS Invite Sent! 📱", description: `Invited ${invitePhone} to join & play Spar!` });
        setInvitePhone("");
      } else {
        toast({
          title: "Invite Created",
          description: res.smsError || "Share via WhatsApp or Copy Link below!",
          variant: res.smsError ? "destructive" : "default",
        });
      }
    } catch (err: any) {
      toast({ title: "Invite failed", description: err?.message, variant: "destructive" });
    } finally {
      setSendingInvite(false);
    }
  };

  const personalInviteUrl =
    typeof window !== "undefined"
      ? buildSparInviteUrl(window.location.origin, { inviterKey: playerKey, inviterName: playerName })
      : "";

  return (
    <div className="space-y-4">
      {/* Incoming Game Invitations */}
      {pendingInvitations.length > 0 && (
        <section className="space-y-2 rounded-2xl border border-amber-500/40 bg-amber-500/10 p-4">
          <p className="text-xs font-extrabold uppercase tracking-wider text-amber-600 dark:text-amber-300">
            Incoming Game Challenges ({pendingInvitations.length})
          </p>
          {pendingInvitations.map((inv) => (
            <div
              key={inv.id}
              className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/25 bg-card p-3"
            >
              <div className="text-xs">
                <p className="font-bold text-foreground">
                  {inv.inviter_name} challenged you to Spar!
                </p>
                {inv.room_code && <p className="font-mono text-muted-foreground">Room {inv.room_code}</p>}
              </div>
              <div className="flex gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => onAcceptInvitationRoom(inv)}
                  className="h-8 rounded-lg bg-emerald-500 px-3 text-xs font-bold text-slate-950 hover:bg-emerald-400"
                >
                  Accept & Play
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={async () => {
                    await respondInvitation(inv.id, playerKey, "declined");
                    onRefreshInvitations();
                  }}
                  className="h-8 rounded-lg px-2 text-xs text-muted-foreground"
                >
                  <X className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          ))}
        </section>
      )}

      {/* Incoming Friend Requests */}
      {incomingRequests.length > 0 && (
        <section className="space-y-2 rounded-2xl border border-border bg-card p-4 shadow-soft">
          <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
            Friend Requests ({incomingRequests.length})
          </p>
          {incomingRequests.map((req) => (
            <div
              key={req.id}
              className="flex items-center justify-between gap-2 rounded-xl border border-border bg-background px-3 py-2.5"
            >
              <span className="truncate text-sm font-bold text-foreground">{req.requester_name}</span>
              <div className="flex gap-1.5">
                <Button
                  type="button"
                  size="sm"
                  disabled={busyKey === req.id}
                  onClick={() => void handleRespondRequest(req.id, "accept")}
                  className="h-8 rounded-lg px-3 text-xs font-bold"
                >
                  Accept
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busyKey === req.id}
                  onClick={() => void handleRespondRequest(req.id, "decline")}
                  className="h-8 rounded-lg px-2.5 text-xs"
                >
                  Decline
                </Button>
              </div>
            </div>
          ))}
        </section>
      )}

      {/* Quick Private Room Create / Join */}
      <section className="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-soft sm:p-5">
        <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">Private Room Code</p>
        <div className="flex gap-2">
          {[5, 10].map((pts) => (
            <button
              key={pts}
              type="button"
              onClick={() => onTargetScoreChange(pts)}
              className={cn(
                "flex-1 rounded-xl border py-2 text-xs font-bold transition-colors",
                targetScore === pts ? "border-primary bg-primary text-primary-foreground" : "border-border bg-background",
              )}
            >
              First to {pts} pts
            </button>
          ))}
        </div>
        <Button type="button" disabled={roomBusy} onClick={onCreatePrivateRoom} className="h-10 w-full rounded-xl text-xs font-bold">
          {roomBusy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Users className="mr-2 h-4 w-4" />}
          Create Private Room
        </Button>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onJoinPrivateRoom();
          }}
          className="flex gap-2 pt-1"
        >
          <Input
            value={joinCode}
            onChange={(e) => onJoinCodeChange(e.target.value.toUpperCase())}
            placeholder="Room code (e.g. K7M4P2)"
            maxLength={8}
            className="h-10 rounded-xl font-mono text-sm font-bold uppercase tracking-widest"
          />
          <Button type="submit" variant="secondary" disabled={roomBusy || joinCode.trim().length < 4} className="h-10 rounded-xl px-4 text-xs font-bold">
            Join
          </Button>
        </form>
      </section>

      {/* My Friends List */}
      <section className="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-soft sm:p-5">
        <div className="flex items-center justify-between">
          <h3 className="flex items-center gap-2 text-sm font-extrabold text-foreground">
            <Users className="h-4 w-4 text-primary" /> My Friends ({acceptedFriends.length})
          </h3>
          {outgoingRequests.length > 0 && (
            <span className="text-[11px] text-muted-foreground">{outgoingRequests.length} pending sent</span>
          )}
        </div>

        {loadingFriends ? (
          <div className="flex items-center justify-center py-6 text-xs text-muted-foreground">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" /> Loading friends…
          </div>
        ) : acceptedFriends.length === 0 ? (
          <p className="rounded-xl border border-dashed border-border py-5 text-center text-xs text-muted-foreground">
            No friends added yet. Search players below or invite your friends via WhatsApp/SMS!
          </p>
        ) : (
          <div className="space-y-2">
            {acceptedFriends.map((f) => {
              const friendKey = f.requester_key === playerKey ? f.addressee_key : f.requester_key;
              const friendName = f.requester_key === playerKey ? f.addressee_name : f.requester_name;
              const isOnline = onlineKeys.has(friendKey);
              return (
                <div
                  key={f.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-background px-3 py-2.5"
                >
                  <div className="flex min-w-0 items-center gap-2.5">
                    <span
                      className={cn(
                        "h-2.5 w-2.5 shrink-0 rounded-full",
                        isOnline ? "bg-emerald-500 animate-pulse" : "bg-muted-foreground/30",
                      )}
                    />
                    <div className="min-w-0">
                      <p className="truncate text-sm font-bold text-foreground">{friendName}</p>
                      <p className="text-[10px] text-muted-foreground">{isOnline ? "Online now" : "Offline"}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      disabled={roomBusy}
                      onClick={() => void onChallengeFriend(friendKey, friendName, isSignedIn)}
                      className="h-8 rounded-lg px-3 text-xs font-bold"
                    >
                      <Swords className="mr-1.5 h-3.5 w-3.5" /> Challenge
                    </Button>
                    <Button
                      type="button"
                      size="icon"
                      variant="ghost"
                      disabled={busyKey === f.id}
                      onClick={() => void handleRespondRequest(f.id, "remove")}
                      aria-label="Remove friend"
                      className="h-8 w-8 rounded-lg text-muted-foreground hover:text-rose-500"
                    >
                      <UserMinus className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Search & Add Players */}
      <section className="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-soft sm:p-5">
        <h3 className="text-sm font-extrabold text-foreground">Find & Add Players</h3>
        <form onSubmit={handleSearch} className="flex gap-2">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search player nickname…"
              className="h-10 rounded-xl pl-9 text-sm"
            />
          </div>
          <Button type="submit" variant="secondary" disabled={searching} className="h-10 rounded-xl px-4 text-xs font-bold">
            {searching ? <Loader2 className="h-4 w-4 animate-spin" /> : "Search"}
          </Button>
        </form>

        {searchResults.length > 0 && (
          <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
            {searchResults.map((p) => {
              const alreadyLinked = linkedKeys.has(p.player_key);
              const tier = getRatingTier(p.rating);
              return (
                <div
                  key={p.player_key}
                  className="flex items-center justify-between gap-2 rounded-xl border border-border bg-background px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-bold text-foreground">{p.display_name}</p>
                    <p className="text-[10px] text-muted-foreground">
                      <span className={tier.colorClass}>{tier.label}</span> · {p.rating} rating · {p.wins}W–{p.losses}L
                    </p>
                  </div>
                  {alreadyLinked ? (
                    <span className="rounded-lg bg-secondary px-2.5 py-1 text-[10px] font-bold text-muted-foreground">
                      Added / Pending
                    </span>
                  ) : (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busyKey === p.player_key}
                      onClick={() => void handleAddFriend(p)}
                      className="h-8 rounded-lg px-2.5 text-xs font-bold"
                    >
                      <UserPlus className="mr-1 h-3.5 w-3.5" /> Add
                    </Button>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Invite New Users to Join & Play */}
      <section className="space-y-3 rounded-2xl border border-border bg-card p-4 shadow-soft sm:p-5">
        <div>
          <h3 className="text-sm font-extrabold text-foreground">Invite New Users to Join & Play</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Send a direct SMS invite (signed-in users) or share your link on WhatsApp.
          </p>
        </div>

        <form onSubmit={handleInviteNewUserSms} className="flex gap-2">
          <Input
            type="tel"
            value={invitePhone}
            onChange={(e) => setInvitePhone(e.target.value)}
            placeholder="Friend's phone (e.g. 024xxxxxxx)"
            className="h-10 rounded-xl text-sm font-semibold"
          />
          <Button type="submit" disabled={sendingInvite || invitePhone.replace(/\D/g, "").length < 9} className="h-10 rounded-xl px-4 text-xs font-bold">
            {sendingInvite ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="mr-1.5 h-3.5 w-3.5" />}
            SMS Invite
          </Button>
        </form>

        <div className="grid grid-cols-2 gap-2">
          <Button
            type="button"
            variant="outline"
            className="h-9 rounded-xl text-xs font-bold"
            onClick={() => {
              void safeCopyToClipboard(personalInviteUrl);
              setCopiedPersonalLink(true);
              setTimeout(() => setCopiedPersonalLink(false), 2000);
            }}
          >
            {copiedPersonalLink ? <Check className="mr-1.5 h-3.5 w-3.5 text-emerald-500" /> : <Copy className="mr-1.5 h-3.5 w-3.5" />}
            {copiedPersonalLink ? "Link Copied" : "Copy Invite Link"}
          </Button>
          <Button asChild className="h-9 rounded-xl bg-emerald-600 text-xs font-bold text-white hover:bg-emerald-700">
            <a
              href={`https://wa.me/?text=${encodeURIComponent(
                `Come play Spar (Ghana's classic card game) with me on OneGig and win cash & data prizes! ${personalInviteUrl}`,
              )}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              <Share2 className="mr-1.5 h-3.5 w-3.5" /> WhatsApp Invite
            </a>
          </Button>
        </div>
      </section>
    </div>
  );
}
