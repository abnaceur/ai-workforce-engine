import type {
  MeetingScreenFrame,
  MeetingScreenFrameProvider,
} from "@1122/meeting-protocol";
import { JitsiScreenShareSurface } from "@1122/jitsi-adapter";
import { chromium } from "playwright";
import { afterEach, describe, expect, it, vi } from "vitest";

const PNG =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

function frame(
  overrides: Partial<MeetingScreenFrame> = {},
): MeetingScreenFrame {
  return {
    mediaType: "image/png",
    width: 1280,
    height: 720,
    contentBase64: PNG,
    capturedAt: new Date().toISOString(),
    ...overrides,
  };
}

const browsers: Array<Awaited<ReturnType<typeof chromium.launch>>> = [];

afterEach(async () => {
  await Promise.all(browsers.splice(0).map((browser) => browser.close()));
});

describe("Jitsi approved screen surface", () => {
  it("renders approved frames onto the real browser share surface and cleans up", async () => {
    const browser = await chromium.launch({ headless: true });
    browsers.push(browser);
    const page = await browser.newPage();
    await page.setContent("<title>1122 Jitsi Runtime</title><main></main>");
    const close = vi.fn(async () => undefined);
    let reads = 0;
    const provider: MeetingScreenFrameProvider = {
      open: async () => ({
        read: async (signal) => {
          reads += 1;
          if (reads === 1) return frame();
          return await new Promise<MeetingScreenFrame>((_resolve, reject) => {
            signal.addEventListener(
              "abort",
              () => reject(new DOMException("aborted", "AbortError")),
              { once: true },
            );
          });
        },
        close,
      }),
    };
    const failure = vi.fn(async () => undefined);
    const surface = new JitsiScreenShareSurface(
      page,
      provider,
      "meeting-1",
      "worker-1",
      failure,
    );
    await surface.start(
      { kind: "workstation", sourceId: "mounir-desktop" },
      new AbortController().signal,
    );
    expect(await page.locator("canvas[data-1122-screen-share]").count()).toBe(
      1,
    );
    expect(
      await page
        .locator("canvas[data-1122-screen-share]")
        .evaluate((canvas: HTMLCanvasElement) => ({
          width: canvas.width,
          height: canvas.height,
        })),
    ).toEqual({ width: 1280, height: 720 });
    await surface.stop();
    expect(await page.locator("canvas[data-1122-screen-share]").count()).toBe(
      0,
    );
    expect(close).toHaveBeenCalledOnce();
    expect(failure).not.toHaveBeenCalled();
  });

  it("fails closed on malformed image data without exposing it", async () => {
    const browser = await chromium.launch({ headless: true });
    browsers.push(browser);
    const page = await browser.newPage();
    await page.setContent("<main></main>");
    const surface = new JitsiScreenShareSurface(
      page,
      {
        open: async () => ({
          read: async () => frame({ contentBase64: "secret-not-base64" }),
          close: async () => undefined,
        }),
      },
      "meeting-1",
      "worker-1",
      async () => undefined,
    );
    const error = await surface
      .start(
        { kind: "application", sourceId: "approved-app" },
        new AbortController().signal,
      )
      .catch((value: unknown) => value);
    expect(error).toMatchObject({ code: "JITSI_OPERATION_FAILED" });
    expect(String(error)).not.toContain("secret-not-base64");
    expect(await page.locator("canvas[data-1122-screen-share]").count()).toBe(
      0,
    );
  });
});
