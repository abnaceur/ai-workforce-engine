import {
  chromium,
  type Browser,
  type BrowserContext,
  type Page,
} from "playwright";
import type { MeetingScreenSource } from "@1122/meeting-protocol";
import type {
  JitsiBrowserRuntime,
  JitsiMeetingMetadata,
  JitsiParticipant,
  JitsiRuntimeConnection,
  JitsiRuntimeJoinRequest,
  PlaywrightJitsiRuntimeOptions,
} from "./contracts.js";
import { JitsiAdapterError } from "./errors.js";
import { JitsiScreenShareSurface } from "./screen-surface.js";

interface JoinedData {
  participantId: string;
}

const SCREEN_SHARE_TITLE = "1122 Approved Screen";

function abortError(): Error {
  return new DOMException("The operation was aborted", "AbortError");
}

async function withAbort<T>(
  promise: Promise<T>,
  signal: AbortSignal,
): Promise<T> {
  if (signal.aborted) throw abortError();
  return await new Promise<T>((resolve, reject) => {
    const abort = () => reject(abortError());
    signal.addEventListener("abort", abort, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener("abort", abort);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener("abort", abort);
        reject(error);
      },
    );
  });
}

export class PlaywrightJitsiBrowserRuntime implements JitsiBrowserRuntime {
  private readonly joinTimeoutMs: number;

  constructor(private readonly options: PlaywrightJitsiRuntimeOptions = {}) {
    this.joinTimeoutMs = options.joinTimeoutMs ?? 60_000;
    if (
      !Number.isSafeInteger(this.joinTimeoutMs) ||
      this.joinTimeoutMs < 1_000 ||
      this.joinTimeoutMs > 300_000
    )
      throw new JitsiAdapterError(
        "JITSI_VALIDATION",
        "Jitsi join timeout is invalid",
      );
  }

  async connect(
    request: JitsiRuntimeJoinRequest,
    signal: AbortSignal,
  ): Promise<JitsiRuntimeConnection> {
    const origin = new URL(request.meetingUrl).origin;
    let browser: Browser | undefined;
    let context: BrowserContext | undefined;
    try {
      browser = await chromium.launch({
        headless: this.options.headless ?? true,
        args: [
          "--autoplay-policy=no-user-gesture-required",
          "--use-fake-device-for-media-stream",
          "--use-fake-ui-for-media-stream",
          ...(this.options.screenCaptureAllowed === true
            ? [
                `--auto-select-tab-capture-source-by-title=${SCREEN_SHARE_TITLE}`,
              ]
            : []),
          ...(this.options.launchArgs ?? []),
        ],
      });
    } catch (error) {
      throw new JitsiAdapterError(
        "JITSI_BROWSER_UNAVAILABLE",
        "Jitsi browser runtime is unavailable",
        { cause: error },
      );
    }
    try {
      context = await browser.newContext({
        ignoreHTTPSErrors: this.options.ignoreHTTPSErrors ?? false,
        permissions: ["microphone", "camera"],
      });
      await context.grantPermissions(["microphone", "camera"], { origin });
      const page = await context.newPage();
      const joined = await withAbort(
        this.mountConference(page, request, origin),
        signal,
      );
      let screenPage: Page | undefined;
      if (
        this.options.screenCaptureAllowed === true &&
        this.options.screenFrameProvider
      ) {
        screenPage = await context.newPage();
        await screenPage.setContent(
          `<title>${SCREEN_SHARE_TITLE}</title><main aria-label="Approved meeting screen"></main>`,
        );
      }
      return new PlaywrightJitsiRuntimeConnection(
        joined.participantId,
        request.roomName,
        page,
        context,
        browser,
        this.options.screenCaptureAllowed === true,
        screenPage,
        this.options.screenFrameProvider,
        request.meetingId,
        request.workerId,
      );
    } catch (error) {
      await context?.close().catch(() => undefined);
      await browser?.close().catch(() => undefined);
      if (error instanceof JitsiAdapterError) throw error;
      throw new JitsiAdapterError(
        "JITSI_PAGE_UNAVAILABLE",
        "Jitsi browser page is unavailable",
        { cause: error },
      );
    }
  }

  private async mountConference(
    page: Page,
    request: JitsiRuntimeJoinRequest,
    origin: string,
  ): Promise<JoinedData> {
    await page.goto(`${origin}/robots.txt`, { waitUntil: "load" });
    await page.setContent(
      '<title>1122 Jitsi Runtime</title><main id="meet"></main>',
    );
    try {
      await page.addScriptTag({ url: `${origin}/external_api.js` });
    } catch (error) {
      throw new JitsiAdapterError(
        "JITSI_API_UNAVAILABLE",
        "Jitsi External API is unavailable",
        { cause: error },
      );
    }
    try {
      return await page.evaluate(
        ({ domain, roomName, displayName, jwt, timeoutMs }) =>
          new Promise<JoinedData>((resolve, reject) => {
            const apiConstructor = (
              globalThis as unknown as {
                JitsiMeetExternalAPI: new (
                  domain: string,
                  options: Record<string, unknown>,
                ) => {
                  addListener(
                    name: string,
                    listener: (data: never) => void,
                  ): void;
                  dispose(): void;
                };
              }
            ).JitsiMeetExternalAPI;
            const timer = globalThis.setTimeout(() => {
              reject(new Error("Jitsi conference join timed out"));
            }, timeoutMs);
            const api = new apiConstructor(domain, {
              roomName,
              parentNode: document.querySelector("#meet"),
              userInfo: { displayName },
              ...(jwt === undefined ? {} : { jwt }),
              configOverwrite: {
                prejoinConfig: { enabled: false },
                prejoinPageEnabled: false,
                startWithAudioMuted: true,
                startWithVideoMuted: true,
                disableDeepLinking: true,
              },
            });
            (globalThis as unknown as { __jitsiApi: unknown }).__jitsiApi = api;
            (
              globalThis as unknown as { __jitsiScreenSharing: boolean }
            ).__jitsiScreenSharing = false;
            api.addListener("screenSharingStatusChanged", ((data: {
              on: boolean;
            }) => {
              (
                globalThis as unknown as { __jitsiScreenSharing: boolean }
              ).__jitsiScreenSharing = data.on === true;
            }) as (data: never) => void);
            api.addListener("videoConferenceJoined", ((data: JoinedData) => {
              globalThis.clearTimeout(timer);
              resolve(data);
            }) as (data: never) => void);
          }),
        {
          domain: new URL(origin).host,
          roomName: request.roomName,
          displayName: request.displayName,
          jwt: request.jwt,
          timeoutMs: this.joinTimeoutMs,
        },
      );
    } catch (error) {
      throw new JitsiAdapterError(
        "JITSI_CONFERENCE_UNAVAILABLE",
        "Jitsi conference is unavailable",
        { cause: error },
      );
    }
  }
}

class PlaywrightJitsiRuntimeConnection implements JitsiRuntimeConnection {
  private closed = false;
  private readonly screenSurface?: JitsiScreenShareSurface;

  constructor(
    readonly participantId: string,
    private readonly roomName: string,
    private readonly page: Page,
    private readonly context: BrowserContext,
    private readonly browser: Browser,
    private readonly screenCaptureAllowed: boolean,
    screenPage: Page | undefined,
    screenFrameProvider:
      | import("@1122/meeting-protocol").MeetingScreenFrameProvider
      | undefined,
    meetingId: string,
    workerId: string,
  ) {
    if (screenFrameProvider && screenPage)
      this.screenSurface = new JitsiScreenShareSurface(
        screenPage,
        screenFrameProvider,
        meetingId,
        workerId,
        async () => this.toggleShare(false),
      );
  }

  async setAudioMuted(muted: boolean, signal: AbortSignal): Promise<void> {
    await this.commandMuted("isAudioMuted", "toggleAudio", muted, signal);
  }

  async setVideoMuted(muted: boolean, signal: AbortSignal): Promise<void> {
    await this.commandMuted("isVideoMuted", "toggleVideo", muted, signal);
  }

  async setScreenSharing(
    active: boolean,
    source: MeetingScreenSource | undefined,
    signal: AbortSignal,
  ): Promise<void> {
    if (
      active &&
      (!this.screenCaptureAllowed || !source || !this.screenSurface)
    )
      throw new JitsiAdapterError(
        "JITSI_PERMISSION_DENIED",
        "Jitsi screen source is unavailable",
      );
    await this.assertOpen();
    if (active) {
      await this.screenSurface!.start(source!, signal);
      try {
        await withAbort(this.toggleShare(true), signal);
      } catch (error) {
        await this.screenSurface!.stop();
        throw error;
      }
      return;
    }
    await withAbort(this.toggleShare(false), signal);
    await this.screenSurface?.stop();
  }

  async getMetadata(signal: AbortSignal): Promise<JitsiMeetingMetadata> {
    await this.assertOpen();
    const value = await withAbort(
      this.page.evaluate(async () => {
        const api = (
          globalThis as unknown as {
            __jitsiApi: {
              getParticipantsInfo():
                | Promise<
                    Array<{
                      participantId: string;
                      displayName?: string;
                      role?: string;
                    }>
                  >
                | Array<{
                    participantId: string;
                    displayName?: string;
                    role?: string;
                  }>;
              isAudioMuted(): Promise<boolean>;
              isVideoMuted(): Promise<boolean>;
              isAudioAvailable(): Promise<boolean>;
              isVideoAvailable(): Promise<boolean>;
            };
          }
        ).__jitsiApi;
        const [
          participants,
          audioMuted,
          videoMuted,
          audioAvailable,
          videoAvailable,
        ] = await Promise.all([
          Promise.resolve(api.getParticipantsInfo()),
          api.isAudioMuted(),
          api.isVideoMuted(),
          api.isAudioAvailable(),
          api.isVideoAvailable(),
        ]);
        return {
          participants,
          audioMuted,
          videoMuted,
          audioAvailable,
          videoAvailable,
          screenSharing:
            (globalThis as unknown as { __jitsiScreenSharing: boolean })
              .__jitsiScreenSharing === true,
        };
      }),
      signal,
    );
    const participants: JitsiParticipant[] = value.participants.map((item) => ({
      id: item.participantId,
      displayName: item.displayName ?? "",
      ...(item.role === undefined ? {} : { role: item.role }),
    }));
    return Object.freeze({
      roomName: this.roomName,
      participantId: this.participantId,
      participants: Object.freeze(participants),
      audioMuted: value.audioMuted,
      videoMuted: value.videoMuted,
      audioAvailable: value.audioAvailable,
      videoAvailable: value.videoAvailable,
      screenSharing: value.screenSharing,
    });
  }

  async leave(signal: AbortSignal): Promise<void> {
    if (this.closed) return;
    await this.screenSurface?.stop().catch(() => undefined);
    await withAbort(
      this.page.evaluate(() => {
        const api = (
          globalThis as unknown as {
            __jitsiApi: { executeCommand(command: string): void };
          }
        ).__jitsiApi;
        api.executeCommand("hangup");
      }),
      signal,
    ).catch(() => undefined);
    this.closed = true;
    await this.context.close();
    await this.browser.close();
  }

  private async commandMuted(
    query: "isAudioMuted" | "isVideoMuted",
    command: "toggleAudio" | "toggleVideo",
    muted: boolean,
    signal: AbortSignal,
  ): Promise<void> {
    await this.assertOpen();
    await withAbort(
      this.page.evaluate(
        async ({ queryName, commandName, expected }) => {
          const api = (
            globalThis as unknown as {
              __jitsiApi: Record<
                string,
                (() => Promise<boolean>) | ((command: string) => void)
              >;
            }
          ).__jitsiApi;
          const queryMethod = api[queryName] as () => Promise<boolean>;
          if ((await queryMethod.call(api)) !== expected) {
            const execute = api.executeCommand as (command: string) => void;
            execute.call(api, commandName);
          }
        },
        { queryName: query, commandName: command, expected: muted },
      ),
      signal,
    );
  }

  private async assertOpen(): Promise<void> {
    if (this.closed || this.page.isClosed())
      throw new JitsiAdapterError(
        "JITSI_CONNECTION_NOT_FOUND",
        "Jitsi connection was closed",
      );
  }

  private toggleShare(expected: boolean): Promise<void> {
    return this.page.evaluate(async (active) => {
      const api = globalThis as unknown as {
        __jitsiApi: {
          executeCommand(command: string): void;
        };
        __jitsiScreenSharing: boolean;
      };
      if (api.__jitsiScreenSharing !== active) {
        const externalApi = api.__jitsiApi;
        externalApi.executeCommand("toggleShareScreen");
        const deadline = Date.now() + 5_000;
        while (api.__jitsiScreenSharing !== active) {
          if (Date.now() >= deadline)
            throw new Error("Screen share state did not change");
          await new Promise((resolve) => setTimeout(resolve, 50));
        }
      }
    }, expected);
  }
}
