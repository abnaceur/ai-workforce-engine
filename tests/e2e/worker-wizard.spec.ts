import { expect, test } from "playwright/test";

const domainId = "11111111-1111-4111-8111-111111111111";
const workerId = "22222222-2222-4222-8222-222222222222";
const skillId = "33333333-3333-4333-8333-333333333333";
const toolId = "44444444-4444-4444-8444-444444444444";
const templateId = "55555555-5555-4555-8555-555555555555";

test("operator creates a configured draft worker through all twelve steps", async ({
  page,
}) => {
  let workerInput: Record<string, unknown> | undefined;
  let configuredTool: Record<string, unknown> | undefined;
  let skillAssigned = false;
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
  await page.route("**/skills", (route) =>
    route.fulfill({
      json: [
        {
          id: skillId,
          slug: "social-research",
          name: "Social Research",
          description: "Evidence-backed research",
          version: 1,
          definitionPath: "research/SKILL.md",
          contentHash: "a".repeat(64),
          allowedTools: ["browser"],
          createdAt: "2026-08-16T00:00:00.000Z",
          updatedAt: "2026-08-16T00:00:00.000Z",
        },
      ],
    }),
  );
  await page.route("**/worker-creation/catalog", (route) =>
    route.fulfill({
      json: {
        avatars: [
          {
            id: "mounir",
            name: "Mounir",
            version: "1.0.0",
            license: "CC-BY-4.0",
            capabilities: {},
          },
        ],
        tools: [
          {
            id: toolId,
            slug: "browser",
            name: "Browser",
            description: "Controlled browsing",
            version: 1,
            permissions: ["browser.navigate"],
          },
        ],
      },
    }),
  );
  await page.route("**/worker-templates", (route) =>
    route.fulfill({
      json: [
        {
          id: templateId,
          slug: "digital-marketing-agent",
          name: "Digital Marketing Agent",
          description: "Evidence-backed marketing defaults",
          role: "Digital Marketing Agent",
          domainId,
          avatarId: "mounir",
          voiceId: "mounir-professional",
          runtimeProfileId: "codex-default",
          workstationProfileId: "linux-media",
          defaultSkillIds: [skillId],
          defaultTools: [{ toolId, permissions: ["browser.navigate"] }],
          version: 1,
        },
      ],
    }),
  );
  await page.route("**/workers", async (route) => {
    workerInput = route.request().postDataJSON() as Record<string, unknown>;
    await route.fulfill({
      status: 201,
      json: {
        id: workerId,
        ...workerInput,
        status: "draft",
        createdAt: "2026-08-16T00:00:00.000Z",
        updatedAt: "2026-08-16T00:00:00.000Z",
      },
    });
  });
  await page.route(`**/workers/${workerId}/skills/${skillId}`, (route) => {
    skillAssigned = true;
    return route.fulfill({ status: 204 });
  });
  await page.route(`**/workers/${workerId}/tools/${toolId}`, async (route) => {
    configuredTool = route.request().postDataJSON() as Record<string, unknown>;
    await route.fulfill({
      json: {
        id: toolId,
        slug: "browser",
        name: "Browser",
        description: "Controlled browsing",
        version: 1,
        permissions: ["browser.navigate"],
      },
    });
  });

  await page.goto("/?view=create-worker");
  await page.getByLabel("Worker name").fill("Research Partner");
  await expect(page.getByLabel("URL slug")).toHaveValue("research-partner");
  await page.getByLabel("Description").fill("Finds verified opportunities");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: /Digital Marketing Agent/ }).click();
  await expect(page.getByLabel("Job role")).toHaveValue(
    "Digital Marketing Agent",
  );
  await page.getByLabel("Job role").fill("Research Agent");
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: /Digital Marketing/ }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByRole("button", { name: /Mounir/ }).click();
  await page.getByRole("button", { name: "Next" }).click();
  await page.getByLabel(/Voice profile ID/).fill("professional-en");
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByLabel("Runtime profile ID")).toHaveValue(
    "codex-default",
  );
  await page.getByRole("button", { name: "Next" }).click();
  await expect(
    page.getByRole("button", { name: /Social Research/ }),
  ).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByRole("button", { name: /Browser/ })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("button", { name: "Next" }).click();
  await expect(page.getByLabel("browser.navigate")).toBeChecked();
  await page.getByRole("button", { name: "Next" }).click();
  await expect(
    page.getByLabel("Configure a dedicated workstation profile"),
  ).toBeChecked();
  await page.getByLabel("Workstation profile ID").fill("linux-media");
  await page.getByRole("button", { name: "Next" }).click();
  await expect(
    page.getByText("Research Partner (research-partner)"),
  ).toBeVisible();
  await page.getByRole("button", { name: "Continue to create" }).click();
  await page.getByRole("button", { name: "Create worker" }).click();

  await expect(page.getByText("Worker created")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Continue recruitment" }),
  ).toHaveAttribute(
    "href",
    `/?view=recruit-worker&worker=${workerId}&template=${templateId}`,
  );
  expect(workerInput).toMatchObject({
    name: "Research Partner",
    slug: "research-partner",
    role: "Research Agent",
    domainId,
    avatarId: "mounir",
    voiceId: "professional-en",
    runtimeProfileId: "codex-default",
    workstationProfileId: "linux-media",
  });
  expect(skillAssigned).toBe(true);
  expect(configuredTool).toEqual({
    permissions: ["browser.navigate"],
    operatorId: "operator-web",
  });
});
