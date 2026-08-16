import { expect, test } from "playwright/test";

test("operates the production Mounir avatar through semantic controls", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const pageErrors: string[] = [];
  page.on("pageerror", (error) => pageErrors.push(error.message));

  await page.goto("/avatar-lab/mounir");

  await expect(
    page.getByRole("heading", { name: "Mounir", exact: true }),
  ).toBeVisible();
  await expect(page.getByText("Connected · L1")).toBeVisible({
    timeout: 30_000,
  });
  await expect(page.getByText("8", { exact: true })).toBeVisible();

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
