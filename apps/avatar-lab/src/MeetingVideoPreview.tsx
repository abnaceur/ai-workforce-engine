import { useEffect, useRef, useState } from "react";
import { InMemoryEventBus } from "@1122/events";
import {
  MeetingAvatarVideoBridge,
  RtpSenderMeetingAvatarVideoPublisher,
  type MeetingAvatarVideoProfile,
  type MeetingAvatarVideoSession,
} from "@1122/meeting-avatar";

interface MeetingVideoPreviewProps {
  canvas: HTMLCanvasElement | null;
  renderFps: number;
  onActiveChange?: (active: boolean) => void;
}

interface PeerPair {
  source: RTCPeerConnection;
  participant: RTCPeerConnection;
}

async function negotiate(pair: PeerPair): Promise<void> {
  const offer = await pair.source.createOffer();
  await pair.source.setLocalDescription(offer);
  await pair.participant.setRemoteDescription(offer);
  const answer = await pair.participant.createAnswer();
  await pair.participant.setLocalDescription(answer);
  await pair.source.setRemoteDescription(answer);
}

export function MeetingVideoPreview({
  canvas,
  renderFps,
  onActiveChange,
}: MeetingVideoPreviewProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const sessionRef = useRef<MeetingAvatarVideoSession | undefined>(undefined);
  const pairRef = useRef<PeerPair | undefined>(undefined);
  const [profile, setProfile] = useState<MeetingAvatarVideoProfile>();
  const [error, setError] = useState("");
  const [starting, setStarting] = useState(false);

  const stop = async () => {
    const session = sessionRef.current;
    sessionRef.current = undefined;
    await session?.stop().catch(() => undefined);
    pairRef.current?.source.close();
    pairRef.current?.participant.close();
    pairRef.current = undefined;
    if (videoRef.current) videoRef.current.srcObject = null;
    setProfile(undefined);
    onActiveChange?.(false);
  };

  const start = async () => {
    if (!canvas || starting || sessionRef.current) return;
    setStarting(true);
    setError("");
    const source = new RTCPeerConnection({ iceServers: [] });
    const participant = new RTCPeerConnection({ iceServers: [] });
    const pair = { source, participant };
    pairRef.current = pair;
    source.addEventListener("icecandidate", (event) => {
      if (event.candidate)
        void participant
          .addIceCandidate(event.candidate)
          .catch(() => undefined);
    });
    participant.addEventListener("icecandidate", (event) => {
      if (event.candidate)
        void source.addIceCandidate(event.candidate).catch(() => undefined);
    });
    participant.addEventListener("track", (event) => {
      if (!videoRef.current) return;
      videoRef.current.srcObject = new MediaStream([event.track]);
      void videoRef.current.play().catch(() => undefined);
    });
    const transceiver = source.addTransceiver("video", {
      direction: "sendonly",
    });
    try {
      const bridge = new MeetingAvatarVideoBridge(
        new RtpSenderMeetingAvatarVideoPublisher(transceiver.sender),
        new InMemoryEventBus(),
      );
      const session = await bridge.start({
        meetingId: crypto.randomUUID(),
        workerId: crypto.randomUUID(),
        avatarId: "mounir-production-v1",
        canvas,
      });
      sessionRef.current = session;
      await negotiate(pair);
      setProfile({ ...session.profile });
      onActiveChange?.(true);
    } catch (reason) {
      await stop();
      setError(reason instanceof Error ? reason.message : "Video start failed");
    } finally {
      setStarting(false);
    }
  };

  useEffect(() => {
    const session = sessionRef.current;
    if (!session || renderFps <= 0) return;
    void session.reportRenderFps(renderFps).then((adapted) => {
      if (adapted) setProfile({ ...session.profile });
    });
  }, [renderFps]);

  useEffect(
    () => () => {
      void stop();
    },
    [],
  );

  return (
    <section className={`meeting-preview${profile ? " active" : ""}`}>
      <video
        ref={videoRef}
        data-testid="meeting-avatar-video"
        aria-label="Remote meeting participant view of Mounir"
        autoPlay
        muted
        playsInline
      />
      <div>
        <span>
          {profile
            ? `${profile.width} × ${profile.height} · ${profile.framesPerSecond} FPS`
            : error || "Meeting camera offline"}
        </span>
        <button
          type="button"
          disabled={!canvas || starting}
          onClick={() => void (profile ? stop() : start())}
        >
          {starting
            ? "Starting…"
            : profile
              ? "Stop video"
              : "Start meeting video"}
        </button>
      </div>
    </section>
  );
}
