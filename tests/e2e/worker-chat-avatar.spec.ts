import { expect, test } from "playwright/test";

const workerId = "22222222-2222-4222-8222-222222222222";
const conversationId = "33333333-3333-4333-8333-333333333333";

test("operator talks in Arabic to a full-screen avatar and hears its Codex response", async ({
  page,
}) => {
  await page.addInitScript({
    content: `
      window.__spoken = [];
      window.__playedAudio = [];
      let audioId = 0;
      URL.createObjectURL = () => 'blob:test-audio-' + (++audioId);
      URL.revokeObjectURL = () => {};
      window.Audio = class {
        constructor(src) { this.src = src; this.volume = 1; this.preload = ''; this.onplaying = null; this.onended = null; this.onerror = null; }
        play() {
          if (!this.src.startsWith('data:audio/wav')) window.__playedAudio.push(this.src);
          setTimeout(() => { this.onplaying?.(); this.onended?.(); }, 0);
          return Promise.resolve();
        }
        pause() {}
        removeAttribute() {}
        load() {}
      };
      class TestUtterance {
        constructor(text) { this.text = text; this.lang = ''; this.rate = 1; this.pitch = 1; this.volume = 1; }
      }
      window.SpeechSynthesisUtterance = TestUtterance;
      Object.defineProperty(window, 'speechSynthesis', {
        configurable: true,
        value: {
          getVoices: () => [{
            name: 'Microsoft Ryan Online (Natural)',
            lang: 'en-GB',
            voiceURI: 'natural-ryan',
            localService: false,
            default: true,
          }],
          addEventListener: () => {},
          removeEventListener: () => {},
          cancel: () => {},
          pause: () => {},
          resume: () => {},
          speak: (utterance) => {
            window.__spoken.push(utterance.text);
            setTimeout(() => utterance.onend?.(new Event('end')), 0);
          },
        },
      });
      class TestRecognition {
        static async available(options) {
          window.__recognitionOptions = options;
          return 'available';
        }
        static async install() { return true; }
        constructor() {
          this.onstart = null; this.onresult = null; this.onerror = null; this.onend = null;
          this.lang = ''; this.continuous = false; this.interimResults = true; this.maxAlternatives = 1;
        }
        start() {
          window.__recognitionMode = {
            lang: this.lang,
            processLocally: this.processLocally,
          };
          this.onstart?.();
          setTimeout(() => {
            const result = { 0: { transcript: 'شو اللي تغيّر اليوم؟', confidence: 0.99 }, length: 1, isFinal: true };
            this.onresult?.({ resultIndex: 0, results: [result] });
            this.onend?.();
          }, 10);
        }
        stop() { this.onend?.(); }
        abort() {}
      }
      window.SpeechRecognition = TestRecognition;
      window.webkitSpeechRecognition = TestRecognition;
    `,
  });
  await page.route(`**/workers/${workerId}/detail`, (route) =>
    route.fulfill({
      json: {
        worker: {
          id: workerId,
          slug: "mounir",
          name: "Mounir",
          role: "Digital Marketing Agent",
          domainId: "11111111-1111-4111-8111-111111111111",
          avatarId: "mounir",
          languageCode: "ar-AE",
          runtimeProfileId: "codex-default",
          status: "ready",
          createdAt: "2026-08-17T00:00:00.000Z",
          updatedAt: "2026-08-17T00:00:00.000Z",
        },
      },
    }),
  );
  await page.route(`**/workers/${workerId}/chat`, async (route) => {
    const body = route.request().postDataJSON() as { content: string };
    expect(body.content).toBe("شو اللي تغيّر اليوم؟");
    await route.fulfill({
      json: {
        outcome: "conversation_response",
        responseStatus: "completed",
        conversation: { id: conversationId },
        message: {
          id: "user-1",
          role: "user",
          content: body.content,
          author: { displayName: "Operator" },
          attachments: [],
          createdAt: "2026-08-17T10:00:00.000Z",
        },
        response: {
          id: "assistant-1",
          role: "assistant",
          content: "خلّصت البحث وجهّزت خطة محتوى اليوم.",
          author: { displayName: "Mounir" },
          attachments: [],
          createdAt: "2026-08-17T10:00:01.000Z",
        },
      },
    });
  });
  await page.route("**/settings/speech/synthesis", (route) =>
    route.fulfill({
      json: {
        providerId: "kokoro-test",
        configured: true,
        ready: true,
        voiceId: "bm_george",
        voices: [
          { id: "bm_george", description: "British male — authoritative" },
        ],
        message: "Mounir's server voice is ready.",
      },
    }),
  );
  await page.route("**/settings/voice/realtime", (route) =>
    route.fulfill({ json: { configured: false, ready: false } }),
  );
  await page.route("**/settings/speech", (route) =>
    route.fulfill({ json: { configured: false, ready: false } }),
  );
  await page.route(`**/workers/${workerId}/speech/syntheses`, async (route) => {
    expect(route.request().postDataJSON()).toEqual({
      text: "خلّصت البحث وجهّزت خطة محتوى اليوم.",
      voiceId: "bm_george",
    });
    await route.fulfill({
      body: "generated-mp3-audio",
      contentType: "audio/mpeg",
    });
  });

  const blackTshirtModel = page.waitForResponse(
    (response) =>
      response
        .url()
        .endsWith("/avatars/mounir/outfits/white-thobe/avatar.glb") &&
      response.ok(),
  );
  await page.goto(`/?view=voice&worker=${workerId}`);
  await blackTshirtModel;
  await expect(page.getByRole("heading", { name: "Mounir" })).toBeVisible();
  await expect(page.getByText("Ready to talk")).toBeVisible();
  await expect(page.getByLabel("Mounir voice")).toHaveValue("bm_george");
  const typedMessage = page.getByLabel("Type a message to Mounir");
  await expect(typedMessage).toHaveAttribute("lang", "ar-AE");
  await expect(typedMessage).toHaveAttribute("dir", "auto");
  await typedMessage.fill("مرحبا من 1122");
  await expect(typedMessage).toHaveValue("مرحبا من 1122");
  await typedMessage.fill("");
  await page.getByRole("button", { name: "Start talking to Mounir" }).click();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (
            window as unknown as {
              __recognitionMode: {
                lang: string;
                processLocally: boolean;
              };
            }
          ).__recognitionMode,
      ),
    )
    .toEqual({ lang: "ar-AE", processLocally: undefined });
  await expect(page.getByText("شو اللي تغيّر اليوم؟")).toBeVisible();
  await expect(
    page.getByText("خلّصت البحث وجهّزت خطة محتوى اليوم."),
  ).toBeVisible();
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          (window as unknown as { __playedAudio: readonly string[] })
            .__playedAudio.length,
      ),
    )
    .toBe(1);
  await expect(page.getByText("Ready to talk")).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Enter fullscreen" }),
  ).toBeVisible();
});

test("full-screen avatar conversation is responsive on mobile", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route(`**/workers/${workerId}/detail`, (route) =>
    route.fulfill({
      json: {
        worker: {
          id: workerId,
          slug: "mounir",
          name: "Mounir",
          role: "Digital Marketing Agent",
          domainId: "11111111-1111-4111-8111-111111111111",
          avatarId: "mounir",
          runtimeProfileId: "codex-default",
          status: "ready",
          createdAt: "2026-08-17T00:00:00.000Z",
          updatedAt: "2026-08-17T00:00:00.000Z",
        },
      },
    }),
  );

  await page.goto(`/?view=voice&worker=${workerId}`);
  await expect(page.getByRole("heading", { name: "Mounir" })).toBeVisible();
  await expect(page.getByLabel("Type a message to Mounir")).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});

test("server STT records, transcribes, and answers without browser speech", async ({
  page,
}) => {
  // Software rendering can take longer than the default test budget on CI.
  test.setTimeout(90_000);
  await page.addInitScript({
    content: `
      class TestMediaRecorder {
        static isTypeSupported(type) { return type.startsWith('audio/webm'); }
        constructor(stream, options = {}) {
          this.stream = stream; this.mimeType = options.mimeType || 'audio/webm';
          this.state = 'inactive'; this.ondataavailable = null; this.onerror = null; this.onstop = null;
          window.__mediaRecorder = this;
        }
        start() { this.state = 'recording'; }
        stop() {
          this.state = 'inactive';
          setTimeout(() => {
            this.ondataavailable?.({ data: new Blob(['recorded'], { type: this.mimeType }) });
            this.onstop?.();
          }, 0);
        }
      }
      window.MediaRecorder = TestMediaRecorder;
      Object.defineProperty(navigator, 'mediaDevices', {
        configurable: true,
        value: { getUserMedia: async () => ({ getTracks: () => [{ stop() {} }] }) },
      });
      delete window.SpeechRecognition;
      delete window.webkitSpeechRecognition;
      window.speechSynthesis = { getVoices: () => [], addEventListener() {}, removeEventListener() {}, cancel() {}, resume() {}, speak(u) { setTimeout(() => u.onend?.(), 0); } };
      window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
    `,
  });
  await page.route(`**/workers/${workerId}/detail`, (route) =>
    route.fulfill({
      json: {
        worker: {
          id: workerId,
          name: "Mounir",
          role: "Digital Marketing Agent",
          avatarId: "mounir",
          runtimeProfileId: "codex-default",
          status: "ready",
        },
      },
    }),
  );
  await page.route("**/settings/speech", (route) =>
    route.fulfill({
      json: {
        providerId: "whisper-test",
        configured: true,
        ready: true,
        message: "Server speech recognition is ready.",
      },
    }),
  );
  await page.route("**/settings/voice/realtime", (route) =>
    route.fulfill({ json: { configured: false, ready: false } }),
  );
  await page.route(`**/workers/${workerId}/speech/transcriptions`, (route) =>
    route.fulfill({
      json: { text: "What changed today?", providerId: "whisper-test" },
    }),
  );
  await page.route(`**/workers/${workerId}/chat`, (route) =>
    route.fulfill({
      json: {
        outcome: "conversation_response",
        responseStatus: "completed",
        conversation: { id: conversationId },
        message: {
          id: "user-stt",
          role: "user",
          content: "What changed today?",
          createdAt: new Date().toISOString(),
        },
        response: {
          id: "assistant-stt",
          role: "assistant",
          content: "The server voice path is working.",
          createdAt: new Date().toISOString(),
        },
      },
    }),
  );

  const avatarReady = page.waitForResponse(
    (response) =>
      response.url().endsWith("/avatars/mounir/outfits/white-thobe/avatar.glb") &&
      response.ok(),
  );
  await page.goto(`/?view=voice&worker=${workerId}`);
  await avatarReady;
  await page.getByLabel("Speak responses").uncheck();
  await page.getByRole("button", { name: "Start talking to Mounir" }).click();
  await expect(page.getByText("Listening…")).toBeVisible();
  await page.evaluate(() =>
    (
      window as unknown as { __mediaRecorder?: { stop(): void } }
    ).__mediaRecorder?.stop(),
  );
  await expect(page.getByText("What changed today?")).toBeVisible();
  await expect(
    page.getByText("The server voice path is working."),
  ).toBeVisible();
  await expect(page.getByText("Ready to talk")).toBeVisible();
});
