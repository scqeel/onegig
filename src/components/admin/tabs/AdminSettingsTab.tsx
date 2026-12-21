import { useEffect, useRef, useState, type ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CreditCard, Image as ImageIcon, Loader2, Megaphone, MessageSquare, Phone, Save, ShieldAlert, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { AdminListSkeleton, AdminPanel, AdminSegmentedControl, adminInputClassName } from "@/components/admin/ui/AdminUi";

const DEFAULT_HOME_PAGE_BACKGROUND = "/bg-ancient-1.png";
const PRESET_HOME_PAGE_BACKGROUNDS = ["/bg-ancient-1.png", "/bg-ancient-2.png", "/bg-ancient-3.png", "none"];
const CUSTOM_BACKGROUND_OPTION = "custom";
const MAX_BACKGROUND_IMAGE_BYTES = 2 * 1024 * 1024;
const MAX_BACKGROUND_VIDEO_BYTES = 10 * 1024 * 1024;
const BACKGROUND_VIDEO_BUCKET = "store-logos";

type PaymentGateway = "paystack" | "theteller";

function SettingRow({
  label,
  description,
  htmlFor,
  children,
}: {
  label: ReactNode;
  description?: ReactNode;
  htmlFor?: string;
  children: ReactNode;
}) {
  return (
    <div className="grid gap-2 px-5 py-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)] sm:items-center sm:gap-6">
      <div className="min-w-0">
        <label htmlFor={htmlFor} className="block text-sm font-medium text-foreground">
          {label}
        </label>
        {description && <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </div>
  );
}

function ToggleRow({
  label,
  description,
  checked,
  onCheckedChange,
  isDangerous = false,
}: {
  label: string;
  description: string;
  checked: boolean;
  onCheckedChange: (nextChecked: boolean) => void;
  isDangerous?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-4 px-5 py-4">
      <div className="min-w-0">
        <p className={cn("text-sm font-medium", isDangerous && checked ? "text-rose-600 dark:text-rose-400" : "text-foreground")}>{label}</p>
        <p className="mt-0.5 text-xs text-muted-foreground">{description}</p>
      </div>
      <Switch
        checked={checked}
        onCheckedChange={onCheckedChange}
        aria-label={label}
        className={cn(isDangerous && "data-[state=checked]:bg-rose-500")}
      />
    </div>
  );
}

export function AdminSettingsTab() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const backgroundImageInputRef = useRef<HTMLInputElement>(null);
  const backgroundVideoInputRef = useRef<HTMLInputElement>(null);

  const [supportPhone, setSupportPhone] = useState("");
  const [supportEmail, setSupportEmail] = useState("");
  const [whatsappLink, setWhatsappLink] = useState("");
  const [telegramLink, setTelegramLink] = useState("");
  const [twitterHandle, setTwitterHandle] = useState("");
  const [instagramHandle, setInstagramHandle] = useState("");
  const [allowRegistrations, setAllowRegistrations] = useState(true);
  const [maintenanceMode, setMaintenanceMode] = useState(false);
  const [homePageBackground, setHomePageBackground] = useState(DEFAULT_HOME_PAGE_BACKGROUND);
  const [homePageBackgroundVideo, setHomePageBackgroundVideo] = useState("");
  const [isUploadingVideo, setIsUploadingVideo] = useState(false);
  const [platformNotice, setPlatformNotice] = useState("");
  const [activePaymentGateway, setActivePaymentGateway] = useState<PaymentGateway>("paystack");
  const [paystackSecretKey, setPaystackSecretKey] = useState("");
  const [thetellerMerchantId, setThetellerMerchantId] = useState("");
  const [thetellerApiKey, setThetellerApiKey] = useState("");
  const [smsOtpEnabled, setSmsOtpEnabled] = useState(true);
  const [txtconnectApiKey, setTxtconnectApiKey] = useState("");
  const [smsSenderId, setSmsSenderId] = useState("OneGig");
  const [isSaving, setIsSaving] = useState(false);

  const { data: savedSettings, isLoading } = useQuery({
    queryKey: ["admin-site-settings"],
    queryFn: async () => {
      const { data: settingRows, error } = await supabase.from("app_settings").select("key, value");
      if (error) throw error;
      const settingsByKey: Record<string, any> = {};
      (settingRows ?? []).forEach((settingRow: any) => (settingsByKey[settingRow.key] = settingRow.value));
      return settingsByKey;
    },
    staleTime: 60_000,
  });

  // Seeding the form from query data (not inside queryFn) keeps it filled when the tab remounts from cache.
  useEffect(() => {
    if (!savedSettings) return;
    setSupportPhone(String(savedSettings.support_phone ?? ""));
    setSupportEmail(String(savedSettings.support_email ?? ""));
    setWhatsappLink(String(savedSettings.whatsapp_group_link ?? ""));
    setTelegramLink(String(savedSettings.telegram_link ?? ""));
    setTwitterHandle(String(savedSettings.twitter_handle ?? ""));
    setInstagramHandle(String(savedSettings.instagram_handle ?? ""));
    setAllowRegistrations(savedSettings.allow_registrations !== "false");
    setMaintenanceMode(savedSettings.maintenance_mode === "true");
    setHomePageBackground(String(savedSettings.home_page_bg || DEFAULT_HOME_PAGE_BACKGROUND));
    setHomePageBackgroundVideo(String(savedSettings.home_page_bg_video ?? ""));
    setPlatformNotice(String(savedSettings.popup_notice ?? ""));
    setActivePaymentGateway(savedSettings.active_payment_gateway === "theteller" ? "theteller" : "paystack");
    setPaystackSecretKey(String(savedSettings.paystack_secret_key ?? ""));
    setThetellerMerchantId(String(savedSettings.theteller_merchant_id ?? ""));
    setThetellerApiKey(String(savedSettings.theteller_api_key ?? ""));
    setSmsOtpEnabled(savedSettings.sms_otp_enabled !== "false");
    setTxtconnectApiKey(String(savedSettings.txtconnect_api_key ?? ""));
    setSmsSenderId(String(savedSettings.sms_sender_id ?? "OneGig"));
  }, [savedSettings]);

  const saveSettings = async () => {
    setIsSaving(true);
    const settingRowsToSave = [
      { key: "support_phone", value: supportPhone },
      { key: "support_email", value: supportEmail },
      { key: "whatsapp_group_link", value: whatsappLink },
      { key: "telegram_link", value: telegramLink },
      { key: "twitter_handle", value: twitterHandle },
      { key: "instagram_handle", value: instagramHandle },
      { key: "popup_notice", value: platformNotice },
      { key: "home_page_bg", value: homePageBackground },
      { key: "home_page_bg_video", value: homePageBackgroundVideo },
      { key: "allow_registrations", value: String(allowRegistrations) },
      { key: "maintenance_mode", value: String(maintenanceMode) },
      { key: "active_payment_gateway", value: activePaymentGateway },
      { key: "paystack_secret_key", value: paystackSecretKey },
      { key: "theteller_merchant_id", value: thetellerMerchantId },
      { key: "theteller_api_key", value: thetellerApiKey },
      { key: "sms_otp_enabled", value: String(smsOtpEnabled) },
      { key: "txtconnect_api_key", value: txtconnectApiKey },
      { key: "sms_sender_id", value: smsSenderId },
    ];
    const { error } = await supabase.from("app_settings").upsert(settingRowsToSave as any);
    setIsSaving(false);
    if (error) {
      toast({ title: "Save failed", description: error.message, variant: "destructive" });
      return;
    }
    toast({ title: "System configuration updated" });
    queryClient.invalidateQueries({ queryKey: ["app_settings"] });
    queryClient.invalidateQueries({ queryKey: ["admin-site-settings"] });
  };

  const handleBackgroundImageSelected = (selectedFile: File | undefined) => {
    if (!selectedFile) return;
    if (selectedFile.size > MAX_BACKGROUND_IMAGE_BYTES) {
      toast({ title: "File too large", description: "Please use an image or GIF under 2 MB.", variant: "destructive" });
      return;
    }
    const fileReader = new FileReader();
    fileReader.onload = () => setHomePageBackground(fileReader.result as string);
    fileReader.readAsDataURL(selectedFile);
  };

  const handleBackgroundVideoSelected = async (selectedFile: File | undefined) => {
    if (!selectedFile || !user) return;
    if (selectedFile.size > MAX_BACKGROUND_VIDEO_BYTES) {
      toast({ title: "Video too large", description: "Please use a video under 10 MB so the home page loads quickly.", variant: "destructive" });
      return;
    }

    setIsUploadingVideo(true);
    try {
      const fileExtension = selectedFile.name.split(".").pop();
      const storagePath = `${user.id}/homepage-bg-video-${Date.now()}.${fileExtension}`;
      const { error: uploadError } = await supabase.storage
        .from(BACKGROUND_VIDEO_BUCKET)
        .upload(storagePath, selectedFile, { cacheControl: "3600", upsert: true });
      if (uploadError) throw uploadError;

      const {
        data: { publicUrl },
      } = supabase.storage.from(BACKGROUND_VIDEO_BUCKET).getPublicUrl(storagePath);
      setHomePageBackgroundVideo(publicUrl);
      toast({ title: "Video uploaded", description: "Save configuration to publish it." });
    } catch (uploadFailure: any) {
      toast({ title: "Upload failed", description: uploadFailure.message, variant: "destructive" });
    } finally {
      setIsUploadingVideo(false);
    }
  };

  if (isLoading) return <AdminListSkeleton rowCount={6} />;

  const isCustomBackground = !PRESET_HOME_PAGE_BACKGROUNDS.includes(homePageBackground);
  const isBackgroundDataUrl = homePageBackground.startsWith("data:");
  const hasBackgroundPreview = homePageBackground && homePageBackground !== "none" && homePageBackground.length > 5;

  return (
    <div className="space-y-4 md:space-y-5">
      <div className="flex flex-col gap-3 rounded-xl border border-border bg-card px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-foreground">Platform configuration</p>
          <p className="text-xs text-muted-foreground">Changes apply to every user as soon as you save.</p>
        </div>
        <Button onClick={saveSettings} disabled={isSaving} className="h-9 rounded-lg px-4 text-sm font-semibold">
          {isSaving ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Save className="mr-2 h-4 w-4" />}
          Save configuration
        </Button>
      </div>

      <div className="grid gap-4 md:gap-5 xl:grid-cols-2">
        <AdminPanel divided bodyClassName="divide-y divide-border" title="Contact & social" description="Shown in the footer, support page and receipts." icon={Phone}>
          <SettingRow label="Support hotline" htmlFor="setting-support-phone">
            <input id="setting-support-phone" value={supportPhone} onChange={(changeEvent) => setSupportPhone(changeEvent.target.value)} placeholder="+233…" className={adminInputClassName} />
          </SettingRow>
          <SettingRow label="Support email" htmlFor="setting-support-email">
            <input id="setting-support-email" type="email" value={supportEmail} onChange={(changeEvent) => setSupportEmail(changeEvent.target.value)} placeholder="help@onegig.com" className={adminInputClassName} />
          </SettingRow>
          <SettingRow label="WhatsApp group" htmlFor="setting-whatsapp">
            <input id="setting-whatsapp" value={whatsappLink} onChange={(changeEvent) => setWhatsappLink(changeEvent.target.value)} placeholder="https://chat.whatsapp.com/…" className={adminInputClassName} />
          </SettingRow>
          <SettingRow label="Telegram group" htmlFor="setting-telegram">
            <input id="setting-telegram" value={telegramLink} onChange={(changeEvent) => setTelegramLink(changeEvent.target.value)} placeholder="https://t.me/…" className={adminInputClassName} />
          </SettingRow>
          <SettingRow label="Twitter handle" htmlFor="setting-twitter">
            <input id="setting-twitter" value={twitterHandle} onChange={(changeEvent) => setTwitterHandle(changeEvent.target.value)} placeholder="@onegig_app" className={adminInputClassName} />
          </SettingRow>
          <SettingRow label="Instagram handle" htmlFor="setting-instagram">
            <input id="setting-instagram" value={instagramHandle} onChange={(changeEvent) => setInstagramHandle(changeEvent.target.value)} placeholder="@onegig.app" className={adminInputClassName} />
          </SettingRow>
        </AdminPanel>

        <div className="space-y-4 md:space-y-5">
          <AdminPanel divided bodyClassName="divide-y divide-border" title="System controls" description="Platform-wide switches." icon={ShieldAlert}>
            <ToggleRow
              label="Allow new registrations"
              description="When off, new users cannot sign up."
              checked={allowRegistrations}
              onCheckedChange={setAllowRegistrations}
            />
            <ToggleRow
              label="SMS OTP verification"
              description="When off, phone number verification is skipped."
              checked={smsOtpEnabled}
              onCheckedChange={setSmsOtpEnabled}
            />
            <ToggleRow
              label="Maintenance mode"
              description="When on, the platform is locked for everyone except admins."
              checked={maintenanceMode}
              onCheckedChange={setMaintenanceMode}
              isDangerous
            />
          </AdminPanel>

          <AdminPanel divided bodyClassName="divide-y divide-border" title="Payment gateway" description="Which provider takes customer payments." icon={CreditCard}>
            <SettingRow label="Active gateway">
              <AdminSegmentedControl
                ariaLabel="Active payment gateway"
                value={activePaymentGateway}
                onChange={setActivePaymentGateway}
                options={[
                  { value: "paystack", label: "Paystack" },
                  { value: "theteller", label: "theTeller" },
                ]}
              />
            </SettingRow>
            {activePaymentGateway === "paystack" ? (
              <SettingRow label="Paystack secret key" htmlFor="setting-paystack-key">
                <input id="setting-paystack-key" type="password" autoComplete="off" value={paystackSecretKey} onChange={(changeEvent) => setPaystackSecretKey(changeEvent.target.value)} placeholder="sk_live_…" className={adminInputClassName} />
              </SettingRow>
            ) : (
              <>
                <SettingRow label="theTeller merchant ID" htmlFor="setting-theteller-merchant">
                  <input id="setting-theteller-merchant" value={thetellerMerchantId} onChange={(changeEvent) => setThetellerMerchantId(changeEvent.target.value)} placeholder="merchant_id" className={adminInputClassName} />
                </SettingRow>
                <SettingRow label="theTeller API key" htmlFor="setting-theteller-key">
                  <input id="setting-theteller-key" type="password" autoComplete="off" value={thetellerApiKey} onChange={(changeEvent) => setThetellerApiKey(changeEvent.target.value)} placeholder="API key" className={adminInputClassName} />
                </SettingRow>
              </>
            )}
          </AdminPanel>

          <AdminPanel divided bodyClassName="divide-y divide-border" title="SMS gateway" description="TXTConnect credentials for OTP and broadcasts." icon={MessageSquare}>
            <SettingRow label="TXTConnect API key" htmlFor="setting-txtconnect-key">
              <input id="setting-txtconnect-key" type="password" autoComplete="off" value={txtconnectApiKey} onChange={(changeEvent) => setTxtconnectApiKey(changeEvent.target.value)} placeholder="Enter API key" className={adminInputClassName} />
            </SettingRow>
            <SettingRow label="Sender ID" description="Up to 11 characters." htmlFor="setting-sms-sender">
              <input id="setting-sms-sender" value={smsSenderId} onChange={(changeEvent) => setSmsSenderId(changeEvent.target.value)} placeholder="OneGig" className={adminInputClassName} />
            </SettingRow>
          </AdminPanel>
        </div>

        <AdminPanel divided bodyClassName="divide-y divide-border" title="Home page appearance" description="Background image or video behind the landing page." icon={ImageIcon}>
          <SettingRow label="Background" htmlFor="setting-home-background">
            <select
              id="setting-home-background"
              value={isCustomBackground ? CUSTOM_BACKGROUND_OPTION : homePageBackground}
              onChange={(changeEvent) =>
                setHomePageBackground(changeEvent.target.value === CUSTOM_BACKGROUND_OPTION ? "" : changeEvent.target.value)
              }
              className={adminInputClassName}
            >
              <option value="/bg-ancient-1.png">Theme 1 · Deep purple Adinkra</option>
              <option value="/bg-ancient-2.png">Theme 2 · Navy Egyptian digital</option>
              <option value="/bg-ancient-3.png">Theme 3 · Slate neon tribal</option>
              <option value="none">Solid colour</option>
              <option value={CUSTOM_BACKGROUND_OPTION}>Custom image or GIF</option>
            </select>
          </SettingRow>

          {isCustomBackground && (
            <SettingRow label="Custom image" description="Paste a link or upload a file under 2 MB." htmlFor="setting-custom-background">
              <div className="flex gap-2">
                <input
                  id="setting-custom-background"
                  value={isBackgroundDataUrl ? "Uploaded file selected" : homePageBackground}
                  onChange={(changeEvent) => setHomePageBackground(changeEvent.target.value)}
                  readOnly={isBackgroundDataUrl}
                  placeholder="https://example.com/background.gif"
                  className={adminInputClassName}
                />
                <Button type="button" variant="outline" size="sm" className="h-9 shrink-0 rounded-lg" onClick={() => backgroundImageInputRef.current?.click()}>
                  <Upload className="mr-1.5 h-3.5 w-3.5" />Upload
                </Button>
                <input
                  ref={backgroundImageInputRef}
                  type="file"
                  accept="image/gif,image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(changeEvent) => handleBackgroundImageSelected(changeEvent.target.files?.[0])}
                />
              </div>
            </SettingRow>
          )}

          {hasBackgroundPreview && (
            <div className="flex justify-center bg-secondary/40 px-5 py-4">
              <img src={homePageBackground} alt="Background preview" className="h-32 w-auto rounded-lg border border-border object-cover" />
            </div>
          )}

          <SettingRow label="Background video" description="MP4 or WebM under 10 MB. Plays over the image." htmlFor="setting-background-video">
            <div className="flex gap-2">
              <input
                id="setting-background-video"
                value={homePageBackgroundVideo}
                onChange={(changeEvent) => setHomePageBackgroundVideo(changeEvent.target.value)}
                placeholder="https://example.com/background.mp4"
                className={adminInputClassName}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isUploadingVideo}
                className="h-9 shrink-0 rounded-lg"
                onClick={() => backgroundVideoInputRef.current?.click()}
              >
                {isUploadingVideo ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Upload className="mr-1.5 h-3.5 w-3.5" />}
                Upload
              </Button>
              <input
                ref={backgroundVideoInputRef}
                type="file"
                accept="video/mp4,video/webm"
                className="hidden"
                onChange={(changeEvent) => handleBackgroundVideoSelected(changeEvent.target.files?.[0])}
              />
            </div>
          </SettingRow>

          {homePageBackgroundVideo && (
            <div className="flex flex-col items-center gap-3 bg-secondary/40 px-5 py-4">
              <video src={homePageBackgroundVideo} controls preload="metadata" className="h-44 w-auto rounded-lg border border-border object-cover" />
              <Button type="button" variant="ghost" size="sm" onClick={() => setHomePageBackgroundVideo("")} className="h-8 text-xs text-rose-600 hover:bg-rose-500/10 hover:text-rose-700 dark:text-rose-400">
                Remove video
              </Button>
            </div>
          )}
        </AdminPanel>

        <AdminPanel bodyClassName="px-5 pb-5" title="Platform notice" description="Pop-up shown to every user. Leave empty to hide it." icon={Megaphone}>
          <textarea
            value={platformNotice}
            onChange={(changeEvent) => setPlatformNotice(changeEvent.target.value)}
            placeholder="Important update or promotional notice for all users…"
            aria-label="Platform notice text"
            className={cn(adminInputClassName, "h-auto min-h-[140px] resize-y py-2.5")}
          />
        </AdminPanel>
      </div>
    </div>
  );
}
