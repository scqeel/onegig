import { useState } from "react";
import { BellRing, Loader2, MessageSquareText, Send } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { NOTIFICATION_SOUNDS } from "@/components/ui/InAppNotificationListener";
import { AdminFieldLabel, AdminPanel, adminInputClassName } from "@/components/admin/ui/AdminUi";

type PushNotificationType = "info" | "success" | "error";
type PushSoundName = keyof typeof NOTIFICATION_SOUNDS;

interface PushTemplate {
  label: string;
  title: string;
  message: string;
  type: PushNotificationType;
  sound: string;
}

interface SmsTemplate {
  label: string;
  message: string;
}

const PUSH_TEMPLATES: PushTemplate[] = [
  { label: "System Maintenance", title: "Scheduled Maintenance 🛠️", message: "Our system will undergo brief maintenance shortly. Expect 15 mins of downtime.", type: "info", sound: "alert" },
  { label: "Flash Sale Promo", title: "Flash Sale! 🎉", message: "Get 10% extra on all MTN data purchases for the next 2 hours!", type: "success", sound: "success" },
  { label: "Network Issue (MTN)", title: "MTN Network Delay ⚠️", message: "We are currently experiencing delays with MTN data deliveries. We are monitoring the situation.", type: "error", sound: "alert" },
  { label: "Network Resolved", title: "Network Issues Resolved ✅", message: "All pending data orders have been delivered. Thank you for your patience!", type: "success", sound: "success" },
  { label: "Agent Bonus", title: "Agent Bonus Received! 💰", message: "Congratulations! You've received a bonus in your wallet for reaching your weekly target.", type: "success", sound: "paystack" },
  { label: "Wallet Top-Up Promo", title: "Top Up Bonus 🎁", message: "Fund your wallet with GHS 100 or more today and get a free 1GB data bundle!", type: "info", sound: "default" },
  { label: "New Feature", title: "New Feature Alert 🚀", message: "You can now copy your order receipts directly from your dashboard!", type: "info", sound: "success" },
  { label: "Failed Order Refund", title: "Order Refunded 💸", message: "Your recent failed order has been fully refunded to your wallet.", type: "info", sound: "paystack" },
  { label: "Weekend Special", title: "Weekend Special! 🌟", message: "Happy weekend! Enjoy seamless data top-ups with zero transaction fees today.", type: "success", sound: "default" },
  { label: "Security Notice", title: "Security Reminder 🔒", message: "Never share your password or OTP with anyone. Our staff will never ask for it.", type: "error", sound: "alert" },
];

const SMS_TEMPLATES: SmsTemplate[] = [
  { label: "Scheduled Maintenance", message: "OneGig Update: Our system will undergo brief maintenance from 12AM to 1AM tonight. We apologize for the inconvenience." },
  { label: "Flash Sale Promo", message: "Flash Sale! Get 10% extra on all MTN data purchases at OneGig for the next 2 hours! Buy now at onegig.com" },
  { label: "Network Issue (MTN)", message: "Notice: We are currently experiencing delays with MTN data deliveries. Our team is monitoring the situation." },
  { label: "Network Resolved", message: "Update: All MTN network issues have been resolved! Your pending data orders have been processed. Thank you for your patience." },
  { label: "Agent Promo", message: "Agent Alert: Sell over GHS 500 this week and earn a special bonus credited directly to your OneGig wallet!" },
  { label: "Welcome Bonus", message: "Welcome to OneGig! Get a free 500MB bonus on your first data purchase of GHS 20 or more today." },
  { label: "Price Drop Alert", message: "Great News! We've dropped prices on all Telecel data bundles. Check out the new rates on your dashboard today." },
  { label: "Weekend Special", message: "Happy Weekend! Top up your data on OneGig with zero transaction fees all weekend long. Stay connected!" },
  { label: "Account Security", message: "Security Reminder: OneGig staff will never call to ask for your password or OTP. Please keep your account details secure." },
  { label: "Holiday Greeting", message: "Happy Holidays from OneGig! Enjoy 5% cashback on all data purchases today to celebrate the season with loved ones." },
];

const SMS_SEGMENT_LENGTH = 160;

function playNotificationSound(soundName: string) {
  const soundUrl = NOTIFICATION_SOUNDS[soundName as PushSoundName] || NOTIFICATION_SOUNDS.default;
  const previewAudio = new Audio(soundUrl);
  previewAudio.volume = 0.8;
  previewAudio.play().catch(() => {});
}

export function AdminMarketingTab() {
  const { toast } = useToast();
  const [smsAudience, setSmsAudience] = useState("all");
  const [smsMessage, setSmsMessage] = useState("");
  const [isSendingSms, setIsSendingSms] = useState(false);

  const [pushTitle, setPushTitle] = useState("");
  const [pushMessage, setPushMessage] = useState("");
  const [pushType, setPushType] = useState<string>("info");
  const [pushSound, setPushSound] = useState("default");
  const [isSendingPush, setIsSendingPush] = useState(false);

  const sendSmsCampaign = async () => {
    if (!smsMessage.trim()) {
      toast({ title: "Error", description: "Message cannot be empty.", variant: "destructive" });
      return;
    }
    if (!window.confirm("Are you sure you want to send this SMS campaign? This may cost credits.")) return;

    setIsSendingSms(true);
    const { error } = await supabase.functions.invoke("send-campaign-sms", {
      body: { audience: smsAudience, message: smsMessage },
    });
    setIsSendingSms(false);

    if (error) {
      toast({ title: "Campaign failed", description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: "Campaign sent successfully", description: "SMS messages are being dispatched in the background." });
    setSmsMessage("");
  };

  const sendPushNotification = async () => {
    if (!pushTitle.trim() || !pushMessage.trim()) {
      toast({ title: "Error", description: "Title and message required.", variant: "destructive" });
      return;
    }
    setIsSendingPush(true);
    const { error } = await supabase.from("app_notifications").insert({
      title: pushTitle,
      message: pushMessage,
      type: pushType,
      sound_name: pushSound,
      is_global: true,
    });
    setIsSendingPush(false);
    if (error) {
      toast({ title: "Failed to send", description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: "Notification Sent", description: "Sent to all active users instantly." });
    setPushTitle("");
    setPushMessage("");
  };

  const applyPushTemplate = (templateIndexValue: string) => {
    const selectedTemplate = PUSH_TEMPLATES[Number(templateIndexValue)];
    if (!selectedTemplate) return;
    setPushTitle(selectedTemplate.title);
    setPushMessage(selectedTemplate.message);
    setPushType(selectedTemplate.type);
    setPushSound(selectedTemplate.sound);
  };

  const smsSegmentCount = Math.max(1, Math.ceil(smsMessage.length / SMS_SEGMENT_LENGTH));

  return (
    <div className="grid gap-4 md:gap-5 xl:grid-cols-2">
      <AdminPanel divided icon={MessageSquareText} title="SMS campaign" description="Bulk SMS to customers or agents. Each send costs SMS credits.">
        <div className="space-y-4 p-5">
          <div className="grid gap-3 sm:grid-cols-2">
            <div>
              <AdminFieldLabel htmlFor="sms-audience">Audience</AdminFieldLabel>
              <select id="sms-audience" value={smsAudience} onChange={(changeEvent) => setSmsAudience(changeEvent.target.value)} className={adminInputClassName}>
                <option value="all">All users</option>
                <option value="agents">All agents</option>
              </select>
            </div>
            <div>
              <AdminFieldLabel htmlFor="sms-template">Start from a template</AdminFieldLabel>
              <select
                id="sms-template"
                value=""
                onChange={(changeEvent) => {
                  const selectedTemplate = SMS_TEMPLATES[Number(changeEvent.target.value)];
                  if (selectedTemplate) setSmsMessage(selectedTemplate.message);
                }}
                className={adminInputClassName}
              >
                <option value="" disabled>Choose…</option>
                {SMS_TEMPLATES.map((smsTemplate, templateIndex) => (
                  <option key={smsTemplate.label} value={templateIndex}>{smsTemplate.label}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between">
              <AdminFieldLabel htmlFor="sms-message">Message</AdminFieldLabel>
              <span className="mb-1.5 text-xs tabular-nums text-muted-foreground">
                {smsMessage.length} chars · {smsSegmentCount} SMS
              </span>
            </div>
            <Textarea
              id="sms-message"
              rows={6}
              value={smsMessage}
              onChange={(changeEvent) => setSmsMessage(changeEvent.target.value)}
              placeholder="Type the SMS…"
              className="resize-none rounded-lg text-sm leading-relaxed"
            />
          </div>
        </div>
        <div className="flex justify-end border-t border-border bg-secondary/30 px-5 py-3">
          <Button onClick={sendSmsCampaign} disabled={isSendingSms || !smsMessage.trim()} className="h-9 rounded-lg text-xs font-semibold">
            {isSendingSms ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Send className="mr-1.5 h-4 w-4" />}
            Send SMS campaign
          </Button>
        </div>
      </AdminPanel>

      <AdminPanel divided icon={BellRing} title="In-app push" description="A real-time alert, with sound, for everyone online now.">
        <div className="space-y-4 p-5">
          <div>
            <AdminFieldLabel htmlFor="push-template">Start from a template</AdminFieldLabel>
            <select id="push-template" value="" onChange={(changeEvent) => applyPushTemplate(changeEvent.target.value)} className={adminInputClassName}>
              <option value="" disabled>Choose…</option>
              {PUSH_TEMPLATES.map((pushTemplate, templateIndex) => (
                <option key={pushTemplate.label} value={templateIndex}>{pushTemplate.label}</option>
              ))}
            </select>
          </div>

          <div>
            <AdminFieldLabel htmlFor="push-title">Title</AdminFieldLabel>
            <Input
              id="push-title"
              value={pushTitle}
              onChange={(changeEvent) => setPushTitle(changeEvent.target.value)}
              placeholder="e.g. System maintenance"
              className="h-9 rounded-lg"
            />
          </div>

          <div>
            <AdminFieldLabel htmlFor="push-message">Message</AdminFieldLabel>
            <Textarea
              id="push-message"
              rows={4}
              value={pushMessage}
              onChange={(changeEvent) => setPushMessage(changeEvent.target.value)}
              placeholder="Notification text…"
              className="resize-none rounded-lg text-sm leading-relaxed"
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <AdminFieldLabel htmlFor="push-type">Style</AdminFieldLabel>
              <select id="push-type" value={pushType} onChange={(changeEvent) => setPushType(changeEvent.target.value)} className={adminInputClassName}>
                <option value="info">Info</option>
                <option value="success">Success</option>
                <option value="error">Warning</option>
              </select>
            </div>
            <div>
              <AdminFieldLabel htmlFor="push-sound">Sound (plays a preview)</AdminFieldLabel>
              <select
                id="push-sound"
                value={pushSound}
                onChange={(changeEvent) => {
                  setPushSound(changeEvent.target.value);
                  playNotificationSound(changeEvent.target.value);
                }}
                className={adminInputClassName}
              >
                <option value="default">Pop</option>
                <option value="success">Chime</option>
                <option value="paystack">Coin drop</option>
                <option value="alert">Alert</option>
              </select>
            </div>
          </div>
        </div>
        <div className="flex justify-end border-t border-border bg-secondary/30 px-5 py-3">
          <Button
            onClick={sendPushNotification}
            disabled={isSendingPush || !pushTitle.trim() || !pushMessage.trim()}
            className="h-9 rounded-lg text-xs font-semibold"
          >
            {isSendingPush ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <BellRing className="mr-1.5 h-4 w-4" />}
            Send push
          </Button>
        </div>
      </AdminPanel>
    </div>
  );
}
