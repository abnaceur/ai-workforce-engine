import type {
  MeetingScreenFrame,
  MeetingScreenFrameSession,
  MeetingScreenSourceAuthorizationRequest,
} from "@1122/meeting-protocol";
import type {
  CapturableWorkstationManager,
  WorkstationScreenCapture,
} from "@1122/workstation-client";
import type {
  MeetingScreenFrameFactory,
  WorkstationScreenFrameFactoryOptions,
} from "./contracts.js";
import { MeetingScreenShareError } from "./errors.js";

const UUID =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function abortError(): Error {
  return new DOMException("The operation was aborted", "AbortError");
}

function validateFrame(
  capture: WorkstationScreenCapture,
  workstationId: string,
  target: "desktop" | "browser",
  maxBytes: number,
): MeetingScreenFrame {
  if (
    capture.workstationId !== workstationId ||
    capture.target !== target ||
    capture.mediaType !== "image/png" ||
    !Number.isSafeInteger(capture.width) ||
    capture.width < 1 ||
    capture.width > 7_680 ||
    !Number.isSafeInteger(capture.height) ||
    capture.height < 1 ||
    capture.height > 4_320 ||
    !Number.isSafeInteger(capture.size) ||
    capture.size < 8 ||
    capture.size > maxBytes ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(capture.contentBase64) ||
    !Number.isFinite(Date.parse(capture.capturedAt))
  )
    throw new MeetingScreenShareError(
      "MEETING_SCREEN_FRAME_INVALID",
      "Workstation returned an invalid screen frame",
    );
  return Object.freeze({
    mediaType: capture.mediaType,
    width: capture.width,
    height: capture.height,
    contentBase64: capture.contentBase64,
    capturedAt: capture.capturedAt,
  });
}

export class WorkstationScreenFrameFactory implements MeetingScreenFrameFactory {
  private readonly framesPerSecond: number;
  private readonly durationSeconds: number;
  private readonly maxFrameBytes: number;

  constructor(
    private readonly manager: CapturableWorkstationManager,
    private readonly options: WorkstationScreenFrameFactoryOptions,
  ) {
    this.framesPerSecond = options.framesPerSecond ?? 10;
    this.durationSeconds = options.durationSeconds ?? 300;
    this.maxFrameBytes = options.maxFrameBytes ?? 5_242_880;
    if (
      !UUID.test(options.workstationId) ||
      !["desktop", "browser"].includes(options.target) ||
      !Number.isSafeInteger(this.framesPerSecond) ||
      this.framesPerSecond < 1 ||
      this.framesPerSecond > 30 ||
      !Number.isSafeInteger(this.durationSeconds) ||
      this.durationSeconds < 1 ||
      this.durationSeconds > 300 ||
      !Number.isSafeInteger(this.maxFrameBytes) ||
      this.maxFrameBytes < 1_024 ||
      this.maxFrameBytes > 10_485_760
    )
      throw new MeetingScreenShareError(
        "MEETING_SCREEN_CONFIG_INVALID",
        "Workstation screen source configuration is invalid",
      );
  }

  async open(
    _request: MeetingScreenSourceAuthorizationRequest,
    signal: AbortSignal,
  ): Promise<MeetingScreenFrameSession> {
    if (signal.aborted) throw abortError();
    const stream = await this.manager.startScreenStream({
      workstationId: this.options.workstationId,
      target: this.options.target,
      framesPerSecond: this.framesPerSecond,
      durationSeconds: this.durationSeconds,
    });
    if (
      stream.workstationId !== this.options.workstationId ||
      stream.target !== this.options.target ||
      stream.framesPerSecond !== this.framesPerSecond ||
      !UUID.test(stream.id)
    ) {
      await this.manager
        .stopScreenStream({
          workstationId: this.options.workstationId,
          streamId: stream.id,
        })
        .catch(() => undefined);
      throw new MeetingScreenShareError(
        "MEETING_SCREEN_SOURCE_FAILED",
        "Workstation returned an invalid screen stream",
      );
    }
    let closed = false;
    let nextFrameAt = 0;
    return Object.freeze({
      read: async (readSignal: AbortSignal) => {
        if (closed || readSignal.aborted) throw abortError();
        const delay = Math.max(0, nextFrameAt - Date.now());
        if (delay > 0)
          await new Promise<void>((resolve, reject) => {
            const finish = () => {
              readSignal.removeEventListener("abort", abort);
              resolve();
            };
            const timeout = setTimeout(finish, delay);
            const abort = () => {
              clearTimeout(timeout);
              reject(abortError());
            };
            readSignal.addEventListener("abort", abort, { once: true });
          });
        if (closed || readSignal.aborted) throw abortError();
        nextFrameAt = Date.now() + Math.ceil(1_000 / this.framesPerSecond);
        const capture = await this.manager.readScreenStreamFrame({
          workstationId: this.options.workstationId,
          streamId: stream.id,
          maxBytes: this.maxFrameBytes,
        });
        return validateFrame(
          capture,
          this.options.workstationId,
          this.options.target,
          this.maxFrameBytes,
        );
      },
      close: async () => {
        if (closed) return;
        closed = true;
        await this.manager.stopScreenStream({
          workstationId: this.options.workstationId,
          streamId: stream.id,
        });
      },
    });
  }
}
