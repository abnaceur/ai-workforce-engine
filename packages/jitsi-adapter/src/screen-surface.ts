import type { Page } from "playwright";
import type {
  MeetingScreenFrame,
  MeetingScreenFrameProvider,
  MeetingScreenFrameSession,
  MeetingScreenSource,
} from "@1122/meeting-protocol";
import { JitsiAdapterError } from "./errors.js";

interface ActiveSurface {
  readonly controller: AbortController;
  readonly session: MeetingScreenFrameSession;
  pump?: Promise<void>;
  closed: boolean;
}

function validFrame(frame: MeetingScreenFrame): boolean {
  return (
    (frame.mediaType === "image/png" || frame.mediaType === "image/jpeg") &&
    Number.isSafeInteger(frame.width) &&
    frame.width >= 1 &&
    frame.width <= 7_680 &&
    Number.isSafeInteger(frame.height) &&
    frame.height >= 1 &&
    frame.height <= 4_320 &&
    frame.contentBase64.length >= 12 &&
    frame.contentBase64.length <= 13_981_016 &&
    /^[A-Za-z0-9+/]+={0,2}$/.test(frame.contentBase64) &&
    Number.isFinite(Date.parse(frame.capturedAt))
  );
}

export class JitsiScreenShareSurface {
  private active?: ActiveSurface;

  constructor(
    private readonly page: Page,
    private readonly frames: MeetingScreenFrameProvider,
    private readonly meetingId: string,
    private readonly workerId: string,
    private readonly onFailure: () => Promise<void>,
  ) {}

  async start(source: MeetingScreenSource, signal: AbortSignal): Promise<void> {
    if (this.active)
      throw new JitsiAdapterError(
        "JITSI_PERMISSION_DENIED",
        "A Jitsi screen source is already active",
      );
    const controller = new AbortController();
    let session: MeetingScreenFrameSession | undefined;
    try {
      session = await this.frames.open(
        {
          meetingId: this.meetingId,
          workerId: this.workerId,
          source,
        },
        signal,
      );
      const frame = await session.read(signal);
      await this.render(frame);
      const active: ActiveSurface = {
        controller,
        session,
        closed: false,
      };
      this.active = active;
      active.pump = this.pump(active);
    } catch (error) {
      controller.abort();
      await session?.close().catch(() => undefined);
      await this.remove().catch(() => undefined);
      if (error instanceof JitsiAdapterError) throw error;
      throw new JitsiAdapterError(
        "JITSI_OPERATION_FAILED",
        "Jitsi screen source could not start",
      );
    }
  }

  async stop(): Promise<void> {
    const active = this.active;
    if (!active || active.closed) return;
    active.closed = true;
    this.active = undefined;
    active.controller.abort();
    await active.session.close().catch(() => undefined);
    await this.remove();
  }

  private async pump(active: ActiveSurface): Promise<void> {
    try {
      while (!active.controller.signal.aborted) {
        const frame = await active.session.read(active.controller.signal);
        if (active.controller.signal.aborted) return;
        await this.render(frame);
        await new Promise((resolve) => setTimeout(resolve, 15));
      }
    } catch {
      if (active.controller.signal.aborted) return;
      active.closed = true;
      if (this.active === active) this.active = undefined;
      active.controller.abort();
      await active.session.close().catch(() => undefined);
      await this.onFailure().catch(() => undefined);
      await this.remove().catch(() => undefined);
    }
  }

  private async render(frame: MeetingScreenFrame): Promise<void> {
    if (!validFrame(frame))
      throw new JitsiAdapterError(
        "JITSI_OPERATION_FAILED",
        "Jitsi screen frame is invalid",
      );
    try {
      await this.page.evaluate(
        async ({ mediaType, contentBase64, width, height }) => {
          let canvas = document.querySelector<HTMLCanvasElement>(
            "canvas[data-1122-screen-share]",
          );
          if (!canvas) {
            canvas = document.createElement("canvas");
            canvas.setAttribute("data-1122-screen-share", "active");
            canvas.style.cssText =
              "position:fixed;inset:0;width:100vw;height:100vh;z-index:2147483647;background:#10141c;object-fit:contain;pointer-events:none";
            document.body.append(canvas);
          }
          canvas.width = width;
          canvas.height = height;
          const image = new Image();
          image.src = `data:${mediaType};base64,${contentBase64}`;
          await image.decode();
          const context = canvas.getContext("2d", { alpha: false });
          if (!context) throw new Error("Canvas unavailable");
          context.fillStyle = "#10141c";
          context.fillRect(0, 0, width, height);
          context.drawImage(image, 0, 0, width, height);
        },
        frame,
      );
    } catch {
      throw new JitsiAdapterError(
        "JITSI_OPERATION_FAILED",
        "Jitsi screen frame could not be rendered",
      );
    }
  }

  private remove(): Promise<void> {
    if (this.page.isClosed()) return Promise.resolve();
    return this.page.evaluate(() => {
      document
        .querySelector<HTMLCanvasElement>("canvas[data-1122-screen-share]")
        ?.remove();
    });
  }
}
