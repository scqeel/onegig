import { useCallback, useEffect, useRef, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

export interface OpenMicPeer {
  playerKey: string;
  playerName: string;
  micOn: boolean;
  speaking: boolean;
}

const ICE_SERVERS: RTCIceServer[] = [
  { urls: "stun:stun.l.google.com:19302" },
  { urls: "stun:stun1.l.google.com:19302" },
  { urls: "stun:stun2.l.google.com:19302" },
  { urls: "stun:stun.cloudflare.com:3478" },
];

/**
 * Live real-time Open Mic audio room for a Spar table (players + spectators).
 * Uses peer-to-peer WebRTC audio tracks signaled over Supabase Realtime Broadcast.
 * - Queues early ICE candidates until setRemoteDescription completes.
 * - Attaches hidden <audio> elements to document.body and unlocks autoplay on user interaction.
 * - Preserves live connections when one side mutes while the other side is still speaking.
 */
export function useSparOpenMic({
  roomId,
  playerKey,
  playerName,
  speakerMuted = false,
}: {
  roomId: string | null;
  playerKey: string;
  playerName: string;
  speakerMuted?: boolean;
}) {
  const [micActive, setMicActive] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [micError, setMicError] = useState<string | null>(null);
  const [liveSpeakers, setLiveSpeakers] = useState<OpenMicPeer[]>([]);
  const [connectedPeers, setConnectedPeers] = useState(0);
  const [audioBlocked, setAudioBlocked] = useState(false);

  const channelRef = useRef<ReturnType<typeof supabase.channel> | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const pcsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const audioElsRef = useRef<Map<string, HTMLAudioElement>>(new Map());
  const pendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const micActiveRef = useRef(false);
  const speakerMutedRef = useRef(speakerMuted);
  const analyserIntervalRef = useRef<number | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const lastSpeakingBroadcastRef = useRef<boolean>(false);

  micActiveRef.current = micActive;
  speakerMutedRef.current = speakerMuted;

  const recomputeConnectedPeers = useCallback(() => {
    let count = 0;
    pcsRef.current.forEach((pc) => {
      if (
        pc.connectionState === "connected" ||
        pc.iceConnectionState === "connected" ||
        pc.iceConnectionState === "completed"
      ) {
        count++;
      }
    });
    setConnectedPeers(count);
  }, []);

  const resumeBlockedAudio = useCallback(() => {
    let stillBlocked = false;
    audioElsRef.current.forEach((el) => {
      el.muted = speakerMutedRef.current;
      if (el.paused && el.srcObject) {
        void el.play().catch(() => {
          stillBlocked = true;
          setAudioBlocked(true);
        });
      }
    });
    if (!stillBlocked) setAudioBlocked(false);
  }, []);

  // Apply mute state to all active remote audio elements
  useEffect(() => {
    audioElsRef.current.forEach((el) => {
      el.muted = speakerMuted;
      if (!speakerMuted && el.paused && el.srcObject) {
        void el.play().catch(() => setAudioBlocked(true));
      }
    });
  }, [speakerMuted]);

  // Unlock browser autoplay policy on the user's next tap/click anywhere in the page
  useEffect(() => {
    if (!roomId) return;
    const onInteract = () => resumeBlockedAudio();
    window.addEventListener("pointerdown", onInteract, { passive: true });
    window.addEventListener("keydown", onInteract, { passive: true });
    return () => {
      window.removeEventListener("pointerdown", onInteract);
      window.removeEventListener("keydown", onInteract);
    };
  }, [resumeBlockedAudio, roomId]);

  const sendSignal = useCallback(
    (event: string, payload: Record<string, unknown>) => {
      try {
        void channelRef.current?.send({
          type: "broadcast",
          event,
          payload: {
            from: playerKey,
            name: playerName,
            ...payload,
          },
        });
      } catch {
        // Ignore transient channel errors
      }
    },
    [playerKey, playerName],
  );

  const flushPendingIce = useCallback(async (remoteKey: string, pc: RTCPeerConnection) => {
    const queued = pendingIceRef.current.get(remoteKey);
    if (!queued || queued.length === 0) return;
    pendingIceRef.current.delete(remoteKey);
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch {
        // Ignore stale candidate
      }
    }
  }, []);

  const closePeer = useCallback(
    (remoteKey: string) => {
      pendingIceRef.current.delete(remoteKey);
      const pc = pcsRef.current.get(remoteKey);
      if (pc) {
        try {
          pc.close();
        } catch {
          // Ignore
        }
        pcsRef.current.delete(remoteKey);
      }
      const audioEl = audioElsRef.current.get(remoteKey);
      if (audioEl) {
        try {
          audioEl.pause();
          audioEl.srcObject = null;
          audioEl.remove();
        } catch {
          // Ignore
        }
        audioElsRef.current.delete(remoteKey);
      }
      recomputeConnectedPeers();
    },
    [recomputeConnectedPeers],
  );

  const getOrCreatePeer = useCallback(
    (remoteKey: string): RTCPeerConnection => {
      const existing = pcsRef.current.get(remoteKey);
      if (existing && existing.connectionState !== "closed" && existing.connectionState !== "failed") {
        return existing;
      }
      closePeer(remoteKey);

      const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
      pcsRef.current.set(remoteKey, pc);

      // Attach local audio tracks if our mic is currently active
      if (localStreamRef.current) {
        localStreamRef.current.getAudioTracks().forEach((track) => {
          pc.addTrack(track, localStreamRef.current!);
        });
      }

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          sendSignal("rtc_ice", { to: remoteKey, candidate: ev.candidate.toJSON() });
        }
      };

      pc.ontrack = (ev) => {
        const stream = ev.streams?.[0] ?? new MediaStream([ev.track]);
        let audioEl = audioElsRef.current.get(remoteKey);
        if (!audioEl) {
          audioEl = document.createElement("audio");
          audioEl.autoplay = true;
          audioEl.setAttribute("playsinline", "true");
          audioEl.style.display = "none";
          audioEl.dataset.sparVoicePeer = remoteKey;
          document.body.appendChild(audioEl);
          audioElsRef.current.set(remoteKey, audioEl);
        }
        audioEl.muted = speakerMutedRef.current;
        audioEl.srcObject = stream;
        void audioEl
          .play()
          .then(() => setAudioBlocked(false))
          .catch(() => setAudioBlocked(true));
      };

      pc.oniceconnectionstatechange = () => {
        recomputeConnectedPeers();
        if (pc.iceConnectionState === "failed") {
          closePeer(remoteKey);
        }
      };

      pc.onconnectionstatechange = () => {
        recomputeConnectedPeers();
        if (pc.connectionState === "failed" || pc.connectionState === "closed") {
          closePeer(remoteKey);
        }
      };

      return pc;
    },
    [closePeer, recomputeConnectedPeers, sendSignal],
  );

  const createAndSendOffer = useCallback(
    async (remoteKey: string) => {
      try {
        const pc = getOrCreatePeer(remoteKey);
        const offer = await pc.createOffer({ offerToReceiveAudio: true });
        await pc.setLocalDescription(offer);
        sendSignal("rtc_offer", { to: remoteKey, sdp: offer });
      } catch {
        // Ignore negotiation race
      }
    },
    [getOrCreatePeer, sendSignal],
  );

  const stopMeter = useCallback(() => {
    if (analyserIntervalRef.current) {
      window.clearInterval(analyserIntervalRef.current);
      analyserIntervalRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setMicLevel(0);
  }, []);

  const stopOpenMic = useCallback(() => {
    stopMeter();
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => t.stop());
      localStreamRef.current = null;
    }
    // Remove outgoing tracks from existing peers so we stay connected as listener to remote speakers
    pcsRef.current.forEach((pc) => {
      pc.getSenders().forEach((sender) => {
        if (sender.track) {
          try {
            pc.removeTrack(sender);
          } catch {
            // Ignore
          }
        }
      });
    });
    setMicActive(false);
    setConnecting(false);
    lastSpeakingBroadcastRef.current = false;
    setLiveSpeakers((prev) => prev.filter((p) => p.playerKey !== playerKey));
    sendSignal("mic_state", { micOn: false, speaking: false });
  }, [playerKey, sendSignal, stopMeter]);

  const startOpenMic = useCallback(async () => {
    if (!roomId || micActiveRef.current || connecting) return;
    setMicError(null);
    resumeBlockedAudio();

    if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia || typeof RTCPeerConnection === "undefined") {
      setMicError("Live Open Mic is not supported in this browser.");
      return;
    }

    setConnecting(true);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      localStreamRef.current = stream;
      setMicActive(true);
      setConnecting(false);

      // Update local speaker badge immediately
      setLiveSpeakers((prev) => {
        const others = prev.filter((p) => p.playerKey !== playerKey);
        return [{ playerKey, playerName, micOn: true, speaking: false }, ...others];
      });

      // Live microphone volume meter via Web Audio API AnalyserNode
      try {
        const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const ctx = new AudioCtx();
          if (ctx.state === "suspended") void ctx.resume().catch(() => {});
          audioCtxRef.current = ctx;
          const src = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          src.connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount);
          analyserIntervalRef.current = window.setInterval(() => {
            analyser.getByteTimeDomainData(data);
            let sum = 0;
            for (let i = 0; i < data.length; i++) {
              const v = (data[i] - 128) / 128;
              sum += v * v;
            }
            const rms = Math.sqrt(sum / data.length);
            const normalized = Math.min(1, rms * 6);
            setMicLevel(normalized);

            const isSpeakingNow = normalized > 0.14;
            if (isSpeakingNow !== lastSpeakingBroadcastRef.current) {
              lastSpeakingBroadcastRef.current = isSpeakingNow;
              sendSignal("mic_state", { micOn: true, speaking: isSpeakingNow });
              setLiveSpeakers((prev) =>
                prev.map((p) => (p.playerKey === playerKey ? { ...p, speaking: isSpeakingNow } : p)),
              );
            }
          }, 120);
        }
      } catch {
        // Volume meter is optional; audio stream still works
      }

      // Attach our new audio tracks to ANY existing peer connections (e.g. if opponent turned mic on first)
      // and renegotiate so both players and spectators can speak and hear each other simultaneously.
      pcsRef.current.forEach((pc, remoteKey) => {
        const existingTrackIds = new Set(pc.getSenders().map((s) => s.track?.id).filter(Boolean));
        stream.getAudioTracks().forEach((track) => {
          if (!existingTrackIds.has(track.id)) {
            try {
              pc.addTrack(track, stream);
            } catch {
              // Ignore duplicate track errors
            }
          }
        });
        void createAndSendOffer(remoteKey);
      });

      // Announce mic is live so everyone in the room requests/accepts our live audio stream
      sendSignal("mic_state", { micOn: true, speaking: false });
      sendSignal("mic_hello", { micOn: true });
    } catch (err: any) {
      setConnecting(false);
      setMicActive(false);
      setMicError(
        err?.name === "NotAllowedError"
          ? "Microphone permission denied. Tap the lock icon in your browser address bar to allow mic access."
          : err?.message || "Could not access microphone.",
      );
    }
  }, [connecting, createAndSendOffer, playerKey, playerName, resumeBlockedAudio, roomId, sendSignal]);

  const toggleOpenMic = useCallback(() => {
    if (micActiveRef.current) {
      stopOpenMic();
    } else {
      void startOpenMic();
    }
  }, [startOpenMic, stopOpenMic]);

  // Subscribe to Realtime WebRTC signaling channel for this room
  useEffect(() => {
    if (!roomId) return;

    let channel: ReturnType<typeof supabase.channel> | null = null;
    try {
      channel = supabase.channel(`spar-open-mic-${roomId}`, {
        config: { broadcast: { self: false } },
      });
      channelRef.current = channel;

      channel
        .on("broadcast", { event: "mic_hello" }, async ({ payload }) => {
          const from = String(payload?.from || "");
          const name = String(payload?.name || "Player");
          if (!from || from === playerKey) return;

          if (payload?.micOn) {
            setLiveSpeakers((prev) => {
              const others = prev.filter((p) => p.playerKey !== from);
              return [...others, { playerKey: from, playerName: name, micOn: true, speaking: false }];
            });
          }

          // If we are streaming audio, send an offer to the newcomer/peer so they hear us immediately.
          // If THEY are streaming audio and we aren't, ping them back so they send us an offer.
          if (micActiveRef.current) {
            await createAndSendOffer(from);
          } else if (payload?.micOn) {
            sendSignal("mic_request_stream", { to: from });
          }
        })
        .on("broadcast", { event: "mic_request_stream" }, async ({ payload }) => {
          const from = String(payload?.from || "");
          const to = String(payload?.to || "");
          if (!from || from === playerKey || (to && to !== playerKey)) return;
          if (micActiveRef.current) {
            await createAndSendOffer(from);
          }
        })
        .on("broadcast", { event: "mic_state" }, ({ payload }) => {
          const from = String(payload?.from || "");
          const name = String(payload?.name || "Player");
          if (!from || from === playerKey) return;
          const micOn = Boolean(payload?.micOn);
          const speaking = Boolean(payload?.speaking);
          setLiveSpeakers((prev) => {
            const others = prev.filter((p) => p.playerKey !== from);
            return micOn ? [...others, { playerKey: from, playerName: name, micOn: true, speaking }] : others;
          });
          // Only tear down the peer connection if NEITHER side is streaming anymore.
          // If our own mic is still active, keep the peer alive so the remote user still hears us!
          if (!micOn && !micActiveRef.current) {
            closePeer(from);
          }
        })
        .on("broadcast", { event: "rtc_offer" }, async ({ payload }) => {
          const from = String(payload?.from || "");
          const to = String(payload?.to || "");
          if (!from || from === playerKey || to !== playerKey || !payload?.sdp) return;
          try {
            const pc = getOrCreatePeer(from);
            // Polite glare resolution: if both sides sent offers simultaneously, higher key yields & accepts remote offer
            if (pc.signalingState === "have-local-offer") {
              if (playerKey < from) return;
              await pc.setLocalDescription({ type: "rollback" });
            }
            await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
            await flushPendingIce(from, pc);

            // Ensure local audio tracks are attached if our mic is active so the answer carries our audio too
            if (localStreamRef.current) {
              const sentIds = new Set(pc.getSenders().map((s) => s.track?.id).filter(Boolean));
              localStreamRef.current.getAudioTracks().forEach((track) => {
                if (!sentIds.has(track.id)) {
                  try {
                    pc.addTrack(track, localStreamRef.current!);
                  } catch {
                    // Ignore
                  }
                }
              });
            }
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            sendSignal("rtc_answer", { to: from, sdp: answer });
          } catch {
            // Ignore SDP race
          }
        })
        .on("broadcast", { event: "rtc_answer" }, async ({ payload }) => {
          const from = String(payload?.from || "");
          const to = String(payload?.to || "");
          if (!from || from === playerKey || to !== playerKey || !payload?.sdp) return;
          try {
            const pc = pcsRef.current.get(from);
            if (pc && pc.signalingState === "have-local-offer") {
              await pc.setRemoteDescription(new RTCSessionDescription(payload.sdp));
              await flushPendingIce(from, pc);
            }
          } catch {
            // Ignore SDP race
          }
        })
        .on("broadcast", { event: "rtc_ice" }, async ({ payload }) => {
          const from = String(payload?.from || "");
          const to = String(payload?.to || "");
          if (!from || from === playerKey || to !== playerKey || !payload?.candidate) return;
          const pc = pcsRef.current.get(from);
          if (pc && pc.remoteDescription) {
            try {
              await pc.addIceCandidate(new RTCIceCandidate(payload.candidate));
            } catch {
              // Ignore invalid/late ICE candidate
            }
          } else {
            // Queue early ICE candidates until setRemoteDescription finishes!
            const list = pendingIceRef.current.get(from) ?? [];
            list.push(payload.candidate);
            pendingIceRef.current.set(from, list.slice(-30));
          }
        })
        .subscribe((status) => {
          if (status === "SUBSCRIBED") {
            // Say hello as listener so any active speakers immediately stream to us
            sendSignal("mic_hello", { micOn: micActiveRef.current });
          }
        });
    } catch {
      // Ignore if realtime is blocked
    }

    const activePcs = pcsRef.current;
    const activeAudio = audioElsRef.current;
    const activePendingIce = pendingIceRef.current;

    return () => {
      stopOpenMic();
      activePendingIce.clear();
      activePcs.forEach((pc) => {
        try {
          pc.close();
        } catch {
          // Ignore
        }
      });
      activePcs.clear();
      activeAudio.forEach((el) => {
        try {
          el.pause();
          el.srcObject = null;
          el.remove();
        } catch {
          // Ignore
        }
      });
      activeAudio.clear();
      setLiveSpeakers([]);
      setConnectedPeers(0);
      setAudioBlocked(false);
      try {
        if (channel) supabase.removeChannel(channel);
      } catch {
        // Ignore
      }
      channelRef.current = null;
    };
  }, [closePeer, createAndSendOffer, flushPendingIce, getOrCreatePeer, playerKey, roomId, sendSignal, stopOpenMic]);

  return {
    micActive,
    connecting,
    micLevel,
    micError,
    liveSpeakers,
    connectedPeers,
    audioBlocked,
    resumeBlockedAudio,
    toggleOpenMic,
    stopOpenMic,
  };
}
