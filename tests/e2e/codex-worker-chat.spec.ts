import { expect, test } from "playwright/test";

const workerId = "22222222-2222-4222-8222-222222222222";
const conversationId = "33333333-3333-4333-8333-333333333333";

test("worker answers through Codex and settings show runtime readiness", async ({
  page,
}) => {
  let sent = false;
  let selectedModel = "gpt-5.3-codex-spark";
  let codexLoggedIn = true;
  const codexStatus = () => ({
    provider: "codex",
    enabled: true,
    model: selectedModel,
    reasoningEffort: "low",
    timeoutMs: 120000,
    loggedIn: codexLoggedIn,
    authMethod: codexLoggedIn ? "chatgpt" : "unknown",
    checkedAt: "2026-08-17T10:00:00.000Z",
    ready: codexLoggedIn,
    message: codexLoggedIn
      ? "Codex is ready to answer worker conversations."
      : "Run `codex login` on the API host, then refresh this status.",
    login: { running: false, output: "" },
    models: [
      {
        id: "gpt-5.6-sol",
        name: "GPT-5.6-Sol",
        description: "Latest frontier agentic coding model.",
        defaultReasoningEffort: "low",
        supportedReasoningEfforts: ["low", "high"],
      },
      {
        id: "gpt-5.3-codex-spark",
        name: "GPT-5.3-Codex-Spark",
        description: "Ultra-fast coding model.",
        defaultReasoningEffort: "high",
        supportedReasoningEfforts: ["low", "high"],
      },
    ],
    runtime: {
      model: selectedModel,
      sandboxMode: "read-only",
      approvalPolicy: "never",
      networkAccessEnabled: false,
      webSearchMode: "disabled",
    },
  });
  await page.route("**/workers", (route) =>
    route.fulfill({
      json: [
        {
          id: workerId,
          slug: "mounir",
          name: "Mounir",
          role: "Digital Marketing Agent",
          domainId: "11111111-1111-4111-8111-111111111111",
          runtimeProfileId: "codex-default",
          status: "ready",
          createdAt: "2026-08-17T00:00:00.000Z",
          updatedAt: "2026-08-17T00:00:00.000Z",
        },
      ],
    }),
  );
  await page.route(`**/workers/${workerId}/tasks`, (route) =>
    route.fulfill({ json: [] }),
  );
  await page.route(`**/workers/${workerId}/chat`, (route) => {
    sent = true;
    return route.fulfill({
      json: {
        outcome: "conversation_response",
        responseStatus: "completed",
        conversation: { id: conversationId },
        message: {
          id: "user-1",
          role: "user",
          content: "What changed today?",
          author: { displayName: "Operator" },
          attachments: [],
          createdAt: "2026-08-17T10:00:00.000Z",
        },
        response: {
          id: "assistant-1",
          role: "assistant",
          content:
            "I completed today's research and prepared the content plan.",
          author: { displayName: "Mounir" },
          attachments: [],
          createdAt: "2026-08-17T10:00:01.000Z",
        },
        runtime: {
          provider: "codex",
          model: "gpt-5.3-codex-spark",
          runId: "thread-1",
        },
      },
    });
  });
  await page.route(
    `**/workers/${workerId}/conversations/${conversationId}`,
    (route) =>
      route.fulfill({
        json: {
          conversation: { id: conversationId },
          messages: sent
            ? [
                {
                  id: "user-1",
                  role: "user",
                  content: "What changed today?",
                  author: { displayName: "Operator" },
                  attachments: [],
                  createdAt: "2026-08-17T10:00:00.000Z",
                },
                {
                  id: "assistant-1",
                  role: "assistant",
                  content:
                    "I completed today's research and prepared the content plan.",
                  author: { displayName: "Mounir" },
                  attachments: [],
                  createdAt: "2026-08-17T10:00:01.000Z",
                },
              ]
            : [],
          hasMore: false,
        },
      }),
  );
  await page.route("**/settings/codex", (route) =>
    route.fulfill({ json: codexStatus() }),
  );
  await page.route("**/settings/codex/model", async (route) => {
    selectedModel = (await route.request().postDataJSON()).model as string;
    return route.fulfill({ json: codexStatus() });
  });
  await page.route("**/settings/codex/logout", (route) => {
    codexLoggedIn = false;
    return route.fulfill({ json: codexStatus() });
  });

  await page.goto(`/?view=chat&worker=${workerId}`);
  await page.getByLabel("Message Mounir").fill("What changed today?");
  await page.getByRole("button", { name: "Send" }).click();
  await expect(
    page.getByText(
      "I completed today's research and prepared the content plan.",
    ),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Speak response from Mounir" }),
  ).toBeVisible();
  await expect(page.getByText("Response requested from Mounir")).toHaveCount(0);

  await page.goto("/?view=settings");
  await expect(page.getByRole("heading", { name: "Codex" })).toBeVisible();
  await expect(page.getByText("Ready", { exact: true })).toBeVisible();
  await expect(
    page.locator(".codex-settings-card dd", {
      hasText: "gpt-5.3-codex-spark",
    }),
  ).toBeVisible();
  await page.getByLabel("Worker chat model").selectOption("gpt-5.6-sol");
  await page.getByRole("button", { name: "Use model" }).click();
  await expect(
    page.locator(".codex-settings-card dd", { hasText: "gpt-5.6-sol" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Log out Codex CLI" }).click();
  await expect(page.getByText("Not logged in")).toBeVisible();
});

test("settings explains an HTML API fallback without a JSON parser error", async ({
  page,
}) => {
  await page.route("**/settings/codex", (route) =>
    route.fulfill({
      status: 200,
      contentType: "text/html",
      body: "<!doctype html><title>Frontend fallback</title>",
    }),
  );

  await page.goto("/?view=settings");
  await expect(page.getByRole("alert")).toContainText(
    "The web app reached an HTML page instead of the workforce API",
  );
  await expect(page.getByRole("alert")).not.toContainText("Unexpected token");
});
