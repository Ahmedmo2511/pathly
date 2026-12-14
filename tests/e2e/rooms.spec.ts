import { test, expect, type Page } from "@playwright/test";
import { randomUUID } from "node:crypto";

async function signUp(page: Page, displayName: string) {
  await page.goto("/sign-in?mode=signup");
  const email = `pathly-room-${randomUUID()}@example.com`;
  const password = `Pathly-room-${randomUUID()}`;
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

test("Alice and Bob collaborate in a private room with live polling status, chat, single focus timer, and removal enforcement", async ({
  page,
  browser,
  baseURL,
}) => {
  await signUp(page, "Alice Member");

  // Guest check in separate context sees /rooms explanation with zero private rooms
  const guestContext = await browser.newContext({ baseURL });
  const bobContext = await browser.newContext({ baseURL });

  try {
    const guestPage = await guestContext.newPage();
    await guestPage.goto("/rooms");
    await expect(
      guestPage.getByRole("heading", {
        name: "Study together in private rooms",
      }),
    ).toBeVisible();

    // Alice opens Rooms and creates "SQL Study Club"
    await page.getByRole("link", { name: "Rooms", exact: true }).click();
    await expect(
      page.getByRole("heading", { name: "Study rooms" }),
    ).toBeVisible();

    await page.getByRole("button", { name: "Create room" }).first().click();
    await page.getByLabel("Room name").fill("SQL Study Club");
    await page
      .getByLabel("Room rules (optional)")
      .fill("Focus cleanly in 25-minute blocks and keep chat helpful.");
    await page
      .locator("form.room-form-panel")
      .getByRole("button", { name: "Create room" })
      .click();

    const inviteCode = (
      await page.getByTestId("created-invite-code").textContent()
    )?.trim();
    expect(inviteCode).toBeTruthy();

    await page.getByRole("link", { name: "Open room" }).first().click();
    await page.waitForURL(/\/rooms\/[0-9a-f-]+$/);
    const roomPath = new URL(page.url()).pathname;

    // Verify mobile layout has zero horizontal overflow and keeps focus controls visible
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(
      page.getByRole("button", { name: "Start focus in room" }),
    ).toBeVisible();
    await expect(page.getByRole("button", { name: "Room chat" })).toBeVisible();
    const mobileOverflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    );
    expect(mobileOverflow).toBeLessThanOrEqual(2);
    await page.setViewportSize({ width: 1280, height: 800 });

    // Bob signs up and opens invite link to review rules and join
    const bobPage = await bobContext.newPage();
    await signUp(bobPage, "Bob Member");
    await bobPage.goto(`/rooms?invite=${encodeURIComponent(inviteCode!)}`);

    await expect(
      bobPage.getByRole("heading", { name: "SQL Study Club" }),
    ).toBeVisible();
    await expect(
      bobPage.getByText(
        "Focus cleanly in 25-minute blocks and keep chat helpful.",
      ),
    ).toBeVisible();
    await bobPage
      .getByLabel("I have reviewed and accept the room rules")
      .check();
    await bobPage.getByRole("button", { name: "Join room" }).click();
    await bobPage.waitForURL(new RegExp(`${roomPath}$`));

    // Alice starts a 25-minute focus session in the room
    await page.getByRole("button", { name: "Start focus in room" }).click();
    await expect(page.getByRole("timer")).toBeVisible();

    // Bob sees Alice transition to Studying WITHOUT refreshing manually
    await expect(bobPage.getByText("Studying", { exact: true })).toBeVisible({
      timeout: 8000,
    });

    // Bob sends a chat message; Alice sees it via polling WITHOUT refreshing manually
    await bobPage.getByRole("button", { name: "Room chat" }).click();
    await bobPage
      .getByLabel("Message to room")
      .fill("Just joined — starting JOIN exercises now!");
    await bobPage.getByRole("button", { name: "Send" }).click();
    const bubble = page.getByRole("button", { name: "Room chat · 1 unread" });
    await expect(bubble).toBeVisible({ timeout: 10000 });
    await bubble.click();
    await expect(
      page.getByText("Just joined — starting JOIN exercises now!"),
    ).toBeVisible({ timeout: 8000 });

    await page.getByRole("button", { name: "Close chat" }).click();
    await expect(
      page.getByRole("button", { name: "Room chat", exact: true }),
    ).toHaveAttribute("aria-expanded", "false");
    // Alice navigates to her Roadmap and returns — same active timer persists
    await page.getByRole("link", { name: "Roadmap", exact: true }).click();
    await expect(page.getByRole("timer")).toBeVisible();
    await page.getByRole("link", { name: "Rooms", exact: true }).click();
    await page.getByRole("link", { name: "Open room" }).first().click();
    await expect(page.getByRole("timer")).toBeVisible();

    // Alice stops the room focus session; Bob sees "Not studying" without refreshing
    await page.getByRole("button", { name: "Stop room focus" }).click();
    await expect(page.getByRole("timer")).toHaveCount(0);
    await expect(bobPage.getByText("Studying", { exact: true })).toHaveCount(
      0,
      {
        timeout: 8000,
      },
    );

    // Alice removes Bob from the room; Bob loses further room access immediately on poll/reload
    await page.getByRole("button", { name: "Remove Bob Member" }).click();
    await expect(
      bobPage.getByRole("heading", { name: "Room access unavailable" }),
    ).toBeVisible({ timeout: 8000 });

    await bobPage.goto(roomPath);
    await expect(
      bobPage.getByRole("heading", { name: "Room unavailable" }),
    ).toBeVisible();
  } finally {
    await guestContext.close();
    await bobContext.close();
  }
});

test("discover, request, decline, cancel and approve without an invite", async ({
  page,
  browser,
  baseURL,
}) => {
  test.setTimeout(70000);
  const name = "Study " + randomUUID().slice(0, 8);
  await signUp(page, "Room Host");
  await page.goto("/rooms");
  await page
    .getByRole("button", { name: "Create room", exact: true })
    .first()
    .click();
  await page.getByLabel("Room name").fill(name);
  await page
    .locator("form.room-form-panel")
    .getByRole("button", { name: "Create room" })
    .click();
  await page.getByRole("link", { name: "Open room" }).first().click();
  await page.waitForURL(/\/rooms\/[0-9a-f-]+$/);
  const roomURL = page.url();
  for (const accept of [false, true]) {
    const ctx = await browser.newContext({ baseURL });
    try {
      const guest = await ctx.newPage();
      await signUp(guest, accept ? "New Student" : "Other Student");
      await guest.goto("/rooms");
      const card = guest.locator(".discover-card").filter({ hasText: name });
      if (accept) {
        await card.getByRole("button", { name: "Request to join" }).click();
        await card.getByRole("button", { name: "Cancel request" }).click();
      }
      await card.getByRole("button", { name: "Request to join" }).click();
      await expect(card.getByText("Request pending")).toBeVisible();
      await page.reload();
      await page
        .getByRole("button", {
          name: accept ? "Approve" : "Decline",
          exact: true,
        })
        .click();
      await expect(page.locator(".request-line")).toHaveCount(0);
      await guest.reload();
      if (accept) {
        await guest.getByRole("link", { name: "Open room" }).first().click();
        await expect(guest).toHaveURL(roomURL);
      } else {
        await expect(card.getByText(/Declined/)).toBeVisible();
        await guest.goto(roomURL);
        await expect(
          guest.getByRole("heading", { name: "Room unavailable" }),
        ).toBeVisible();
      }
    } finally {
      await ctx.close();
    }
  }
});
