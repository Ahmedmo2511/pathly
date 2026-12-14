import { test, expect } from "@playwright/test";
import { randomUUID } from "node:crypto";

test("guest countdown finishes once and starts a break", async ({ page }) => {
  await page.clock.install();
  await page.goto("/focus");
  await page.getByRole("button", { name: "Start focus", exact: true }).click();
  await expect(page.getByRole("timer")).toBeVisible();
  await page.clock.fastForward(25 * 60 * 1000 + 1500);
  const dialog = page.getByRole("dialog", { name: "Great work!" });
  await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: /Short break/ }).click();
  await expect(page.getByRole("timer")).toBeVisible();
  await expect(dialog).toHaveCount(0);
  await page.clock.fastForward(5 * 60 * 1000 + 1000);
  await expect(page.getByRole("timer")).toHaveCount(0);
  await expect(dialog).toHaveCount(0);
});
test("sign-in handles invalid credentials and signup validates matching passwords", async ({
  page,
}) => {
  await page.goto("/sign-in");
  await page
    .getByLabel("Email address")
    .fill("invalid-" + randomUUID() + "@example.com");
  await page.getByLabel("Password", { exact: true }).fill(randomUUID());
  await page.locator("form .primary").click();
  await expect(page.getByRole("status")).toContainText("Check your email");
  await page
    .getByRole("button", { name: "Create account", exact: true })
    .click();
  await page.getByLabel("Password", { exact: true }).fill(randomUUID());
  await page.getByLabel("Confirm password").fill(randomUUID());
  await expect(
    page.getByRole("alert").filter({ hasText: "Passwords must match" }),
  ).toContainText("Passwords must match");
});
test("guest layouts fit narrow screens and the desktop rail persists", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Toggle sidebar" }).click();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-rail", "yes");
  await page.setViewportSize({ width: 320, height: 740 });
  for (const path of [
    "/",
    "/calendar",
    "/tasks",
    "/sign-in",
    "/sign-in?mode=signup",
    "/rooms",
    "/focus",
    "/roadmap",
  ]) {
    await page.goto(path);
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth))
      .toBeLessThanOrEqual(320);
  }
});

test("guest planner persists locally, filters and reschedules without account writes", async ({
  page,
}) => {
  const writes: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/v1/tasks") && r.method() !== "GET")
      writes.push(r.method());
  });
  await page.goto("/");
  await page.getByLabel("New task", { exact: true }).fill("Practice joins");
  await page.keyboard.press("Enter");
  await page.getByRole("checkbox", { name: "Practice joins" }).check();
  await page.reload();
  await expect(
    page.getByRole("checkbox", { name: "Practice joins" }),
  ).toBeChecked();
  await page.getByRole("checkbox", { name: "Practice joins" }).uncheck();
  await page.goto("/tasks");
  await page.getByLabel("Search tasks").fill("missing");
  await expect(page.getByText("No matching tasks")).toBeVisible();
  await page.getByLabel("Search tasks").clear();
  await page.getByLabel("Options: Practice joins").click();
  await page.getByRole("button", { name: "Move to tomorrow" }).click();
  await expect(
    page
      .getByText("Upcoming", { exact: true })
      .filter({ visible: true })
      .first(),
  ).toBeVisible();
  await page.goto("/calendar");
  await page
    .getByLabel("New task", { exact: true })
    .fill("Review today's agenda");
  await page.keyboard.press("Enter");
  await expect(
    page.getByRole("checkbox", { name: "Review today's agenda" }),
  ).toBeVisible();
  expect(writes).toEqual([]);
});
test("break is local, survives reload and never credits focus time", async ({
  page,
}) => {
  const calls: string[] = [];
  page.on("request", (r) => {
    if (r.url().includes("/api/v1/sessions")) calls.push(r.method());
  });
  await page.goto("/focus");
  await page.getByRole("button", { name: "Short break" }).click();
  await page.getByRole("button", { name: "Start break" }).click();
  await expect(page.getByRole("timer")).toBeVisible();
  await page.getByRole("button", { name: "Pause" }).click();
  const time = await page.getByRole("timer").textContent();
  await page.reload();
  await expect(page.getByRole("timer")).toHaveText(time!);
  await page.getByRole("button", { name: "Resume" }).click();
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByRole("timer")).toHaveCount(0);
  expect(calls).toEqual([]);
});
test("tour and keyboard navigation", async ({ page }) => {
  await page.goto("/onboarding");
  for (let i = 0; i < 3; i++)
    await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.getByText("See your progress.")).toBeVisible();
  await page.getByRole("button", { name: "Back", exact: true }).click();
  await page.getByRole("button", { name: "Skip" }).click();
  await expect(page.locator(".focus-hero")).toBeVisible();
  await expect(page.locator(".tour-link")).toHaveCount(0);
  await page.reload();
  await expect(page.locator(".focus-hero")).toBeVisible();
  await expect(page.locator(".tour-link")).toHaveCount(0);
  await page.keyboard.press("Control+k");
  await page.getByRole("searchbox").fill("Calendar");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "Calendar" })).toBeVisible();
  await page.keyboard.press("n");
  await expect(page.getByLabel("New task", { exact: true })).toBeFocused();
});
