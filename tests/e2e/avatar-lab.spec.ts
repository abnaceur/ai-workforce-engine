import { expect, test } from "playwright/test";

test.describe.configure({ mode: "serial" });

test("operates the production Moneer avatar through semantic controls", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await page.goto("/avatar-lab/mounir");

  await expect(
    page.getByRole("heading", { name: "Moneer", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Connected · L3")).toBeVisible({
    timeout: 30_000,
  });
  await expect(
    page.getByText("CASUAL HUMAN V2", { exact: true }),
  ).toBeVisible();
  await expect(
    page.getByText(/Moneer White Thobe Avatar v3 loaded · 12 clips/),
  ).toBeVisible();
  await expect(page.getByText("12", { exact: true })).toBeVisible();
  await expect
    .poll(
      async () => {
        const value = await page
          .getByText("FPS", { exact: true })
          .locator("..")
          .locator("strong")
          .textContent();
        return Number(value);
      },
      { timeout: 15_000 },
    )
    // Playwright runs Chromium with software WebGL in CI. Keep a meaningful
    // liveness floor here; the 60 FPS hardware-desktop target is recorded and
    // verified separately from this non-GPU acceptance environment.
    .toBeGreaterThanOrEqual(15);

  await page
    .locator("label.control")
    .filter({ hasText: "Expression" })
    .getByRole("combobox")
    .selectOption("focused");
  await expect(page.getByText("Expression set to Focused")).toBeVisible();

  await page.getByRole("button", { name: "Think" }).click();
  await expect(
    page
      .locator("label.control")
      .filter({ hasText: "State" })
      .getByRole("combobox"),
  ).toHaveValue("thinking");
  await expect(page.getByText("Idle → Thinking")).toBeVisible();

  await page.getByRole("button", { name: "Speak" }).click();
  await expect(
    page
      .locator("label.control")
      .filter({ hasText: "State" })
      .getByRole("combobox"),
  ).toHaveValue("speaking");
  await expect(page.getByText("Thinking → Speaking")).toBeVisible();
  await expect(page.getByText("Lip sync active · Jaw source")).toBeVisible();
  await expect(
    page.getByText("Lip sync complete · face neutral"),
  ).toBeVisible();
  await expect(
    page
      .locator("label.control")
      .filter({ hasText: "State" })
      .getByRole("combobox"),
  ).toHaveValue("idle");
  await expect(
    page.locator(".capabilities").getByText("Lip sync").locator(".."),
  ).toContainText("✓");
  expect(pageErrors).toEqual([]);
});

test("exposes the local GLB validator", async ({ page }) => {
  await page.goto("/avatar-lab/validator");

  await expect(
    page.getByRole("heading", { name: "Inspect a character" }),
  ).toBeVisible();
  await expect(page.getByText("Awaiting GLB")).toBeVisible();
  await expect(
    page.getByText("Local inspection only · the file is not uploaded"),
  ).toBeVisible();
});

test("publishes the animated avatar as a remote meeting video track", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));
  await page.goto("/avatar-lab/mounir");
  await expect(page.getByText("Connected · L3")).toBeVisible({
    timeout: 30_000,
  });
  const start = page.getByRole("button", { name: "Start meeting video" });
  await expect(start).toBeEnabled();
  await start.click();
  await expect(page.getByText("1280 × 720 · 30 FPS")).toBeVisible();

  const video = page.getByTestId("meeting-avatar-video");
  await expect(video).toBeVisible();
  await expect
    .poll(
      () =>
        video.evaluate((element: HTMLVideoElement) => ({
          readyState: element.readyState,
          width: element.videoWidth,
          height: element.videoHeight,
          liveTracks:
            element.srcObject instanceof MediaStream
              ? element.srcObject
                  .getVideoTracks()
                  .filter((track) => track.readyState === "live").length
              : 0,
        })),
      { timeout: 15_000 },
    )
    .toMatchObject({
      readyState: expect.any(Number),
      width: expect.any(Number),
      height: expect.any(Number),
      liveTracks: 1,
    });
  const decodedFrames = await video.evaluate(
    (element: HTMLVideoElement) =>
      new Promise<number>((resolve) => {
        let frames = 0;
        const deadline = window.setTimeout(() => resolve(frames), 5_000);
        const frame = () => {
          frames += 1;
          if (frames >= 3) {
            window.clearTimeout(deadline);
            resolve(frames);
          } else element.requestVideoFrameCallback(frame);
        };
        element.requestVideoFrameCallback(frame);
      }),
  );
  expect(decodedFrames).toBeGreaterThanOrEqual(3);
  const dimensions = await video.evaluate((element: HTMLVideoElement) => ({
    width: element.videoWidth,
    height: element.videoHeight,
  }));
  expect(dimensions.width).toBeGreaterThanOrEqual(320);
  expect(dimensions.height).toBeGreaterThanOrEqual(180);
  expect(dimensions.width / dimensions.height).toBeCloseTo(16 / 9, 1);
  await page.getByRole("button", { name: "Stop video" }).click();
  await expect(page.getByText("Meeting camera offline")).toBeVisible();
  expect(pageErrors).toEqual([]);
});
