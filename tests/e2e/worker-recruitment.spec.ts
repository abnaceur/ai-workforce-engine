import { expect, test } from "playwright/test";

const workerId = "22222222-2222-4222-8222-222222222222";
const domainId = "11111111-1111-4111-8111-111111111111";
const recruitmentId = "33333333-3333-4333-8333-333333333333";
const now = "2026-08-16T10:00:00.000Z";

const worker = {
  id: workerId,
  slug: "research-partner",
  name: "Research Partner",
  role: "Research Agent",
  domainId,
  avatarId: "mounir",
  runtimeProfileId: "codex-default",
  workstationProfileId: "linux-standard",
  status: "draft",
  createdAt: now,
  updatedAt: now,
};

function recruitment(
  status: "draft" | "readiness_failed" | "ready_to_hire" | "hired",
  checks: Array<{
    name: string;
    status: "passed" | "failed";
    message: string;
  }> = [],
) {
  return {
    id: recruitmentId,
    workerId,
    jobDescription: "Research and validate market opportunities",
    workerProfileId: "research-agent",
    status,
    checks,
    createdAt: now,
    updatedAt: now,
    ...(status === "hired" ? { hiredAt: now } : {}),
  };
}

test("operator cannot hire until recruitment readiness passes", async ({
  page,
}) => {
  let started = false;
  let readinessRuns = 0;
  await page.route(`**/workers/${workerId}/detail`, (route) =>
    route.fulfill({
      json: {
        worker,
        domain: {
          id: domainId,
          name: "Research",
          slug: "research",
          description: "Evidence work",
          objectives: [],
          constraints: [],
          policies: [],
          defaultSkillIds: [],
          defaultToolIds: [],
          version: 1,
          createdAt: now,
          updatedAt: now,
        },
        tasks: [],
        skills: [],
        tools: [],
        memory: [],
        workstations: [],
        meetings: [],
        activity: [],
      },
    }),
  );
  await page.route(`**/workers/${workerId}/recruitment`, async (route) => {
    if (route.request().method() === "GET" && !started) {
      await route.fulfill({
        status: 404,
        json: {
          code: "RECRUITMENT_NOT_FOUND",
          message: "Recruitment was not found",
        },
      });
      return;
    }
    started = true;
    await route.fulfill({ status: 201, json: recruitment("draft") });
  });
  await page.route(
    `**/workers/${workerId}/recruitment/readiness`,
    async (route) => {
      readinessRuns += 1;
      const passed = readinessRuns > 1;
      await route.fulfill({
        status: 201,
        json: recruitment(passed ? "ready_to_hire" : "readiness_failed", [
          {
            name: "workstation",
            status: passed ? "passed" : "failed",
            message: passed
              ? "Dedicated workstation is ready"
              : "A matching ready or running workstation is required",
          },
        ]),
      });
    },
  );
  await page.route(`**/workers/${workerId}/recruitment/hire`, (route) =>
    route.fulfill({
      status: 201,
      json: {
        recruitment: recruitment("hired", [
          {
            name: "workstation",
            status: "passed",
            message: "Dedicated workstation is ready",
          },
        ]),
        worker: { ...worker, status: "ready" },
      },
    }),
  );

  await page.goto(`/?view=recruit-worker&worker=${workerId}`);
  await expect(page.getByText("not started")).toBeVisible();
  await page
    .getByLabel("Job description")
    .fill("Research and validate market opportunities");
  await page.getByLabel(/Worker profile ID/).fill("research-agent");
  await page.getByRole("button", { name: "Start recruitment" }).click();
  await expect(page.getByText("draft", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Hire and activate" }),
  ).toHaveCount(0);

  await page.getByRole("button", { name: "Run readiness checks" }).click();
  await expect(page.getByText("readiness failed")).toBeVisible();
  await expect(
    page.getByText(/matching ready or running workstation/),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Hire and activate" }),
  ).toHaveCount(0);

  await page.getByRole("button", { name: "Run readiness checks" }).click();
  await expect(page.getByText("ready to hire")).toBeVisible();
  await page.getByRole("button", { name: "Hire and activate" }).click();
  await expect(page.getByText("hired", { exact: true })).toBeVisible();
  await expect(
    page.getByRole("link", { name: "Open active worker" }),
  ).toHaveAttribute("href", `/?view=worker&worker=${workerId}`);
});

test("carries the selected template into a new recruitment", async ({
  page,
}) => {
  const templateId = "55555555-5555-4555-8555-555555555555";
  let submitted: Record<string, unknown> | undefined;
  await page.route(`**/workers/${workerId}/detail`, (route) =>
    route.fulfill({
      json: {
        worker,
        domain: {
          id: domainId,
          name: "Research",
          slug: "research",
          description: "Evidence work",
          objectives: [],
          constraints: [],
          policies: [],
          defaultSkillIds: [],
          defaultToolIds: [],
          version: 1,
          createdAt: now,
          updatedAt: now,
        },
        tasks: [],
        skills: [],
        tools: [],
        memory: [],
        workstations: [],
        meetings: [],
        activity: [],
      },
    }),
  );
  await page.route(`**/workers/${workerId}/recruitment`, async (route) => {
    if (route.request().method() === "GET") {
      await route.fulfill({
        status: 404,
        json: { code: "RECRUITMENT_NOT_FOUND" },
      });
      return;
    }
    submitted = route.request().postDataJSON() as Record<string, unknown>;
    await route.fulfill({
      status: 201,
      json: { ...recruitment("draft"), templateId },
    });
  });
  await page.goto(
    `/?view=recruit-worker&worker=${workerId}&template=${templateId}`,
  );
  await expect(page.getByLabel(/Template ID/)).toHaveValue(templateId);
  await page.getByLabel("Job description").fill("Template-backed research");
  await page.getByRole("button", { name: "Start recruitment" }).click();
  expect(submitted).toMatchObject({ templateId, operatorId: "operator-web" });
});
