import { expect, test } from "playwright/test";

const domainId = "11111111-1111-4111-8111-111111111111";
const mounirId = "22222222-2222-4222-8222-222222222222";
const researcherId = "33333333-3333-4333-8333-333333333333";

test("operator sees live workforce readiness and opens a worker", async ({
  page,
}) => {
  await page.route("**/workers", (route) =>
    route.fulfill({
      json: [
        {
          id: mounirId,
          slug: "mounir",
          name: "Mounir",
          role: "Digital Marketing Agent",
          domainId,
          avatarId: "mounir",
          runtimeProfileId: "codex-default",
          workstationProfileId: "linux-media",
          status: "working",
          createdAt: "2026-08-16T00:00:00.000Z",
          updatedAt: "2026-08-16T10:00:00.000Z",
        },
        {
          id: researcherId,
          slug: "researcher",
          name: "Researcher",
          role: "Research Agent",
          domainId,
          runtimeProfileId: "codex-default",
          status: "ready",
          createdAt: "2026-08-16T00:00:00.000Z",
          updatedAt: "2026-08-16T09:00:00.000Z",
        },
      ],
    }),
  );
  await page.route("**/domains", (route) =>
    route.fulfill({
      json: [
        {
          id: domainId,
          slug: "digital-marketing",
          name: "Digital Marketing",
          description: "Marketing operations",
          objectives: [],
          constraints: [],
          policies: [],
          defaultSkillIds: [],
          defaultToolIds: [],
          version: 1,
          createdAt: "2026-08-16T00:00:00.000Z",
          updatedAt: "2026-08-16T00:00:00.000Z",
        },
      ],
    }),
  );
  await page.route(`**/workers/${mounirId}/tasks`, (route) =>
    route.fulfill({
      json: [
        { id: "task-1", title: "Research AI trends", status: "running" },
        { id: "task-2", title: "Prepare brief", status: "queued" },
      ],
    }),
  );
  await page.route(`**/workers/${researcherId}/tasks`, (route) =>
    route.fulfill({ json: [] }),
  );

  await page.goto("/");

  await expect(page.getByRole("heading", { name: "Workforce" })).toBeVisible();
  await expect(page.locator('[data-summary="workers"]')).toContainText("2");
  await expect(page.locator('[data-summary="running"]')).toContainText("1");
  await expect(page.locator('[data-summary="idle"]')).toContainText("1");
  await expect(page.locator('[data-summary="tasks"]')).toContainText("2");
  await expect(page.locator('[data-summary="workstations"]')).toContainText(
    "1",
  );

  const mounir = page.getByRole("link", { name: /Mounir/ });
  await expect(mounir).toContainText("Digital Marketing Agent");
  await expect(mounir).toContainText("Digital Marketing");
  await expect(mounir).toContainText("Research AI trends");
  await expect(mounir).toContainText("Configured · linux-media");
  await expect(mounir).toHaveAttribute(
    "href",
    `/?view=worker&worker=${mounirId}`,
  );

  const researcher = page.getByRole("link", { name: /Researcher/ });
  await expect(researcher).toContainText("No active task");
  await expect(researcher).toContainText("Not configured");
});

test("dashboard and settings stay usable at mobile width", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/workers", (route) => route.fulfill({ json: [] }));
  await page.route("**/domains", (route) => route.fulfill({ json: [] }));
  await page.route("**/settings/codex", (route) =>
    route.fulfill({
      json: {
        provider: "codex",
        enabled: true,
        model: "gpt-5.3-codex-spark",
        reasoningEffort: "low",
        timeoutMs: 120000,
        loggedIn: true,
        authMethod: "chatgpt",
        checkedAt: "2026-08-17T10:00:00.000Z",
        ready: true,
        message: "Codex is ready to answer worker conversations.",
        login: { running: false, output: "" },
        models: [
          {
            id: "gpt-5.3-codex-spark",
            name: "GPT-5.3-Codex-Spark",
            description: "Ultra-fast coding model.",
            defaultReasoningEffort: "high",
            supportedReasoningEfforts: ["low", "high"],
          },
        ],
        runtime: {
          model: "gpt-5.3-codex-spark",
          sandboxMode: "read-only",
          approvalPolicy: "never",
          networkAccessEnabled: false,
          webSearchMode: "disabled",
        },
      },
    }),
  );

  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Workforce" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Create worker" })).toBeVisible();
  await expect(page.locator(".summary-grid article")).toHaveCount(9);
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);

  await page.getByRole("link", { name: "Settings" }).click();
  await expect(page.getByRole("heading", { name: "Codex" })).toBeVisible();
  await expect(page.getByText("Ready", { exact: true })).toBeVisible();
  await expect(
    page.locator(".codex-settings-card dd", {
      hasText: "gpt-5.3-codex-spark",
    }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= window.innerWidth,
    ),
  ).toBe(true);
});
