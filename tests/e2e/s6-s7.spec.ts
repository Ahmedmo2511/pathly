import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";

async function signUp(page: Page, displayName: string) {
  await page.goto("/sign-in?mode=signup");
  const email = `pathly-s67-${randomUUID()}@example.com`;
  const password = `Pathly-s67-${randomUUID()}`;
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
  return email;
}

test("public legal pages, security headers, healthcheck, and guest auth boundaries work", async ({
  page,
  request,
}) => {
  const healthRes = await request.get("/api/v1/health");
  expect(healthRes.status()).toBe(200);
  expect(healthRes.headers()["x-content-type-options"]).toBe("nosniff");
  expect(healthRes.headers()["x-frame-options"]).toBe("DENY");
  expect(healthRes.headers()["content-security-policy"]).toContain(
    "https://www.youtube.com",
  );

  // Unauthenticated private endpoints return 401
  expect((await request.get("/api/v1/buddies")).status()).toBe(401);
  expect((await request.get("/api/v1/notifications")).status()).toBe(401);
  expect((await request.get("/api/v1/me/export")).status()).toBe(401);

  await page.goto("/privacy");
  await expect(
    page.getByRole("heading", { name: "Privacy notice" }),
  ).toBeVisible();

  await page.goto("/terms");
  await expect(
    page.getByRole("heading", { name: "Terms of use" }),
  ).toBeVisible();
});

test("Sprint S6 & S7 full journey: analytics goals, study buddies opt-in compare & block, and settings export", async ({
  page,
  browser,
  baseURL,
}) => {
  await signUp(page, "Nadia Learner");

  // 1. Analytics & configurable daily goal
  await page.getByRole("link", { name: "Analytics", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Analytics & goals" }),
  ).toBeVisible();
  await page.getByRole("button", { name: "45 m", exact: true }).click();
  await page.getByRole("button", { name: "Save daily goal" }).click();
  await expect(page.getByText(/Daily goal updated/i)).toBeVisible();

  // Switch heatmap to accessible numeric list mode
  await page.getByRole("button", { name: "Numeric list" }).click();

  // 2. Study Buddies: Nadia creates invite -> Omar redeems -> privacy defaults OFF -> Omar opts in -> compare works -> Nadia blocks
  await page.getByRole("link", { name: "Buddies", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Study buddies", exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Generate buddy invite" }).click();
  const token = (await page.locator("code.invite-code").textContent())?.trim();
  expect(token).toBeTruthy();

  const omarContext = await browser.newContext({ baseURL });
  try {
    const omarPage = await omarContext.newPage();
    await signUp(omarPage, "Omar Buddy");
    await omarPage.goto(`/buddies?invite=${encodeURIComponent(token!)}`);
    await omarPage.getByRole("button", { name: "Connect as buddy" }).click();
    await expect(
      omarPage.getByText(/Connected with Nadia Learner/i),
    ).toBeVisible();

    // Nadia reloads Buddies and compares: sharing starts private
    await page.reload();
    await page.getByRole("button", { name: "Compare progress" }).click();
    await expect(page.getByText(/Comparison with/i)).toBeVisible();
    await expect(page.getByText("Private").first()).toBeVisible();

    // Omar opts in to share official skills
    const sharing = omarPage.getByLabel("Share my official skill progress");
    await sharing.click();
    await expect(sharing).toBeChecked();

    // Nadia refreshes comparison -> sees Omar's official required count
    await page.getByRole("button", { name: "Compare progress" }).click();
    await expect(page.getByText(/0 \/ 13/)).toBeVisible();

    // Nadia blocks Omar -> removed immediately
    await page.getByRole("button", { name: "Block", exact: true }).click();
    await expect(page.getByText(/Blocked users/i)).toBeVisible();
  } finally {
    await omarContext.close();
  }

  // 3. Profile bio & JSON data export
  await page.getByRole("link", { name: "Profile", exact: true }).click();
  await page
    .getByLabel("Short bio (optional)")
    .fill("Data Engineering track learner");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByText("Changes saved.")).toBeVisible();

  const exportRes = await page.request.get("/api/v1/me/export");
  expect(exportRes.status()).toBe(200);
  const exported = (await exportRes.json()) as {
    data: { profile: { displayName: string; bio: string } };
  };
  expect(exported.data.profile.displayName).toBe("Nadia Learner");
  expect(exported.data.profile.bio).toBe("Data Engineering track learner");
});
