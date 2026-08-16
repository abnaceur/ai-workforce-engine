export interface MediaProbe {
  readonly durationMs: number;
  readonly sizeBytes: number;
  readonly videoCodec: string;
  readonly audioCodec?: string;
  readonly width: number;
  readonly height: number;
}

export interface MediaInboxItem {
  readonly id: string;
  readonly workerId: string;
  readonly workstationId: string;
  readonly path: string;
  readonly sha256: string;
  readonly probe: MediaProbe;
  readonly status: "detected" | "processing" | "approval_required" | "failed";
  readonly error?: string;
  readonly createdAt: Date;
  readonly updatedAt: Date;
}

export interface MediaTranscriptSegment {
  readonly text: string;
  readonly startMs: number;
  readonly endMs: number;
  readonly confidence?: number;
}

export interface MediaTranscript {
  readonly text: string;
  readonly segments: readonly MediaTranscriptSegment[];
}

export interface WorkstationMediaTranscriber {
  transcribe(input: {
    readonly workerId: string;
    readonly workstationId: string;
    readonly audioPath: string;
  }): Promise<MediaTranscript>;
}

export interface ProcessedShort {
  readonly path: string;
  readonly startMs: number;
  readonly endMs: number;
  readonly title: string;
  readonly caption: string;
}

export interface ProcessedMediaResult {
  readonly item: MediaInboxItem;
  readonly transcript: MediaTranscript;
  readonly shorts: readonly ProcessedShort[];
}
