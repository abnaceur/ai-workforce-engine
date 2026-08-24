import { expect, test } from "playwright/test";

const workerId = "22222222-2222-4222-8222-222222222222";
const domainId = "11111111-1111-4111-8111-111111111111";

const worker = {
  id: workerId,
  slug: "mounir",
  name: "Mounir",
  role: "Digital Marketing Agent",
  description: "Reference production worker",
  domainId,
  avatarId: "mounir",
  voiceId: "mounir-professional",
  runtimeProfileId: "codex-default",
  workstationProfileId: "linux-media",
  status: "working",
  createdAt: "2026-08-16T00:00:00.000Z",
  updatedAt: "2026-08-16T10:00:00.000Z",
};

test("operator inspects every live worker detail tab", async ({ page }) => {
  let remoteServer = {
    configured: false,
    publicKey:
      "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAITestWorkerKey 1122-worker-22222222-2222-4222-8222-222222222222",
  } as {
    configured: boolean;
    publicKey: string;
    host?: string;
    username?: string;
    reportPath?: string;
  };
  await page.route(`**/workers/${workerId}/remote-server`, async (route) => {
    if (route.request().method() === "PUT") {
      const input = route.request().postDataJSON() as {
        host: string;
        username: string;
        reportPath: string;
      };
      remoteServer = { ...remoteServer, ...input, configured: true };
    }
    await route.fulfill({ json: remoteServer });
  });
  await page.route(`**/workers/${workerId}/detail`, (route) =>
    route.fulfill({
      json: {
        worker,
        domain: {
          id: domainId,
          slug: "digital-marketing",
          name: "Digital Marketing",
          description: "Marketing operations",
          objectives: [],
          constraints: [],
          policies: [],
          responsibilities: ["Research AI trends", "Prepare social posts"],
          targets: [
            {
              metric: "content-opportunities",
              value: 3,
              period: "day",
              enabled: true,
            },
          ],
          defaultSkillIds: [],
          defaultToolIds: [],
          version: 1,
          createdAt: "2026-08-16T00:00:00.000Z",
          updatedAt: "2026-08-16T00:00:00.000Z",
        },
        tasks: [
          {
            id: "task-1",
            workerId,
            title: "Research AI trends",
            objective: "Find verified opportunities",
            priority: 80,
            status: "running",
            createdAt: "2026-08-16T08:00:00.000Z",
            updatedAt: "2026-08-16T10:00:00.000Z",
          },
        ],
        skills: [
          {
            id: "skill-1",
            slug: "social-research",
            name: "Social Research",
            description: "Produce verified research",
            version: 1,
            allowedTools: ["browser"],
          },
        ],
        tools: [
          {
            id: "tool-1",
            slug: "browser",
            name: "Browser",
            description: "Controlled browsing",
            version: 1,
            permissions: ["browser.navigate"],
            assignedPermissions: ["browser.navigate"],
            assignedAt: "2026-08-16T08:00:00.000Z",
          },
        ],
        memory: [
          {
            id: "memory-1",
            class: "domain_knowledge",
            source: "brand-guide",
            content: "Use evidence-backed claims.",
            importance: 0.9,
            tags: ["brand"],
            createdAt: "2026-08-16T08:00:00.000Z",
          },
        ],
        workstations: [
          {
            id: "workstation-1",
            profileId: "linux-media",
            status: "running",
            resourceLimits: { cpus: 2 },
            createdAt: "2026-08-16T08:00:00.000Z",
            updatedAt: "2026-08-16T10:00:00.000Z",
          },
        ],
        workstationInspection: {
          mode: "read_only",
          remoteControlAvailable: false,
          currentApplication: "Browser",
          currentTask: {
            id: "task-1",
            workerId,
            title: "Research AI trends",
            objective: "Find verified opportunities",
            priority: 80,
            status: "running",
            createdAt: "2026-08-16T08:00:00.000Z",
            updatedAt: "2026-08-16T10:00:00.000Z",
          },
          browser: {
            active: true,
            lastAction: "browser.open",
            lastActivityAt: "2026-08-16T10:00:00.000Z",
          },
          terminal: {
            active: true,
            lastAction: "shell.execute",
            lastActivityAt: "2026-08-16T09:55:00.000Z",
          },
          recentFiles: [
            {
              id: "file-1",
              taskId: "task-1",
              path: "/workspace/output/research.md",
              creatorType: "worker",
              creatorId: workerId,
              source: "task-output",
              mediaType: "text/markdown",
              sizeBytes: "120",
              createdAt: "2026-08-16T10:00:00.000Z",
            },
          ],
          activity: [
            {
              id: "audit-1",
              taskId: "task-1",
              toolName: "browser.open",
              channel: "browser",
              result: "success",
              createdAt: "2026-08-16T10:00:00.000Z",
            },
          ],
        },
        meetings: [
          {
            id: "meeting-1",
            provider: "jitsi",
            externalMeetingId: "daily-room",
            objective: "Campaign review",
            status: "scheduled",
            scheduledAt: "2026-08-17T08:00:00.000Z",
            createdAt: "2026-08-16T08:00:00.000Z",
          },
        ],
        activity: [
          {
            id: "event-1",
            sequence: "12",
            taskId: "task-1",
            type: "task.started",
            payload: { schemaVersion: 1 },
            occurredAt: "2026-08-16T10:00:00.000Z",
          },
        ],
      },
    }),
  );
  await page.route(`**/workers/${workerId}/tasks`, (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route(`**/workers/${workerId}/updates`, (route) =>
    route.fulfill({
      json: {
        outcome: "worker_update",
        conversation: { id: "33333333-3333-4333-8333-333333333333" },
        request: {
          id: "request-1",
          role: "user",
          content: "Give me a concise update on your current work and status.",
          author: { displayName: "Operator" },
          attachments: [],
          createdAt: "2026-08-17T08:00:00.000Z",
        },
        message: {
          id: "message-1",
          role: "assistant",
          content:
            "Hello, this is Mounir. My current priority is Research AI trends. It is running.",
          author: { displayName: "Mounir" },
          attachments: [],
          createdAt: "2026-08-17T08:00:01.000Z",
        },
        snapshot: {
          workerStatus: "working",
          activeTasks: 1,
          completedTasks: 0,
        },
      },
    }),
  );

  await page.goto(`/?view=worker&worker=${workerId}`);
  await expect(page.getByRole("heading", { name: "Mounir" })).toBeVisible();
  await expect(
    page.getByText("Digital Marketing", { exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Research AI trends")).toBeVisible();
  await expect(page.getByText("3 / day")).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Talk to Mounir" }),
  ).toHaveAttribute("href", `/?view=voice&worker=${workerId}`);
  const tabs = page.getByRole("navigation", { name: "Worker detail" });
  await expect(tabs.getByRole("link")).toHaveCount(10);
  await expect(page.getByText("Active tasks")).toBeVisible();
  await expect(page.getByText("task.started")).toBeVisible();
  await page.getByRole("button", { name: "Ask Mounir for an update" }).click();
  await expect(
    page.getByText("My current priority is Research AI trends", {
      exact: false,
    }),
  ).toBeVisible();

  await tabs.getByRole("link", { name: "tasks" }).click();
  await expect(
    page.getByRole("heading", { name: "Research AI trends" }),
  ).toBeVisible();
  await tabs.getByRole("link", { name: "memory" }).click();
  await expect(page.getByText("Use evidence-backed claims.")).toBeVisible();
  await tabs.getByRole("link", { name: "skills" }).click();
  await expect(
    page.getByRole("heading", { name: "Social Research" }),
  ).toBeVisible();
  await tabs.getByRole("link", { name: "tools" }).click();
  await expect(page.getByRole("heading", { name: "Browser" })).toBeVisible();
  await tabs.getByRole("link", { name: "workstation" }).click();
  await expect(
    page.getByRole("heading", { name: "linux-media" }),
  ).toBeVisible();
  await expect(page.getByText("Read-only inspection")).toBeVisible();
  await expect(page.getByText("Remote control is disabled")).toBeVisible();
  await expect(page.getByText("browser.open")).toBeVisible();
  await expect(page.getByText("/workspace/output/research.md")).toBeVisible();
  await tabs.getByRole("link", { name: "meetings" }).click();
  await expect(
    page.getByRole("heading", { name: "Campaign review" }),
  ).toBeVisible();
  await tabs.getByRole("link", { name: "activity" }).click();
  await expect(page.getByText("Sequence 12", { exact: false })).toBeVisible();
  await tabs.getByRole("link", { name: "settings" }).click();
  await expect(page.getByText("mounir-professional")).toBeVisible();
  await expect(page.getByLabel("Worker public key")).toContainText(
    "ssh-ed25519",
  );
  await page.getByLabel("Target server IP address").fill("203.0.113.42");
  await page.getByLabel("Target server username").fill("worker_reports");
  await page.getByLabel("Report path").fill("/srv/reports/latest.json");
  await page.getByRole("button", { name: "Save remote access" }).click();
  await expect(
    page.getByText("Remote server configuration saved."),
  ).toBeVisible();
  await expect(page.getByText("Configured", { exact: true })).toBeVisible();
  await tabs.getByRole("link", { name: "chat" }).click();
  await expect(page.getByLabel("Message Mounir")).toBeVisible();
});
