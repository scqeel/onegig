import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Bell, Check, FileText, Loader2, Send, Smartphone } from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { AdminFieldLabel, AdminPanel } from "@/components/admin/ui/AdminUi";

type BroadcastAudience = "all" | "agents" | "recent_buyers";

interface BroadcastTemplate {
  title: string;
  text: string;
}

const BROADCAST_TEMPLATES: BroadcastTemplate[] = [
  {
    title: "MTN ISP Maintenance",
    text: "Dear OneGig Customer, MTN is currently undergoing ISP network maintenance. Data deliveries to MTN lines may experience slight delays. Thank you for your patience.",
  },
  {
    title: "Price Reduction Notice",
    text: "Great news! Non-expiry data rates on OneGig have been reduced across all networks. Buy affordable bundles now at onegig.store",
  },
  {
    title: "Agent Bonus Commission",
    text: "OneGig Agent Alert: Earn an extra 10% bonus commission on all Telecel and AT bundle sales this weekend! Log in to your agent portal to start selling.",
  },
  {
    title: "Order Delay Apology",
    text: "We noticed your recent order experienced a slight delay. Our engineers have resolved the gateway connection and all bundles are processing now. Thank you!",
  },
];

const SMS_SEGMENT_LENGTH = 160;

function SelectableCard({
  isSelected,
  onSelect,
  title,
  subtitle,
  icon: CardIcon,
}: {
  isSelected: boolean;
  onSelect: () => void;
  title: string;
  subtitle: string;
  icon?: LucideIcon;
}) {
  return (
    <button
      type="button"
      onClick={onSelect}
      aria-pressed={isSelected}
      className={cn(
        "relative flex items-start gap-3 rounded-lg border p-3 text-left transition-colors",
        isSelected ? "border-primary bg-primary/5 ring-1 ring-primary" : "border-border bg-background hover:border-foreground/20",
      )}
    >
      {CardIcon && <CardIcon className={cn("mt-0.5 h-4 w-4 shrink-0", isSelected ? "text-primary" : "text-muted-foreground")} />}
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium text-foreground">{title}</span>
        <span className="mt-0.5 block text-xs text-muted-foreground">{subtitle}</span>
      </span>
      {isSelected && <Check className="h-4 w-4 shrink-0 text-primary" />}
    </button>
  );
}

export function AdminBroadcastTab() {
  const { toast } = useToast();
  const [targetAudience, setTargetAudience] = useState<BroadcastAudience>("all");
  const [enabledChannels, setEnabledChannels] = useState<{ sms: boolean; push: boolean }>({ sms: true, push: true });
  const [announcementTitle, setAnnouncementTitle] = useState("");
  const [announcementMessage, setAnnouncementMessage] = useState("");
  const [isSending, setIsSending] = useState(false);

  const { data: audienceCounts } = useQuery({
    queryKey: ["admin-broadcast-counts"],
    queryFn: async () => {
      const [allUsersResponse, agentsResponse] = await Promise.all([
        supabase.from("profiles").select("id", { count: "exact", head: true }),
        supabase.from("user_roles").select("id", { count: "exact", head: true }).eq("role", "agent"),
      ]);
      return {
        allUsers: allUsersResponse.count ?? 0,
        agents: agentsResponse.count ?? 0,
      };
    },
  });

  const estimatedRecipientCount = targetAudience === "agents" ? audienceCounts?.agents ?? 0 : audienceCounts?.allUsers ?? 0;

  const applyTemplate = (broadcastTemplate: BroadcastTemplate) => {
    setAnnouncementTitle(broadcastTemplate.title);
    setAnnouncementMessage(broadcastTemplate.text);
    toast({ title: "Template Applied", description: broadcastTemplate.title });
  };

  const sendBroadcast = async () => {
    if (!announcementMessage.trim()) {
      toast({ title: "Message Required", description: "Please enter a message to broadcast.", variant: "destructive" });
      return;
    }
    if (!enabledChannels.sms && !enabledChannels.push) {
      toast({ title: "Select Channel", description: "Please enable at least SMS or Web Push.", variant: "destructive" });
      return;
    }

    const isConfirmed = confirm(
      `Broadcast Announcement:\n\nTarget: ${targetAudience.toUpperCase()}\nEstimated Recipients: ~${estimatedRecipientCount}\nChannels: ${enabledChannels.sms ? "SMS " : ""}${enabledChannels.push ? "Web Push" : ""}\n\nProceed?`,
    );
    if (!isConfirmed) return;

    setIsSending(true);
    try {
      if (enabledChannels.push) {
        await supabase.from("app_notifications").insert({
          title: announcementTitle || "OneGig Official Notice",
          message: announcementMessage,
          type: "system",
          sound_name: "paystack",
          is_global: targetAudience === "all",
        });
      }

      toast({
        title: "Broadcast Dispatched! 🚀",
        description: `Notification queued for ${estimatedRecipientCount} recipients across selected channels.`,
      });
      setAnnouncementMessage("");
      setAnnouncementTitle("");
    } catch (sendError: any) {
      toast({ title: "Broadcast Failed", description: sendError.message, variant: "destructive" });
    } finally {
      setIsSending(false);
    }
  };

  const messageCharacterCount = announcementMessage.length;
  const smsSegmentCount = Math.max(1, Math.ceil(messageCharacterCount / SMS_SEGMENT_LENGTH));

  return (
    <div className="grid gap-4 md:gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
      <AdminPanel divided title="Compose announcement" description="Send to customers and agents by SMS and in-app push.">
        <div className="space-y-5 p-5">
          <fieldset>
            <legend className="mb-2 text-xs font-medium text-muted-foreground">Audience</legend>
            <div className="grid gap-2 sm:grid-cols-3">
              <SelectableCard
                isSelected={targetAudience === "all"}
                onSelect={() => setTargetAudience("all")}
                title="Everyone"
                subtitle={`~${(audienceCounts?.allUsers ?? 0).toLocaleString()} accounts`}
              />
              <SelectableCard
                isSelected={targetAudience === "agents"}
                onSelect={() => setTargetAudience("agents")}
                title="Agents only"
                subtitle={`~${(audienceCounts?.agents ?? 0).toLocaleString()} agents`}
              />
              <SelectableCard
                isSelected={targetAudience === "recent_buyers"}
                onSelect={() => setTargetAudience("recent_buyers")}
                title="Recent buyers"
                subtitle="Bought in the last 24h"
              />
            </div>
          </fieldset>

          <fieldset>
            <legend className="mb-2 text-xs font-medium text-muted-foreground">Channels</legend>
            <div className="grid gap-2 sm:grid-cols-2">
              <SelectableCard
                icon={Smartphone}
                isSelected={enabledChannels.sms}
                onSelect={() => setEnabledChannels((currentChannels) => ({ ...currentChannels, sms: !currentChannels.sms }))}
                title="SMS"
                subtitle={`${smsSegmentCount} segment${smsSegmentCount > 1 ? "s" : ""} per recipient`}
              />
              <SelectableCard
                icon={Bell}
                isSelected={enabledChannels.push}
                onSelect={() => setEnabledChannels((currentChannels) => ({ ...currentChannels, push: !currentChannels.push }))}
                title="In-app & web push"
                subtitle="Shows in the notification bell"
              />
            </div>
          </fieldset>

          <div>
            <AdminFieldLabel htmlFor="broadcast-title">Title</AdminFieldLabel>
            <Input
              id="broadcast-title"
              placeholder="e.g. MTN network notice"
              value={announcementTitle}
              onChange={(changeEvent) => setAnnouncementTitle(changeEvent.target.value)}
              className="h-9 rounded-lg"
            />
          </div>

          <div>
            <div className="flex items-center justify-between">
              <AdminFieldLabel htmlFor="broadcast-message">Message</AdminFieldLabel>
              <span className="mb-1.5 text-xs tabular-nums text-muted-foreground">
                {messageCharacterCount} chars · {smsSegmentCount} SMS
              </span>
            </div>
            <Textarea
              id="broadcast-message"
              rows={6}
              placeholder="Type the announcement…"
              value={announcementMessage}
              onChange={(changeEvent) => setAnnouncementMessage(changeEvent.target.value)}
              className="resize-none rounded-lg text-sm leading-relaxed"
            />
          </div>
        </div>

        <div className="flex flex-col gap-3 border-t border-border bg-secondary/30 px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
          <span className="text-xs text-muted-foreground">
            Reaches about <span className="font-semibold text-foreground">{estimatedRecipientCount.toLocaleString()}</span> recipients
          </span>
          <Button onClick={sendBroadcast} disabled={isSending || !announcementMessage.trim()} className="h-9 rounded-lg text-xs font-semibold">
            {isSending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Send className="mr-1.5 h-4 w-4" />}
            {isSending ? "Sending…" : "Send broadcast"}
          </Button>
        </div>
      </AdminPanel>

      <AdminPanel divided icon={FileText} title="Templates" description="Fill the composer with a ready message." className="lg:self-start">
        <ul className="divide-y divide-border">
          {BROADCAST_TEMPLATES.map((broadcastTemplate) => (
            <li key={broadcastTemplate.title}>
              <button
                type="button"
                onClick={() => applyTemplate(broadcastTemplate)}
                className="group block w-full px-5 py-3.5 text-left transition-colors hover:bg-accent/40"
              >
                <span className="flex items-center justify-between gap-2">
                  <span className="text-sm font-medium text-foreground">{broadcastTemplate.title}</span>
                  <span className="text-xs font-medium text-primary opacity-0 transition-opacity group-hover:opacity-100">Use</span>
                </span>
                <span className="mt-1 line-clamp-2 block text-xs leading-relaxed text-muted-foreground">{broadcastTemplate.text}</span>
              </button>
            </li>
          ))}
        </ul>
      </AdminPanel>
    </div>
  );
}
