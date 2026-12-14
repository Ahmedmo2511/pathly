import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";

async function signUp(page: Page, displayName: string) {
  await page.goto("/sign-in?mode=signup");
  const email = `pathly-personal-${randomUUID()}@example.com`;
  const password = `Pathly-personal-${randomUUID()}`;
  await page.getByLabel("Display name").fill(displayName);
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  if (await page.locator('input[name="confirm"]').count()) {
    await page.getByLabel("Confirm password").fill(password);
    await page.locator('input[name="terms"]').check();
  }
  await page
    .locator("form")
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Today’s plan" }),
  ).toBeVisible();
  return { email, password };
}

test("learner customizes roadmap, adds SQL joins step with resource and note, completes it, persists across sign-out, and stays isolated", async ({
  page,
  browser,
  baseURL,
}) => {
  const { email, password } = await signUp(page, "Nadia Planner");

  await page.getByRole("link", { name: "Roadmap", exact: true }).click();
  await expect(
    page.getByRole("button", { name: "Customize roadmap" }),
  ).toBeVisible();

  await page.getByRole("button", { name: "Customize roadmap" }).click();
  await page.waitForURL(/\/my-roadmap\/[0-9a-f-]+$/);
  const personalUrl = new URL(page.url()).pathname;

  await expect(page.getByText(/Personal roadmap/i)).toBeVisible();

  // Add "Practice SQL joins" before the Capstone step
  await page.getByRole("button", { name: "Add custom step" }).click();
  await page.getByLabel("Step title").fill("Practice SQL joins");
  await page
    .getByLabel("Description (optional)")
    .fill("Combine customers and orders using INNER and LEFT JOINs.");
  await page
    .getByLabel("Place before step (optional)")
    .selectOption({ label: "Capstone: Final report & failure diagnosis" });
  await page.getByRole("button", { name: "Add step", exact: true }).click();

  await expect(
    page.getByRole("heading", { name: "Practice SQL joins" }),
  ).toBeVisible();

  // Save a private plain-text note
  await page
    .getByLabel("Private note")
    .fill("Verify LEFT JOIN row count matches accepted orders.");
  await page.getByRole("button", { name: "Save note" }).click();
  await expect(page.getByText("Note saved.")).toBeVisible();

  // Attach a personal YouTube resource
  await page.getByLabel("Resource title").fill("Personal SQL Joins Clip");
  await page
    .getByLabel("YouTube URL or ID")
    .fill("https://www.youtube.com/watch?v=JCjGtiKCYO4");
  await page.getByRole("button", { name: "Attach resource" }).click();
  await expect(page.getByText("Personal resource attached.")).toBeVisible();
  await expect(
    page.getByRole("heading", { name: "Personal SQL Joins Clip" }),
  ).toBeVisible();

  // Mark custom step complete
  await page.getByRole("button", { name: "Mark complete" }).click();
  await expect(page.getByRole("button", { name: "Reopen step" })).toBeVisible();
  await expect(page.getByTestId("personal-progress")).toContainText("1 / 14");

  // Refresh verifies persistence
  await page.reload();
  await page
    .locator("button.personal-step-btn", { hasText: "Practice SQL joins" })
    .click();
  await expect(page.getByLabel("Private note")).toHaveValue(
    "Verify LEFT JOIN row count matches accepted orders.",
  );
  await expect(
    page.getByRole("heading", { name: "Personal SQL Joins Clip" }),
  ).toBeVisible();
  await expect(page.getByRole("button", { name: "Reopen step" })).toBeVisible();

  // Sign out and sign back in verifies durable storage
  await page.getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(/\/(sign-in)?$/);
  if (!page.url().endsWith("/sign-in")) {
    await page.getByRole("link", { name: "Sign in" }).click();
  }
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password", { exact: true }).fill(password);
  if (await page.locator('input[name="confirm"]').count()) {
    await page.getByLabel("Confirm password").fill(password);
    await page.locator('input[name="terms"]').check();
  }
  await page
    .locator("form")
    .getByRole("button", { name: "Sign in", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Today’s plan" }),
  ).toBeVisible();

  await page.goto(personalUrl);
  await page
    .locator("button.personal-step-btn", { hasText: "Practice SQL joins" })
    .click();
  await expect(page.getByLabel("Private note")).toHaveValue(
    "Verify LEFT JOIN row count matches accepted orders.",
  );
  await expect(page.getByTestId("personal-progress")).toContainText("1 / 14");

  // Second learner & guest see none of Nadia's custom steps, notes, or private resources
  const guestContext = await browser.newContext({ baseURL });
  const otherContext = await browser.newContext({ baseURL });
  try {
    const guestPage = await guestContext.newPage();
    await guestPage.goto("/roadmap");
    await expect(guestPage.getByText("Practice SQL joins")).toHaveCount(0);

    const otherPage = await otherContext.newPage();
    await signUp(otherPage, "Second Learner");
    await otherPage.goto(personalUrl);
    await expect(
      otherPage.getByRole("heading", { name: "Roadmap unavailable" }),
    ).toBeVisible();
    await otherPage.goto("/roadmap");
    await expect(otherPage.getByText("Practice SQL joins")).toHaveCount(0);
  } finally {
    await guestContext.close();
    await otherContext.close();
  }
});
