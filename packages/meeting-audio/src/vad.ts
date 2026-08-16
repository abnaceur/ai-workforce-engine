import type {
  MeetingAudioFrame,
  VoiceActivityDecision,
  VoiceActivityDetector,
} from "./contracts.js";
import { MeetingAudioError } from "./errors.js";

export interface EnergyVoiceActivityDetectorOptions {
  readonly rmsThreshold?: number;
}

export class EnergyVoiceActivityDetector implements VoiceActivityDetector {
  private readonly rmsThreshold: number;

  constructor(options: EnergyVoiceActivityDetectorOptions = {}) {
    this.rmsThreshold = options.rmsThreshold ?? 0.02;
    if (
      !Number.isFinite(this.rmsThreshold) ||
      this.rmsThreshold <= 0 ||
      this.rmsThreshold >= 1
    )
      throw new MeetingAudioError(
        "MEETING_AUDIO_VALIDATION",
        "Voice activity threshold is invalid",
      );
  }

  analyze(frame: MeetingAudioFrame): VoiceActivityDecision {
    if (frame.pcm16.byteLength === 0 || frame.pcm16.byteLength % 2 !== 0)
      throw new MeetingAudioError(
        "MEETING_AUDIO_FRAME_INVALID",
        "Meeting PCM frame is invalid",
      );
    const view = new DataView(
      frame.pcm16.buffer,
      frame.pcm16.byteOffset,
      frame.pcm16.byteLength,
    );
    let squares = 0;
    const samples = frame.pcm16.byteLength / 2;
    for (let offset = 0; offset < frame.pcm16.byteLength; offset += 2) {
      const sample = view.getInt16(offset, true) / 32_768;
      squares += sample * sample;
    }
    const rms = Math.sqrt(squares / samples);
    return Object.freeze({ speech: rms >= this.rmsThreshold, rms });
  }
}
