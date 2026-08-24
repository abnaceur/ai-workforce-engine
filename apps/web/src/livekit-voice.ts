import {
  Room,
  RoomEvent,
  Track,
  type Participant,
  type RemoteTrack,
  type TranscriptionSegment,
} from "livekit-client";

import type { RealtimeVoiceSessionView } from "./api.js";

export type RealtimeAgentState =
  | "initializing"
  | "idle"
  | "listening"
  | "thinking"
  | "speaking";

export interface RealtimeTranscript {
  readonly id: string;
  readonly role: "user" | "assistant";
  readonly text: string;
  readonly final: boolean;
}

export interface LiveKitVoiceCallbacks {
  readonly onAgentState: (state: RealtimeAgentState) => void;
  readonly onTranscript: (transcript: RealtimeTranscript) => void;
  readonly onDisconnected: () => void;
  readonly onError: (error: Error) => void;
  readonly onAudioPlaybackBlocked: (error: Error) => void;
}

const AGENT_STATE_ATTRIBUTE = "lk.agent.state";

function agentState(participant: Participant): RealtimeAgentState | undefined {
  const state = participant.attributes[AGENT_STATE_ATTRIBUTE];
  if (
    state === "initializing" ||
    state === "idle" ||
    state === "listening" ||
    state === "thinking" ||
    state === "speaking"
  )
    return state;
  return undefined;
}

export class LiveKitVoiceSession {
  private room?: Room;
  private readonly audioElements = new Set<HTMLMediaElement>();

  constructor(private readonly callbacks: LiveKitVoiceCallbacks) {}

  async connect(credentials: RealtimeVoiceSessionView): Promise<void> {
    if (this.room)
      throw new Error("The realtime voice session is already connected");
    const room = new Room({ adaptiveStream: true, dynacast: true });
    this.room = room;
    room.on(RoomEvent.TrackSubscribed, (track) => this.attachTrack(track));
    room.on(RoomEvent.TrackUnsubscribed, (track) => this.detachTrack(track));
    room.on(RoomEvent.ParticipantAttributesChanged, (_changes, participant) => {
      const state = agentState(participant);
      if (state) this.callbacks.onAgentState(state);
    });
    room.on(
      RoomEvent.TranscriptionReceived,
      (segments: TranscriptionSegment[], participant?: Participant) => {
        const role =
          participant?.identity === room.localParticipant.identity
            ? "user"
            : "assistant";
        for (const segment of segments) {
          const text = segment.text.trim();
          if (!text) continue;
          this.callbacks.onTranscript({
            id: segment.id,
            role,
            text,
            final: segment.final,
          });
        }
      },
    );
    room.on(RoomEvent.Disconnected, () => {
      this.removeAudioElements();
      if (this.room === room) this.room = undefined;
      this.callbacks.onDisconnected();
    });
    room.on(RoomEvent.MediaDevicesError, (reason) => {
      this.callbacks.onError(
        reason instanceof Error
          ? reason
          : new Error("The microphone could not be opened"),
      );
    });
    room.on(RoomEvent.AudioPlaybackStatusChanged, (playing) => {
      if (!playing)
        this.callbacks.onAudioPlaybackBlocked(
          new Error("Sound is blocked by the browser. Select Enable sound."),
        );
    });

    try {
      await room.connect(credentials.serverUrl, credentials.participantToken);
      await room.startAudio();
      await this.setMuted(false);
      for (const participant of room.remoteParticipants.values()) {
        const state = agentState(participant);
        if (state) this.callbacks.onAgentState(state);
      }
    } catch (reason) {
      await this.disconnect();
      throw reason;
    }
  }

  async setMuted(muted: boolean): Promise<void> {
    const room = this.room;
    if (!room) throw new Error("The realtime voice session is not connected");
    await room.localParticipant.setMicrophoneEnabled(!muted, {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    });
  }

  async resumeAudio(): Promise<void> {
    const room = this.room;
    if (!room) throw new Error("The realtime voice session is not connected");
    await room.startAudio();
  }

  async sendText(text: string): Promise<void> {
    const room = this.room;
    if (!room) throw new Error("The realtime voice session is not connected");
    await room.localParticipant.sendText(text, { topic: "lk.chat" });
  }

  async disconnect(): Promise<void> {
    const room = this.room;
    this.room = undefined;
    this.removeAudioElements();
    if (room) await room.disconnect();
  }

  private attachTrack(track: RemoteTrack): void {
    if (track.kind !== Track.Kind.Audio) return;
    const element = track.attach();
    element.autoplay = true;
    element.muted = false;
    element.volume = 1;
    element.style.display = "none";
    document.body.append(element);
    this.audioElements.add(element);
    void this.room?.startAudio().catch((reason: unknown) =>
      this.callbacks.onAudioPlaybackBlocked(
        reason instanceof Error
          ? reason
          : new Error("Sound is blocked by the browser. Select Enable sound."),
      ),
    );
  }

  private detachTrack(track: RemoteTrack): void {
    for (const element of track.detach()) {
      element.remove();
      this.audioElements.delete(element);
    }
  }

  private removeAudioElements(): void {
    for (const element of this.audioElements) element.remove();
    this.audioElements.clear();
  }
}
