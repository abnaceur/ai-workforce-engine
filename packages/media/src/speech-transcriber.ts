import type { SpeechRecognitionService } from "@1122/speech";
import type { WorkstationManager } from "@1122/workstation-client";

import type {
  MediaTranscript,
  WorkstationMediaTranscriber,
} from "./contracts.js";
import { MediaPipelineError } from "./errors.js";

async function* audioBytes(value: Uint8Array): AsyncIterable<Uint8Array> {
  yield value;
}

/** Connects workstation audio artifacts to the configured production STT provider. */
export class SpeechWorkstationMediaTranscriber implements WorkstationMediaTranscriber {
  constructor(
    private readonly manager: WorkstationManager,
    private readonly speech: SpeechRecognitionService,
    private readonly maxAudioBytes = 100 * 1024 * 1024,
  ) {
    if (!Number.isSafeInteger(maxAudioBytes) || maxAudioBytes < 1_024)
      throw new MediaPipelineError(
        "MEDIA_TRANSCRIPT_INVALID",
        "The media transcription size limit is invalid",
      );
  }

  async transcribe(input: {
    readonly workerId: string;
    readonly workstationId: string;
    readonly audioPath: string;
  }): Promise<MediaTranscript> {
    const file = await this.manager.readFile({
      workstationId: input.workstationId,
      path: input.audioPath,
      maxBytes: this.maxAudioBytes,
    });
    const bytes = Buffer.from(file.contentBase64, "base64");
    if (bytes.byteLength === 0 || bytes.byteLength !== file.size)
      throw new MediaPipelineError(
        "MEDIA_TRANSCRIPT_INVALID",
        "The extracted audio artifact is empty or corrupt",
      );
    const result = await this.speech.transcribe({
      workerId: input.workerId,
      audio: audioBytes(bytes),
      mediaType: "audio/wav",
      byteLength: bytes.byteLength,
      source: { kind: "upload", id: input.audioPath },
      timestamps: true,
    }).result;
    return Object.freeze({
      text: result.text,
      segments: Object.freeze(
        result.segments.map((segment) =>
          Object.freeze({
            text: segment.text,
            startMs: segment.startMs,
            endMs: segment.endMs,
            ...(segment.confidence === undefined
              ? {}
              : { confidence: segment.confidence }),
          }),
        ),
      ),
    });
  }
}
