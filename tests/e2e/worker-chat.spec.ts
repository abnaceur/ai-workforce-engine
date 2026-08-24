import { expect, test } from "playwright/test";

const workerId = "22222222-2222-4222-8222-222222222222";
const conversationId = "33333333-3333-4333-8333-333333333333";
const messageId = "44444444-4444-4444-8444-444444444444";
const taskId = "55555555-5555-4555-8555-555555555555";

test("operator assigns work from persisted worker chat", async ({ page }) => {
  let objective = "";
  await page.route("**/workers", (route) =>
    route.fulfill({
      json: [
        {
          id: workerId,
          slug: "mounir",
          name: "Mounir",
          role: "Digital Marketing Agent",
          domainId: "11111111-1111-4111-8111-111111111111",
          avatarId: "mounir",
          languageCode: "ar-AE",
          runtimeProfileId: "codex-default",
          status: "ready",
          createdAt: "2026-08-16T00:00:00.000Z",
          updatedAt: "2026-08-16T00:00:00.000Z",
        },
      ],
    }),
  );
  await page.route(`**/workers/${workerId}/tasks`, (route) =>
    route.fulfill({
      json: objective
        ? [{ id: taskId, title: objective, status: "queued" }]
        : [],
    }),
  );
  await page.route(`**/workers/${workerId}/chat`, async (route) => {
    const body = route.request().postDataJSON() as { content: string };
    objective = body.content;
    await route.fulfill({
      json: {
        outcome: "task",
        conversation: { id: conversationId },
        message: {
          id: messageId,
          role: "user",
          content: objective,
          author: { displayName: "Operator" },
          relatedTaskId: taskId,
          attachments: [],
          createdAt: "2026-08-16T10:00:00.000Z",
        },
        task: { id: taskId, title: objective, status: "queued" },
      },
    });
  });
  await page.route(
    `**/workers/${workerId}/conversations/${conversationId}`,
    (route) =>
      route.fulfill({
        json: {
          conversation: { id: conversationId },
          messages: [
            {
              id: messageId,
              role: "user",
              content: objective,
              author: { displayName: "Operator" },
              relatedTaskId: taskId,
              attachments: [],
              createdAt: "2026-08-16T10:00:00.000Z",
            },
          ],
          hasMore: false,
        },
      }),
  );

  await page.goto(`/?view=chat&worker=${workerId}`);
  await expect(
    page.getByRole("heading", { name: "Mounir", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("ready", { exact: true })).toBeVisible();
  await page
    .getByLabel("Message Mounir")
    .fill("حضّر حملة 1122 التسويقية لباكر.");
  await expect(page.getByLabel("Message Mounir")).toHaveAttribute(
    "lang",
    "ar-AE",
  );
  await expect(page.getByLabel("Message Mounir")).toHaveAttribute(
    "dir",
    "auto",
  );
  await page.getByRole("button", { name: "Send" }).click();
  await expect(
    page
      .locator("article.message.user")
      .getByText("حضّر حملة 1122 التسويقية لباكر.", {
        exact: true,
      }),
  ).toBeVisible();
  await expect(page.getByTestId("task-indicator")).toContainText("queued");
  await expect(page).toHaveURL(new RegExp(`conversation=${conversationId}`));
  await page.reload();
  await expect(
    page
      .locator("article.message.user")
      .getByText("حضّر حملة 1122 التسويقية لباكر.", {
        exact: true,
      }),
  ).toBeVisible();
  await expect(page.getByTestId("task-indicator")).toContainText("queued");
});
