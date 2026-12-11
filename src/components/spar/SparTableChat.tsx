import { useCallback, useEffect, useRef, useState } from "react";
import { Loader2, MessageSquare, Mic, MicOff, Radio, Send, Square, Volume2, VolumeX, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import {
  fetchRoomMessages,
  postRoomMessage,
  uploadSparVoiceNote,
  type SparRoomMessageRow,
} from "@/lib/spar/sparSocial";
import type { OpenMicPeer } from "@/lib/spar/useSparOpenMic";

const QUICK_REACTIONS = ["🔥", "👏", "😂", "😱", "6️⃣", "🃏"];
const MAX_VOICE_SECONDS = 15;

export function SparTableChat({
  roomId,
  senderKey,
  senderName,
  onLatestMessage,
  openMic,
  className,
}: {
  roomId: string;
  senderKey: string;
  senderName: string;
  onLatestMessage?: (msg: SparRoomMessageRow) => void;
  openMic?: {
    micActive: boolean;
    connecting: boolean;
    micLevel: number;
    micError: string | null;
    liveSpeakers: OpenMicPeer[];
    connectedPeers?: number;
    audioBlocked?: boolean;
    resumeBlockedAudio?: () => void;
    toggleOpenMic: () => void;
  };
  className?: string;
}) {
  const { toast } = useToast();
  const [messages, setMessages] = useState<SparRoomMessageRow[]>([]);
  const [draft, setDraft] = useState("");
  const [sending, setSending] = useState(false);
  const [autoPlayVoice, setAutoPlayVoice] = useState(true);

  // Voice recording state
  const [recording, setRecording] = useState(false);
  const [recordSeconds, setRecordSeconds] = useState(0);
  const [uploadingVoice, setUploadingVoice] = useState(false);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const streamRef = useRef<MediaStream | null>(null);
  const recordTimerRef = useRef<number | null>(null);
  const cancelRecordRef = useRef(false);
  const durationRef = useRef(1);
  const listEndRef = useRef<HTMLDivElement | null>(null);
  const seenIdsRef = useRef<Set<string>>(new Set());

  const appendMessage = useCallback(
    (msg: SparRoomMessageRow, playIfRemoteVoice: boolean) => {
      if (seenIdsRef.current.has(msg.id)) return;
      seenIdsRef.current.add(msg.id);
      setMessages((prev) => [...prev.slice(-79), msg]);
      onLatestMessage?.(msg);

      if (playIfRemoteVoice && autoPlayVoice && msg.kind === "voice" && msg.audio_url && msg.sender_key !== senderKey) {
        try {
          const audio = new Audio(msg.audio_url);
          void audio.play().catch(() => {});
        } catch {
          // Browser may block autoplay before interaction
        }
      }
    },
    [autoPlayVoice, onLatestMessage, senderKey],
  );

  // Initial fetch + Realtime subscription + 4s fallback poll
  useEffect(() => {
    seenIdsRef.current.clear();
    setMessages([]);

    void fetchRoomMessages(roomId)
      .then((rows) => {
        rows.forEach((r) => seenIdsRef.current.add(r.id));
        setMessages(rows);
      })
      .catch(() => {});

    let channel: ReturnType<typeof supabase.channel> | null = null;
    try {
      channel = supabase
        .channel(`spar-chat-${roomId}`)
        .on(
          "postgres_changes",
          { event: "INSERT", schema: "public", table: "spar_room_messages", filter: `room_id=eq.${roomId}` },
          (payload) => {
            const incoming = payload?.new as SparRoomMessageRow | undefined;
            if (incoming?.id) appendMessage(incoming, true);
          },
        )
        .subscribe();
    } catch {
      // Fall back to polling below
    }

    const poll = window.setInterval(() => {
      void fetchRoomMessages(roomId)
        .then((rows) => {
          rows.forEach((r) => appendMessage(r, true));
        })
        .catch(() => {});
    }, 4500);

    return () => {
      window.clearInterval(poll);
      try {
        if (channel) supabase.removeChannel(channel);
      } catch {
        // Ignore cleanup errors
      }
    };
  }, [appendMessage, roomId]);

  useEffect(() => {
    listEndRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  }, [messages.length]);

  const stopTracks = () => {
    if (recordTimerRef.current) {
      window.clearInterval(recordTimerRef.current);
      recordTimerRef.current = null;
    }
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  };

  useEffect(() => stopTracks, []);

  const handleSendComment = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = draft.trim();
    if (!text || sending) return;
    setSending(true);
    setDraft("");
    try {
      const created = await postRoomMessage({
        roomId,
        senderKey,
        senderName,
        kind: "comment",
        body: text,
      });
      appendMessage(created, false);
    } catch (err: any) {
      toast({ title: "Could not post comment", description: err?.message, variant: "destructive" });
    } finally {
      setSending(false);
    }
  };

  const handleSendReaction = async (emoji: string) => {
    try {
      const created = await postRoomMessage({
        roomId,
        senderKey,
        senderName,
        kind: "reaction",
        body: emoji,
      });
      appendMessage(created, false);
    } catch {
      // Non-blocking
    }
  };

  const startVoiceRecording = async () => {
    if (recording || uploadingVoice) return;
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      toast({
        title: "Voice not supported",
        description: "Your browser does not support microphone recording.",
        variant: "destructive",
      });
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      cancelRecordRef.current = false;
      chunksRef.current = [];
      durationRef.current = 1;
      setRecordSeconds(0);

      const preferredTypes = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg"];
      const mimeType = preferredTypes.find((t) => MediaRecorder.isTypeSupported(t)) || "";
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      mediaRecorderRef.current = recorder;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunksRef.current.push(ev.data);
      };

      recorder.onstop = async () => {
        stopTracks();
        setRecording(false);
        if (cancelRecordRef.current || chunksRef.current.length === 0) return;

        const blob = new Blob(chunksRef.current, { type: recorder.mimeType || "audio/webm" });
        if (blob.size < 400) return;

        setUploadingVoice(true);
        try {
          const url = await uploadSparVoiceNote(roomId, blob);
          const created = await postRoomMessage({
            roomId,
            senderKey,
            senderName,
            kind: "voice",
            body: "Voice note",
            audioUrl: url,
            durationSec: Math.max(1, durationRef.current),
          });
          appendMessage(created, false);
        } catch (err: any) {
          toast({ title: "Voice note failed", description: err?.message || "Could not upload audio.", variant: "destructive" });
        } finally {
          setUploadingVoice(false);
        }
      };

      recorder.start();
      setRecording(true);
      recordTimerRef.current = window.setInterval(() => {
        setRecordSeconds((prev) => {
          const next = prev + 1;
          durationRef.current = next;
          if (next >= MAX_VOICE_SECONDS) {
            mediaRecorderRef.current?.stop();
          }
          return next;
        });
      }, 1000);
    } catch (err: any) {
      stopTracks();
      toast({
        title: "Microphone permission needed",
        description: err?.message || "Allow microphone access to send a voice note.",
        variant: "destructive",
      });
    }
  };

  const stopAndSendVoice = () => {
    cancelRecordRef.current = false;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
    }
  };

  const cancelVoice = () => {
    cancelRecordRef.current = true;
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
    } else {
      stopTracks();
      setRecording(false);
    }
  };

  return (
    <section
      className={cn(
        "flex flex-col overflow-hidden rounded-2xl border border-emerald-950/35 bg-card shadow-xl",
        className,
      )}
    >
      {/* Tabletop Chat & Open Mic Header */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-emerald-900/30 bg-emerald-950 px-3.5 py-2.5 text-white">
        <div className="flex items-center gap-2 text-xs font-extrabold">
          <MessageSquare className="h-3.5 w-3.5 text-emerald-300" />
          <span>Table Chat & Voice</span>
          <span className="rounded-full bg-white/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-100">
            {messages.length}
          </span>
        </div>
        <div className="flex items-center gap-1.5">
          {openMic && (
            <button
              type="button"
              disabled={openMic.connecting}
              onClick={openMic.toggleOpenMic}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[10px] font-extrabold transition-all",
                openMic.micActive
                  ? "bg-emerald-400 text-slate-950 shadow-md ring-2 ring-emerald-300/60"
                  : "bg-white/15 text-white hover:bg-white/25",
              )}
              title={openMic.micActive ? "Turn off live Open Mic" : "Turn on live Open Mic to talk at the table"}
            >
              {openMic.connecting ? (
                <Loader2 className="h-3 w-3 animate-spin" />
              ) : openMic.micActive ? (
                <Mic className="h-3 w-3 animate-pulse" />
              ) : (
                <MicOff className="h-3 w-3" />
              )}
              <span>{openMic.micActive ? "Open Mic ON" : "Open Mic"}</span>
            </button>
          )}
          <button
            type="button"
            onClick={() => setAutoPlayVoice((v) => !v)}
            className={cn(
              "inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-bold transition-colors",
              autoPlayVoice
                ? "bg-white/15 text-emerald-200 hover:bg-white/25"
                : "bg-white/10 text-white/60 hover:bg-white/20",
            )}
            title="Automatically play incoming voice notes"
          >
            {autoPlayVoice ? <Volume2 className="h-3 w-3" /> : <VolumeX className="h-3 w-3" />}
            <span className="hidden sm:inline">{autoPlayVoice ? "Sound On" : "Muted"}</span>
          </button>
        </div>
      </div>

      {/* Live Open Mic Active Strip (shows live level meter, active speakers & audio-unlock button) */}
      {openMic && (openMic.micActive || openMic.liveSpeakers.length > 0 || openMic.micError || openMic.audioBlocked) && (
        <div className="border-b border-border bg-emerald-500/10 px-3 py-2 text-[11px]">
          {openMic.micError ? (
            <p className="font-semibold text-rose-600 dark:text-rose-400">{openMic.micError}</p>
          ) : (
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <Radio className="h-3.5 w-3.5 animate-pulse text-emerald-500" />
                {openMic.liveSpeakers.map((sp) => (
                  <span
                    key={sp.playerKey}
                    className={cn(
                      "inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold",
                      sp.speaking
                        ? "bg-emerald-500 text-slate-950 shadow-sm"
                        : "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300",
                    )}
                  >
                    <Mic className="h-2.5 w-2.5" />
                    {sp.playerName}
                  </span>
                ))}
                {(openMic.connectedPeers ?? 0) > 0 && (
                  <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">
                    · Live ({openMic.connectedPeers} connected)
                  </span>
                )}
              </div>
              <div className="flex items-center gap-2">
                {openMic.audioBlocked && openMic.resumeBlockedAudio && (
                  <button
                    type="button"
                    onClick={openMic.resumeBlockedAudio}
                    className="inline-flex items-center gap-1 rounded-full bg-amber-400 px-2.5 py-0.5 text-[10px] font-extrabold text-slate-950 shadow-sm hover:bg-amber-300"
                  >
                    <Volume2 className="h-3 w-3" /> Tap to hear
                  </button>
                )}
                {openMic.micActive && (
                  <div className="flex items-end gap-0.5" aria-label="Live microphone level">
                    {[0.25, 0.5, 0.75, 1].map((bar, i) => (
                      <span
                        key={i}
                        className={cn(
                          "w-1 rounded-full transition-all duration-100",
                          openMic.micLevel >= bar * 0.6 ? "bg-emerald-500" : "bg-emerald-500/25",
                        )}
                        style={{ height: `${6 + i * 3}px` }}
                      />
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Messages Stream */}
      <div className="max-h-56 flex-1 space-y-2 overflow-y-auto p-3 text-xs lg:max-h-[410px]">
        {messages.length === 0 ? (
          <p className="py-4 text-center text-[11px] text-muted-foreground">
            No comments yet—drop a reaction, comment, or tap the mic to send a voice note!
          </p>
        ) : (
          messages.map((m) => {
            const isMe = m.sender_key === senderKey;
            return (
              <div key={m.id} className={cn("flex flex-col", isMe ? "items-end" : "items-start")}>
                <div className="mb-0.5 flex items-center gap-1 text-[10px] text-muted-foreground">
                  <span className="font-bold text-foreground/85">{m.sender_name}</span>
                  <span
                    className={cn(
                      "rounded px-1 py-0.2 text-[9px] font-bold uppercase",
                      m.sender_role === "spectator"
                        ? "bg-sky-500/15 text-sky-600 dark:text-sky-400"
                        : "bg-amber-500/15 text-amber-600 dark:text-amber-300",
                    )}
                  >
                    {m.sender_role === "spectator" ? "Viewer" : "Player"}
                  </span>
                </div>

                {m.kind === "voice" && m.audio_url ? (
                  <div className="flex max-w-[88%] items-center gap-2 rounded-2xl border border-border bg-secondary/50 px-2.5 py-1.5">
                    <audio controls preload="none" src={m.audio_url} className="h-8 max-w-[200px]" />
                    {m.duration_sec && (
                      <span className="shrink-0 font-mono text-[10px] text-muted-foreground">{m.duration_sec}s</span>
                    )}
                  </div>
                ) : m.kind === "reaction" ? (
                  <span className="rounded-full bg-secondary/70 px-2.5 py-1 text-base leading-none">{m.body}</span>
                ) : (
                  <p
                    className={cn(
                      "max-w-[85%] break-words rounded-2xl px-3 py-1.5 text-xs",
                      isMe ? "bg-primary text-primary-foreground" : "bg-secondary text-foreground",
                    )}
                  >
                    {m.body}
                  </p>
                )}
              </div>
            );
          })
        )}
        <div ref={listEndRef} />
      </div>

      {/* Quick Reactions */}
      <div className="flex items-center gap-1 border-t border-border/60 bg-secondary/20 px-3 py-1.5">
        {QUICK_REACTIONS.map((emoji) => (
          <button
            key={emoji}
            type="button"
            onClick={() => void handleSendReaction(emoji)}
            className="flex h-7 w-8 items-center justify-center rounded-lg text-sm transition-transform hover:bg-secondary active:scale-90"
          >
            {emoji}
          </button>
        ))}
      </div>

      {/* Comment + Voice Note Bar */}
      <div className="border-t border-border p-2.5">
        {recording ? (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-rose-500/40 bg-rose-500/10 px-3 py-2">
            <span className="flex items-center gap-2 text-xs font-bold text-rose-600 dark:text-rose-400">
              <span className="h-2.5 w-2.5 rounded-full bg-rose-500 animate-pulse" />
              Recording voice… {recordSeconds}s / {MAX_VOICE_SECONDS}s
            </span>
            <div className="flex items-center gap-1.5">
              <Button type="button" size="sm" variant="ghost" onClick={cancelVoice} className="h-8 rounded-lg px-2 text-xs">
                <X className="h-3.5 w-3.5" />
              </Button>
              <Button
                type="button"
                size="sm"
                onClick={stopAndSendVoice}
                className="h-8 rounded-lg bg-rose-500 px-3 text-xs font-bold text-white hover:bg-rose-600"
              >
                <Square className="mr-1 h-3 w-3 fill-current" /> Send Voice
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSendComment} className="flex items-center gap-1.5">
            <Button
              type="button"
              size="icon"
              variant="outline"
              disabled={uploadingVoice}
              onClick={() => void startVoiceRecording()}
              aria-label="Record voice note"
              title="Tap to record a voice note (up to 15s)"
              className="h-10 w-10 shrink-0 rounded-xl"
            >
              {uploadingVoice ? <Loader2 className="h-4 w-4 animate-spin" /> : <Mic className="h-4 w-4 text-rose-500" />}
            </Button>
            <Input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={240}
              placeholder="Write a comment…"
              className="h-10 rounded-xl text-xs sm:text-sm"
            />
            <Button type="submit" size="icon" disabled={sending || !draft.trim()} aria-label="Send comment" className="h-10 w-10 shrink-0 rounded-xl">
              {sending ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}
            </Button>
          </form>
        )}
      </div>
    </section>
  );
}
