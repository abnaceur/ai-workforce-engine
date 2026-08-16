import type { WorkstationManager } from "@1122/workstation-client";

import type {
  MediaInboxItem,
  MediaProbe,
  ProcessedMediaResult,
  ProcessedShort,
  WorkstationMediaTranscriber,
} from "./contracts.js";
import { MediaPipelineError } from "./errors.js";
import type { PostgresMediaInboxRepository } from "./repository.js";
import { selectHighlightSegments, shortPath } from "./segments.js";

const SUPPORTED = /\.(?:mp4|mov|mkv|webm)$/i;

interface ProbeJson {
  readonly format?: { readonly duration?: string; readonly size?: string };
  readonly streams?: readonly {
    readonly codec_type?: string;
    readonly codec_name?: string;
    readonly width?: number;
    readonly height?: number;
  }[];
}

function safeName(value: string): boolean {
  return /^[^/\0\r\n]+$/.test(value) && SUPPORTED.test(value);
}

function probe(value: ProbeJson): MediaProbe {
  const video = value.streams?.find(({ codec_type }) => codec_type === "video");
  const audio = value.streams?.find(({ codec_type }) => codec_type === "audio");
  const durationMs = Math.round(Number(value.format?.duration) * 1_000);
  const sizeBytes = Number(value.format?.size);
  if (
    !video?.codec_name ||
    !Number.isFinite(durationMs) ||
    durationMs <= 0 ||
    !Number.isSafeInteger(sizeBytes) ||
    sizeBytes <= 0
  )
    throw new MediaPipelineError(
      "MEDIA_PROBE_INVALID",
      "ffprobe returned invalid media metadata",
    );
  return Object.freeze({
    durationMs,
    sizeBytes,
    videoCodec: video.codec_name,
    ...(audio?.codec_name ? { audioCodec: audio.codec_name } : {}),
    width: video.width ?? 0,
    height: video.height ?? 0,
  });
}

export class MediaInboxService {
  constructor(
    private readonly manager: WorkstationManager,
    private readonly repository: PostgresMediaInboxRepository,
    private readonly transcriber: WorkstationMediaTranscriber,
  ) {}

  private async workstation(workstationId: string, workerId: string) {
    const value = await this.manager.status(workstationId);
    if (
      value.workerId !== workerId ||
      value.status !== "running" ||
      !value.workspaceDirectories.includes("media/incoming") ||
      !value.workspaceDirectories.includes("media/processed")
    )
      throw new MediaPipelineError(
        "MEDIA_WORKSTATION_INVALID",
        "A running worker-owned media workstation is required",
      );
    return value;
  }

  async scan(
    workstationId: string,
    workerId: string,
  ): Promise<readonly MediaInboxItem[]> {
    await this.workstation(workstationId, workerId);
    const found = await this.manager.exec({
      workstationId,
      command: [
        "find",
        "/workspace/media/incoming",
        "-maxdepth",
        "1",
        "-type",
        "f",
        "-printf",
        "%f\\0",
      ],
      timeoutMs: 30_000,
      maxOutputBytes: 1_048_576,
    });
    if (found.exitCode !== 0 || found.timedOut)
      throw new MediaPipelineError(
        "MEDIA_SCAN_FAILED",
        found.stderr || "Media inbox scan failed",
      );
    const names = found.stdout.split("\0").filter(safeName).sort();
    const result: MediaInboxItem[] = [];
    for (const name of names) {
      const path = `/workspace/media/incoming/${name}`;
      const inspected = await this.manager.exec({
        workstationId,
        command: [
          "ffprobe",
          "-v",
          "error",
          "-show_entries",
          "format=duration,size:stream=codec_type,codec_name,width,height",
          "-of",
          "json",
          "--",
          path,
        ],
        timeoutMs: 30_000,
        maxOutputBytes: 1_048_576,
      });
      if (inspected.exitCode !== 0 || inspected.timedOut) continue;
      const hashed = await this.manager.exec({
        workstationId,
        command: ["sha256sum", "--", path],
        timeoutMs: 30_000,
        maxOutputBytes: 1024,
      });
      const sha256 = hashed.stdout.trim().split(/\s+/, 1)[0] ?? "";
      if (!/^[a-f0-9]{64}$/.test(sha256)) continue;
      result.push(
        await this.repository.discover({
          workerId,
          workstationId,
          path,
          sha256,
          probe: probe(JSON.parse(inspected.stdout) as ProbeJson),
        }),
      );
    }
    return Object.freeze(result);
  }

  async processLongVideo(
    workerId: string,
    itemId: string,
  ): Promise<ProcessedMediaResult> {
    const current = await this.repository.get(workerId, itemId);
    if (!current)
      throw new MediaPipelineError(
        "MEDIA_NOT_FOUND",
        "Media item was not found",
      );
    await this.workstation(current.workstationId, workerId);
    if (current.status !== "detected" && current.status !== "failed")
      throw new MediaPipelineError(
        "MEDIA_STATE_INVALID",
        "Media item is not ready for processing",
      );
    await this.repository.status(workerId, itemId, "processing");
    const audioPath = `/workspace/media/processed/${itemId}-audio.wav`;
    try {
      const extracted = await this.manager.exec({
        workstationId: current.workstationId,
        command: [
          "ffmpeg",
          "-hide_banner",
          "-loglevel",
          "error",
          "-y",
          "-i",
          current.path,
          "-vn",
          "-ac",
          "1",
          "-ar",
          "16000",
          audioPath,
        ],
        timeoutMs: 600_000,
        maxOutputBytes: 1_048_576,
      });
      if (extracted.exitCode !== 0 || extracted.timedOut)
        throw new MediaPipelineError(
          "MEDIA_FFMPEG_FAILED",
          extracted.stderr || "Audio extraction failed",
        );
      const transcript = await this.transcriber.transcribe({
        workerId,
        workstationId: current.workstationId,
        audioPath,
      });
      const highlights = selectHighlightSegments(transcript.segments);
      const shorts: ProcessedShort[] = [];
      for (const [index, highlight] of highlights.entries()) {
        const path = shortPath(itemId, index);
        const clip = await this.manager.exec({
          workstationId: current.workstationId,
          command: [
            "ffmpeg",
            "-hide_banner",
            "-loglevel",
            "error",
            "-y",
            "-ss",
            (highlight.startMs / 1000).toFixed(3),
            "-i",
            current.path,
            "-t",
            ((highlight.endMs - highlight.startMs) / 1000).toFixed(3),
            "-c:v",
            "libx264",
            "-c:a",
            "aac",
            "-movflags",
            "+faststart",
            path,
          ],
          timeoutMs: 600_000,
          maxOutputBytes: 1_048_576,
        });
        if (clip.exitCode !== 0 || clip.timedOut)
          throw new MediaPipelineError(
            "MEDIA_FFMPEG_FAILED",
            clip.stderr || "Short generation failed",
          );
        shorts.push(
          Object.freeze({
            path,
            startMs: highlight.startMs,
            endMs: highlight.endMs,
            title: highlight.title,
            caption: highlight.caption,
          }),
        );
      }
      const item = await this.repository.complete(
        workerId,
        itemId,
        transcript,
        shorts,
      );
      return Object.freeze({ item, transcript, shorts: Object.freeze(shorts) });
    } catch (error) {
      await this.repository.status(
        workerId,
        itemId,
        "failed",
        error instanceof Error ? error.message : "Media processing failed",
      );
      throw error;
    }
  }
}
